import fcntl
import json
import re
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import os


def command(arguments, timeout=15):
    # Return at most 60 KB, including unusually long log lines.
    with tempfile.TemporaryFile() as output:
        try:
            result = subprocess.run(
                arguments,
                stdout=output,
                stderr=subprocess.STDOUT,
                timeout=timeout
            )
            code = result.returncode
        except subprocess.TimeoutExpired:
            return {
                "code": -1,
                "output": "Command timed out; refresh before retrying."
            }

        length = output.tell()
        output.seek(max(0, length - 60000))

        return {
            "code": code,
            "output": output.read().decode(
                "utf-8", errors="replace"
            ).strip()
        }


def state(name):
    result = command([
        "docker", "inspect",
        "--format", "{{json .State}}",
        name
    ])

    if result["code"] != 0:
        raise RuntimeError(
            result["output"] or "Container inspection failed."
        )

    data = json.loads(result["output"])

    return {
        "status": data.get("Status", "unknown"),
        "running": bool(data.get("Running")),
        "startedAt": data.get("StartedAt", ""),
        "exitCode": data.get("ExitCode"),
        "error": data.get("Error", "")
    }


def health(port):
    try:
        opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({})
        )

        with opener.open(
            "http://127.0.0.1:"
            + str(port)
            + "/web/login?db=odoo",
            timeout=4
        ) as response:
            return {
                "ok": response.status == 200,
                "status": response.status
            }

    except urllib.error.HTTPError as error:
        return {"ok": False, "status": error.code}
    except Exception:
        return {"ok": False, "status": None}


def main(payload):
    instance_id = payload["id"]
    action = payload.get("action", "")
    port = payload["httpPort"]

    if not re.fullmatch(r"[a-f0-9-]{36}", instance_id):
        raise RuntimeError("Invalid instance ID.")

    if action not in ("", "start", "stop", "restart"):
        raise RuntimeError("Unsupported action.")

    if not isinstance(port, int) or not 1 <= port <= 65535:
        raise RuntimeError("Invalid HTTP port.")

    prefix = "orbit-" + instance_id.replace("-", "")[:16]
    application = prefix + "-odoo"
    database = prefix + "-db"

    lock_file = None
    operation_error = ""

    try:
        if action:
            lock_file = open(
                "/run/lock/" + prefix + "-control.lock",
                "w"
            )

            try:
                fcntl.flock(
                    lock_file.fileno(),
                    fcntl.LOCK_EX | fcntl.LOCK_NB
                )
            except BlockingIOError:
                raise RuntimeError(
                    "Another action is running for this instance."
                )

        if action and os.path.exists(
            "/opt/orbit/instances/"
            + instance_id
            + "/delete-state.json"
        ):
            raise RuntimeError(
                "Instance deletion has started. "
                "Review remaining resources first."
            )

        if action in ("start", "restart") and os.path.exists(
            "/opt/orbit/instances/"
            + instance_id
            + "/module-upgrade-block.json"
        ):
            raise RuntimeError(
                "Module-upgrade maintenance or database recovery "
                "is active. Review the module upgrade before starting."
            )

        database_state = state(database)

        if action in ("start", "restart"):
            if not database_state["running"]:
                if action == "restart":
                    raise RuntimeError(
                        "Database is stopped. Use Start instead."
                    )

                result = command(
                    ["docker", "start", database],
                    45
                )

                if result["code"] != 0:
                    raise RuntimeError(result["output"])

            ready = False

            for attempt in range(15):
                result = command([
                    "docker", "exec", database,
                    "pg_isready",
                    "-U", "postgres",
                    "-d", "postgres"
                ], 5)

                if result["code"] == 0:
                    ready = True
                    break

                time.sleep(1)

            if not ready:
                raise RuntimeError(
                    "Database is not ready. No Odoo action was sent."
                )

        if action:
            arguments = ["docker", action]

            if action in ("stop", "restart"):
                arguments += ["--time", "30"]

            arguments.append(application)

            result = command(arguments, 60)

            if result["code"] != 0:
                operation_error = result["output"][:4000]

        application_state = state(application)
        database_state = state(database)

        login_health = {"ok": False, "status": None}

        if application_state["running"]:
            attempts = (
                10 if action in ("start", "restart") else 1
            )

            for attempt in range(attempts):
                login_health = health(port)

                if login_health["ok"]:
                    break

                if attempt + 1 < attempts:
                    time.sleep(2)

        logs = command([
            "docker", "logs",
            "--tail", "150",
            application
        ])

        db_logs = command([
            "docker", "logs",
            "--tail", "80",
            database
        ])

        return {
            "application": application_state,
            "database": database_state,
            "health": login_health,
            "logs": (
                logs["output"] if logs["code"] == 0 else ""
            ),
            "logsError": (
                logs["output"] if logs["code"] != 0 else ""
            ),
            "databaseLogs": (
                db_logs["output"] if db_logs["code"] == 0 else ""
            ),
            "databaseLogsError": (
                db_logs["output"] if db_logs["code"] != 0 else ""
            ),
            "operationError": operation_error
        }

    finally:
        if lock_file:
            lock_file.close()


# PAYLOAD is supplied by the JavaScript builder.
try:
    print(json.dumps({
        "success": True,
        "live": main(PAYLOAD)
    }))
except Exception as error:
    print(json.dumps({
        "success": False,
        "error": str(error)
    }))
