import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import uuid


STANDARD_IMPORT_ROOT = Path("/var/lib/orbit/backup-imports")
STANDARD_TEMPLATE_ROOT = Path("/opt/orbit/instances")
STANDARD_LOCK_ROOT = Path("/run/lock")


STANDARD_SOURCE_PROBE = r'''
import json
import sys
import odoo.tools
import odoo.conf
import odoo.service.server
import odoo.modules.module as modules

import configparser
import tempfile

spec = json.load(sys.stdin)

config = configparser.ConfigParser(interpolation=None)
config['options'] = {
    'addons_path': ','.join(spec['addonsPath'])
}

with tempfile.NamedTemporaryFile(
    mode='w',
    suffix='.conf',
    dir='/tmp',
    encoding='utf-8'
) as config_file:
    config.write(config_file)
    config_file.flush()

    odoo.tools.config.parse_config([
        '-c', config_file.name,
        '--workers=0',
        '--max-cron-threads=0',
        '--no-http',
        '--data-dir=/var/lib/odoo',
        '--load=' + ','.join(spec['serverWideModules'])
    ])

modules.initialize_sys_path()
issues = []

try:
    odoo.conf.server_wide_modules = spec['serverWideModules']
    odoo.service.server.load_server_wide_modules()

    for name in spec['serverWideModules']:
        if 'odoo.addons.' + name not in sys.modules:
            raise RuntimeError('Server-wide module did not load: ' + name)
except Exception as error:
    issues.append({
        'module': 'server-wide',
        'problem': str(error)[:500]
    })

for name, expected in spec['modules'].items():
    try:
        manifest = modules.get_manifest(name)

        if not manifest or not manifest.get('installable', True):
            raise RuntimeError('Missing or non-installable addon source')

        modules.check_manifest_dependencies(manifest)

        actual = modules.adapt_version(manifest.get('version', '1.0'))

        if actual != modules.adapt_version(expected):
            raise RuntimeError(
                'Version differs: backup=' + expected + ', source=' + actual
            )

        missing = [
            value
            for value in manifest.get('depends', [])
            if value not in spec['modules']
        ]

        if missing:
            raise RuntimeError(
                'Dependencies absent from backup: ' + ', '.join(missing)
            )

    except Exception as error:
        issues.append({
            'module': name,
            'problem': str(error)[:500]
        })

print(json.dumps({
    'compatible': not issues,
    'checkedModules': len(spec['modules']),
    'issues': issues
}))
'''


def check_standard_sources(payload):
    if os.geteuid() != 0:
        raise RuntimeError("Source inspection requires root SSH access.")

    identifier = str(uuid.UUID(payload["sourceId"]))
    template_id = str(uuid.UUID(payload["templateId"]))

    if identifier != payload["sourceId"] or template_id != payload["templateId"]:
        raise RuntimeError("Invalid source inspection identity.")

    directory = STANDARD_IMPORT_ROOT / identifier
    template = STANDARD_TEMPLATE_ROOT / template_id
    prefix = "orbit-" + template_id.replace("-", "")[:16]

    with contextlib.ExitStack() as stack:
        for filename in (
            directory / "transfer.lock",
            STANDARD_LOCK_ROOT / (prefix + "-addons.lock"),
            STANDARD_LOCK_ROOT / (prefix + "-control.lock"),
        ):
            stream = stack.enter_context(open(filename, "a"))

            try:
                fcntl.flock(
                    stream.fileno(),
                    fcntl.LOCK_SH | fcntl.LOCK_NB
                )
            except BlockingIOError:
                raise RuntimeError(
                    "An import or instance operation is running. "
                    "Try again afterward."
                ) from None

        record = json.loads((directory / "status.json").read_text())

        if (
            record.get("state") != "ready"
            or record.get("sha256") != payload["sha256"]
        ):
            raise RuntimeError(
                "Refresh the verified import before checking sources."
            )

        archive = directory / "archive.part"

        if archive.is_symlink() or not archive.is_file():
            raise RuntimeError("The uploaded archive is unavailable.")

        before = archive.stat()
        digest = hashlib.sha256()

        with archive.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)

        if (
            digest.hexdigest() != payload["sha256"]
            or before.st_size != record["sizeBytes"]
        ):
            raise RuntimeError("Uploaded archive checksum or size changed.")

        plan = standard_backup_plan(archive, template)
        after = archive.stat()

        if (
            before.st_ino,
            before.st_size,
            before.st_mtime_ns,
            before.st_ctime_ns,
        ) != (
            after.st_ino,
            after.st_size,
            after.st_mtime_ns,
            after.st_ctime_ns,
        ):
            raise RuntimeError(
                "The uploaded archive changed during inspection."
            )

        helper = "orbit-source-check-" + uuid.uuid4().hex

        try:
            process = subprocess.run(
                [
                    "docker", "run", "--rm", "-i", "--name", helper,
                    "--network=none",
                    "--read-only",
                    "--user=odoo",
                    "--cap-drop=ALL",
                    "--security-opt=no-new-privileges",
                    "--memory=1g",
                    "--cpus=1",
                    "--pids-limit=128",
                    "--tmpfs", "/tmp:rw,size=256m,mode=1777",
                    "--tmpfs", "/var/lib/odoo:rw,size=64m,mode=1777",
                    "--volume",
                    str(template / "extra-addons") + ":/mnt/extra-addons:ro",
                    "--entrypoint", "python3",
                    plan["imageDigest"],
                    "-c", STANDARD_SOURCE_PROBE,
                ],
                input=json.dumps(plan),
                capture_output=True,
                text=True,
                timeout=120,
            )

            if process.returncode:
                raise RuntimeError(
                    "Pinned-image source check failed: "
                    + process.stderr[-1000:]
                )

            result = json.loads(process.stdout.strip().splitlines()[-1])

            return dict(
                result,
                templateId=template_id,
                imageDigest=plan["imageDigest"],
            )

        finally:
            with contextlib.suppress(Exception):
                subprocess.run(
                    ["docker", "rm", "-f", helper],
                    capture_output=True,
                    timeout=20,
                )


_standard_source_previous_api = api


def api(payload):
    if payload.get("action") == "check-sources":
        return check_standard_sources(payload)

    return _standard_source_previous_api(payload)
