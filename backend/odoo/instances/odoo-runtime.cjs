const availableVersions = ['16.0', '17.0', '18.0', '19.0', '20.0'];

function buildRuntimeScript(mode, version = '') {
  if (!['check', 'install', 'image'].includes(mode)) {
    throw new Error('Unsupported runtime operation.');
  }

  if (mode === 'image' && !availableVersions.includes(version)) {
    throw new Error('Choose a version from the catalogue.');
  }

  return `
import fcntl
import json
import os
import platform
import shutil
import subprocess

MODE = ${JSON.stringify(mode)}
VERSION = ${JSON.stringify(version)}
LOG_PATH = "/var/log/orbit-docker-setup.log"

steps = []
error_message = ""
success = False
image_result = None
lock_file = None

def execute(arguments, timeout=15):
    return subprocess.run(
        arguments,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout
    )

def operating_system():
    result = {}

    with open("/etc/os-release") as file:
        for line in file:
            if "=" in line:
                key, value = line.rstrip().split("=", 1)
                result[key] = value.strip('"')

    return result

def snapshot():
    operating = operating_system()
    disk = shutil.disk_usage("/")

    memory = 0

    with open("/proc/meminfo") as file:
        for line in file:
            if line.startswith("MemTotal:"):
                memory = int(line.split()[1]) * 1024
                break

    docker_installed = shutil.which("docker") is not None
    docker_ready = False
    docker_version = ""
    docker_error = ""

    if docker_installed:
        result = execute([
            "docker", "version",
            "--format", "{{.Server.Version}}"
        ])

        docker_ready = result.returncode == 0
        docker_version = (
            result.stdout.strip() if docker_ready else ""
        )
        docker_error = (
            result.stderr.strip()[:2000]
            if not docker_ready else ""
        )

    return {
        "os": operating.get("PRETTY_NAME", ""),
        "osId": operating.get("ID", ""),
        "osVersion": operating.get("VERSION_ID", ""),
        "rootAccess": os.geteuid() == 0,
        "architecture": platform.machine(),
        "cores": os.cpu_count(),
        "memoryBytes": memory,
        "diskFreeBytes": disk.free,
        "dockerInstalled": docker_installed,
        "dockerReady": docker_ready,
        "dockerVersion": docker_version,
        "dockerError": docker_error
    }

def acquire_lock():
    global lock_file

    lock_file = open(
        "/run/lock/orbit-odoo-runtime.lock", "w"
    )

    try:
        fcntl.flock(
            lock_file.fileno(),
            fcntl.LOCK_EX | fcntl.LOCK_NB
        )
    except BlockingIOError:
        raise RuntimeError(
            "Another Orbit runtime operation is running."
        )

def logged_command(log, label, arguments, timeout):
    log.write("\\n=== " + label + " ===\\n")
    log.flush()

    environment = os.environ.copy()
    environment["DEBIAN_FRONTEND"] = "noninteractive"

    result = subprocess.run(
        arguments,
        stdout=log,
        stderr=subprocess.STDOUT,
        env=environment,
        timeout=timeout
    )

    if result.returncode != 0:
        raise RuntimeError(
            label + " failed. See " + LOG_PATH
        )

    steps.append(label)

try:
    info = snapshot()

    if MODE != "check":
        if not info["rootAccess"]:
            raise RuntimeError(
                "Runtime setup currently requires an SSH connection as root."
            )

        if (
            info["osId"] != "ubuntu"
            or info["osVersion"] != "22.04"
        ):
            raise RuntimeError(
                "This setup implementation supports Ubuntu 22.04."
            )

        acquire_lock()

        log_fd = os.open(
            LOG_PATH,
            os.O_WRONLY | os.O_CREAT | os.O_APPEND,
            0o600
        )

        os.fchmod(log_fd, 0o600)

        with os.fdopen(log_fd, "a", buffering=1) as log:
            if MODE == "install":
                if not info["dockerInstalled"]:
                    # Avoid replacing a separate existing container runtime.
                    if shutil.which("containerd") or shutil.which("podman"):
                        raise RuntimeError(
                            "Another container runtime was found. "
                            "Review it before installing Docker."
                        )

                    logged_command(
                        log,
                        "Refresh package lists",
                        ["apt-get", "update"],
                        300
                    )

                    logged_command(
                        log,
                        "Install Docker",
                        ["apt-get", "install", "-y", "docker.io"],
                        1500
                    )
                else:
                    steps.append(
                        "Existing Docker installation preserved"
                    )

                logged_command(
                    log,
                    "Enable and start Docker",
                    ["systemctl", "enable", "--now", "docker"],
                    90
                )

                info = snapshot()

                if not info["dockerReady"]:
                    raise RuntimeError(
                        "Docker was installed but its daemon is unavailable."
                    )

            if MODE == "image":
                if not info["dockerReady"]:
                    raise RuntimeError(
                        "Install or start Docker first."
                    )

                if info["diskFreeBytes"] < 5 * 1024**3:
                    raise RuntimeError(
                        "At least 5 GB free is required before downloading. "
                        "Instances and backups require additional space."
                    )

                image_name = "odoo:" + VERSION

                logged_command(
                    log,
                    "Download official Odoo " + VERSION + " image",
                    ["docker", "pull", image_name],
                    1500
                )

                inspection = execute([
                    "docker", "image", "inspect", image_name
                ])

                if inspection.returncode != 0:
                    raise RuntimeError(
                        "The downloaded image could not be inspected."
                    )

                image = json.loads(inspection.stdout)[0]

                if image.get("Os") != "linux":
                    raise RuntimeError(
                        "The selected image is not a Linux image."
                    )

                digests = image.get("RepoDigests", [])

                digest = next(
                    (
                        item for item in digests
                        if item.startswith("odoo@sha256:")
                        or item.startswith(
                            "docker.io/library/odoo@sha256:"
                        )
                    ),
                    None
                )

                if not digest:
                    raise RuntimeError(
                        "No official repository digest was returned."
                    )

                image_result = {
                    "version": VERSION,
                    "tag": image_name,
                    "digest": digest,
                    "imageId": image.get("Id", ""),
                    "architecture": image.get("Architecture", ""),
                    "sizeBytes": image.get("Size", 0)
                }

                steps.append("Record immutable image digest")
                info = snapshot()

    success = True

except Exception as error:
    error_message = str(error)

    try:
        info = snapshot()
    except Exception:
        info = {}

finally:
    if lock_file:
        lock_file.close()

print(json.dumps({
    "success": success,
    "mode": MODE,
    "info": info,
    "image": image_result,
    "steps": steps,
    "error": error_message,
    "logPath": LOG_PATH if MODE != "check" else ""
}))
`;
}

module.exports = {
  availableVersions,
  buildRuntimeScript,
};
