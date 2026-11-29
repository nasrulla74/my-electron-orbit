import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import uuid

IMPORT_ROOT = Path("/var/lib/orbit/backup-imports")
MAX_UPLOAD_BYTES = 20 * 1024 ** 3


def upload_write(path, value):
    if path.is_symlink():
        raise RuntimeError("Unexpected import file link.")

    fd, temporary = tempfile.mkstemp(dir=path.parent)

    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            os.fchmod(stream.fileno(), 0o600)
            json.dump(value, stream)
            stream.flush()
            os.fsync(stream.fileno())

        os.replace(temporary, path)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def upload_directory(value):
    identifier = str(uuid.UUID(value))

    if identifier != value:
        raise RuntimeError("Invalid import identity.")

    path = IMPORT_ROOT / identifier

    if (
        IMPORT_ROOT.is_symlink()
        or IMPORT_ROOT.parent.is_symlink()
        or path.is_symlink()
    ):
        raise RuntimeError("Unexpected import directory link.")

    return path


def upload_read(directory):
    path = directory / "status.json"

    if path.is_symlink():
        raise RuntimeError("Unexpected import status link.")

    value = json.loads(path.read_text())

    if value.get("id") != directory.name:
        raise RuntimeError("Import status identity mismatch.")

    return value


def upload_update(directory, **changes):
    value = upload_read(directory)
    value.update(changes)
    upload_write(directory / "status.json", value)
    return value


def upload_finish(directory):
    value = upload_read(directory)

    if value["state"] in ("queued", "inspecting"):
        upload_update(
            directory,
            state="failed",
            error=(
                "Import inspection was interrupted. "
                "No instance was created."
            )
        )


def upload_inspect(directory):
    with open(directory / "transfer.lock", "a") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        record = upload_read(directory)

        if record["state"] != "queued":
            return

        try:
            upload_update(
                directory,
                state="inspecting",
                phase="Verify upload checksum"
            )

            archive = directory / "archive.part"
            fd = os.open(archive, os.O_RDONLY | os.O_NOFOLLOW)

            with os.fdopen(fd, "rb") as stream:
                before = os.fstat(stream.fileno())

                if (
                    archive.is_symlink()
                    or not stat.S_ISREG(before.st_mode)
                    or before.st_size != record["sizeBytes"]
                ):
                    raise RuntimeError(
                        "The uploaded file size or type changed."
                    )

                digest = hashlib.sha256()

                for chunk in iter(
                    lambda: stream.read(1024 * 1024), b""
                ):
                    digest.update(chunk)

                after = os.fstat(stream.fileno())

            if (
                before.st_size,
                before.st_mtime_ns,
                before.st_ctime_ns
            ) != (
                after.st_size,
                after.st_mtime_ns,
                after.st_ctime_ns
            ):
                raise RuntimeError(
                    "The uploaded file changed during verification."
                )

            if digest.hexdigest() != record["sha256"]:
                raise RuntimeError(
                    "Upload checksum mismatch. No instance was created."
                )

            upload_update(
                directory,
                phase="Inspect archive format and metadata"
            )

            information = inspect_local_backup(archive)
            if information.get("format") == "odoo-candidate":
                try:
                    metadata = read_standard_sql_modules(archive)
                except MetadataInspectionRequired as error:
                    information["metadataInspectionNote"] = str(error)
                else:
                    information.update(
                        format="odoo",
                        version=metadata["version"],
                        modules=list(metadata["modules"]),
                        moduleVersions=metadata["modules"],
                        metadataSource=metadata["metadataSource"],
                        requiresDatabaseInspection=False,
                        requiresRestoreValidation=True
                    )
            current = archive.lstat()

            if (
                current.st_dev,
                current.st_ino,
                current.st_size,
                current.st_mtime_ns,
                current.st_ctime_ns
            ) != (
                after.st_dev,
                after.st_ino,
                after.st_size,
                after.st_mtime_ns,
                after.st_ctime_ns
            ):
                raise RuntimeError(
                    "The uploaded file changed during inspection."
                )

            upload_update(
                directory,
                state=(
                    "metadata-needed"
                    if information.get("requiresDatabaseInspection")
                    else "ready"
                ),
                phase=(
                    "Upload verified; database version and modules need inspection"
                    if information.get("requiresDatabaseInspection")
                    else "Upload verified; ready for restore review"
                ),
                inspection=information,
                completedAt=time.time(),
                error=""
            )
        except Exception as error:
            upload_update(
                directory,
                state="failed",
                error=str(error),
                phase="Import inspection failed; no instance created"
            )


def local_upload_api(payload):
    if os.geteuid() != 0:
        raise RuntimeError(
            "Local backup uploads currently require root SSH access."
        )

    directory = upload_directory(payload["id"])
    action = payload["action"]

    if action == "reserve":
        size = payload.get("sizeBytes")

        if type(size) is not int or not 0 < size <= MAX_UPLOAD_BYTES:
            raise RuntimeError(
                "Choose a backup between 1 byte and 20 GiB."
            )

        IMPORT_ROOT.mkdir(
            parents=True, exist_ok=True, mode=0o700
        )

        if shutil.disk_usage(IMPORT_ROOT).free < size + 1024 ** 3:
            raise RuntimeError(
                "Insufficient VPS space for this upload "
                "and a 1 GiB reserve."
            )

        directory.mkdir(mode=0o700)

        fd = os.open(
            directory / "archive.part",
            os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW,
            0o600
        )
        os.close(fd)

        upload_write(
            directory / "status.json",
            dict(
                id=directory.name,
                state="uploading",
                phase="Await upload",
                sizeBytes=size,
                createdAt=time.time(),
                error=""
            )
        )

        return dict(
            id=directory.name,
            remotePath=str(directory / "archive.part")
        )

    if action == "status":
        record = upload_read(directory)

        if (
            record["state"] in ("queued", "inspecting")
            and time.time() - record.get(
                "queuedAt", time.time()
            ) > 30
        ):
            result = subprocess.run(
                [
                    "systemctl", "is-active",
                    "orbit-import-"
                    + directory.name.replace("-", "")
                    + ".service"
                ],
                capture_output=True,
                text=True,
                timeout=10
            )

            if (
                result.returncode in (3, 4)
                and result.stdout.strip()
                in ("inactive", "failed", "unknown")
            ):
                upload_finish(directory)
                record = upload_read(directory)

        return record

    if action != "commit":
        raise RuntimeError("Unsupported local upload action.")

    with open(directory / "transfer.lock", "a") as lock:
        fcntl.flock(
            lock.fileno(),
            fcntl.LOCK_EX | fcntl.LOCK_NB
        )

        record = upload_read(directory)
        digest = payload.get("sha256", "")

        if (
            not isinstance(digest, str)
            or not re.fullmatch(r"[a-f0-9]{64}", digest)
        ):
            raise RuntimeError("Invalid upload checksum.")

        if record["state"] in ("queued", "inspecting", "ready"):
            if record.get("sha256") != digest:
                raise RuntimeError(
                    "This import already has a different checksum."
                )
            return record

        if (
            record["state"] in ("failed", "metadata-needed")
            and record.get("sha256") == digest
        ):
            record["state"] = "uploading"

        archive = directory / "archive.part"

        if (
            record["state"] != "uploading"
            or archive.is_symlink()
            or archive.stat().st_size != record["sizeBytes"]
        ):
            raise RuntimeError(
                "The upload is incomplete or unavailable."
            )

        (directory / "inspect.py").write_bytes(
            __import__("base64").b64decode(LOCAL_UPLOAD_SOURCE)
        )
        (directory / "inspect.py").chmod(0o600)

        upload_update(
            directory,
            state="queued",
            phase="Checksum verification queued",
            sha256=digest,
            queuedAt=time.time()
        )

        result = subprocess.run(
            [
                "systemd-run",
                "--unit=orbit-import-"
                + directory.name.replace("-", ""),
                "--collect",
                "--property=Type=exec",
                "--property=UMask=0077",
                "--property=MemoryMax=512M",
                "--property=CPUQuota=100%",
                "--property=RuntimeMaxSec=1800",
                "--property=ExecStopPost=/usr/bin/python3 "
                + str(directory / "inspect.py")
                + " --finalize " + directory.name,
                "/usr/bin/python3",
                str(directory / "inspect.py"),
                "--inspect",
                directory.name
            ],
            capture_output=True,
            timeout=20
        )

        if result.returncode:
            raise RuntimeError(
                "Inspection service launch was not confirmed. "
                "Check import status before retrying."
            )

        return upload_read(directory)


if (
    __name__ == "__main__"
    and len(sys.argv) == 3
    and sys.argv[1] in ("--inspect", "--finalize")
):
    if os.geteuid() != 0:
        raise RuntimeError("Import inspection requires root access.")

    directory = upload_directory(sys.argv[2])

    if sys.argv[1] == "--inspect":
        upload_inspect(directory)
    else:
        upload_finish(directory)

    raise SystemExit
