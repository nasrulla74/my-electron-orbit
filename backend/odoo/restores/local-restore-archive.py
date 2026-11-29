import hashlib
import json
import os
from pathlib import Path
import shutil
import zipfile

_saved_backup_info = backup_info
_saved_extract_backup = extract_backup
LOCAL_IMPORT_ROOT = Path("/var/lib/orbit/backup-imports")


def local_import_name(name):
    while name.startswith("./"):
        name = name[2:]
    return name


def imported_backup_info(source_id, backup_id):
    if uid(source_id) != uid(backup_id):
        raise RuntimeError("Local import identities must match.")

    directory = LOCAL_IMPORT_ROOT / source_id
    status = directory / "status.json"
    archive = directory / "archive.part"

    if any(
        path.is_symlink()
        for path in (
            LOCAL_IMPORT_ROOT.parent,
            LOCAL_IMPORT_ROOT,
            directory,
            status,
            archive
        )
    ):
        raise RuntimeError("Unexpected local import link.")

    record = json.loads(status.read_text())

    if (
        record.get("id") != source_id
        or record.get("state") != "ready"
    ):
        raise RuntimeError("Select a verified local import.")

    if record.get("inspection", {}).get("format") != "orbit":
        raise RuntimeError(
            "Standard Odoo ZIP restoration needs the separate "
            "database and addon-source preparation step."
        )

    if (
        not archive.is_file()
        or archive.stat().st_size != record.get("sizeBytes")
    ):
        raise RuntimeError(
            "The uploaded archive is missing or has changed size."
        )

    with archive.open("rb") as stream:
        if checksum(stream) != record.get("sha256"):
            raise RuntimeError(
                "The uploaded archive checksum no longer matches."
            )

    information = inspect_local_backup(archive)

    if information["format"] != "orbit":
        raise RuntimeError("The uploaded backup format changed.")

    if zipfile.is_zipfile(archive):
        with zipfile.ZipFile(archive) as bundle:
            members = {
                local_import_name(item.filename): item
                for item in bundle.infolist()
            }
            manifest = json.loads(
                bundle.read(members["manifest.json"])
            )
    else:
        with tarfile.open(archive, "r:gz") as bundle:
            member = next(
                item for item in bundle
                if local_import_name(item.name) == "manifest.json"
            )
            manifest = json.load(bundle.extractfile(member))

    database_sha = manifest.get("databaseSha256", "")

    if (
        manifest.get("database") != "odoo"
        or not isinstance(database_sha, str)
        or not re.fullmatch(r"[a-f0-9]{64}", database_sha)
    ):
        raise RuntimeError(
            "The Orbit database metadata is incomplete."
        )

    return archive, record, manifest


def backup_info(source_id, backup_id, archive_source="local"):
    if archive_source == "upload":
        return imported_backup_info(source_id, backup_id)

    return _saved_backup_info(
        source_id, backup_id, archive_source
    )


def extract_uploaded_zip(archive, expected_sha, destination):
    with archive.open("rb") as stream:
        if checksum(stream) != expected_sha:
            raise RuntimeError(
                "Uploaded archive checksum changed before extraction."
            )

    information = inspect_local_backup(archive)

    if information["format"] != "orbit":
        raise RuntimeError(
            "Select an Orbit archive for this restore path."
        )

    if (
        shutil.disk_usage(destination.parent).free
        < information["expandedBytes"] + 1024 ** 3
    ):
        raise RuntimeError(
            "Insufficient VPS space for extraction "
            "and a 1 GiB reserve."
        )

    allowed = {
        "manifest.json",
        "database.dump",
        "odoo.conf",
        "repositories.json",
        "online-result.json",
        "filestore",
        "addons"
    }

    with zipfile.ZipFile(archive) as bundle:
        entries = []

        for item in bundle.infolist():
            name = local_import_name(item.filename)
            name = name.rstrip("/") if item.is_dir() else name

            if item.is_dir() and name in ("", "."):
                continue

            if name.casefold() == "orbit-download.json" and not item.is_dir():
                continue

            parts = name.split("/")

            if (
                parts[0] not in allowed
                or (
                    len(parts) > 1
                    and parts[0] not in ("filestore", "addons")
                )
            ):
                raise RuntimeError(
                    "Unsupported file in uploaded Orbit backup."
                )

            entries.append((name, item))

        files = {
            name for name, item in entries
            if not item.is_dir()
        }

        if not {
            "manifest.json", "database.dump", "odoo.conf"
        }.issubset(files):
            raise RuntimeError(
                "Uploaded Orbit backup is missing required components."
            )

        for root in ("filestore", "addons"):
            if not any(
                name == root or name.startswith(root + "/")
                for name, item in entries
            ):
                raise RuntimeError(
                    "Uploaded Orbit backup is missing " + root + "."
                )

        destination.mkdir(mode=0o700)

        for name, item in entries:
            target = destination.joinpath(*name.split("/"))

            if item.is_dir():
                target.mkdir(
                    parents=True, exist_ok=True, mode=0o700
                )
                continue

            target.parent.mkdir(
                parents=True, exist_ok=True, mode=0o700
            )

            descriptor = os.open(
                target,
                os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW,
                0o600
            )

            with (
                bundle.open(item) as source,
                os.fdopen(descriptor, "wb") as output
            ):
                shutil.copyfileobj(source, output, 1024 * 1024)

            if target.stat().st_size != item.file_size:
                raise RuntimeError(
                    "An extracted backup component has the wrong size."
                )

            target.chmod(
                0o700 if (item.external_attr >> 16) & 0o111
                else 0o600
            )

    manifest = json.loads(
        (destination / "manifest.json").read_text()
    )

    with (destination / "database.dump").open("rb") as dump:
        if checksum(dump) != manifest["databaseSha256"]:
            raise RuntimeError(
                "Uploaded database component checksum mismatch."
            )


def extract_backup(archive, expected_sha, destination):
    if (
        archive.parent.parent == LOCAL_IMPORT_ROOT
        and archive.name == "archive.part"
        and zipfile.is_zipfile(archive)
    ):
        return extract_uploaded_zip(
            archive, expected_sha, destination
        )

    return _saved_extract_backup(
        archive, expected_sha, destination
    )
