import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
import uuid


def command(args, timeout=45):
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=timeout
    )

    if result.returncode:
        raise RuntimeError(
            "Command failed: "
            + " ".join(args[:3])
            + ". "
            + result.stderr[-800:]
        )

    return result.stdout


def read(path):
    if path.is_symlink():
        raise RuntimeError(
            "Refusing a symbolic link: " + str(path)
        )

    return (
        json.loads(path.read_text())
        if path.is_file()
        else {}
    )


def write(path, data):
    path.parent.mkdir(
        parents=True,
        exist_ok=True,
        mode=0o700
    )

    temporary = path.with_suffix(".tmp")

    fd = os.open(
        temporary,
        os.O_WRONLY | os.O_CREAT |
        os.O_TRUNC | os.O_NOFOLLOW,
        0o600
    )

    with os.fdopen(fd, "w") as stream:
        json.dump(data, stream)

    os.replace(temporary, path)


def inspect(kind, name):
    result = subprocess.run(
        ["docker", kind, "inspect", name],
        capture_output=True,
        text=True,
        timeout=20
    )

    if result.returncode:
        message = result.stderr.lower()

        if "no such" in message or "not found" in message:
            return None

        raise RuntimeError(
            "Could not inspect "
            + name
            + ". Check Docker before retrying."
        )

    return json.loads(result.stdout)[0]


def active(unit):
    result = subprocess.run(
        [
            "systemctl", "show", unit,
            "--property=ActiveState", "--value"
        ],
        capture_output=True,
        text=True,
        timeout=15
    )

    if (
        result.returncode
        and "not found" not in result.stderr
        and "could not be found" not in result.stderr
    ):
        raise RuntimeError(
            "Could not check service: " + unit
        )

    return result.stdout.strip() in (
        "active", "activating",
        "deactivating", "reloading"
    )
def domain_route(identifier):
    base = Path("/opt/orbit/instances") / identifier
    folder = base / "domain"

    if folder.is_symlink():
        raise RuntimeError(
            "The domain directory is an unexpected link."
        )

    for status in (folder / "jobs").glob(
        "*/status.json"
    ):
        if read(status).get("state") in (
            "queued",
            "running"
        ):
            raise RuntimeError(
                "A domain operation is active or unconfirmed. "
                "Open Domain and refresh its status "
                "before deleting."
            )

    filename = (
        "orbit-domain-"
        + identifier.replace("-", "")
        + ".conf"
    )

    available = (
        Path("/etc/nginx/sites-available")
        / filename
    )

    enabled = (
        Path("/etc/nginx/sites-enabled")
        / filename
    )

    if (
        available.is_symlink()
        or (
            available.exists()
            and not available.read_text().startswith(
                "# Orbit domain " + identifier + "\n"
            )
        )
    ):
        raise RuntimeError(
            "The Nginx configuration "
            "is not owned by this instance."
        )

    linked = (
        enabled.exists()
        or enabled.is_symlink()
    )

    if linked and (
        not enabled.is_symlink()
        or os.readlink(enabled) != str(available)
    ):
        raise RuntimeError(
            "The Nginx route is not owned by this instance."
        )

    settings = read(folder / "settings.json")

    return {
        "domain": settings.get("domain", ""),
        "enabled": linked,
        "configSha": (
            hashlib.sha256(
                available.read_bytes()
            ).hexdigest()
            if available.exists()
            else ""
        )
    }


def remove_domain_route(identifier):
    route = domain_route(identifier)

    filename = (
        "orbit-domain-"
        + identifier.replace("-", "")
        + ".conf"
    )

    available = (
        Path("/etc/nginx/sites-available")
        / filename
    )

    enabled = (
        Path("/etc/nginx/sites-enabled")
        / filename
    )

    if route["enabled"]:
        enabled.unlink()

        try:
            command(["nginx", "-t"])

            if active("nginx.service"):
                command([
                    "systemctl",
                    "reload",
                    "nginx"
                ])

        except Exception:
            enabled.symlink_to(available)

            try:
                command(["nginx", "-t"])

                if active("nginx.service"):
                    command([
                        "systemctl",
                        "reload",
                        "nginx"
                    ])
            except Exception:
                pass

            raise RuntimeError(
                "The HTTPS route could not be removed. "
                "Inspect Nginx before retrying; "
                "instance containers were kept."
            )

    path = (
        Path("/opt/orbit/instances")
        / identifier
        / "domain"
        / "settings.json"
    )

    if path.exists():
        settings = read(path)
        settings.update(enabled=False)
        write(path, settings)

def plan(identifier, name, remove_data):
    prefix = "orbit-" + identifier.replace("-", "")[:16]
    base = Path("/opt/orbit/instances") / identifier

    for status in (base / "addon-jobs").glob("*/status.json"):
        if read(status).get("state") in ("queued", "running"):
            raise RuntimeError(
                "An addon operation is pending. Wait before deleting."
            )

    if base.is_symlink():
        raise RuntimeError(
            "Refusing an instance directory symlink."
        )

    for other in base.parent.glob("*"):
        if (
            other.name != identifier
            and other.name.replace("-", "")[:16]
            == identifier.replace("-", "")[:16]
        ):
            raise RuntimeError(
                "Another installation shares this Docker prefix. "
                "Inspect manually."
            )

    manifest = read(base / "manifest.json")
    receipt = read(base / "delete-state.json")

    if manifest and (
        manifest.get("id") != identifier
        or manifest.get("name") != name
    ):
        raise RuntimeError(
            "Instance manifest identity does not match. "
            "Nothing was removed."
        )

    if receipt and receipt.get("id") != identifier:
        raise RuntimeError(
            "Deletion receipt identity mismatch."
        )

    containers, networks, volumes = [], [], []

    expected_volumes = {
        prefix + "-data",
        prefix + "-postgres"
    }

    for suffix, volume, destination in (
        ("-odoo", "-data", "/var/lib/odoo"),
        ("-db", "-postgres", "/var/lib/postgresql/data")
    ):
        item = inspect("container", prefix + suffix)

        if not item:
            continue

        if not manifest:
            raise RuntimeError(
                "Manifest missing while containers exist. "
                "Inspect this installation manually."
            )

        mounts = item.get("Mounts", [])

        if not any(
            mount.get("Name") == prefix + volume
            and mount.get("Destination") == destination
            for mount in mounts
        ):
            raise RuntimeError(
                "Container storage ownership mismatch: "
                + prefix + suffix
            )

        if any(
            mount.get("Type") == "volume"
            and mount.get("Name") not in expected_volumes
            for mount in mounts
        ):
            raise RuntimeError(
                "Unexpected shared volume found. "
                "Inspect before deletion."
            )

        if suffix == "-odoo" and not any(
            mount.get("Source") == str(base / "odoo.conf")
            and mount.get("Destination")
            == "/etc/odoo/odoo.conf"
            for mount in mounts
        ):
            raise RuntimeError(
                "Odoo configuration ownership mismatch."
            )

        containers.append({
            "name": prefix + suffix,
            "identity": item["Id"]
        })

    owned_ids = {
        item["identity"] for item in containers
    }

    for suffix in ("-network", "-access"):
        item = inspect("network", prefix + suffix)

        if not item:
            continue

        if not manifest or any(
            key not in owned_ids
            for key in item.get("Containers", {})
        ):
            raise RuntimeError(
                "Network has unverified or shared users: "
                + prefix + suffix
            )

        networks.append({
            "name": prefix + suffix,
            "identity": item["Id"]
        })

    for volume in sorted(expected_volumes):
        item = inspect("volume", volume)

        if not item:
            continue

        if not manifest:
            raise RuntimeError(
                "Manifest missing while storage exists. "
                "Nothing was removed."
            )

        users = command([
            "docker", "ps", "-aq", "--no-trunc",
            "--filter", "volume=" + volume
        ]).split()

        if any(user not in owned_ids for user in users):
            raise RuntimeError(
                "Storage is used by another container: "
                + volume
            )

        volumes.append({
            "name": volume,
            "identity": (
                item.get("CreatedAt", "")
                + "|"
                + item.get("Mountpoint", "")
            )
        })

    units = [
        prefix + "-backup.timer",
        prefix + "-backup.service"
    ]

    for suffix in ("-http", "-ws"):
        units += [
            prefix + suffix + ".socket",
            prefix + suffix + ".service"
        ]

    unit_hashes = {}

    for unit in units:
        path = Path("/etc/systemd/system") / unit

        if path.is_symlink():
            raise RuntimeError(
                "Unverified service link: " + unit
            )

        if not path.exists():
            continue

        content = path.read_text()

        if unit.endswith("-backup.service"):
            valid = (
                str(base / "backup-schedule" / "worker.py")
                in content
            )

        elif unit.endswith("-backup.timer"):
            valid = (
                "Unit=" + prefix + "-backup.service"
                in content
            )

        else:
            valid = (
                manifest.get("isolatedRestore")
                and unit.rsplit(".", 1)[0]
                in manifest.get("proxySockets", [])
            )

            if valid and unit.endswith(".socket"):
                port = (
                    manifest.get("httpPort")
                    if "-http." in unit
                    else manifest.get("websocketPort")
                )

                valid = (
                    "ListenStream=127.0.0.1:"
                    + str(port) + "\n"
                    in content
                )

            elif valid:
                valid = (
                    "systemd-socket-proxyd "
                    + str(manifest.get("staticIP"))
                    + ":"
                    in content
                )

        if not valid:
            raise RuntimeError(
                "Service identity does not match "
                "the installation: " + unit
            )

        unit_hashes[unit] = hashlib.sha256(
            content.encode()
        ).hexdigest()

    if active(prefix + "-backup.service"):
        raise RuntimeError(
            "A scheduled backup is starting. "
            "Wait for it to finish."
        )

    for status in (base / "backup-jobs").glob(
        "*/status.json"
    ):
        record = read(status)

        unit = (
            "orbit-backup-"
            + str(uuid.UUID(status.parent.name)).replace("-", "")
            + ".service"
        )

        if (
            record.get("state") in ("queued", "running")
            or active(unit)
        ):
            raise RuntimeError(
                "A backup is active or unconfirmed. "
                "Resolve it before deleting."
            )

    for status in (base / "offsite-r2").glob(
        "*/status.json"
    ):
        record = read(status)

        if record.get("state") in ("queued", "running"):
            raise RuntimeError(
                "An R2 operation is active or unconfirmed. "
                "Wait before deleting."
            )

    for spec_path in Path(
        "/opt/orbit/restore-jobs"
    ).glob("*/spec.json"):
        spec = read(spec_path)

        if identifier in (
            spec.get("sourceId"),
            spec.get("targetId")
        ):
            state = read(
                spec_path.parent / "status.json"
            ).get("state")

            if state in ("queued", "running"):
                raise RuntimeError(
                    "A restore uses this instance. "
                    "Wait before deleting."
                )

    result = {
        "id": identifier,
        "name": name,
        "containers": containers,
        "networks": networks,
        "volumes": volumes,
        "removeData": remove_data,
        "units": units,
        "unitHashes": unit_hashes,
        "alreadyDeleted": (
            receipt.get("state") == "completed"
        ),
        "preserved": [
            "Local backup archives",
            "R2 snapshots and recovery credentials",
            "Backup and restore history",
            "Configuration and addon source files",
            "Shared Docker images"
        ]
    }
    result["domainRoute"] = domain_route(identifier)
    result["fingerprint"] = hashlib.sha256(
        json.dumps(result, sort_keys=True).encode()
    ).hexdigest()

    return result


def main(payload):
    if os.geteuid() != 0:
        raise RuntimeError(
            "Instance deletion requires root SSH access."
        )

    identifier = str(uuid.UUID(payload["id"]))

    if (
        identifier != payload["id"]
        or not isinstance(payload.get("removeData"), bool)
    ):
        raise RuntimeError("Invalid deletion input.")

    prefix = "orbit-" + identifier.replace("-", "")[:16]
    locks = []

    try:
        for filename in (
            "orbit-domains",
            "orbit-create-instance",
            "orbit-restore",
            prefix + "-addons",
            prefix + "-control",
            prefix + "-archives",
            "orbit-r2-" + identifier,
            prefix + "-schedule"
        ):
            lock = open(
                "/run/lock/" + filename + ".lock",
                "a"
            )

            locks.append(lock)

            try:
                fcntl.flock(
                    lock.fileno(),
                    fcntl.LOCK_EX | fcntl.LOCK_NB
                )
            except BlockingIOError:
                raise RuntimeError(
                    "A server operation is running. "
                    "Wait, then refresh the deletion review."
                )

        review = plan(
            identifier,
            payload["name"],
            payload["removeData"]
        )

        if payload["action"] == "plan":
            return review

        if (
            payload["action"] != "delete"
            or payload.get("confirmation") != payload["name"]
        ):
            raise RuntimeError(
                "Type the exact instance name "
                "to confirm deletion."
            )

        if review["fingerprint"] != payload.get("fingerprint"):
            raise RuntimeError(
                "Resources changed. Refresh the deletion "
                "review before proceeding."
            )

        if review["alreadyDeleted"]:
            return read(
                Path("/opt/orbit/instances")
                / identifier
                / "delete-state.json"
            )

        base = Path("/opt/orbit/instances") / identifier

        receipt = {
            "id": identifier,
            "name": payload["name"],
            "state": "deleting",
            "removeData": payload["removeData"],
            "reviewed": review,
            "startedAt": time.time()
        }

        write(base / "delete-state.json", receipt)

        for relative in (
            "backup-schedule/settings.json",
            "offsite-r2/settings.json"
        ):
            path = base / relative

            if path.exists():
                settings = read(path)
                settings["enabled"] = False
                write(path, settings)

        remove_domain_route(identifier)
        for unit in review["units"]:
            path = Path("/etc/systemd/system") / unit

            if path.is_file():
                if unit.endswith((".socket", ".timer")):
                    command([
                        "systemctl", "disable", "--now", unit
                    ])
                else:
                    command(["systemctl", "stop", unit])

                path.unlink()

        command(["systemctl", "daemon-reload"])

        for item in review["containers"]:
            command([
                "docker", "container", "stop",
                "--time", "30", item["identity"]
            ], 45)

            command([
                "docker", "container", "rm",
                item["identity"]
            ])

        for item in review["networks"]:
            command([
                "docker", "network", "rm",
                item["identity"]
            ])

        if payload["removeData"]:
            for item in review["volumes"]:
                command([
                    "docker", "volume", "rm",
                    item["name"]
                ])

        manifest = read(base / "manifest.json") or {
            "id": identifier,
            "name": payload["name"]
        }

        manifest.update(
            status="deleted",
            deletedAt=time.time()
        )

        write(base / "manifest.json", manifest)

        receipt.update(
            state="completed",
            completedAt=time.time()
        )

        write(base / "delete-state.json", receipt)

        return receipt

    finally:
        for lock in reversed(locks):
            lock.close()


if __name__ == "__main__":
    try:
        print(json.dumps({
            "success": True,
            "data": main(PAYLOAD)
        }))
    except Exception as error:
        print(json.dumps({
            "success": False,
            "error": str(error)
        }))