function buildOdooScript(service, action = "") {
  if (!/^[A-Za-z0-9_.@:-]+\.service$/.test(service)) {
    throw new Error("Invalid Odoo service name.");
  }

  if (!["", "start", "stop", "restart"].includes(action)) {
    throw new Error("Unsupported service action.");
  }

  // Both values are validated above before inclusion.
  return `
import json
import os
import subprocess

SERVICE = ${JSON.stringify(service)}
ACTION = ${JSON.stringify(action)}

def execute(arguments, timeout=8):
    try:
        result = subprocess.run(
            arguments,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout
        )

        return {
            "code": result.returncode,
            "stdout": result.stdout,
            "stderr": result.stderr
        }

    except subprocess.TimeoutExpired:
        return {
            "code": -1,
            "stdout": "",
            "stderr": "The command timed out. Check service status before retrying."
        }

operation_error = ""

if ACTION:
    arguments = ["systemctl", ACTION, SERVICE]

    if os.geteuid() != 0:
        # Never wait for an interactive sudo password.
        arguments = ["sudo", "-n"] + arguments

    operation = execute(arguments, timeout=25)

    if operation["code"] != 0:
        operation_error = (
            operation["stderr"].strip()
            or operation["stdout"].strip()
            or "Service operation failed."
        )[:4000]

status = execute([
    "systemctl", "show", SERVICE,
    "--no-pager",
    "--property=Id",
    "--property=Description",
    "--property=LoadState",
    "--property=ActiveState",
    "--property=SubState",
    "--property=MainPID",
    "--property=User",
    "--property=ActiveEnterTimestamp",
    "--property=Result"
])

properties = {}

if status["code"] == 0:
    for line in status["stdout"].splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            properties[key] = value

logs = execute([
    "journalctl",
    "--unit=" + SERVICE,
    "--lines=100",
    "--no-pager",
    "--output=short-iso"
])

print(json.dumps({
    "service": SERVICE,
    "properties": properties,
    "statusError": (
        status["stderr"].strip()
        if status["code"] != 0 else ""
    ),
    "logs": logs["stdout"][-60000:],
    "logsWarning": logs["stderr"].strip()[:4000],
    "operationError": operation_error,
    "action": ACTION
}))
`;
}

module.exports = { buildOdooScript };