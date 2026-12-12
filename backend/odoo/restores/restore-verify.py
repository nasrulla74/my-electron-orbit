import configparser
import hashlib
import json
import os
from pathlib import Path
import re
import stat

import psycopg2


result = {"success": False}

try:
    parser = configparser.ConfigParser(interpolation=None)
    parser.read("/etc/odoo/odoo.conf")
    options = parser["options"]

    connection = psycopg2.connect(
        host=options["db_host"],
        port=options.get("db_port", "5432"),
        user=options["db_user"],
        password=options["db_password"],
        dbname="odoo",
        connect_timeout=15
    )

    expected = json.loads(
        Path("/restore-check/expected.json").read_text()
    )

    should_neutralize = expected.get("restoreMode", "neutralized") == "neutralized"
    checked = 0

    try:
        with connection.cursor(
            name="orbit_restore_files"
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
                WHERE
                    type = 'binary'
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
                if not re.fullmatch(
                    r"[a-f0-9]{2,3}/[a-f0-9]{40}",
                    name
                ):
                    raise RuntimeError(
                        "Unsupported attachment path."
                    )

                if (
                    not low_hash
                    or low_hash != high_hash
                    or low_size is None
                    or low_size != high_size
                ):
                    raise RuntimeError(
                        "Invalid attachment metadata."
                    )

                root = Path(
                    "/var/lib/odoo/filestore/odoo"
                )

                filename = root / name

                if any(
                    directory.is_symlink()
                    for directory in (
                        root.parent,
                        root,
                        filename.parent
                    )
                ):
                    raise RuntimeError(
                        "Symbolic links are not supported."
                    )

                descriptor = os.open(
                    filename,
                    os.O_RDONLY | os.O_NOFOLLOW
                )

                checksum = hashlib.sha1()
                size = 0

                with os.fdopen(descriptor, "rb") as file:
                    if not stat.S_ISREG(
                        os.fstat(file.fileno()).st_mode
                    ):
                        raise RuntimeError(
                            "Attachment is not a regular file."
                        )

                    for chunk in iter(
                        lambda: file.read(1024 * 1024),
                        b""
                    ):
                        checksum.update(chunk)
                        size += len(chunk)

                if (
                    checksum.hexdigest() != low_hash
                    or size != low_size
                ):
                    raise RuntimeError(
                        "Restored attachment checksum or "
                        "size mismatch: " + name
                    )

                checked += 1

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT COUNT(*) FROM ir_cron WHERE active"
            )

            scheduled_jobs_disabled = cursor.fetchone()[0] == 0
            if should_neutralize and not scheduled_jobs_disabled:
                raise RuntimeError("Scheduled jobs are still enabled.")

        with connection.cursor() as cursor:
            cursor.execute("""
                SELECT name, latest_version
                FROM ir_module_module
                WHERE state = 'installed'
            """)

            installed = dict(cursor.fetchall())

            if (
                expected.get("modules") is not None
                and installed != expected["modules"]
            ):
                raise RuntimeError(
                    "Installed addon versions do not match "
                    "the backup snapshot."
                )

            cursor.execute("""
                SELECT COUNT(*)
                FROM ir_module_module
                WHERE state IN (
                    'to install',
                    'to upgrade',
                    'to remove'
                )
            """)

            if cursor.fetchone()[0]:
                raise RuntimeError(
                    "The restored database has pending "
                    "module operations."
                )

            counts = {}

            for table in (
                "res_company",
                "res_users",
                "res_partner",
                "ir_attachment",
                "sale_order",
                "account_move",
                "stock_picking"
            ):
                cursor.execute(
                    "SELECT to_regclass(%s)",
                    ("public." + table,)
                )

                if cursor.fetchone()[0] is not None:
                    cursor.execute(
                        'SELECT COUNT(*) FROM "' + table + '"'
                    )

                    counts[table] = cursor.fetchone()[0]

            if (
                not counts.get("res_company")
                or not counts.get("res_users")
            ):
                raise RuntimeError(
                    "Restored database is missing "
                    "companies or users."
                )

            cursor.execute("""
                SELECT value
                FROM ir_config_parameter
                WHERE key = 'database.is_neutralized'
            """)

            flag = cursor.fetchone()
            neutralized = bool(flag and flag[0] and flag[0].lower() in ("true", "1"))

            if should_neutralize and not neutralized:
                raise RuntimeError("Odoo neutralization was not confirmed.")
            if not should_neutralize and neutralized:
                raise RuntimeError(
                    "The backup was already neutralized. Choose a live database "
                    "backup for production restore."
                )

        result = {
            "success": True,
            "verifiedFiles": checked,
            "recordCounts": counts,
            "installedModules": installed,
            "moduleSnapshotMatched":
                expected.get("modules") is not None,
            "scheduledJobsDisabled": scheduled_jobs_disabled,
            "neutralized": neutralized
        }

    finally:
        connection.close()

except Exception as error:
    detail = (
        str(error)
        if isinstance(error, (RuntimeError, OSError))
        else "Database connectivity or configuration error."
    )

    result = {
        "success": False,
        "error": "Restore verification failed: " + detail
    }

Path("/restore-check/result.json").write_text(
    json.dumps(result)
)

if not result["success"]:
    raise SystemExit(1)