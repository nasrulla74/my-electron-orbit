import base64
import configparser
import fcntl
import hashlib
import ipaddress
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import socket
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import uuid


def uid(value):
    if str(uuid.UUID(value)) != value:
        raise RuntimeError("Invalid identifier.")
    return value


def write_json(filename, data):
    fd, temporary = tempfile.mkstemp(
        dir=str(filename.parent)
    )

    try:
        with os.fdopen(fd, "w") as file:
            json.dump(data, file, indent=2)
            file.flush()
            os.fsync(file.fileno())

        os.chmod(temporary, 0o600)
        os.replace(temporary, filename)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def update(job, **values):
    data = json.loads(
        (job / "status.json").read_text()
    )

    data.update(values)
    write_json(job / "status.json", data)

    return data


def execute(
    job,
    args,
    label,
    timeout=60,
    stdin=None,
    stdout=None,
    input_data=None
):
    result = subprocess.run(
        args,
        stdin=stdin,
        input=input_data,
        stdout=(
            stdout
            if stdout is not None
            else subprocess.PIPE
        ),
        stderr=subprocess.PIPE,
        timeout=timeout
    )

    if result.returncode != 0:
        with (job / "restore.log").open("ab") as log:
            log.write(("\n" + label + "\n").encode())
            log.write(result.stderr[-20000:])

        raise RuntimeError(
            label
            + " failed. Private log: "
            + str(job / "restore.log")
        )

    if stdout is None:
        return result.stdout.decode(
            "utf-8",
            errors="replace"
        ).strip()

    return ""


def checksum(file):
    value = hashlib.sha256()

    for chunk in iter(
        lambda: file.read(1024 * 1024),
        b""
    ):
        value.update(chunk)

    return value.hexdigest()


def backup_info(source_id, backup_id, archive_source="local"):
    uid(source_id)
    uid(backup_id)

    status = (
        Path("/opt/orbit/instances")
        / source_id
        / "backup-jobs"
        / backup_id
        / "status.json"
    )

    record = json.loads(status.read_text())

    if archive_source not in ("local", "r2"):
        raise RuntimeError(
            "Invalid restore archive source."
        )

    allowed_states = (
        ("completed", "pruned")
        if archive_source == "r2"
        else ("completed",)
    )

    if (
        record.get("state") not in allowed_states
        or record.get("instanceId") != source_id
        or record.get("id") != backup_id
    ):
        raise RuntimeError(
            "Select an available backup "
            "belonging to this instance."
        )

    if not re.fullmatch(
        r"[a-f0-9]{64}",
        record.get("sha256", "")
    ):
        raise RuntimeError(
            "Backup checksum is missing."
        )

    if archive_source == "r2":
        if (
            record.get("offsiteState") != "verified"
            or not re.fullmatch(
                r"[a-f0-9]{64}",
                record.get("offsiteSnapshot", "")
            )
            or not re.fullmatch(
                r"[a-f0-9]{64}",
                record.get("offsiteRepoId", "")
            )
        ):
            raise RuntimeError(
                "R2 verification metadata is missing."
            )

        if (
            record.get("r2RecoveryState") != "verified"
            or record.get("r2RecoveredSha256")
            != record["sha256"]
        ):
            raise RuntimeError(
                "Recover and verify the R2 archive first."
            )

        if (
            record.get("r2RecoveredSnapshot")
            != record.get("offsiteSnapshot")
            or record.get("r2RecoveredRepoId")
            != record.get("offsiteRepoId")
        ):
            raise RuntimeError(
                "The R2 snapshot changed. "
                "Recover it again before restoring."
            )

        recovery_id = uid(record["r2RecoveryId"])

        archive = (
            Path("/var/backups/orbit-r2-recovery")
            / source_id
            / backup_id
            / recovery_id
            / "archive.tar.gz"
        )

        if record.get("r2RecoveredPath") != str(archive):
            raise RuntimeError(
                "Recovered archive path mismatch."
            )

    else:
        archive = (
            Path("/var/backups/orbit")
            / source_id
            / (backup_id + ".tar.gz")
        )

    info = archive.lstat()

    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_size != record.get("sizeBytes")
    ):
        raise RuntimeError(
            "Backup file does not match its record."
        )

    with tarfile.open(archive, "r:gz") as bundle:
        member = bundle.getmember("manifest.json")

        if (
            not member.isfile()
            or member.size > 1024 * 1024
        ):
            raise RuntimeError(
                "Invalid backup manifest."
            )

        manifest = json.load(
            bundle.extractfile(member)
        )

    if (
        manifest.get("id") != backup_id
        or manifest.get("instanceId") != source_id
        or manifest.get("database") != "odoo"
        or manifest.get("databaseFormat")
        != "pg_dump-custom"
    ):
        raise RuntimeError(
            "Backup manifest identity "
            "or database format mismatch."
        )

    if (
        manifest.get("format")
        != "orbit-odoo-backup-v1"
        or manifest.get("version") not in ("16.0", "17.0", "18.0", "19.0", "20.0")
    ):
        raise RuntimeError(
            "This restore workflow supports "
            "Orbit Odoo 16.0 through 20.0 backups only."
        )

    if not re.fullmatch(
        r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
        manifest.get("odooDigest", "")
    ):
        raise RuntimeError(
            "Invalid Odoo image digest."
        )

    if not re.fullmatch(
        r"(?:docker.io/library/)?postgres@sha256:[a-f0-9]{64}",
        manifest.get("postgresDigest", "")
    ):
        raise RuntimeError("Invalid PostgreSQL image digest in backup.")
    return archive, record, manifest


def extract_backup(
    archive,
    expected_sha,
    destination
):
    destination.mkdir(mode=0o700)

    allowed = {
        "manifest.json",
        "database.dump",
        "odoo.conf",
        "repositories.json",
        "online-result.json",
        "filestore",
        "addons"
    }

    with archive.open("rb") as file:
        if checksum(file) != expected_sha:
            raise RuntimeError(
                "Backup SHA-256 mismatch. "
                "Restore canceled."
            )

        file.seek(0)

        with tarfile.open(
            fileobj=file,
            mode="r:gz"
        ) as bundle:
            members = bundle.getmembers()
            names = set()
            total = 0

            for member in members:
                name = PurePosixPath(member.name)

                if (
                    name.is_absolute()
                    or ".." in name.parts
                    or "\\" in member.name
                    or not name.parts
                ):
                    raise RuntimeError(
                        "Unsafe archive path."
                    )

                canonical = str(name)

                if (
                    canonical in names
                    or name.parts[0] not in allowed
                ):
                    raise RuntimeError(
                        "Duplicate or unsupported "
                        "archive member."
                    )

                names.add(canonical)

                if (
                    not member.isfile()
                    and not member.isdir()
                ):
                    raise RuntimeError(
                        "Archive links and special "
                        "files are not supported."
                    )

                if (
                    len(name.parts) > 1
                    and name.parts[0]
                    not in ("filestore", "addons")
                ):
                    raise RuntimeError(
                        "Invalid archive layout."
                    )

                total += member.size

            required = {
                "manifest.json",
                "database.dump",
                "odoo.conf",
                "filestore",
                "addons"
            }

            if not required.issubset(names):
                raise RuntimeError(
                    "Backup is missing required "
                    "components."
                )

            if (
                shutil.disk_usage(destination).free
                < total * 3 + 1024**3
            ):
                raise RuntimeError(
                    "Insufficient space for a "
                    "separate restore instance."
                )

            for member in members:
                target = destination.joinpath(
                    *PurePosixPath(member.name).parts
                )

                if member.isdir():
                    target.mkdir(
                        parents=True,
                        exist_ok=True,
                        mode=0o700
                    )

                else:
                    target.parent.mkdir(
                        parents=True,
                        exist_ok=True,
                        mode=0o700
                    )

                    with (
                        bundle.extractfile(member) as source,
                        target.open("xb") as output
                    ):
                        shutil.copyfileobj(
                            source,
                            output,
                            1024 * 1024
                        )

                    target.chmod(
                        0o700
                        if member.mode & 0o111
                        else 0o600
                    )


def proxy_units(prefix):
    return [
        prefix + "-http",
        prefix + "-ws"
    ]


def private_ip(value):
    address = ipaddress.IPv4Address(value)

    return any(
        address in ipaddress.IPv4Network(network)
        for network in (
            "10.0.0.0/8",
            "172.16.0.0/12",
            "192.168.0.0/16"
        )
    )


def scrub(job):
    specification = job / "spec.json"

    if specification.exists():
        data = json.loads(
            specification.read_text()
        )

        data.pop("adminPassword", None)
        write_json(specification, data)

    (job / "provision.py").unlink(
        missing_ok=True
    )


def stop_failed_target(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    target = uid(data["targetId"])
    source = uid(data["sourceId"])

    prefix = (
        "orbit-"
        + target.replace("-", "")[:16]
    )

    source_prefix = (
        "orbit-"
        + source.replace("-", "")[:16]
    )

    if prefix == source_prefix:
        raise RuntimeError(
            "Source and target must differ."
        )

    if data.get("state") == "completed":
        scrub(job)
        return

    if not data.get("ownsTarget"):
        scrub(job)

        if data.get("state") != "failed":
            update(
                job,
                state="failed",
                phase="Restore interrupted",
                error=(
                    "Restore ended before "
                    "target creation."
                )
            )

        return

    for suffix in (
        "-initialize",
        "-configure",
        "-restore-admin",
        "-restore-verify"
    ):
        subprocess.run(
            [
                "docker",
                "rm",
                "-f",
                prefix + suffix
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30
        )

    subprocess.run(
        [
            "docker",
            "stop",
            "--time",
            "20",
            prefix + "-odoo"
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=45
    )

    for unit in proxy_units(prefix):
        subprocess.run(
            [
                "systemctl",
                "disable",
                "--now",
                unit + ".socket"
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30
        )

        subprocess.run(
            [
                "systemctl",
                "stop",
                unit + ".service"
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30
        )

    scrub(job)

    manifest = (
        Path("/opt/orbit/instances") / target / "manifest.json"
    )
    if data.get("restoreMode") == "production" and manifest.is_file():
        metadata = json.loads(manifest.read_text())
        if metadata.get("id") == target:
            metadata["status"] = "failed"
            write_json(manifest, metadata)

    if data.get("state") not in (
        "failed",
        "completed"
    ):
        update(
            job,
            state="failed",
            phase="Restore interrupted",
            error=(
                "Background restore ended "
                "before completion."
            )
        )


def restore_mode(spec):
    mode = spec.get("restoreMode", "neutralized")
    if mode not in ("neutralized", "production"):
        raise RuntimeError("Unsupported restore mode.")
    if mode == "production" and spec.get("archiveSource") != "upload":
        raise RuntimeError("Production restore requires an imported Orbit backup.")
    return mode


def worker(job):
    spec = json.loads(
        (job / "spec.json").read_text()
    )

    target_id = uid(spec["targetId"])
    source_id = uid(spec["sourceId"])

    prefix = (
        "orbit-"
        + target_id.replace("-", "")[:16]
    )

    source_prefix = (
        "orbit-"
        + source_id.replace("-", "")[:16]
    )

    if prefix == source_prefix:
        raise RuntimeError(
            "Source and target must differ."
        )

    base = (
        Path("/opt/orbit/instances")
        / target_id
    )

    application = prefix + "-odoo"
    database = prefix + "-db"

    stage = job / "extracted"
    locks = []

    try:
        mode = restore_mode(spec)
        neutralized = mode == "neutralized"

        archive_lock = open(
            "/run/lock/orbit-"
            + source_id.replace("-", "")[:16]
            + "-archives.lock",
            "a"
        )

        locks.append(archive_lock)

        fcntl.flock(
            archive_lock.fileno(),
            fcntl.LOCK_SH
        )
        for filename in (
            "/run/lock/orbit-restore.lock",
            "/run/lock/" + prefix + "-control.lock"
        ):
            lock = open(filename, "w")
            locks.append(lock)

            try:
                fcntl.flock(
                    lock.fileno(),
                    fcntl.LOCK_EX | fcntl.LOCK_NB
                )

            except BlockingIOError:
                raise RuntimeError(
                    "Another deployment operation "
                    "is running."
                )

        update(
            job,
            state="running",
            phase=(
                "Verifying backup checksum "
                "and archive"
            )
        )

        archive, record, manifest = backup_info(
            source_id,
            spec["backupId"],
            spec.get("archiveSource", "local")
        )

        if record["sha256"] != spec["sha256"]:
            raise RuntimeError(
                "Backup checksum changed "
                "since selection."
            )

        proxy_binary = next(
            (
                filename
                for filename in (
                    "/usr/lib/systemd/systemd-socket-proxyd",
                    "/lib/systemd/systemd-socket-proxyd"
                )
                if Path(filename).is_file()
            ),
            None
        )

        if neutralized and not proxy_binary:
            raise RuntimeError(
                "systemd-socket-proxyd is required "
                "for isolated browser access."
            )

        if base.exists():
            raise RuntimeError(
                "Target directory already exists; "
                "nothing will be overwritten."
            )

        for unit in proxy_units(prefix):
            for extension in (
                ".socket",
                ".service"
            ):
                filename = Path(
                    "/etc/systemd/system/"
                    + unit
                    + extension
                )

                if filename.exists():
                    raise RuntimeError(
                        "Target access unit already "
                        "exists. No overwrite is allowed."
                    )

        execute(
            job,
            ["docker", "info"],
            "Docker preflight"
        )

        resources = [
            (
                "container",
                [application, database]
            ),
            (
                "volume",
                [
                    prefix + "-data",
                    prefix + "-postgres"
                ]
            ),
            (
                "network",
                [
                    prefix + "-network",
                    prefix + "-access"
                ]
            )
        ]

        for kind, names in resources:
            for name in names:
                check = subprocess.run(
                    [
                        "docker",
                        kind,
                        "inspect",
                        name
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=15
                )

                if check.returncode == 0:
                    raise RuntimeError(
                        "A target Docker resource "
                        "already exists. "
                        "No overwrite is allowed."
                    )

        extract_backup(
            archive,
            spec["sha256"],
            stage
        )

        with (
            stage / "database.dump"
        ).open("rb") as dump:
            if (
                checksum(dump)
                != manifest["databaseSha256"]
            ):
                raise RuntimeError(
                    "Database component "
                    "checksum mismatch."
                )

        update(
            job,
            phase="Provisioning a new empty instance",
            ownsTarget=True
        )

        with (
            job / "provision-result.json"
        ).open("wb") as output:
            execute(
                job,
                [
                    "python3",
                    str(job / "provision.py")
                ],
                "New instance provisioning",
                3600,
                stdout=output
            )

        provision = json.loads(
            (job / "provision-result.json").read_text()
        )

        if not provision.get("success"):
            raise RuntimeError(
                "New instance provisioning failed: "
                + provision.get(
                    "error",
                    "Unknown error"
                )
            )

        metadata = provision["metadata"]

        if (
            metadata.get("id") != target_id
            or metadata.get("version") != manifest["version"]
            or metadata.get("odooDigest") != manifest["odooDigest"]
            or (manifest.get("postgresDigest") is not None
                and metadata.get("postgresDigest") != manifest["postgresDigest"])
        ):
            raise RuntimeError(
                "Provisioned target identity mismatch."
            )

        if not neutralized:
            write_json(base / "manifest.json", {**metadata, "status": "restoring"})

        update(
            job,
            phase="Preparing the restore target"
        )

        networks = json.loads(
            execute(
                job,
                [
                    "docker",
                    "inspect",
                    "--format",
                    "{{json .NetworkSettings.Networks}}",
                    application
                ],
                "Read target networks"
            )
        )

        internal = json.loads(
            execute(
                job,
                [
                    "docker",
                    "network",
                    "inspect",
                    prefix + "-network"
                ],
                "Read private network"
            )
        )[0]

        if not internal.get("Internal"):
            raise RuntimeError(
                "Target database network "
                "must be internal."
            )

        address = networks[
            prefix + "-network"
        ]["IPAddress"]

        if not private_ip(address):
            raise RuntimeError(
                "Unexpected target network address."
            )

        execute(
            job,
            [
                "docker",
                "stop",
                "--time",
                "30",
                application
            ],
            "Stop new empty target",
            60
        )

        if neutralized:
            execute(
                job,
                ["docker", "rm", application],
                "Replace new target application container"
            )

        parser = configparser.ConfigParser(
            interpolation=None
        )

        parser.read(stage / "odoo.conf")

        fresh = configparser.ConfigParser(
            interpolation=None
        )

        fresh.read(base / "odoo.conf")

        for key in (
            "admin_passwd",
            "db_host",
            "db_port",
            "db_user",
            "db_password",
            "db_name",
            "dbfilter",
            "data_dir",
            "http_port"
        ):
            parser.set(
                "options",
                key,
                fresh.get("options", key)
            )

        overrides = {
            "http_interface": "0.0.0.0",
            "list_db": "False",
            "proxy_mode": "False",
            "db_sslmode": "prefer"
        }

        if neutralized:
            overrides.update({
                "workers": "0",
                "max_cron_threads": "0",
                "smtp_server": "127.0.0.1",
                "smtp_port": "1",
                "smtp_user": "",
                "smtp_password": "",
                "smtp_ssl": "False"
            })

        for key, value in overrides.items():
            parser.set("options", key, value)

        for key in (
            "logfile",
            "pidfile",
            "log_db"
        ):
            parser.remove_option("options", key)

        image = manifest["odooDigest"]

        user_id = int(
            execute(
                job,
                [
                    "docker",
                    "run",
                    "--rm",
                    "--network",
                    "none",
                    "--entrypoint",
                    "id",
                    image,
                    "-u",
                    "odoo"
                ],
                "Read Odoo user"
            )
        )

        group_id = int(
            execute(
                job,
                [
                    "docker",
                    "run",
                    "--rm",
                    "--network",
                    "none",
                    "--entrypoint",
                    "id",
                    image,
                    "-g",
                    "odoo"
                ],
                "Read Odoo group"
            )
        )

        with (
            base / "odoo.conf"
        ).open("w") as file:
            parser.write(file)

        os.chown(
            base / "odoo.conf",
            0,
            group_id
        )

        os.chmod(
            base / "odoo.conf",
            0o640
        )

        update(
            job,
            phase="Restoring the new target database"
        )

        execute(
            job,
            [
                "docker",
                "exec",
                database,
                "psql",
                "-U",
                "postgres",
                "-d",
                "postgres",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                (
                    "SELECT pg_terminate_backend(pid) "
                    "FROM pg_stat_activity "
                    "WHERE datname='odoo' "
                    "AND pid<>pg_backend_pid();"
                )
            ],
            "Close target database connections"
        )

        execute(
            job,
            [
                "docker",
                "exec",
                database,
                "dropdb",
                "-U",
                "postgres",
                "odoo"
            ],
            "Drop new target empty database"
        )

        execute(
            job,
            [
                "docker",
                "exec",
                database,
                "createdb",
                "-U",
                "postgres",
                "-O",
                "odoo",
                "odoo"
            ],
            "Create restore database"
        )

        with (
            stage / "database.dump"
        ).open("rb") as dump:
            execute(
                job,
                [
                    "docker",
                    "exec",
                    "-i",
                    database,
                    "pg_restore",
                    "-U",
                    "postgres",
                    "--role=odoo",
                    "-d",
                    "odoo",
                    "--no-owner",
                    "--no-acl",
                    "--single-transaction",
                    "--exit-on-error"
                ],
                "Restore database dump",
                3600,
                stdin=dump
            )

        if neutralized:
            neutralize = """
DO $$ BEGIN
 UPDATE ir_cron SET active=false;

 IF to_regclass('public.ir_mail_server') IS NOT NULL THEN
   UPDATE ir_mail_server SET active=false;
 END IF;

 IF to_regclass('public.payment_provider') IS NOT NULL THEN
   IF EXISTS (
     SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'payment_provider'
       AND column_name = 'state'
   ) THEN
     UPDATE public.payment_provider SET state = 'disabled';
   ELSIF (
     SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'payment_provider'
       AND column_name IN ('active', 'is_live')
       AND data_type = 'boolean'
   ) = 2 THEN
     UPDATE public.payment_provider SET active = false, is_live = false;
   ELSE
     RAISE EXCEPTION 'Unsupported payment_provider schema during restore';
   END IF;
 END IF;
 END $$;

DELETE FROM ir_config_parameter
WHERE key='web.base.url.freeze';

INSERT INTO ir_config_parameter(key,value)
VALUES('web.base.url','http://127.0.0.1')
ON CONFLICT(key)
DO UPDATE SET value=EXCLUDED.value;
    """

            execute(
                job,
                [
                    "docker",
                    "exec",
                    "-i",
                    database,
                    "psql",
                    "-U",
                    "postgres",
                    "-d",
                    "odoo",
                    "-v",
                    "ON_ERROR_STOP=1"
                ],
                "Disable scheduled jobs and mail",
                input_data=neutralize.encode()
            )

            execute(
                job,
                [
                    "docker",
                    "exec",
                    database,
                    "psql",
                    "-U",
                    "postgres",
                    "-d",
                    "odoo",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-c",
                    (
                        "UPDATE ir_config_parameter "
                        "SET value='"
                        + target_id
                        + "' WHERE key='database.uuid';"
                    )
                ],
                "Assign test database identity"
            )

        update(
            job,
            phase="Restoring filestore and addon source"
        )

        volume = Path(
            execute(
                job,
                [
                    "docker",
                    "volume",
                    "inspect",
                    "--format",
                    "{{.Mountpoint}}",
                    prefix + "-data"
                ],
                "Locate new target filestore"
            )
        )

        destination = (
            volume / "filestore" / "odoo"
        )

        if destination.exists():
            shutil.rmtree(destination)

        destination.parent.mkdir(
            parents=True,
            exist_ok=True
        )

        shutil.copytree(
            stage / "filestore",
            destination
        )

        shutil.rmtree(
            base / "extra-addons"
        )

        shutil.copytree(
            stage / "addons",
            base / "extra-addons"
        )

        for root in (
            destination,
            base / "extra-addons"
        ):
            for directory, folders, files in os.walk(root):
                os.chown(
                    directory,
                    user_id,
                    group_id
                )

                os.chmod(directory, 0o750)

                for filename in files:
                    item = Path(directory) / filename

                    executable = bool(
                        item.stat().st_mode & 0o100
                    )

                    os.chown(
                        item,
                        user_id,
                        group_id
                    )

                    os.chmod(
                        item,
                        0o750 if executable else 0o640
                    )

        if (
            stage / "repositories.json"
        ).exists():
            shutil.copy2(
                stage / "repositories.json",
                base / "repositories.json"
            )

            os.chmod(
                base / "repositories.json",
                0o600
            )

        common = [
            "--network",
            prefix + "-network",
            "--volume",
            str(base / "odoo.conf")
            + ":/etc/odoo/odoo.conf:ro",
            "--volume",
            prefix + "-data:/var/lib/odoo",
            "--volume",
            str(base / "extra-addons")
            + ":/mnt/extra-addons:ro"
        ]

        values = json.dumps({
            "login": spec["adminLogin"],
            "password": spec["adminPassword"],
            "active": True
        })

        neutralization_script = (
            "from odoo.modules.neutralize import neutralize_database\n"
            "neutralize_database(env.cr)\n"
            "env.cr.execute('UPDATE ir_cron SET active=false WHERE active')\n"
            if neutralized else ""
        )
        admin_script = (
            "import json\n"
            "from odoo.modules.module import get_manifest\n"
            "installed=env['ir.module.module'].search("
            "[('state', '=', 'installed')])\n"
            "missing=[module.name for module in installed "
            "if not get_manifest(module.name)]\n"
            "if missing: raise RuntimeError("
            "'Missing addon source: '+', '.join(missing))\n"
            + neutralization_script
            + "values=json.loads("
            + repr(values)
            + ")\n"
            "env.ref('base.user_admin').write(values)\n"
            "env.cr.commit()\n"
        )

        update(
            job,
            phase="Preparing the restored administrator"
        )

        execute(
            job,
            [
                "docker",
                "run",
                "--rm",
                "-i",
                "--name",
                prefix + "-restore-admin"
            ]
            + common
            + [
                "--entrypoint",
                "odoo",
                image,
                "shell",
                "-c",
                "/etc/odoo/odoo.conf",
                "-d",
                "odoo",
                "--no-http"
            ],
            "Initialize restored Odoo registry",
            300,
            input_data=admin_script.encode()
        )

        update(
            job,
            phase="Checking restored attachment files"
        )

        verifier = job / "verify.py"

        verifier.write_bytes(
            base64.b64decode(VERIFIER_SOURCE)
        )

        verifier.chmod(0o600)

        check_directory = job / "checks"
        check_directory.mkdir(mode=0o700)

        write_json(
            check_directory / "expected.json",
            {"modules": manifest.get("modules"), "restoreMode": mode}
        )

        execute(
            job,
            [
                "docker",
                "run",
                "--rm",
                "--name",
                prefix + "-restore-verify",
                "--user",
                "0",
                "--network",
                prefix + "-network",
                "--volume",
                str(base / "odoo.conf")
                + ":/etc/odoo/odoo.conf:ro",
                "--volume",
                prefix + "-data:/var/lib/odoo:ro",
                "--volume",
                str(verifier) + ":/verify.py:ro",
                "--volume",
                str(check_directory)
                + ":/restore-check",
                "--entrypoint",
                "python3",
                image,
                "/verify.py"
            ],
            "Verify restored attachments",
            1800
        )

        checks = json.loads(
            (
                check_directory / "result.json"
            ).read_text()
        )

        if not checks.get("success"):
            raise RuntimeError(
                checks.get(
                    "error",
                    "Attachment verification failed."
                )
            )

        if neutralized:
            execute(
                job,
                [
                    "docker",
                    "create",
                    "--name",
                    application,
                    "--network",
                    prefix + "-network",
                    "--ip",
                    address,
                    "--restart",
                    "unless-stopped",
                    "--volume",
                    str(base / "odoo.conf")
                    + ":/etc/odoo/odoo.conf:ro",
                    "--volume",
                    prefix + "-data:/var/lib/odoo",
                    "--volume",
                    str(base / "extra-addons")
                    + ":/mnt/extra-addons:ro",
                    "--log-opt",
                    "max-size=10m",
                    "--log-opt",
                    "max-file=3",
                    "--entrypoint",
                    "odoo",
                    image,
                    "-c",
                    "/etc/odoo/odoo.conf"
                ],
                "Create isolated restored application"
            )

            update(
                job,
                phase="Starting isolated browser access"
            )

            reserved = []

            try:
                for key in (
                    "httpPort",
                    "websocketPort"
                ):
                    preferred = metadata[key]

                    for port in (
                        [preferred]
                        + list(range(8069, 10000))
                    ):
                        listener = socket.socket()

                        try:
                            listener.bind(
                                ("127.0.0.1", port)
                            )

                            reserved.append(listener)
                            metadata[key] = port
                            break

                        except OSError:
                            listener.close()

                    else:
                        raise RuntimeError(
                            "No free private "
                            "browser-access port."
                        )

            finally:
                for listener in reserved:
                    listener.close()

            access = [
                (
                    prefix + "-http",
                    metadata["httpPort"],
                    8069
                ),
                (
                    prefix + "-ws",
                    metadata["websocketPort"],
                    8072
                )
            ]

            for unit, port, remote_port in access:
                service = (
                    "[Unit]\n"
                    "Requires=docker.service\n"
                    "After=docker.service\n"
                    "[Service]\n"
                    "ExecStart="
                    + proxy_binary
                    + " "
                    + address
                    + ":"
                    + str(remote_port)
                    + "\n"
                )

                listener = (
                    "[Unit]\n"
                    "Requires=docker.service\n"
                    "After=docker.service\n"
                    "[Socket]\n"
                    "ListenStream=127.0.0.1:"
                    + str(port)
                    + "\n"
                    "NoDelay=true\n"
                    "[Install]\n"
                    "WantedBy=sockets.target\n"
                )

                Path(
                    "/etc/systemd/system/"
                    + unit
                    + ".service"
                ).write_text(service)

                Path(
                    "/etc/systemd/system/"
                    + unit
                    + ".socket"
                ).write_text(listener)

            execute(
                job,
                ["systemctl", "daemon-reload"],
                "Load private access sockets"
            )

            for unit in proxy_units(prefix):
                execute(
                    job,
                    [
                        "systemctl",
                        "enable",
                        "--now",
                        unit + ".socket"
                    ],
                    "Start private access socket"
                )

        execute(
            job,
            ["docker", "start", application],
            "Start restored application"
        )

        healthy = False

        opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({})
        )

        for attempt in range(30):
            try:
                url = (
                    "http://127.0.0.1:"
                    + str(metadata["httpPort"])
                    + "/web/login?db=odoo"
                )

                with opener.open(
                    url,
                    timeout=5
                ) as response:
                    if response.status == 200:
                        healthy = True
                        break

            except Exception:
                pass

            time.sleep(2)

        if not healthy:
            raise RuntimeError(
                "Restored Odoo login "
                "health check failed."
            )

        login_url = (
            "http://127.0.0.1:"
            + str(metadata["httpPort"])
            + "/web/session/authenticate"
        )

        login_request = urllib.request.Request(
            login_url,
            data=json.dumps({
                "jsonrpc": "2.0",
                "method": "call",
                "id": 1,
                "params": {
                    "db": "odoo",
                    "login": spec["adminLogin"],
                    "password": spec["adminPassword"]
                }
            }).encode(),
            headers={
                "Content-Type": "application/json"
            },
            method="POST"
        )

        try:
            with opener.open(
                login_request,
                timeout=30
            ) as response:
                login_result = json.load(response)

            if (
                not isinstance(
                    login_result.get("result"),
                    dict
                )
                or not login_result["result"].get("uid")
            ):
                raise RuntimeError(
                    "Restored administrator "
                    "login was rejected."
                )

        except Exception:
            raise RuntimeError(
                "Restored administrator "
                "authentication check failed. "
                "Inspect target Odoo logs."
            )

        checks["administratorLoginVerified"] = True

        checks["archiveSource"] = spec.get(
            "archiveSource",
            "local"
        )

        checks["r2Snapshot"] = (
            record.get("r2RecoveredSnapshot")
            if checks["archiveSource"] == "r2"
            else None
        )

        metadata.update({
            "restoreMode": mode,
            "isolatedRestore": neutralized,
            "neutralized": checks["neutralized"],
            "adminLogin": spec["adminLogin"],
            "restoreOf": {
                "instanceId": source_id,
                "backupId": spec["backupId"],
                "sha256": spec["sha256"]
            },
            "status": "ready"
        })

        if neutralized:
            metadata.update({
                "staticIP": address,
                "proxySockets": proxy_units(prefix)
            })
            metadata.pop("accessNetwork", None)

        write_json(
            base / "manifest.json",
            metadata
        )

        update(
            job,
            state="completed",
            phase="Restore checks passed",
            metadata=metadata,
            verifiedFiles=checks["verifiedFiles"],
            checks=checks,
            completedAt=time.time()
        )

        try:
            source_status = (
                Path("/opt/orbit/instances")
                / source_id
                / "backup-jobs"
                / spec["backupId"]
                / "status.json"
            )

            evidence = json.loads(
                source_status.read_text()
            )

            if (
                evidence.get("sha256")
                == spec["sha256"]
            ):
                evidence.update({
                    "verification":
                        "restored_on_test_instance",
                    "restoreTargetName":
                        spec["name"],
                    "restoreTargetId":
                        target_id,
                    "restoreVerifiedFiles":
                        checks["verifiedFiles"],
                    "restoreVerifiedAt":
                        time.time()
                })

                write_json(
                    source_status,
                    evidence
                )

        except Exception:
            update(
                job,
                verificationNote=(
                    "Restore passed; source backup "
                    "evidence could not be updated."
                )
            )

    except Exception as error:
        update(
            job,
            state="failed",
            phase="Restore failed",
            error=str(error)
        )

    finally:
        if stage.exists():
            shutil.rmtree(stage)

        stop_failed_target(job)

        for lock in locks:
            lock.close()


def api(payload):
    action = payload["action"]

    if action == "info":
        archive, record, manifest = backup_info(
            payload["sourceId"],
            payload["backupId"],
            payload.get("archiveSource", "local")
        )

        return {
            "sha256": record["sha256"],
            "version": manifest["version"],
            "digest": manifest["odooDigest"],
            "postgresDigest": manifest.get("postgresDigest")
        }

    if action == "list":
        result = []

        for target_id in payload["targets"]:
            status = (
                Path("/opt/orbit/restore-jobs")
                / uid(target_id)
                / "status.json"
            )

            if status.is_file():
                row = json.loads(
                    status.read_text()
                )

                if (
                    row["sourceId"]
                    == payload["sourceId"]
                ):
                    result.append(row)

        return result

    if (
        action != "start"
        or os.geteuid() != 0
    ):
        raise RuntimeError(
            "Root access and a supported "
            "restore action are required."
        )

    mode = restore_mode(payload)
    target_id = uid(payload["targetId"])
    source_id = uid(payload["sourceId"])

    if (
        target_id.replace("-", "")[:16]
        == source_id.replace("-", "")[:16]
    ):
        raise RuntimeError(
            "Source and target identities "
            "must differ."
        )

    job = (
        Path("/opt/orbit/restore-jobs")
        / target_id
    )

    job.mkdir(
        parents=True,
        mode=0o700
    )

    (job / "restore.py").write_bytes(
        base64.b64decode(WORKER_SOURCE)
    )

    (job / "provision.py").write_bytes(
        base64.b64decode(
            payload["provisionScript"]
        )
    )

    os.chmod(
        job / "restore.py",
        0o600
    )

    os.chmod(
        job / "provision.py",
        0o600
    )

    spec = {
        key: payload[key]
        for key in (
            "sourceId",
            "targetId",
            "backupId",
            "sha256",
            "name",
            "adminLogin",
            "adminPassword"
        )
    }

    spec["archiveSource"] = payload.get(
        "archiveSource",
        "local"
    )

    spec["restoreMode"] = mode
    write_json(
        job / "spec.json",
        spec
    )

    write_json(
        job / "status.json",
        {
            "targetId": target_id,
            "sourceId": source_id,
            "backupId": spec["backupId"],
            "name": spec["name"],
            "state": "queued",
            "restoreMode": mode,
            "phase": "Queued",
            "createdAt": time.time(),
            "error": "",
            "ownsTarget": False
        }
    )

    try:
        execute(
            job,
            [
                "systemd-run",
                "--unit=orbit-restore-"
                + target_id.replace("-", ""),
                "--collect",
                "--property=Type=exec",
                "--property=RuntimeMaxSec=7200",
                (
                    "--property=ExecStopPost="
                    "/usr/bin/python3 "
                    + str(job / "restore.py")
                    + " --finalize "
                    + str(job)
                ),
                "/usr/bin/python3",
                str(job / "restore.py"),
                "--worker",
                str(job)
            ],
            "Launch restore service",
            20
        )

    except Exception as error:
        update(
            job,
            state="failed",
            phase="Could not launch restore",
            error=str(error)
        )

        scrub(job)
        raise

    return {"targetId": target_id}


if __name__ == "__main__":
    if (
        len(sys.argv) == 3
        and sys.argv[1] in (
            "--worker",
            "--finalize"
        )
    ):
        if sys.argv[1] == "--worker":
            worker(Path(sys.argv[2]))

        else:
            stop_failed_target(
                Path(sys.argv[2])
            )

    else:
        try:
            print(json.dumps({
                "success": True,
                "data": api(PAYLOAD)
            }))

        except Exception as error:
            print(json.dumps({
                "success": False,
                "error": str(error)
            }))
