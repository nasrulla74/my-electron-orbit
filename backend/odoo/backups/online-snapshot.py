import configparser
import hashlib
import inspect
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile

import psycopg2
import odoo.release
from odoo.addons.base.models.ir_attachment import IrAttachment

ROOT = Path("/backup")


def report(filename, data):
    fd, temporary = tempfile.mkstemp(dir=str(ROOT))

    try:
        with os.fdopen(fd, "w") as file:
            json.dump(data, file)

        os.chmod(temporary, 0o600)
        os.replace(temporary, ROOT / filename)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def copy_attachment(
    root,
    destination,
    name,
    checksum,
    expected_size
):
    if not re.fullmatch(
        r"[0-9a-f]{2,3}/[0-9a-f]{40}",
        name
    ):
        raise RuntimeError(
            "Nonstandard attachment storage path; "
            "this online mode cannot back it up."
        )

    if not checksum or not re.fullmatch(
        r"[0-9a-f]{40}",
        checksum
    ):
        raise RuntimeError(
            "An attachment has no usable checksum."
        )

    if expected_size is None or expected_size < 0:
        raise RuntimeError(
            "An attachment has no usable size."
        )

    source = root / name

    for directory in [
        root.parent,
        root,
        source.parent
    ]:
        if directory.is_symlink():
            raise RuntimeError(
                "Attachment storage contains a symbolic link."
            )

    target = destination / name
    target.parent.mkdir(parents=True, exist_ok=True)

    sha1 = hashlib.sha1()
    count = 0

    try:
        fd = os.open(
            source,
            os.O_RDONLY | os.O_NOFOLLOW
        )
    except OSError:
        raise RuntimeError(
            "A snapshot attachment is missing or unreadable: "
            + name
        )

    with os.fdopen(fd, "rb") as input_file:
        if not stat.S_ISREG(
            os.fstat(input_file.fileno()).st_mode
        ):
            raise RuntimeError(
                "An attachment is not a regular file."
            )

        with target.open("xb") as output:
            for chunk in iter(
                lambda: input_file.read(1024 * 1024),
                b""
            ):
                sha1.update(chunk)
                count += len(chunk)
                output.write(chunk)

    if (
        count != expected_size
        or sha1.hexdigest() != checksum
    ):
        raise RuntimeError(
            "Snapshot attachment checksum or size mismatch: "
            + name
        )


def main():
    if odoo.release.major_version != "16.0":
        raise RuntimeError(
            "This online mode currently supports Odoo 16 only."
        )

    gc_source = inspect.getsource(
        IrAttachment._gc_file_store
    )

    if not re.search(
        r"LOCK\s+ir_attachment\s+IN\s+SHARE\s+MODE",
        gc_source,
        re.I
    ):
        raise RuntimeError(
            "Odoo's standard filestore cleanup locking "
            "was not recognized."
        )

    config = configparser.ConfigParser(
        interpolation=None
    )
    config.read("/etc/odoo/odoo.conf")
    options = config["options"]

    connection_options = {
        "host": options["db_host"],
        "port": options.get("db_port", "5432"),
        "user": options["db_user"],
        "password": options["db_password"],
        "dbname": "odoo",
        "connect_timeout": 15,
        "sslmode": options.get("db_sslmode", "prefer"),
        "application_name": "orbit_online_backup"
    }

    guard = None
    snapshot_connection = None

    try:
        report("progress.json", {
            "phase": "Protecting the attachment snapshot"
        })

        # Acquire the GC guard before creating the snapshot.
        guard = psycopg2.connect(**connection_options)
        guard.set_session(
            isolation_level="READ COMMITTED",
            autocommit=False
        )

        with guard.cursor() as cursor:
            cursor.execute(
                "SET LOCAL lock_timeout = '5s'"
            )
            cursor.execute(
                "LOCK TABLE public.ir_attachment "
                "IN SHARE UPDATE EXCLUSIVE MODE"
            )

        snapshot_connection = psycopg2.connect(
            **connection_options
        )
        snapshot_connection.set_session(
            isolation_level="REPEATABLE READ",
            readonly=True,
            autocommit=False
        )

        with snapshot_connection.cursor() as cursor:
            cursor.execute(
                "SELECT pg_export_snapshot()"
            )
            snapshot = cursor.fetchone()[0]

            cursor.execute(
                "SELECT value FROM ir_config_parameter "
                "WHERE key = 'ir_attachment.location'"
            )
            storage = cursor.fetchone()

            if storage and storage[0] != "file":
                raise RuntimeError(
                    "External attachment storage needs "
                    "a separate backup adapter."
                )

            cursor.execute(
                "SELECT name, latest_version "
                "FROM ir_module_module "
                "WHERE state = 'installed'"
            )
            modules = dict(cursor.fetchall())

        report("progress.json", {
            "phase": "Waiting for database-container dump"
        })

        report("snapshot-ready.json", {
            "snapshot": snapshot
        })

        # Keep both connections open while the parent dumps.
        import time

        deadline = time.monotonic() + 3900
        next_ping = 0

        while not (ROOT / "dump-result.json").is_file():
            now = time.monotonic()

            if now >= deadline:
                raise RuntimeError(
                    "Timed out waiting for the database dump."
                )

            if now >= next_ping:
                with guard.cursor() as cursor:
                    cursor.execute("SELECT 1")

                with snapshot_connection.cursor() as cursor:
                    cursor.execute("SELECT 1")

                next_ping = now + 10

            time.sleep(0.5)

        dump_result = json.loads(
            (ROOT / "dump-result.json").read_text()
        )

        if not dump_result.get("success"):
            raise RuntimeError(
                "The database-container dump failed."
            )

        destination = ROOT / "filestore"
        destination.mkdir()

        filestore = Path(
            "/var/lib/odoo/filestore/odoo"
        )
        copied = 0

        report("progress.json", {
            "phase": "Verifying snapshot attachment files",
            "verifiedFiles": 0
        })

        with snapshot_connection.cursor(
            name="orbit_snapshot_attachments"
        ) as cursor:
            cursor.itersize = 500

            cursor.execute("""
                SELECT
                    store_fname,
                    MIN(checksum),
                    MAX(checksum),
                    MIN(file_size),
                    MAX(file_size)
                FROM ir_attachment
                WHERE type = 'binary'
                  AND store_fname IS NOT NULL
                  AND store_fname != ''
                GROUP BY store_fname
                ORDER BY store_fname
            """)

            for (
                name,
                low_hash,
                high_hash,
                low_size,
                high_size
            ) in cursor:
                if (
                    low_hash != high_hash
                    or low_size != high_size
                ):
                    raise RuntimeError(
                        "Conflicting attachment metadata was found."
                    )

                copy_attachment(
                    filestore,
                    destination,
                    name,
                    low_hash,
                    low_size
                )

                copied += 1

                if copied % 100 == 0:
                    report("progress.json", {
                        "phase": "Verifying snapshot attachment files",
                        "verifiedFiles": copied
                    })

        report("online-result.json", {
            "success": True,
            "snapshot": snapshot,
            "verifiedFiles": copied,
            "modules": modules,
            "verification": "restore_not_tested"
        })

    finally:
        if snapshot_connection:
            snapshot_connection.close()

        if guard:
            guard.close()


if __name__ == "__main__":
    try:
        main()

    except Exception as error:
        message = str(error)

        try:
            parser = configparser.ConfigParser(
                interpolation=None
            )
            parser.read("/etc/odoo/odoo.conf")

            password = parser.get(
                "options",
                "db_password",
                fallback=""
            )

            if password:
                message = message.replace(
                    password,
                    "[redacted]"
                )
        except Exception:
            pass

        report("online-result.json", {
            "success": False,
            "error": message
        })

        raise SystemExit(1)