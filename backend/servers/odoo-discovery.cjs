const discoveryScript = `
import ast
import configparser
import json
import os
import re
import shlex
import subprocess

warnings = []

def command(args):
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=8
    )

    if result.returncode != 0:
        raise RuntimeError(
            result.stderr.strip() or "Command failed"
        )

    return result.stdout

def service_property(service, name):
    return command([
        "systemctl", "show", service,
        "--property=" + name,
        "--value",
        "--no-pager"
    ]).strip()

def executable_arguments(raw):
    # systemctl show formats ExecStart as:
    # { path=... ; argv[]=... ; ... }
    match = re.search(r"argv\\[\\]=(.*?)(?:\\s+;|$)", raw)

    if not match:
        return []

    try:
        return shlex.split(match.group(1))
    except ValueError:
        return []

def config_argument(arguments):
    for index, argument in enumerate(arguments):
        if argument in ("-c", "--config"):
            if index + 1 < len(arguments):
                return arguments[index + 1]

        if argument.startswith("--config="):
            return argument.split("=", 1)[1]

    return ""

def detect_version(arguments, working_directory):
    candidates = []

    for argument in arguments:
        if os.path.basename(argument) in ("odoo", "odoo-bin"):
            executable = argument

            if not os.path.isabs(executable):
                executable = os.path.join(
                    working_directory or "/",
                    executable
                )

            base = os.path.dirname(executable)

            candidates.extend([
                os.path.join(base, "odoo", "release.py"),
                os.path.join(base, "release.py")
            ])

            if executable == "/usr/bin/odoo":
                candidates.append(
                    "/usr/lib/python3/dist-packages/odoo/release.py"
                )

    for candidate in candidates:
        try:
            with open(candidate, encoding="utf-8") as file:
                source = file.read(262144)

            tree = ast.parse(source)

            for node in tree.body:
                if not isinstance(node, ast.Assign):
                    continue

                names = [
                    target.id
                    for target in node.targets
                    if isinstance(target, ast.Name)
                ]

                if "version_info" in names:
                    value = ast.literal_eval(node.value)

                    if (
                        isinstance(value, (tuple, list))
                        and len(value) >= 2
                    ):
                        return str(value[0]) + "." + str(value[1])

        except Exception:
            continue

    return "Unknown"

listing = command([
    "systemctl", "list-units",
    "--all",
    "--type=service",
    "--plain",
    "--no-legend",
    "--no-pager"
])

services = []

for line in listing.splitlines():
    fields = line.split()

    if not fields:
        continue

    service = fields[0]

    if (
        service.endswith(".service")
        and "odoo" in line.lower()
        and re.fullmatch(r"[A-Za-z0-9_.@:-]+", service)
    ):
        services.append(service)

instances = []

for service in sorted(set(services))[:40]:
    try:
        state = service_property(service, "ActiveState")
        description = service_property(service, "Description")
        run_user = service_property(service, "User")
        working_directory = service_property(
            service, "WorkingDirectory"
        )
        exec_start = service_property(service, "ExecStart")

        arguments = executable_arguments(exec_start)

        config_path = config_argument(arguments)

        if config_path and not os.path.isabs(config_path):
            config_path = os.path.join(
                working_directory or "/",
                config_path
            )

        details = {
            "service": service,
            "description": description,
            "status": state,
            "runUser": run_user or "root",
            "workingDirectory": working_directory,
            "configPath": config_path,
            "version": detect_version(
                arguments,
                working_directory
            ),
            "port": "",
            "workers": "",
            "addonsPath": "",
            "databaseHost": "",
            "databasePort": "",
            "databaseName": "",
            "edition": "Unknown",
            "warning": ""
        }

        if config_path:
            try:
                parser = configparser.ConfigParser(
                    interpolation=None,
                    strict=False
                )

                with open(config_path, encoding="utf-8") as file:
                    parser.read_file(file)

                if parser.has_section("options"):
                    options = parser["options"]

                    # Deliberately return only selected non-secret fields.
                    details["port"] = options.get(
                        "http_port",
                        options.get("xmlrpc_port", "8069")
                    )
                    details["workers"] = options.get("workers", "0")
                    details["addonsPath"] = options.get(
                        "addons_path", ""
                    )
                    details["databaseHost"] = options.get(
                        "db_host", ""
                    )
                    details["databasePort"] = options.get(
                        "db_port", ""
                    )
                    details["databaseName"] = options.get(
                        "db_name", ""
                    )

                    addon_paths = [
                        item.strip()
                        for item in details["addonsPath"].split(",")
                        if item.strip()
                    ]

                    if any(
                        os.path.isdir(
                            os.path.join(item, "web_enterprise")
                        )
                        for item in addon_paths
                    ):
                        details["edition"] = (
                            "Enterprise addons detected"
                        )

                else:
                    details["warning"] = (
                        "Configuration has no [options] section."
                    )

            except PermissionError:
                details["warning"] = (
                    "SSH user cannot read this configuration file."
                )
            except Exception:
                details["warning"] = (
                    "Configuration could not be read."
                )
        else:
            details["warning"] = (
                "No explicit configuration path found in ExecStart."
            )

        instances.append(details)

    except Exception as error:
        warnings.append(service + ": " + str(error))

print(json.dumps({
    "instances": instances,
    "warnings": warnings,
    "limited": len(set(services)) > 40
}))
`;

module.exports = { discoveryScript };