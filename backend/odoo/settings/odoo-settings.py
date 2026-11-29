import base64
import configparser
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import tempfile
import time
from urllib.parse import urlsplit
import uuid

KEEP = "__ORBIT_KEEP_EXISTING_SECRET__"

SECRET_KEY = re.compile(
    r"password|passwd|secret|token|api_key|private_key",
    re.I
)

MANAGED = [
    "db_host", "db_port", "db_user", "db_password",
    "db_name", "dbfilter", "data_dir", "http_port"
]


def parse_config(text):
    parser = configparser.ConfigParser(
        interpolation=None,
        strict=True
    )

    try:
        parser.read_string(text)
    except configparser.Error:
        raise RuntimeError(
            "Invalid INI configuration. Check sections, "
            "duplicate keys, and syntax."
        )

    if not parser.has_section("options"):
        raise RuntimeError(
            "Configuration must contain [options]."
        )

    return parser


def serialize(parser):
    output = io.StringIO()
    parser.write(output)
    return output.getvalue()


def sections(parser):
    # Direct sections avoid duplicating inherited defaults.
    return (
        [("DEFAULT", parser.defaults())]
        + list(parser._sections.items())
    )


def masked(parser):
    copy = parse_config(serialize(parser))

    for section, values in sections(copy):
        for key in list(values):
            if SECRET_KEY.search(key):
                values[key] = KEEP

    return serialize(copy)


def atomic_write(
    filename,
    text,
    uid=0,
    gid=0,
    mode=0o600
):
    fd, temporary = tempfile.mkstemp(
        dir=str(filename.parent)
    )

    try:
        with os.fdopen(
            fd, "w", encoding="utf-8"
        ) as file:
            file.write(text)
            file.flush()
            os.fsync(file.fileno())

        os.chown(temporary, uid, gid)
        os.chmod(temporary, mode)
        os.replace(temporary, filename)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def save_config(filename, parser):
    previous = filename.read_text(encoding="utf-8")
    information = filename.stat()

    backups = filename.parent / "config-backups"
    backups.mkdir(mode=0o700, exist_ok=True)

    backup = backups / (
        str(time.time_ns()) + ".conf"
    )

    atomic_write(backup, previous)

    atomic_write(
        filename,
        serialize(parser),
        information.st_uid,
        information.st_gid,
        stat.S_IMODE(information.st_mode)
    )


def git_command(arguments, environment=None):
    result = subprocess.run(
        [
            "git",
            "-c", "credential.helper=",
            "-c", "core.hooksPath=/dev/null",
            "-c", "protocol.file.allow=never",
            "-c", "protocol.ext.allow=never"
        ] + arguments,
        env=environment,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=300
    )

    if result.returncode != 0:
        raise RuntimeError(
            (
                result.stderr.strip()
                or "Git operation failed."
            )[-2000:]
        )

    return result.stdout.strip()


def discover_modules(checkout, name):
    paths = set()
    modules = []

    for directory, folders, files in os.walk(
        checkout,
        followlinks=False
    ):
        location = Path(directory)
        relative = location.relative_to(checkout)

        folders[:] = [
            folder
            for folder in folders
            if folder != ".git"
            and not (location / folder).is_symlink()
        ]

        if len(relative.parts) >= 3:
            folders.clear()

        if "__manifest__.py" not in files:
            continue

        manifest = location / "__manifest__.py"

        if manifest.is_symlink():
            continue

        technical_name = (
            name if location == checkout else location.name
        )

        if not re.fullmatch(
            r"[A-Za-z_][A-Za-z0-9_]*",
            technical_name
        ):
            continue

        modules.append(technical_name)

        if location == checkout:
            paths.add("/mnt/extra-addons")
        else:
            parent = location.parent.relative_to(
                checkout
            ).as_posix()

            suffix = (
                "" if parent == "." else "/" + parent
            )

            paths.add(
                "/mnt/extra-addons/" + name + suffix
            )

        if len(modules) >= 500:
            break

    return sorted(paths), sorted(modules)


def master_hash(password):
    salt = secrets.token_bytes(16)
    rounds = 200000

    digest = hashlib.pbkdf2_hmac(
        "sha512",
        password.encode("utf-8"),
        salt,
        rounds
    )

    def ab64(value):
        return (
            base64.b64encode(value)
            .decode("ascii")
            .rstrip("=")
            .replace("+", ".")
        )

    return (
        "$pbkdf2-sha512$"
        + str(rounds)
        + "$"
        + ab64(salt)
        + "$"
        + ab64(digest)
    )


def main(payload):
    identifier = str(uuid.UUID(payload["id"]))

    if identifier != payload["id"]:
        raise RuntimeError("Invalid instance ID.")

    action = payload.get("action", "get")

    if action not in (
        "get", "clone", "save", "master", "performance",
        "performanceApply", "performanceStatus", "performanceRecover"
    ):
        raise RuntimeError("Unsupported action.")

    base = Path("/opt/orbit/instances") / identifier
    if action in (
        "performanceApply",
        "performanceStatus",
        "performanceRecover"
    ):
        return performance_jobs_api(payload, base)
    config_file = base / "odoo.conf"
    repository_file = base / "repositories.json"

    prefix = (
        "orbit-"
        + identifier.replace("-", "")[:16]
    )

    lock_file = None
    message = ""

    try:
        if action != "get":
            if os.geteuid() != 0:
                raise RuntimeError(
                    "Settings changes currently require root SSH access."
                )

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

        if (
            action != "get"
            and (base / "delete-state.json").exists()
        ):
            raise RuntimeError(
                "Instance deletion has started. "
                "Settings cannot be changed."
            )
        if (
            action != "get"
            and (base / "module-upgrade-block.json").exists()
        ):
            raise RuntimeError(
                "Finish module maintenance or database recovery first."
            )
        if action != "get":
            if (base / "performance-recovery.json").exists():
                raise RuntimeError(
                    "Recover the previous performance operation first."
                )

            if any(
                row.get("state") in ("queued", "running")
                for row in pa_rows(base)
            ):
                raise RuntimeError(
                    "Wait for the performance apply operation to finish."
                )
        original = config_file.read_text(
            encoding="utf-8"
        )

        parser = parse_config(original)

        revision = hashlib.sha256(
            original.encode("utf-8")
        ).hexdigest()

        repositories = (
            json.loads(repository_file.read_text())
            if repository_file.exists()
            else []
        )

        if action in ("save", "master", "performance"):
            if payload.get("revision") != revision:
                raise RuntimeError(
                    "Configuration changed. Reload it before saving."
                )

        if action == "performance":
            apply_performance(base, parser, payload)
            save_config(config_file, parser)
            message = (
                "Performance settings saved. "
                "Restart Odoo to apply them."
            )

        if action == "save":
            content = payload.get("content", "")

            if (
                not isinstance(content, str)
                or len(content) > 131072
            ):
                raise RuntimeError(
                    "Configuration must be under 128 KB."
                )

            edited = parse_config(content)

            for section, values in sections(edited):
                for key, value in list(values.items()):
                    if value == KEEP:
                        if (
                            not SECRET_KEY.search(key)
                            or not parser.has_option(section, key)
                        ):
                            raise RuntimeError(
                                "A secret placeholder has no existing value."
                            )

                        values[key] = parser.get(
                            section, key, raw=True
                        )

                    elif SECRET_KEY.search(key):
                        raise RuntimeError(
                            "Keep secret placeholders unchanged. "
                            "Use the master-password form for admin_passwd."
                        )

            for key in MANAGED:
                if (
                    edited.get(
                        "options", key, fallback=None
                    )
                    != parser.get(
                        "options", key, fallback=None
                    )
                ):
                    raise RuntimeError(
                        key + " is managed by the deployment "
                        "and cannot be changed here."
                    )

            if (
                edited.get(
                    "options", "admin_passwd", fallback=None
                )
                != parser.get(
                    "options", "admin_passwd", fallback=None
                )
            ):
                raise RuntimeError(
                    "Use the master-password form."
                )

            for key in ("gevent_port", "longpolling_port"):
                if (
                    edited.has_option("options", key)
                    and edited.get("options", key).strip() != "8072"
                ):
                    raise RuntimeError(
                        key + " must match container port 8072."
                    )

            for key in ("workers", "max_cron_threads"):
                if edited.has_option("options", key):
                    value = edited.get(
                        "options", key
                    ).strip()

                    if (
                        not value.isdigit()
                        or not 0 <= int(value) <= 128
                    ):
                        raise RuntimeError(
                            key + " must be an integer from 0 to 128."
                        )

            for section, values in sections(parser):
                for key in values:
                    if SECRET_KEY.search(key):
                        if (
                            not edited.has_option(section, key)
                            or edited.get(section, key, raw=True)
                            != parser.get(section, key, raw=True)
                        ):
                            raise RuntimeError(
                                "Credential fields must be preserved."
                            )

            save_config(config_file, edited)

            message = (
                "Configuration saved. Restart Odoo to apply it."
            )

        if action == "master":
            password = payload.get("password", "")

            if (
                not isinstance(password, str)
                or not 12 <= len(password) <= 200
            ):
                raise RuntimeError(
                    "Use a master password of 12–200 characters."
                )

            parser.set(
                "options",
                "admin_passwd",
                master_hash(password)
            )

            save_config(config_file, parser)

            message = (
                "Master-password hash saved. "
                "Restart Odoo to apply it."
            )

        if action == "clone":
            name = payload.get("name", "")
            branch = payload.get("branch", "")
            url = payload.get("url", "")

            parsed = urlsplit(url)

            if not re.fullmatch(
                r"[a-z][a-z0-9_-]{2,39}",
                name
            ):
                raise RuntimeError(
                    "Repository name: use 3–40 lowercase letters, "
                    "numbers, underscores, or hyphens."
                )

            if not re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9._/-]{0,99}",
                branch
            ):
                raise RuntimeError(
                    "Enter a valid branch name."
                )

            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.query
                or parsed.fragment
            ):
                raise RuntimeError(
                    "Use an HTTPS Git URL without embedded "
                    "credentials, query, or fragment."
                )

            if len(url) > 1000:
                raise RuntimeError(
                    "Repository URL is too long."
                )

            requested_commit = payload.get("commit", "")

            if requested_commit and not re.fullmatch(
                r"[a-fA-F0-9]{40}",
                requested_commit
            ):
                raise RuntimeError(
                    "Use a full 40-character Git commit, "
                    "or leave it empty."
                )

            destination = base / "extra-addons" / name

            if (
                destination.exists()
                or destination.is_symlink()
            ):
                raise RuntimeError(
                    "This repository directory already exists."
                )

            token = payload.get("token", "")
            username = payload.get(
                "username", "x-access-token"
            )

            if any(
                "\n" in value or "\r" in value
                for value in (token, username)
            ):
                raise RuntimeError(
                    "Invalid Git credentials."
                )

            with tempfile.TemporaryDirectory(
                prefix="orbit-git-"
            ) as temporary:
                helper = Path(temporary) / "askpass.py"

                helper.write_text(
                    '#!/usr/bin/python3\n'
                    'import os, sys\n'
                    'key = "ORBIT_GIT_USERNAME" '
                    'if "username" in sys.argv[1].lower() '
                    'else "ORBIT_GIT_TOKEN"\n'
                    'print(os.environ.get(key, ""))\n'
                )

                helper.chmod(0o700)

                environment = os.environ.copy()

                environment.update({
                    "GIT_TERMINAL_PROMPT": "0",
                    "GIT_CONFIG_NOSYSTEM": "1",
                    "GIT_CONFIG_GLOBAL": "/dev/null",
                    "GIT_ASKPASS": str(helper),
                    "ORBIT_GIT_USERNAME": username,
                    "ORBIT_GIT_TOKEN": token
                })

                if not shutil.which("git"):
                    package_environment = os.environ.copy()
                    package_environment[
                        "DEBIAN_FRONTEND"
                    ] = "noninteractive"

                    for arguments in (
                        ["apt-get", "update"],
                        [
                            "apt-get",
                            "-o", "DPkg::Lock::Timeout=60",
                            "install", "-y",
                            "git", "ca-certificates"
                        ]
                    ):
                        installed = subprocess.run(
                            arguments,
                            env=package_environment,
                            capture_output=True,
                            text=True,
                            timeout=300
                        )

                        if installed.returncode != 0:
                            raise RuntimeError(
                                "Installing Git failed. "
                                "Check package manager access on the VPS."
                            )

                git_command(
                    ["check-ref-format", "--branch", branch],
                    environment
                )

                checkout = (
                    base
                    / "extra-addons"
                    / (".clone-" + uuid.uuid4().hex)
                )

                try:
                    git_command([
                        "clone",
                        "--depth", "1",
                        "--single-branch",
                        "--branch", branch,
                        "--",
                        url,
                        str(checkout)
                    ], environment)

                    if requested_commit:
                        git_command([
                            "-C", str(checkout),
                            "fetch", "--depth", "1",
                            "origin", requested_commit
                        ], environment)

                        git_command([
                            "-C", str(checkout),
                            "checkout", "--detach",
                            "FETCH_HEAD"
                        ], environment)

                    commit = git_command([
                        "-C", str(checkout),
                        "rev-parse", "HEAD"
                    ], environment)

                    addon_paths, modules = discover_modules(
                        checkout, name
                    )

                    checkout.chmod(0o755)
                    checkout.rename(destination)

                finally:
                    if checkout.exists():
                        shutil.rmtree(checkout)

            repositories.append({
                "name": name,
                "url": url,
                "branch": branch,
                "commit": commit,
                "paths": addon_paths,
                "modules": modules
            })

            atomic_write(
                repository_file,
                json.dumps(repositories, indent=2)
            )

            current_paths = [
                part.strip()
                for part in parser.get(
                    "options",
                    "addons_path",
                    fallback="/mnt/extra-addons"
                ).split(",")
                if part.strip()
            ]

            for item in addon_paths:
                if item not in current_paths:
                    current_paths.append(item)

            parser.set(
                "options",
                "addons_path",
                ",".join(current_paths)
            )

            save_config(config_file, parser)

            message = (
                "Repository cloned and addon paths saved. "
                "Restart Odoo, then update its Apps list. "
                "No database modules were installed or upgraded."
            )

            if not modules:
                message += (
                    " No addon manifests were detected within "
                    "the scan depth. Check the repository layout."
                )

        updated = config_file.read_text(
            encoding="utf-8"
        )

        return {
            "config": masked(parse_config(updated)),
            "revision": hashlib.sha256(
                updated.encode("utf-8")
            ).hexdigest(),
            "repositories": repositories,
            "message": message,
            "performance": performance_snapshot(
                base, parse_config(updated)
            )
        }

    finally:
        if lock_file:
            lock_file.close()


try:
    print(json.dumps({
        "success": True,
        "settings": main(PAYLOAD)
    }))

except Exception as error:
    message = str(error)
    token = PAYLOAD.get("token", "")

    if token:
        message = message.replace(token, "[redacted]")

    print(json.dumps({
        "success": False,
        "error": message
    }))
