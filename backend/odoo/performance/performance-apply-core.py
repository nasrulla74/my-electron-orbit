import configparser
import contextlib
import fcntl
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import time
import uuid


def pa_write(path, content, mode=0o600, owner=None):
    if path.is_symlink():
        raise RuntimeError("Unexpected configuration link.")

    fd, temporary = tempfile.mkstemp(dir=str(path.parent))

    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            os.fchmod(stream.fileno(), mode)

            if owner is not None:
                os.fchown(stream.fileno(), *owner)

            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())

        os.replace(temporary, path)

        directory = os.open(
            path.parent, os.O_RDONLY | os.O_DIRECTORY
        )

        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def pa_read(path):
    if path.is_symlink():
        raise RuntimeError("Unexpected job file link.")

    return json.loads(path.read_text()) if path.is_file() else {}


def pa_status(job, **values):
    current = pa_read(job / "status.json")
    current.update(values)
    pa_write(job / "status.json", json.dumps(current))
    return current


def pa_paths(job):
    identifier = str(uuid.UUID(job.parent.parent.name))
    operation = str(uuid.UUID(job.name))
    base = Path("/opt/orbit/instances") / identifier

    if job != base / "performance-jobs" / operation:
        raise RuntimeError("Invalid performance job location.")

    if any(
        path.is_symlink()
        for path in (base, job.parent, job)
    ):
        raise RuntimeError("Unexpected performance job link.")

    return base


@contextlib.contextmanager
def pa_locks(base):
    prefix = "orbit-" + base.name.replace("-", "")[:16]

    with contextlib.ExitStack() as stack:
        for name in (
            "orbit-domains",
            prefix + "-addons",
            prefix + "-control"
        ):
            stream = stack.enter_context(
                open("/run/lock/" + name + ".lock", "a")
            )

            deadline = time.monotonic() + 30

            while True:
                try:
                    fcntl.flock(
                        stream.fileno(),
                        fcntl.LOCK_EX | fcntl.LOCK_NB
                    )
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise RuntimeError(
                            "Another instance or domain operation "
                            "is running."
                        )
                    time.sleep(0.1)

        yield


def pa_command(arguments, label, timeout=60):
    result = subprocess.run(
        arguments,
        capture_output=True,
        text=True,
        timeout=timeout
    )

    if result.returncode:
        raise RuntimeError(
            label + " failed. Review the VPS service logs."
        )

    return result.stdout


def pa_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def pa_capture(path, new_text):
    if path.is_symlink():
        raise RuntimeError("Unexpected configuration link.")

    info = path.stat()

    return dict(
        path=str(path),
        previous=path.read_text(),
        new=new_text,
        mode=stat.S_IMODE(info.st_mode),
        owner=[info.st_uid, info.st_gid]
    )


def pa_container(manifest):
    info = json.loads(pa_command(
        ["docker", "inspect", manifest["applicationContainer"]],
        "Inspect Odoo",
        20
    ))[0]

    if not info["State"]["Running"]:
        raise RuntimeError(
            "Start Odoo before applying performance settings."
        )

    bindings = info.get(
        "NetworkSettings", {}
    ).get("Ports", {})

    for key, port in (
        ("8069/tcp", manifest["httpPort"]),
        ("8072/tcp", manifest["websocketPort"])
    ):
        rows = bindings.get(key) or []

        if not rows or any(
            row.get("HostIp") not in ("127.0.0.1", "::1")
            for row in rows
        ):
            raise RuntimeError(
                "Odoo requires loopback-only HTTP "
                "and WebSocket port mappings."
            )

        if not any(
            row.get("HostIp") == "127.0.0.1"
            and row.get("HostPort") == str(port)
            for row in rows
        ):
            raise RuntimeError(
                "The recorded Docker port mapping is missing."
            )

    expected_config = str(
        Path("/opt/orbit/instances")
        / manifest["id"]
        / "odoo.conf"
    )

    if not any(
        mount.get("Source") == expected_config
        and mount.get("Destination") == "/etc/odoo/odoo.conf"
        and mount.get("RW") is False
        for mount in info.get("Mounts", [])
    ):
        raise RuntimeError("Unexpected Odoo configuration mount.")

    return info


def pa_probe(port, domain=None):
    connection = http.client.HTTPConnection(
        "127.0.0.1", port, timeout=3
    )

    if domain:
        raw = socket.create_connection(
            ("127.0.0.1", port), timeout=3
        )
        connection.sock = ssl.create_default_context().wrap_socket(
            raw, server_hostname=domain
        )

    try:
        connection.request(
            "GET",
            "/web/login?db=odoo",
            headers={"Host": domain or "127.0.0.1"}
        )

        response = connection.getresponse()
        response.read()
        return response.status == 200

    finally:
        connection.close()


def pa_wait(manifest, workers, domain=None):
    deadline = time.monotonic() + 90

    while time.monotonic() < deadline:
        try:
            port = 443 if domain else manifest["httpPort"]

            if pa_probe(port, domain):
                if workers:
                    with socket.create_connection(
                        ("127.0.0.1", manifest["websocketPort"]),
                        timeout=3
                    ):
                        pass

                return

        except (OSError, http.client.HTTPException):
            pass

        time.sleep(1)

    raise RuntimeError(
        "Odoo login or evented-listener health check failed."
    )
