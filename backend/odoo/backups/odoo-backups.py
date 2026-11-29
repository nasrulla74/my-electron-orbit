import base64
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid


def valid_id(value):
    result = str(uuid.UUID(value))

    if result != value:
        raise RuntimeError("Invalid identifier.")

    return result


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
    filename = job / "status.json"
    data = json.loads(filename.read_text())
    data.update(values)
    write_json(filename, data)
    return data


def run(
    arguments,
    label,
    timeout=60,
    stdin=None,
    stdout=None
):
    result = subprocess.run(
        arguments,
        stdin=stdin,
        stdout=(
            stdout
            if stdout is not None
            else subprocess.PIPE
        ),
        stderr=subprocess.PIPE,
        timeout=timeout
    )

    if result.returncode != 0:
        raise RuntimeError(
            label + " failed. Check the container logs."
        )

    if stdout is None:
        return result.stdout.decode(
            "utf-8", errors="replace"
        ).strip()

    return ""


def running(container):
    return run([
        "docker", "inspect",
        "--format", "{{.State.Running}}",
        container
    ], "Container inspection") == "true"


def digest(filename):
    checksum = hashlib.sha256()

    with filename.open("rb") as file:
        for chunk in iter(
            lambda: file.read(1024 * 1024),
            b""
        ):
            checksum.update(chunk)

    return checksum.hexdigest()


def tree_size(root):
    if root.is_symlink():
        raise RuntimeError(
            "Backup source is a symbolic link; "
            "review before backing up."
        )

    if not root.exists():
        return 0

    total = 0

    for directory, folders, files in os.walk(
        root,
        followlinks=False
    ):
        for name in folders + files:
            item = Path(directory) / name

            if item.is_symlink():
                raise RuntimeError(
                    "Backup sources contain a symbolic link; "
                    "review before backing up."
                )

        for name in files:
            item = Path(directory) / name

            if not stat.S_ISREG(item.stat().st_mode):
                raise RuntimeError(
                    "Backup source contains a non-regular file."
                )

            total += item.stat().st_size

    return total


def copy_tree(source, destination):
    if not source.exists():
        destination.mkdir()
        return

    tree_size(source)

    shutil.copytree(
        source,
        destination,
        symlinks=False
    )


def resume_application(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    if not data.get("restoreNeeded"):
        return

    try:
        run([
            "docker", "start",
            data["application"]
        ], "Restart Odoo", 60)

        if not running(data["application"]):
            raise RuntimeError(
                "Odoo did not return to running state."
            )

        update(
            job,
            restoreNeeded=False,
            restartError=""
        )

    except Exception:
        update(
            job,
            restartError=(
                "Odoo could not be restarted. "
                "Check the instance dashboard."
            )
        )


def maintenance_snapshot(database, version, root):
    query = """SELECT json_build_object(
      'modules', (SELECT COALESCE(json_object_agg(name, latest_version), '{}'::json)
                  FROM ir_module_module WHERE state = 'installed'),
      'storage', (SELECT value FROM ir_config_parameter WHERE key = 'ir_attachment.location'),
      'files', (SELECT COALESCE(json_agg(row_to_json(f)), '[]'::json) FROM (
          SELECT store_fname AS name, MIN(checksum) AS checksum,
                 MAX(checksum) AS max_checksum, MIN(file_size) AS size,
                 MAX(file_size) AS max_size
          FROM ir_attachment WHERE type = 'binary'
            AND store_fname IS NOT NULL AND store_fname != ''
          GROUP BY store_fname) f)
    );"""
    snapshot = json.loads(run([
        "docker", "exec", database, "psql", "-U", "postgres", "-d", "odoo",
        "-At", "-v", "ON_ERROR_STOP=1", "-c", query
    ], "Read stopped database snapshot", 120))
    modules = snapshot["modules"]
    if not isinstance(modules, dict) or not modules.get("base", "").startswith(version + "."):
        raise RuntimeError("Database version does not match the instance version.")
    if snapshot.get("storage") not in (None, "file"):
        raise RuntimeError("External attachment storage is not supported by this backup.")
    for item in snapshot["files"]:
        name = item["name"]
        if not isinstance(name, str) or not re.fullmatch(r"[a-f0-9]{2,3}/[a-f0-9]{40}", name):
            raise RuntimeError("Unsupported attachment path in backup.")
        if (not item["checksum"] or item["checksum"] != item["max_checksum"]
                or item["size"] is None or item["size"] != item["max_size"]):
            raise RuntimeError("Invalid attachment metadata in backup.")
        filename = root / name
        if any(p.is_symlink() for p in (root, filename.parent, filename)):
            raise RuntimeError("Attachment links are not supported.")
        checksum = hashlib.sha1()
        size = 0
        with filename.open("rb") as stream:
            if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                raise RuntimeError("Backup attachment is not a regular file.")
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(chunk)
                size += len(chunk)
        if checksum.hexdigest() != item["checksum"] or size != item["size"]:
            raise RuntimeError("Backup attachment checksum/size mismatch: " + name)
    return modules, len(snapshot["files"])


def worker(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    identifier = valid_id(data["instanceId"])
    backup_id = valid_id(data["id"])

    base = Path("/opt/orbit/instances") / identifier

    prefix = (
        "orbit-"
        + identifier.replace("-", "")[:16]
    )

    application = prefix + "-odoo"
    database = prefix + "-db"

    stage = job / "staging"

    target = (
        Path("/var/backups/orbit") / identifier
    )

    partial = target / (backup_id + ".partial")
    archive = target / (backup_id + ".tar.gz")

    lock_file = None

    try:
        lock_file = open(
            "/run/lock/" + prefix + "-control.lock",
            "w"
        )

        try:
            fcntl.flock(
                lock_file.fileno(),
                fcntl.LOCK_EX | fcntl.LOCK_NB
            )
        except BlockingIOError:
            raise RuntimeError(
                "Another instance operation is running."
            )

        update(
            job,
            state="running",
            phase="Checking prerequisites"
        )

        if not running(database):
            raise RuntimeError(
                "PostgreSQL must be running before backup."
            )

        metadata = json.loads(
            (base / "manifest.json").read_text()
        )

        volume = run([
            "docker", "volume", "inspect",
            "--format", "{{.Mountpoint}}",
            prefix + "-data"
        ], "Filestore lookup")

        filestore = (
            Path(volume) / "filestore" / "odoo"
        )

        if (Path(volume) / "filestore").is_symlink():
            raise RuntimeError(
                "Filestore parent is a symbolic link."
            )

        addons = base / "extra-addons"

        database_bytes = int(run([
            "docker", "exec", database,
            "psql",
            "-U", "postgres",
            "-d", "postgres",
            "-At",
            "-c", "SELECT pg_database_size('odoo');"
        ], "Database size check"))

        target.mkdir(
            parents=True,
            mode=0o700,
            exist_ok=True
        )

        estimated = (
            database_bytes
            + tree_size(filestore)
            + tree_size(addons)
        )

        if (
            shutil.disk_usage(target).free
            < estimated * 3 + 512 * 1024**2
        ):
            raise RuntimeError(
                "Not enough free space for staging "
                "and the backup archive."
            )

        stage.mkdir(mode=0o700)

        try:
            if running(application):
                update(
                    job,
                    phase="Stopping Odoo",
                    restoreNeeded=True
                )

                run([
                    "docker", "stop",
                    "--time", "60",
                    application
                ], "Stop Odoo", 90)

                if running(application):
                    raise RuntimeError(
                        "Odoo is still running; "
                        "snapshot canceled."
                    )

            update(
                job,
                phase="Backing up PostgreSQL"
            )

            dump = stage / "database.dump"

            with dump.open("wb") as output:
                run([
                    "docker", "exec", database,
                    "pg_dump",
                    "-U", "postgres",
                    "-d", "odoo",
                    "--format=custom",
                    "--no-owner",
                    "--no-acl"
                ], "Database dump", 3600, stdout=output)

            # Validate dump structure without restoring it.
            with (
                dump.open("rb") as source,
                tempfile.TemporaryFile() as output
            ):
                run([
                    "docker", "exec", "-i",
                    database,
                    "pg_restore", "--list"
                ],
                    "Dump validation",
                    120,
                    stdin=source,
                    stdout=output
                )

            update(
                job,
                phase="Copying filestore and addons"
            )

            copy_tree(
                filestore,
                stage / "filestore"
            )

            copy_tree(
                addons,
                stage / "addons"
            )

            shutil.copy2(
                base / "odoo.conf",
                stage / "odoo.conf"
            )

            repositories = base / "repositories.json"

            if repositories.exists():
                shutil.copy2(
                    repositories,
                    stage / "repositories.json"
                )

            modules, verified_files = maintenance_snapshot(
                database, metadata["version"], stage / "filestore"
            )
            update(job, snapshotVerified=True, verifiedFiles=verified_files)
            write_json(stage / "manifest.json", {
                "format": "orbit-odoo-backup-v1",
                "id": backup_id,
                "instanceId": identifier,
                "createdAt": data["createdAt"],
                "database": "odoo",
                "databaseFormat": "pg_dump-custom",
                "version": metadata["version"],
                "odooDigest": metadata["odooDigest"],
                "postgresDigest": metadata["postgresDigest"],
                "databaseSha256": digest(dump),
                "modules": modules,
                "verifiedFiles": verified_files,
                "contains": [
                    "database",
                    "filestore",
                    "addons",
                    "configuration"
                ]
            })

        finally:
            update(
                job,
                phase="Resuming Odoo"
            )

            resume_application(job)

        update(
            job,
            phase="Compressing archive"
        )

        with partial.open("xb") as output:
            os.chmod(partial, 0o600)

            with tarfile.open(
                fileobj=output,
                mode="w:gz"
            ) as bundle:
                for child in sorted(stage.iterdir()):
                    bundle.add(
                        child,
                        arcname=child.name
                    )

        update(
            job,
            phase="Calculating archive checksum"
        )

        checksum = digest(partial)

        os.replace(partial, archive)

        update(
            job,
            state="completed",
            phase="Backup complete",
            archivePath=str(archive),
            sizeBytes=archive.stat().st_size,
            sha256=checksum,
            completedAt=time.time()
        )

    except Exception as error:
        update(
            job,
            state="failed",
            phase="Backup failed",
            error=str(error),
            completedAt=time.time()
        )

    finally:
        resume_application(job)

        if stage.exists():
            shutil.rmtree(stage)

        if partial.exists():
            partial.unlink()

        if lock_file:
            lock_file.close()


def finalize(job):
    # systemd calls this if the worker exits or is terminated.
    resume_application(job)

    data = json.loads(
        (job / "status.json").read_text()
    )

    if data["state"] not in ("completed", "failed"):
        update(
            job,
            state="failed",
            phase="Backup interrupted",
            error=(
                "Background service ended "
                "before completion."
            ),
            completedAt=time.time()
        )

    if data["state"] != "completed":
        shutil.rmtree(
            job / "staging",
            ignore_errors=True
        )

        partial = (
            Path("/var/backups/orbit")
            / valid_id(data["instanceId"])
            / (valid_id(data["id"]) + ".partial")
        )

        partial.unlink(missing_ok=True)


def api(payload, worker_source):
    identifier = valid_id(payload["id"])

    base = Path("/opt/orbit/instances") / identifier
    jobs = base / "backup-jobs"

    if (
        payload["action"] == "start"
        and (base / "module-upgrade-block.json").exists()
    ):
        raise RuntimeError(
            "Module-upgrade maintenance is active. Use the "
            "pre-upgrade backup until recovery is complete."
        )

    if not (base / "manifest.json").is_file():
        raise RuntimeError(
            "Instance manifest not found."
        )

    if payload["action"] == "list":
        if not jobs.exists():
            return []

        result = []

        for item in jobs.iterdir():
            status_file = item / "status.json"

            if status_file.is_file():
                result.append(
                    json.loads(status_file.read_text())
                )

        return sorted(
            result,
            key=lambda row: row["createdAt"],
            reverse=True
        )[:20]

    if payload["action"] != "start":
        raise RuntimeError(
            "Unsupported backup action."
        )

    if os.geteuid() != 0:
        raise RuntimeError(
            "Backups currently require root SSH access."
        )

    backup_id = valid_id(payload["backupId"])

    job = jobs / backup_id
    job.mkdir(parents=True, mode=0o700)

    script = job / "worker.py"

    script.write_bytes(
        base64.b64decode(worker_source)
    )

    script.chmod(0o600)

    prefix = (
        "orbit-"
        + identifier.replace("-", "")[:16]
    )

    write_json(job / "status.json", {
        "id": backup_id,
        "instanceId": identifier,
        "createdAt": time.time(),
        "state": "queued",
        "phase": "Queued",
        "application": prefix + "-odoo",
        "restoreNeeded": False,
        "error": "",
        "restartError": ""
    })

    try:
        run([
            "systemd-run",
            "--unit=orbit-backup-"
            + backup_id.replace("-", ""),
            "--collect",
            "--property=Type=exec",
            "--property=RuntimeMaxSec=7200",
            "--property=ExecStopPost=/usr/bin/python3 "
            + str(script)
            + " --finalize "
            + str(job),
            "/usr/bin/python3",
            str(script),
            "--worker",
            str(job)
        ], "Launch backup service", 20)

    except Exception as error:
        update(
            job,
            state="failed",
            phase="Could not launch backup",
            error=str(error),
            completedAt=time.time()
        )
        raise

    return {"id": backup_id}


if __name__ == "__main__":
    if (
        len(sys.argv) == 3
        and sys.argv[1] in ("--worker", "--finalize")
    ):
        if sys.argv[1] == "--worker":
            worker(Path(sys.argv[2]))
        else:
            finalize(Path(sys.argv[2]))

    else:
        try:
            print(json.dumps({
                "success": True,
                "data": api(PAYLOAD, WORKER_SOURCE)
            }))

        except Exception as error:
            print(json.dumps({
                "success": False,
                "error": str(error)
            }))
