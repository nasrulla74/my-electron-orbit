function buildSetupScript(mode) {
  if (!["check", "prepare"].includes(mode)) {
    throw new Error("Unsupported setup operation.");
  }

  return `
import fcntl
import json
import os
import platform
import pwd
import shutil
import subprocess

MODE = ${JSON.stringify(mode)}
LOG_PATH = "/var/log/orbit-odoo16-setup.log"

PACKAGES = [
    "git",
    "ca-certificates",
    "build-essential",
    "pkg-config",
    "python3-dev",
    "python3-venv",
    "python3-pip",
    "libpq-dev",
    "libldap2-dev",
    "libsasl2-dev",
    "libssl-dev",
    "libffi-dev",
    "libxml2-dev",
    "libxslt1-dev",
    "libjpeg-dev",
    "zlib1g-dev",
    "libfreetype6-dev",
    "liblcms2-dev",
    "libwebp-dev",
    "libharfbuzz-dev",
    "libfribidi-dev",
    "postgresql",
    "postgresql-client",
    "unzip",
    "zip",
    "rsync"
]

def execute(arguments, timeout=15):
    return subprocess.run(
        arguments,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout
    )

def os_details():
    result = {}

    with open("/etc/os-release") as file:
        for line in file:
            if "=" in line:
                key, value = line.rstrip().split("=", 1)
                result[key] = value.strip('"')

    return result

def snapshot():
    operating_system = os_details()
    disk = shutil.disk_usage("/")

    memory_total = 0
    with open("/proc/meminfo") as file:
        for line in file:
            if line.startswith("MemTotal:"):
                memory_total = int(line.split()[1]) * 1024
                break

    units = execute([
        "systemctl",
        "list-unit-files",
        "--type=service",
        "--no-legend",
        "--no-pager"
    ])

    if units.returncode != 0:
        raise RuntimeError("Could not inspect existing services.")

    odoo_services = []

    for line in units.stdout.splitlines():
        fields = line.split()

        if fields and "odoo" in fields[0].lower():
            odoo_services.append(fields[0])

    clusters = ""

    if shutil.which("pg_lsclusters"):
        clusters = execute(["pg_lsclusters"]).stdout.strip()

    version = ""

    if shutil.which("psql"):
        version = execute(["psql", "--version"]).stdout.strip()

    account = None

    try:
        user = pwd.getpwnam("odoo16")
        account = {
            "name": user.pw_name,
            "home": user.pw_dir,
            "shell": user.pw_shell
        }
    except KeyError:
        pass

    return {
        "os": operating_system.get("PRETTY_NAME", ""),
        "osId": operating_system.get("ID", ""),
        "osVersion": operating_system.get("VERSION_ID", ""),
        "rootAccess": os.geteuid() == 0,
        "cores": os.cpu_count(),
        "memoryBytes": memory_total,
        "diskFreeBytes": disk.free,
        "pythonVersion": platform.python_version(),
        "odooServices": odoo_services,
        "postgresVersion": version,
        "postgresClusters": clusters,
        "account": account
    }

steps = []
success = False
error_message = ""
lock_file = None

try:
    info = snapshot()

    if MODE == "prepare":
        if not info["rootAccess"]:
            raise RuntimeError(
                "This setup stage requires an SSH connection as root."
            )

        if (
            info["osId"] != "ubuntu"
            or info["osVersion"] != "22.04"
        ):
            raise RuntimeError(
                "This installer supports Ubuntu 22.04 only."
            )

        if info["odooServices"]:
            raise RuntimeError(
                "Existing Odoo services were found. "
                "Automatic preparation is blocked for review."
            )

        if info["diskFreeBytes"] < 10 * 1024**3:
            raise RuntimeError(
                "At least 10 GB of free disk space is required "
                "for preparation. Migration may require much more."
            )

        account = info["account"]

        if account and account["home"] != "/opt/odoo16":
            raise RuntimeError(
                "An existing odoo16 account has a different home. "
                "Review it before continuing."
            )

        lock_file = open(
            "/run/lock/orbit-odoo16-prepare.lock", "w"
        )

        try:
            fcntl.flock(
                lock_file.fileno(),
                fcntl.LOCK_EX | fcntl.LOCK_NB
            )
        except BlockingIOError:
            raise RuntimeError(
                "Another Orbit preparation is already running."
            )

        environment = os.environ.copy()
        environment["DEBIAN_FRONTEND"] = "noninteractive"

        log_fd = os.open(
            LOG_PATH,
            os.O_WRONLY | os.O_CREAT | os.O_APPEND,
            0o600
        )

        os.fchmod(log_fd, 0o600)

        with os.fdopen(log_fd, "a", buffering=1) as log:
            def install_command(label, arguments, timeout):
                log.write("\\n=== " + label + " ===\\n")
                log.flush()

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

            install_command(
                "Refresh package lists",
                ["apt-get", "update"],
                300
            )

            install_command(
                "Install PostgreSQL and dependencies",
                ["apt-get", "install", "-y"] + PACKAGES,
                1500
            )

            if not account:
                install_command(
                    "Create dedicated Odoo user",
                    [
                        "useradd",
                        "--system",
                        "--user-group",
                        "--create-home",
                        "--home-dir", "/opt/odoo16",
                        "--shell", "/usr/sbin/nologin",
                        "odoo16"
                    ],
                    30
                )

            # Use the account's primary group, including on a retry.
            user = pwd.getpwnam("odoo16")

            install_command(
                "Create application directories",
                [
                    "install", "-d",
                    "-o", "odoo16",
                    "-g", str(user.pw_gid),
                    "-m", "750",
                    "/opt/odoo16/src",
                    "/opt/odoo16/custom-addons",
                    "/var/lib/odoo16",
                    "/var/log/odoo16"
                ],
                30
            )

            install_command(
                "Create private backup directory",
                [
                    "install", "-d",
                    "-o", "root",
                    "-g", "root",
                    "-m", "700",
                    "/var/backups/orbit/odoo16"
                ],
                30
            )

        info = snapshot()

        if not info["postgresVersion"]:
            raise RuntimeError(
                "Packages finished, but PostgreSQL verification failed."
            )

        if not info["account"]:
            raise RuntimeError("Odoo account verification failed.")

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
    "steps": steps,
    "error": error_message,
    "logPath": LOG_PATH if MODE == "prepare" else ""
}))
`;
}

module.exports = { buildSetupScript };