import configparser
import io


def module_marker(path, value=None):
    if value is None:
        path.unlink(missing_ok=True)
    else:
        atomic(path, json.dumps(value).encode())

    descriptor = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def module_catalog(base, manifest, include_available=False):
    query = """SELECT json_build_object(
      'pending',count(*) FILTER (
        WHERE state IN ('to install','to upgrade','to remove')
      ),
      'modules',COALESCE(json_agg(json_build_object(
        'name',name,'version',latest_version,'state',state
      )),'[]'::json)
    ) FROM ir_module_module;"""

    data = json.loads(run([
        "docker", "exec", manifest["databaseContainer"],
        "psql", "-U", "postgres", "-d", "odoo",
        "-At", "-v", "ON_ERROR_STOP=1", "-c", query
    ]))

    if data["pending"]:
        raise RuntimeError(
            "Finish existing pending module operations before continuing."
        )

    owners = {}

    for repo in read(base / "repositories.json"):
        for name in repo.get("modules", []):
            if (
                not isinstance(name, str)
                or not re.fullmatch(
                    r"[A-Za-z_][A-Za-z0-9_]{0,99}", name
                )
                or name == "all"
            ):
                raise RuntimeError("Invalid registered addon name.")

            if name in owners:
                raise RuntimeError(
                    "Multiple repositories declare addon " + name
                )

            owners[name] = repo["name"]

    database = {
        row["name"]: row
        for row in data["modules"]
    }

    rows = []

    for name in sorted(owners):
        row = database.get(name)
        state = row["state"] if row else "not_discovered"

        if not include_available and state != "installed":
            continue

        rows.append(dict(
            name=name,
            version=row.get("version") if row else None,
            repository=owners[name],
            state=state
        ))

    return rows


def module_context(base):
    manifest = read(base / "manifest.json")
    prefix = "orbit-" + identity(manifest["id"]).replace("-", "")[:16]

    if (
        manifest.get("status") != "ready"
        or manifest.get("version") not in ("16.0", "17.0", "18.0", "19.0", "20.0")
        or (base / "delete-state.json").exists()
    ):
        raise RuntimeError("Open a ready Odoo 16.0 through 20.0 instance.")

    if not re.fullmatch(
        r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
        manifest.get("odooDigest", "")
    ):
        raise RuntimeError("A pinned official Odoo image is required.")

    expected = {
        "applicationContainer": prefix + "-odoo",
        "databaseContainer": prefix + "-db",
        "network": prefix + "-network",
        "dataVolume": prefix + "-data"
    }

    if any(
        manifest.get(key) != value
        for key, value in expected.items()
    ):
        raise RuntimeError("Instance resource identity mismatch.")

    app = json.loads(run([
        "docker", "inspect", expected["applicationContainer"]
    ]))[0]

    database = json.loads(run([
        "docker", "inspect", expected["databaseContainer"]
    ]))[0]

    image = json.loads(run([
        "docker", "image", "inspect", manifest["odooDigest"]
    ]))[0]

    if manifest.get("id") != base.name:
        raise RuntimeError("Instance identity mismatch.")

    if (
        not app["State"]["Running"]
        or not database["State"]["Running"]
        or app["Image"] != image["Id"]
    ):
        raise RuntimeError(
            "Odoo and PostgreSQL must be running the recorded installation."
        )

    if app["Config"].get("User", "") != image["Config"].get("User", ""):
        raise RuntimeError(
            "The Odoo container user differs from its pinned image."
        )

    mounts = {
        item["Destination"]: item
        for item in app["Mounts"]
    }

    for destination, source in (
        ("/etc/odoo/odoo.conf", base / "odoo.conf"),
        ("/mnt/extra-addons", base / "extra-addons")
    ):
        item = mounts.get(destination, {})
        if (
            item.get("Type") != "bind"
            or item.get("Source") != str(source)
            or item.get("RW")
        ):
            raise RuntimeError("Unexpected configuration/addon mount.")

    if mounts.get("/var/lib/odoo", {}).get("Name") != expected["dataVolume"]:
        raise RuntimeError("Unexpected filestore volume.")

    users = run([
        "docker", "ps", "-aq", "--no-trunc",
        "--filter", "volume=" + expected["dataVolume"]
    ]).split()

    if set(users) != {app["Id"]}:
        raise RuntimeError(
            "Another container uses this filestore. Wait before upgrading."
        )

    network = json.loads(run([
        "docker", "network", "inspect", expected["network"]
    ]))[0]

    if (
        not network.get("Internal")
        or set(network.get("Containers", {}))
        != {app["Id"], database["Id"]}
    ):
        raise RuntimeError(
            "The private instance network has unexpected members."
        )

    if not healthy(manifest["httpPort"]):
        raise RuntimeError(
            "Odoo login must be healthy before upgrading."
        )

    return manifest, app


def module_conflicts(base):
    for folder in (
        base / "domain/jobs",
        base / "backup-jobs"
    ):
        if any(
            read(path).get("state") in ("queued", "running")
            for path in folder.glob("*/status.json")
        ):
            raise RuntimeError(
                "Finish the pending domain/backup operation "
                "before upgrading modules."
            )


def module_snapshot(base):
    return dict(
        files=inventory(base / "extra-addons"),
        config=digest(base / "odoo.conf"),
        records=digest(base / "repositories.json")
    )


def module_selection(
    base, manifest, names, module_action="upgrade"
):
    if module_action not in ("install", "upgrade"):
        raise RuntimeError("Choose install or upgrade.")

    catalog = {
        row["name"]: row
        for row in module_catalog(
            base, manifest, include_available=True
        )
    }

    allowed = (
        ("installed",)
        if module_action == "upgrade"
        else ("uninstalled", "not_discovered")
    )

    if any(
        name not in catalog
        or catalog[name]["state"] not in allowed
        for name in names
    ):
        raise RuntimeError(
            "Upgrade requires installed custom addons; install "
            "requires uninstalled custom addons from registered "
            "repositories. Refresh the module list and review again."
        )

    if module_action == "upgrade":
        return {
            name: catalog[name]["version"]
            for name in names
        }

    return {
        name: dict(
            state=catalog[name]["state"],
            version=catalog[name]["version"]
        )
        for name in names
    }


def module_versions(base, manifest, names):
    return module_selection(
        base, manifest, names, "upgrade"
    )


def module_paths(
    base, job, manifest, app, names,
    catalog, secrets, expected_versions
):
    script = """
import json
import sys
import os
import odoo.tools
import odoo.service.server
import odoo.modules.module as m
import odoo.release
from odoo.tools.parse_version import parse_version

try:
    if odoo.release.major_version != sys.argv[3]:
        raise RuntimeError("Pinned image does not match the instance Odoo version.")
    odoo.tools.config.parse_config([
        '-c', '/etc/odoo/odoo.conf',
        '--workers=0',
        '--max-cron-threads=0',
        '--no-http'
    ])
    m.initialize_sys_path()

    server_modules = odoo.tools.config['server_wide_modules']
    if isinstance(server_modules, str):
        server_modules = [
            name.strip()
            for name in server_modules.split(',')
            if name.strip()
        ]

    if odoo.release.major_version in ("16.0", "17.0", "18.0"):
        import odoo.conf
        odoo.conf.server_wide_modules = server_modules
    else:
        odoo.tools.config["server_wide_modules"] = server_modules

    odoo.service.server.load_server_wide_modules()

    for loaded in server_modules:
        if 'odoo.addons.' + loaded not in sys.modules:
            raise RuntimeError(
                'Server-wide module did not load: ' + loaded
            )

    paths = {}
    versions = {}
    expected = json.loads(sys.argv[2])

    for name in json.loads(sys.argv[1]):
        manifest = m.get_manifest(name)

        if not manifest or not manifest.get('installable', True):
            raise RuntimeError(
                'Missing/non-installable manifest: ' + name
            )

        if sys.argv[3] in ("19.0", "20.0"):
            manifest.check_manifest_dependencies()
        else:
            m.check_manifest_dependencies(manifest)
        versions[name] = manifest["version"]

        if (
            expected.get(name)
            and parse_version(manifest['version'])
            < parse_version(expected[name])
        ):
            raise RuntimeError(
                'Source version is older than the installed '
                'database version: ' + name
            )

        paths[name] = os.path.realpath(
            m.get_module_path(name) or '/'
        )

    print(json.dumps(dict(paths=paths, versions=versions)))

except Exception as error:
    print(json.dumps(dict(error=str(error))))
"""

    helper = "orbit-module-" + job.name.replace("-", "")

    process = subprocess.run(
        [
            "docker", "run",
            "--rm",
            "--name", helper,
            "--label", "orbit.module-upgrade=" + job.name,
            "--network=none",
            "--read-only",
            "--tmpfs", "/tmp:rw,size=256m,mode=1777",
            "--tmpfs", "/var/lib/odoo:rw,size=64m,mode=1777",
            "--user", app["Config"]["User"],
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--memory=2g",
            "--pids-limit=128",
            "--volume",
            str(job / "upgrade.conf") + ":/etc/odoo/odoo.conf:ro",
            "--volume",
            str(base / "extra-addons") + ":/mnt/extra-addons:ro",
            "--entrypoint", "python3",
            manifest["odooDigest"],
            "-c", script,
            json.dumps(names),
            json.dumps(expected_versions),
            manifest["version"]
        ],
        capture_output=True,
        text=True,
        timeout=120
    )

    def redact(value):
        for secret in sorted(secrets, key=len, reverse=True):
            value = value.replace(secret, "[redacted]")
        return value

    if process.returncode != 0:
        details = redact(
            (process.stderr or "")
            + "\n"
            + (process.stdout or "")
        )

        raise RuntimeError(
            "Pinned-image check failed "
            "(exit " + str(process.returncode) + "):\n"
            + details.strip()[-6000:]
        )

    output = process.stdout.strip()

    if not output:
        raise RuntimeError(
            "Pinned-image check returned no result.\n"
            + redact(process.stderr or "")[-6000:]
        )

    try:
        result = json.loads(output.splitlines()[-1])
    except ValueError:
        raise RuntimeError(
            "Pinned-image check returned an invalid result:\n"
            + redact(output)[-6000:]
        ) from None

    module_cleanup(job)

    if result.get("error"):
        raise RuntimeError(
            "Pinned-image dependency/manifest check failed: "
            + redact(result["error"])[:1000]
        )

    owners = {
        row["name"]: row["repository"]
        for row in catalog
    }

    for name in names:
        expected = "/mnt/extra-addons/" + owners[name]
        path = result["paths"][name]

        if path != expected and not path.startswith(expected + "/"):
            raise RuntimeError(
                "Addon " + name
                + " is not loaded from its registered "
                "extra-addons repository."
            )

    versions = result.get("versions")
    if (
        not isinstance(versions, dict)
        or set(versions) != set(names)
        or any(not isinstance(value, str) or not value for value in versions.values())
    ):
        raise RuntimeError("Pinned-image check did not return source versions.")
    return versions


def module_config(base, job):
    parser = configparser.ConfigParser(interpolation=None)
    parser.read_string((base / "odoo.conf").read_text())

    for key in ("init", "update"):
        value = parser.get(
            "options", key, fallback=""
        ).strip().lower()

        if value not in ("", "false", "none"):
            raise RuntimeError(
                "Remove automatic init/update configuration "
                "flags before controlled upgrades."
            )

    secrets = [
        value.strip().strip("\"'")
        for section in parser.sections()
        for key, value in parser.items(section)
        if re.search(
            r"password|secret|token|api_key|private_key",
            key, re.I
        )
        and len(value.strip()) >= 4
    ]

    parser.defaults().pop("logfile", None)

    for section in parser.sections():
        parser.remove_option(section, "logfile")

    output = io.StringIO()
    parser.write(output)

    attributes = (base / "odoo.conf").stat()

    atomic(
        job / "upgrade.conf",
        output.getvalue().encode(),
        stat.S_IMODE(attributes.st_mode),
        [attributes.st_uid, attributes.st_gid]
    )

    return secrets


def module_log(job, secrets):
    helper = "orbit-module-" + job.name.replace("-", "")

    result = subprocess.run(
        ["docker", "logs", "--tail", "100", helper],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
        timeout=15
    )

    if result.returncode == 0:
        text = result.stdout

        for secret in sorted(secrets, key=len, reverse=True):
            text = text.replace(secret, "[redacted]")

        atomic(job / "upgrade.log", text[-16000:].encode())


def module_cleanup(job):
    name = "orbit-module-" + job.name.replace("-", "")

    result = subprocess.run(
        ["docker", "inspect", name],
        capture_output=True,
        text=True,
        timeout=20
    )

    if result.returncode:
        if "no such" in result.stderr.lower():
            return
        raise RuntimeError("Could not inspect the upgrade helper.")

    helper = json.loads(result.stdout)[0]

    labels = helper.get("Config", {}).get("Labels", {}) or {}
    if labels.get("orbit.module-upgrade") != job.name:
        raise RuntimeError("Upgrade helper ownership mismatch.")

    run(["docker", "rm", "-f", helper["Id"]], 45)


def module_policy(policy):
    name = policy.get("Name", "no")

    if name not in (
        "no", "always", "unless-stopped", "on-failure"
    ):
        raise RuntimeError("Unsupported container restart policy.")

    count = policy.get("MaximumRetryCount", 0)

    return name + (
        ":" + str(count)
        if name == "on-failure" and count
        else ""
    )
