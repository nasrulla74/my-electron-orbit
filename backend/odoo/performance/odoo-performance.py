def performance_number(parser, key, fallback):
    try:
        return parser.getint("options", key, fallback=fallback)
    except ValueError:
        raise RuntimeError("Invalid numeric configuration: " + key)


def performance_host():
    memory = {}

    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        memory[key] = int(value.strip().split()[0]) * 1024

    cpus = os.cpu_count() or 1

    return dict(
        cpuCount=cpus,
        totalBytes=memory.get("MemTotal", 0),
        availableBytes=memory.get("MemAvailable", 0),
        swapTotalBytes=memory.get("SwapTotal", 0),
        swapFreeBytes=memory.get("SwapFree", 0),
        maxWorkers=min(8, cpus * 2)
    )


def performance_domain(base):
    path = base / "domain/settings.json"

    if not path.exists():
        return False

    return json.loads(path.read_text()).get("enabled") is True


def performance_snapshot(base, parser):
    value = dict(
        workers=performance_number(parser, "workers", 0),
        cronThreads=performance_number(parser, "max_cron_threads", 2),
        maintenance=(base / "module-upgrade-block.json").exists(),
        publicDomain=performance_domain(base),
        host=performance_host()
    )

    prefix = "orbit-" + base.name.replace("-", "")[:16]
    container = prefix + "-odoo"

    manifest = json.loads((base / "manifest.json").read_text())

    if (
        manifest.get("id") != base.name
        or manifest.get("applicationContainer") != container
    ):
        raise RuntimeError("Instance/container identity mismatch.")

    value["isolatedRestore"] = bool(
        manifest.get("isolatedRestore")
        or manifest.get("neutralized")
    )

    try:
        inspected = subprocess.run(
            ["docker", "inspect", container],
            capture_output=True,
            text=True,
            timeout=15
        )

        if inspected.returncode:
            raise RuntimeError("Container inspection failed.")

        info = json.loads(inspected.stdout)[0]

        value.update(
            running=info["State"]["Running"],
            startedAt=info["State"].get("StartedAt"),
            memoryLimitBytes=info["HostConfig"].get("Memory", 0)
        )

        if value["running"]:
            stats = subprocess.run(
                [
                    "docker", "stats", "--no-stream",
                    "--format", "{{json .}}", container
                ],
                capture_output=True,
                text=True,
                timeout=15
            )

            if stats.returncode:
                raise RuntimeError("Container statistics failed.")

            row = json.loads(stats.stdout.strip())

            value.update(
                memoryUsage=row.get("MemUsage", ""),
                cpuUsage=row.get("CPUPerc", ""),
                memoryPercent=row.get("MemPerc", "")
            )

            top = subprocess.run(
                ["docker", "top", container],
                capture_output=True,
                text=True,
                timeout=10
            )

            lines = top.stdout.splitlines()
            headers = lines[0].split() if lines else []

            column = next(
                (
                    index for index, name in enumerate(headers)
                    if name.upper() in ("CMD", "COMMAND", "ARGS")
                ),
                None
            )

            if top.returncode != 0 or column is None:
                value["metricsError"] = (
                    "Process counts are unavailable. "
                    "Other resource readings are still shown."
                )
            else:
                commands = []

                for line in lines[1:]:
                    fields = line.split(None, column)
                    if len(fields) > column:
                        commands.append(fields[column])

                processes = [
                    command
                    for command in commands
                    if re.search(
                        r"(?:^|[/\s])odoo(?:\s|$)",
                        command
                    )
                ]

                value["odooProcesses"] = len(processes)
                value["geventProcesses"] = sum(
                    "gevent" in command.split()
                    for command in processes
                )
    except Exception:
        value["metricsError"] = (
            "Live container metrics are unavailable. Refresh to retry."
        )

    return value


def apply_performance(base, parser, payload):
    workers = payload.get("workers")
    maximum = performance_host()["maxWorkers"]

    if type(workers) is not int or not 0 <= workers <= maximum:
        raise RuntimeError(
            "Workers must be an integer from 0 to "
            + str(maximum) + "."
        )

    previous = performance_number(parser, "workers", 0)

    if (
        performance_domain(base)
        and (previous == 0) != (workers == 0)
    ):
        raise RuntimeError(
            "This domain needs a coordinated WebSocket proxy update "
            "when switching between zero and multiple-process mode. "
            "Use an unpublished test instance first."
        )

    if (base / "module-upgrade-block.json").exists():
        raise RuntimeError(
            "Finish module maintenance or database recovery first."
        )

    for path in (base / "addon-jobs").glob("*/status.json"):
        row = json.loads(path.read_text())

        if (
            row.get("state") in ("queued", "running")
            or row.get("needsRecovery")
        ):
            raise RuntimeError(
                "Finish the pending addon/module operation first."
            )

    manifest = json.loads((base / "manifest.json").read_text())

    expected = (
        "orbit-" + base.name.replace("-", "")[:16] + "-odoo"
    )

    if (
        manifest.get("id") != base.name
        or manifest.get("applicationContainer") != expected
    ):
        raise RuntimeError("Instance/container identity mismatch.")

    if (
        manifest.get("status") != "ready"
        or manifest.get("version") != "16.0"
    ):
        raise RuntimeError("Open a ready Odoo 16 instance.")

    parser.set("options", "workers", str(workers))

    if workers:
        parser.set("options", "gevent_port", "8072")

        if parser.has_option("options", "longpolling_port"):
            parser.set("options", "longpolling_port", "8072")

    if (
        manifest.get("isolatedRestore")
        or manifest.get("neutralized")
    ):
        parser.set("options", "max_cron_threads", "0")
