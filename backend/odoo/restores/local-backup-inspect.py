import json
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile
import zipfile

MAX_FILES = 100000
MAX_EXPANDED = 100 * 1024 ** 3
MAX_MANIFEST = 2 * 1024 ** 2


def inspect_local_backup(filename):
    filename = Path(filename)

    if filename.is_symlink() or not filename.is_file():
        raise RuntimeError("Choose a regular backup file.")

    entries = {}
    seen = set()
    expanded = 0

    def add(name, size, directory):
        nonlocal expanded

        while name.startswith("./"):
            name = name[2:]

        name = name.rstrip("/") if directory else name

        if directory and name in ("", "."):
            return

        if (
            not name
            or name.startswith("/")
            or any(
                character in name
                for character in ("\\", ":", "\x00")
            )
            or any(
                part in ("", ".", "..")
                for part in name.split("/")
            )
        ):
            raise RuntimeError("Unsafe path in backup archive.")

        key = name.casefold()

        if key in seen:
            raise RuntimeError(
                "Duplicate or case-conflicting archive path."
            )

        seen.add(key)

        if len(seen) > MAX_FILES:
            raise RuntimeError(
                "Backup exceeds the archive entry limit."
            )

        if size < 0:
            raise RuntimeError("Invalid archive entry size.")

        expanded += 0 if directory else size

        if expanded > MAX_EXPANDED:
            raise RuntimeError(
                "Backup exceeds the expanded-size limit."
            )

        entries[name] = dict(size=size, directory=directory)
        return name

    if zipfile.is_zipfile(filename):
        container = zipfile.ZipFile(filename)
        archive_type = "zip"

        try:
            originals = {}

            for item in container.infolist():
                kind = stat.S_IFMT(item.external_attr >> 16)

                if item.flag_bits & 1:
                    raise RuntimeError(
                        "Encrypted ZIP files are not supported."
                    )

                if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise RuntimeError(
                        "Archive links and special files "
                        "are not supported."
                    )

                if item.compress_type not in (
                    zipfile.ZIP_STORED,
                    zipfile.ZIP_DEFLATED
                ):
                    raise RuntimeError(
                        "Unsupported ZIP compression method."
                    )

                name = add(
                    item.filename,
                    item.file_size,
                    item.is_dir()
                )

                if name is not None:
                    originals[name] = item

            def read_entry(name, limit):
                with container.open(originals[name]) as stream:
                    return stream.read(limit)

            result = inspect_backup_contents(
                entries, read_entry, allow_manifestless=True
            )

        finally:
            container.close()

    else:
        archive_type = "tar.gz"

        try:
            with tarfile.open(filename, "r:gz") as container:
                originals = {}

                for item in container:
                    if not item.isdir() and not item.isfile():
                        raise RuntimeError(
                            "Archive links and special files "
                            "are not supported."
                        )

                    name = add(
                        item.name,
                        item.size,
                        item.isdir()
                    )

                    if name is not None:
                        originals[name] = item

                def read_entry(name, limit):
                    with container.extractfile(
                        originals[name]
                    ) as stream:
                        return stream.read(limit)

                result = inspect_backup_contents(
                    entries, read_entry
                )

        except tarfile.TarError:
            raise RuntimeError(
                "Choose an Orbit .tar.gz or supported ZIP backup."
            ) from None

    if archive_type != "zip" and result["format"] != "orbit":
        raise RuntimeError(
            "Standard Odoo backups must be ZIP files."
        )

    result.update(
        archiveType=archive_type,
        entries=len(entries),
        expandedBytes=expanded
    )

    return result


def inspect_backup_contents(
    entries, read_entry, allow_manifestless=False
):
    file_names = {
        name.casefold()
        for name, row in entries.items()
        if not row["directory"]
    }

    for name in entries:
        if any(
            str(parent).casefold() in file_names
            for parent in PurePosixPath(name).parents
            if str(parent) != "."
        ):
            raise RuntimeError(
                "An archive file conflicts with a directory path."
            )

    if "manifest.json" not in entries and allow_manifestless:
        dump = entries.get("dump.sql")

        if not dump or dump["directory"] or dump["size"] == 0:
            raise RuntimeError(
                "The ZIP has neither a manifest "
                "nor a nonempty dump.sql."
            )

        if any(
            name != "dump.sql"
            and name != "filestore"
            and not name.startswith("filestore/")
            for name in entries
        ):
            raise RuntimeError(
                "Unrecognized files in the manifestless database ZIP."
            )

        return dict(
            format="odoo-candidate",
            version=None,
            requiresDatabaseInspection=True,
            dumpPath="dump.sql",
            databaseFormat=(
                "pg_dump-custom"
                if read_entry("dump.sql", 5) == b"PGDMP"
                else "sql"
            ),
            imageDigest=None,
            modules=[],
            filestoreFiles=sum(
                name.startswith("filestore/")
                and not item["directory"]
                for name, item in entries.items()
            ),
            bundledAddonFiles=0
        )

    item = entries.get("manifest.json")

    if (
        not item
        or item["directory"]
        or item["size"] > MAX_MANIFEST
    ):
        raise RuntimeError(
            "A root manifest.json file under 2 MiB is required."
        )

    try:
        manifest = json.loads(
            read_entry(
                "manifest.json", MAX_MANIFEST + 1
            ).decode("utf-8-sig")
        )
    except (ValueError, UnicodeError):
        raise RuntimeError(
            "The backup manifest is invalid."
        ) from None

    if not isinstance(manifest, dict):
        raise RuntimeError(
            "The backup manifest must be an object."
        )

    orbit = manifest.get("format") == "orbit-odoo-backup-v1"

    if orbit:
        version = manifest.get("version")
        dump = "database.dump"
        digest = manifest.get("odooDigest", "")

        if (
            manifest.get("databaseFormat") != "pg_dump-custom"
            or not isinstance(digest, str)
            or not re.fullmatch(
                r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
                digest
            )
        ):
            raise RuntimeError(
                "Unsupported Orbit backup metadata."
            )

    else:
        version = (
            manifest.get("major_version")
            or manifest.get("version", "")
        )

        if not isinstance(version, str):
            raise RuntimeError(
                "The Odoo version is missing or invalid."
            )

        match = re.match(
            r"^(\d+\.\d+)(?:[.+~-]|$)", version
        )
        version = match.group(1) if match else version
        dump = "dump.sql"
        digest = None

        if manifest.get("odoo_dump") not in (1, "1"):
            raise RuntimeError(
                "This is not a supported Odoo database-manager ZIP."
            )

    if not isinstance(version, str) or version not in (
        "16.0", "17.0", "18.0", "19.0", "20.0"
    ):
        raise RuntimeError(
            "Local backup upload supports Odoo 16.0 through 20.0."
        )

    row = entries.get(dump)

    if not row or row["directory"] or row["size"] == 0:
        raise RuntimeError(
            "The backup database component is missing or empty."
        )

    custom = read_entry(dump, 5) == b"PGDMP"

    if orbit and not custom:
        raise RuntimeError(
            "The Orbit database component is not "
            "a custom PostgreSQL dump."
        )

    modules = manifest.get("modules", {})

    if isinstance(modules, dict):
        names = list(modules)
    elif isinstance(modules, list):
        names = [
            row.get("name") if isinstance(row, dict) else row
            for row in modules
        ]
    else:
        raise RuntimeError("Invalid installed-module metadata.")

    if len(names) > 10000 or any(
        not isinstance(name, str)
        or not re.fullmatch(
            r"[A-Za-z_][A-Za-z0-9_]*", name
        )
        for name in names
    ):
        raise RuntimeError("Invalid installed-module names.")

    return dict(
        format="orbit" if orbit else "odoo",
        version=version,
        dumpPath=dump,
        databaseFormat="pg_dump-custom" if custom else "sql",
        imageDigest=digest,
        modules=sorted(set(names)),
        filestoreFiles=sum(
            name.startswith("filestore/")
            and not item["directory"]
            for name, item in entries.items()
        ),
        bundledAddonFiles=sum(
            name.startswith("addons/")
            and not item["directory"]
            for name, item in entries.items()
        )
    )
