function buildCreateScript(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');

  return `
import base64
import fcntl
import json
import os
import re
import secrets
import socket
import subprocess
import time
import urllib.error
import urllib.request

P = json.loads(
    base64.b64decode("${encoded}").decode("utf-8")
)

INSTANCE_ID = P["id"]
IMAGE = P["digest"]
POSTGRES_TAG = P.get("postgresDigest") or ("postgres:16" if P["version"] == "20.0" else "postgres:15")
if P.get("postgresDigest") and not re.fullmatch(
    r"(?:docker.io/library/)?postgres@sha256:[a-f0-9]{64}", P["postgresDigest"]
):
    raise RuntimeError("Invalid PostgreSQL image digest.")

if not re.fullmatch(r"[a-f0-9-]{36}", INSTANCE_ID):
    raise RuntimeError("Invalid instance ID.")

if not re.fullmatch(
    r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
    IMAGE
):
    raise RuntimeError("Invalid Odoo image digest.")

PREFIX = "orbit-" + INSTANCE_ID.replace("-", "")[:16]
BASE = "/opt/orbit/instances/" + INSTANCE_ID
LOG_PATH = BASE + "/install.log"
MANIFEST_PATH = BASE + "/manifest.json"
CONFIG_PATH = BASE + "/odoo.conf"

NETWORK = PREFIX + "-network"
DATABASE = PREFIX + "-db"
APPLICATION = PREFIX + "-odoo"
DB_VOLUME = PREFIX + "-postgres"
DATA_VOLUME = PREFIX + "-data"

steps = []
reserved_sockets = []
lock_file = None
log = None
metadata = {}
error_message = ""
success = False

def run(label, arguments, timeout=120, input_text=None):
    log.write("\\n=== " + label + " ===\\n")
    log.flush()

    result = subprocess.run(
        arguments,
        input=input_text,
        text=True,
        stdout=log,
        stderr=subprocess.STDOUT,
        timeout=timeout
    )

    if result.returncode != 0:
        raise RuntimeError(
            label + " failed. See installation log."
        )

    steps.append(label)

def capture(arguments, timeout=30):
    result = subprocess.run(
        arguments,
        capture_output=True,
        text=True,
        timeout=timeout
    )

    if result.returncode != 0:
        raise RuntimeError(
            result.stderr.strip()[:2000]
            or "Docker operation failed."
        )

    return result.stdout.strip()

def private_file(filename, content, mode=0o600):
    fd = os.open(
        filename,
        os.O_WRONLY | os.O_CREAT | os.O_EXCL,
        mode
    )

    with os.fdopen(fd, "w") as file:
        file.write(content)

def write_manifest(status):
    metadata["status"] = status

    temporary = MANIFEST_PATH + ".tmp"

    fd = os.open(
        temporary,
        os.O_WRONLY | os.O_CREAT | os.O_TRUNC,
        0o600
    )

    with os.fdopen(fd, "w") as file:
        json.dump(metadata, file, indent=2)

    os.replace(temporary, MANIFEST_PATH)

def reserve_port():
    for port in range(8069, 10000):
        connection = socket.socket()

        try:
            connection.bind(("127.0.0.1", port))
            reserved_sockets.append(connection)
            return port
        except OSError:
            connection.close()

    raise RuntimeError("No available application port was found.")

try:
    if os.geteuid() != 0:
        raise RuntimeError("Instance creation requires root SSH access.")

    lock_file = open(
        "/run/lock/orbit-create-instance.lock", "w"
    )

    try:
        fcntl.flock(
            lock_file.fileno(),
            fcntl.LOCK_EX | fcntl.LOCK_NB
        )
    except BlockingIOError:
        raise RuntimeError(
            "Another instance installation is already running."
        )

    if os.path.exists(BASE):
        raise RuntimeError(
            "This instance directory already exists. "
            "Inspect the previous installation instead of overwriting it."
        )

    os.makedirs(BASE, mode=0o700)

    log_fd = os.open(
        LOG_PATH,
        os.O_WRONLY | os.O_CREAT | os.O_EXCL,
        0o600
    )

    log = os.fdopen(log_fd, "w", buffering=1)

    capture(["docker", "info", "--format", "{{.ServerVersion}}"])

    free_bytes = __import__("shutil").disk_usage("/").free

    if free_bytes < 10 * 1024**3:
        raise RuntimeError(
            "At least 10 GB free is required for a new test instance."
        )

    # Ensure the exact recorded Odoo image remains available.
    run(
        "Verify selected Odoo image",
        ["docker", "pull", IMAGE],
        timeout=1200
    )

    run(
        "Download PostgreSQL image",
         ["docker", "pull", POSTGRES_TAG],
        timeout=1200
    )

    postgres_image = json.loads(
        capture(["docker", "image", "inspect", POSTGRES_TAG])
    )[0]

    postgres_digest = next(
        (
            item
            for item in postgres_image.get("RepoDigests", [])
            if item.startswith("postgres@sha256:")
            or item.startswith(
                "docker.io/library/postgres@sha256:"
            )
        ),
        None
    )

    if not postgres_digest:
        raise RuntimeError(
            "Could not determine PostgreSQL image digest."
        )

    http_port = reserve_port()
    websocket_port = reserve_port()

    # Determine the Odoo image's actual runtime user/group.
    uid = int(capture([
        "docker", "run", "--rm",
        "--network", "none",
        "--entrypoint", "id",
        IMAGE, "-u", "odoo"
    ]))

    gid = int(capture([
        "docker", "run", "--rm",
        "--network", "none",
        "--entrypoint", "id",
        IMAGE, "-g", "odoo"
    ]))

    db_admin_password = secrets.token_hex(32)
    db_password = secrets.token_hex(32)

    private_file(
        BASE + "/postgres.env",
        "POSTGRES_USER=postgres\\n"
        "POSTGRES_DB=postgres\\n"
        "POSTGRES_PASSWORD=" + db_admin_password + "\\n"
    )

    configuration = (
        "[options]\\n"
        "admin_passwd = " + P["masterPassword"] + "\\n"
        "db_host = " + DATABASE + "\\n"
        "db_port = 5432\\n"
        "db_user = odoo\\n"
        "db_password = " + db_password + "\\n"
        "db_name = odoo\\n"
        "dbfilter = ^odoo$\\n"
        "list_db = False\\n"
        "data_dir = /var/lib/odoo\\n"
        "addons_path = /mnt/extra-addons\\n"
        "http_interface = 0.0.0.0\\n"
        "http_port = 8069\\n"
        "workers = 0\\n"
        "max_cron_threads = 1\\n"
        "proxy_mode = False\\n"
        "log_level = info\\n"
    )

    private_file(CONFIG_PATH, configuration, mode=0o640)
    os.chown(CONFIG_PATH, 0, gid)

    addons_path = BASE + "/extra-addons"
    os.mkdir(addons_path, mode=0o750)
    os.chown(addons_path, uid, gid)

    metadata = {
        "id": INSTANCE_ID,
        "name": P["name"],
        "version": P["version"],
        "odooDigest": IMAGE,
        "postgresDigest": postgres_digest,
        "httpPort": http_port,
        "websocketPort": websocket_port,
        "network": NETWORK,
        "applicationContainer": APPLICATION,
        "databaseContainer": DATABASE,
        "databaseVolume": DB_VOLUME,
        "dataVolume": DATA_VOLUME,
        "configPath": CONFIG_PATH,
        "addonsPath": addons_path,
        "adminLogin": P["adminLogin"],
        "createdAt": time.strftime(
            "%Y-%m-%dT%H:%M:%SZ", time.gmtime()
        )
    }

    write_manifest("installing")

    run(
        "Create isolated instance network",
        ["docker", "network", "create", "--internal", NETWORK]
    )

    run(
        "Create PostgreSQL storage",
        ["docker", "volume", "create", DB_VOLUME]
    )

    run(
        "Create Odoo filestore",
        ["docker", "volume", "create", DATA_VOLUME]
    )

    run(
        "Set filestore ownership",
        [
            "docker", "run", "--rm",
            "--network", "none",
            "--user", "0",
            "--entrypoint", "chown",
            "--volume", DATA_VOLUME + ":/var/lib/odoo",
            IMAGE,
            "-R", str(uid) + ":" + str(gid),
            "/var/lib/odoo"
        ]
    )

    run(
        "Start private PostgreSQL container",
        [
            "docker", "run", "-d",
            "--name", DATABASE,
            "--network", NETWORK,
            "--restart", "unless-stopped",
            "--env-file", BASE + "/postgres.env",
            "--volume",
            DB_VOLUME + ":/var/lib/postgresql/data",
            "--log-opt", "max-size=10m",
            "--log-opt", "max-file=3",
            postgres_digest
        ]
    )

    database_ready = False

    for attempt in range(90):
        try:
            result = subprocess.run(
                [
                    "docker", "exec", DATABASE,
                    "pg_isready",
                    "-h", "127.0.0.1",
                    "-p", "5432",
                    "-U", "postgres",
                    "-d", "postgres"
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10
            )

            if result.returncode == 0:
                result = subprocess.run(
                    [
                        "docker", "exec", DATABASE,
                        "psql",
                        "-U", "postgres",
                        "-d", "postgres",
                        "-v", "ON_ERROR_STOP=1",
                        "-At", "-c", "SELECT 1;"
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=10
                )

                if result.returncode == 0:
                    database_ready = True
                    break

        except subprocess.TimeoutExpired:
            pass

        time.sleep(2)

    if not database_ready:
        raise RuntimeError(
            "PostgreSQL did not finish initialization. "
            "Inspect the new database container logs."
        )

    # Generated hexadecimal password contains no SQL quote characters.
    role_sql = (
        "CREATE ROLE odoo WITH LOGIN CREATEDB "
        "NOSUPERUSER NOCREATEROLE PASSWORD '"
        + db_password + "';\\n"
    )

    run(
        "Create restricted Odoo database role",
        [
            "docker", "exec", "-i", DATABASE,
            "psql", "-v", "ON_ERROR_STOP=1",
            "-U", "postgres", "-d", "postgres"
        ],
        input_text=role_sql
    )

    run(
        "Create instance database",
        [
            "docker", "exec", DATABASE,
            "createdb", "-U", "postgres",
            "-O", "odoo", "odoo"
        ]
    )

    common_arguments = [
        "--network", NETWORK,
        "--volume", CONFIG_PATH + ":/etc/odoo/odoo.conf:ro",
        "--volume", DATA_VOLUME + ":/var/lib/odoo",
        "--volume", addons_path + ":/mnt/extra-addons:ro"
    ]

    run(
        "Initialize Odoo database without demo data",
        [
            "docker", "run", "--rm",
            "--name", PREFIX + "-initialize"
        ] + common_arguments + [
            "--entrypoint", "odoo",
            IMAGE,
            "-c", "/etc/odoo/odoo.conf",
            "-d", "odoo",
            "-i", "base",
            "--without-demo" if P["version"] in ("19.0", "20.0") else "--without-demo=all",
            "--stop-after-init",
            "--no-http"
        ],
        timeout=900
    )

    values = json.dumps({
        "login": P["adminLogin"],
        "password": P["adminPassword"]
    })

    admin_script = (
        "import json\\n"
        "values = json.loads(" + repr(values) + ")\\n"
        "env.ref('base.user_admin').write(values)\\n"
        "env.cr.commit()\\n"
    )

    run(
        "Set Odoo administrator credentials",
        [
            "docker", "run", "--rm", "-i",
            "--name", PREFIX + "-configure"
        ] + common_arguments + [
            "--entrypoint", "odoo",
            IMAGE,
            "shell",
            "-c", "/etc/odoo/odoo.conf",
            "-d", "odoo",
            "--no-http"
        ],
        timeout=120,
        input_text=admin_script
    )

    for connection in reserved_sockets:
        connection.close()

    reserved_sockets.clear()

    access_network = PREFIX + "-access"

    run(
        "Create application access network",
        ["docker", "network", "create", access_network]
    )

    application_arguments = common_arguments.copy()
    application_arguments[1] = access_network

    run(
        "Create Odoo application",
        [
            "docker", "create",
            "--name", APPLICATION,
            "--restart", "unless-stopped",
            "--publish",
            "127.0.0.1:" + str(http_port) + ":8069",
            "--publish",
            "127.0.0.1:" + str(websocket_port) + ":8072",
            "--log-opt", "max-size=10m",
            "--log-opt", "max-file=3"
        ] + application_arguments + [
            "--entrypoint", "odoo",
            IMAGE,
            "-c", "/etc/odoo/odoo.conf"
        ]
    )

    run(
        "Connect Odoo to private database network",
        ["docker", "network", "connect", NETWORK, APPLICATION]
    )

    run(
        "Start Odoo application",
        ["docker", "start", APPLICATION]
    )

    metadata["accessNetwork"] = access_network

    healthy = False

    for attempt in range(60):
        try:
            with urllib.request.urlopen(
                "http://127.0.0.1:"
                + str(http_port)
                + "/web/login?db=odoo",
                timeout=5
            ) as response:
                if response.status == 200:
                    healthy = True
                    break
        except Exception:
            pass

        time.sleep(2)

    if not healthy:
        raise RuntimeError(
            "Containers were created, but Odoo login health check failed. "
            "Resources have been preserved for inspection."
        )

    steps.append("Verify Odoo login page")
    write_manifest("ready")
    success = True

except Exception as error:
    error_message = str(error)

    if metadata:
        try:
            write_manifest("failed")
        except Exception:
            pass

finally:
    for connection in reserved_sockets:
        connection.close()

    if log:
        log.close()

    if lock_file:
        lock_file.close()

print(json.dumps({
    "success": success,
    "error": error_message,
    "steps": steps,
    "metadata": metadata,
    "logPath": LOG_PATH
}))
`;
}

module.exports = { buildCreateScript };
