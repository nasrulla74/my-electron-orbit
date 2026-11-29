import configparser
import hashlib
import json
from pathlib import Path
import re
import uuid
import zipfile


def standard_backup_plan(archive, template_base):
    information = inspect_local_backup(archive)

    if (
        information["format"] not in ("odoo", "odoo-candidate")
        or information["archiveType"] != "zip"
    ):
        raise RuntimeError("Select a standard Odoo ZIP backup.")

    if information["format"] == "odoo-candidate":
        modules = read_standard_sql_modules(archive)["modules"]
    else:
        with zipfile.ZipFile(archive) as bundle:
            members = {}
            for item in bundle.infolist():
                name = item.filename
                while name.startswith("./"):
                    name = name[2:]
                members[name] = item

            manifest = json.loads(bundle.read(members["manifest.json"]))

        modules = manifest.get("modules")

    if not isinstance(modules, dict) or not modules.get("base"):
        raise RuntimeError(
            "The standard backup must record installed "
            "module versions, including base."
        )

    for name, version in modules.items():
        if (
            not isinstance(name, str)
            or not re.fullmatch(
                r"[A-Za-z_][A-Za-z0-9_]*", name
            )
            or not isinstance(version, str)
            or not version.strip()
            or len(version) > 100
        ):
            raise RuntimeError(
                "Invalid installed module version "
                "in the standard backup."
            )

    identifier = str(uuid.UUID(template_base.name))

    if identifier != template_base.name:
        raise RuntimeError(
            "Invalid addon-source template identity."
        )

    config_file = template_base / "odoo.conf"
    manifest_file = template_base / "manifest.json"
    addons = template_base / "extra-addons"

    if any(
        path.is_symlink()
        for path in (
            template_base, config_file, manifest_file, addons
        )
    ):
        raise RuntimeError(
            "Unexpected addon-source template link."
        )

    if (
        not config_file.is_file()
        or not manifest_file.is_file()
        or not addons.is_dir()
    ):
        raise RuntimeError(
            "The addon-source template files are unavailable."
        )

    template = json.loads(manifest_file.read_text())

    expected = (
        "orbit-" + identifier.replace("-", "")[:16] + "-odoo"
    )

    if (
        template.get("id") != identifier
        or template.get("applicationContainer") != expected
        or template.get("status") != "ready"
        or template.get("version") != "16.0"
    ):
        raise RuntimeError(
            "Select a ready Odoo 16 addon-source template."
        )

    for marker in (
        "delete-state.json",
        "module-upgrade-block.json",
        "performance-recovery.json"
    ):
        if (template_base / marker).exists():
            raise RuntimeError(
                "The addon-source template is under "
                "maintenance or recovery."
            )

    digest = template.get("odooDigest", "")

    if (
        not isinstance(digest, str)
        or not re.fullmatch(
            r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
            digest
        )
    ):
        raise RuntimeError(
            "The template must use a pinned official Odoo image."
        )

    config_bytes = config_file.read_bytes()

    parser = configparser.ConfigParser(
        interpolation=None,
        strict=True
    )

    try:
        parser.read_string(config_bytes.decode("utf-8-sig"))

        if not parser.has_section("options"):
            raise ValueError()

    except (configparser.Error, ValueError, UnicodeError):
        raise RuntimeError(
            "The addon-source template configuration is invalid."
        ) from None

    paths = [
        value.strip()
        for value in parser.get(
            "options",
            "addons_path",
            fallback="/mnt/extra-addons"
        ).split(",")
        if value.strip()
    ]

    official = {
        "/usr/lib/python3/dist-packages/odoo/addons",
        "/var/lib/odoo/addons/16.0"
    }

    for value in paths:
        if value in official:
            continue

        if (
            not re.fullmatch(
                r"/mnt/extra-addons(?:/[A-Za-z0-9_.-]+)*",
                value
            )
            or any(
                part in (".", "..")
                for part in value.split("/")
            )
        ):
            raise RuntimeError(
                "The template has unsupported addon paths. "
                "Use image addons or /mnt/extra-addons."
            )

    server_modules = [
        value.strip()
        for value in parser.get(
            "options",
            "server_wide_modules",
            fallback="base,web"
        ).split(",")
        if value.strip()
    ]

    if any(
        not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name)
        for name in server_modules
    ):
        raise RuntimeError(
            "Invalid server-wide module names in the template."
        )

    return dict(
        format="odoo",
        version="16.0",
        templateId=identifier,
        imageDigest=digest,
        templateConfigSha256=hashlib.sha256(
            config_bytes
        ).hexdigest(),
        addonsPath=list(dict.fromkeys(paths)),
        serverWideModules=list(dict.fromkeys(server_modules)),
        modules=dict(sorted(modules.items())),
        dumpPath=information["dumpPath"],
        databaseFormat=information["databaseFormat"],
        expandedBytes=information["expandedBytes"],
        filestoreFiles=information["filestoreFiles"]
    )
