def pa_restore(job, base, journal):
    if pa_read(job / "status.json").get("applyStarted") is not True:
        return

    info = json.loads(pa_command(
        ["docker", "inspect", journal["container"]],
        "Inspect original Odoo",
        20
    ))[0]

    if info["Id"] != journal["containerId"]:
        raise RuntimeError(
            "The original Odoo container has changed. "
            "Manual review is required."
        )

    for item in journal["files"]:
        path = Path(item["path"])

        if (
            path.is_symlink()
            or path.read_text() not in (
                item["previous"], item["new"]
            )
        ):
            raise RuntimeError(
                "Configuration changed outside this operation. "
                "Manual review is required."
            )

    for item in journal["files"]:
        pa_write(
            Path(item["path"]),
            item["previous"],
            item["mode"],
            item["owner"]
        )

    pa_command(
        ["nginx", "-t"],
        "Validate previous Nginx configuration",
        30
    )

    pa_command(
        ["docker", "restart", "--time", "30", journal["containerId"]],
        "Restart previous Odoo",
        90
    )

    pa_wait(
        journal["manifest"],
        journal["previousWorkers"]
    )

    pa_command(
        ["systemctl", "reload", "nginx"],
        "Reload previous Nginx route",
        30
    )

    pa_wait(
        journal["manifest"],
        journal["previousWorkers"],
        journal["domain"]
    )

    for item in journal["files"]:
        if Path(item["path"]).read_text() != item["previous"]:
            raise RuntimeError(
                "Previous configuration verification failed."
            )

    marker = base / "performance-recovery.json"

    if pa_read(marker).get("jobId") == job.name:
        marker.unlink()

    pa_status(
        job,
        state="failed",
        restored=True,
        needsRecovery=False,
        phase="Previous settings restored; origin login verified"
    )


def pa_finalize(
    job,
    error="Performance apply interrupted.",
    locked=False
):
    base = pa_paths(job)

    if not locked:
        with pa_locks(base):
            return pa_finalize(job, error, True)

    status = pa_read(job / "status.json")

    if status.get("state") == "completed" or status.get("restored"):
        return

    error = status.get("error") or error
    journal = pa_read(job / "journal.json")

    try:
        pa_restore(job, base, journal)

        pa_status(
            job,
            state="failed",
            error=error,
            needsRecovery=False
        )

    except Exception:
        pa_write(
            base / "performance-recovery.json",
            json.dumps(dict(jobId=job.name))
        )

        pa_status(
            job,
            state="failed",
            needsRecovery=True,
            error=(
                error
                + " Automatic recovery could not be verified. "
                "Keep this operation for manual review."
            )
        )


def pa_worker(job):
    base = pa_paths(job)

    with pa_locks(base):
        pa_status(
            job,
            state="running",
            phase="Validate published instance"
        )

        try:
            spec = pa_read(job / "spec.json")

            if (
                (base / "module-upgrade-block.json").exists()
                or (base / "performance-recovery.json").exists()
            ):
                raise RuntimeError(
                    "Finish the existing maintenance or recovery first."
                )

            for folder in (
                "addon-jobs",
                "backup-jobs",
                "domain/jobs"
            ):
                for path in (base / folder).glob("*/status.json"):
                    row = pa_read(path)

                    if (
                        row.get("state") in ("queued", "running")
                        or row.get("needsRecovery")
                    ):
                        raise RuntimeError(
                            "Finish the pending instance operation first."
                        )

            manifest = pa_read(base / "manifest.json")

            plan = prepare_performance_route(
                base, manifest, spec["workers"]
            )

            config = base / "odoo.conf"

            if (
                config.is_symlink()
                or pa_hash(config) != spec["revision"]
            ):
                raise RuntimeError(
                    "Configuration changed. Reload and review again."
                )

            info = pa_container(manifest)

            parser = configparser.ConfigParser(
                interpolation=None,
                strict=True
            )

            try:
                parser.read_string(config.read_text())
                previous = parser.getint(
                    "options", "workers", fallback=0
                )

                if not parser.getboolean(
                    "options", "proxy_mode", fallback=False
                ):
                    raise ValueError()

            except (ValueError, configparser.Error):
                raise RuntimeError(
                    "Review the Odoo configuration and "
                    "proxy_mode before applying."
                ) from None

            expected_port = (
                manifest["websocketPort"]
                if previous else manifest["httpPort"]
            )

            if plan["previousPort"] != expected_port:
                raise RuntimeError(
                    "The saved worker mode and WebSocket route differ. "
                    "Review the domain first."
                )

            pa_wait(manifest, previous)
            pa_wait(manifest, previous, plan["domain"])

            parser.set(
                "options", "workers", str(spec["workers"])
            )

            if spec["workers"]:
                parser.set("options", "gevent_port", "8072")

                if parser.has_option("options", "longpolling_port"):
                    parser.set(
                        "options", "longpolling_port", "8072"
                    )

            buffer = io.StringIO()
            parser.write(buffer)

            files = [
                pa_capture(config, buffer.getvalue()),
                pa_capture(plan["site"], plan["newSite"]),
                pa_capture(
                    plan["settingsPath"],
                    json.dumps(plan["newSettings"])
                )
            ]

            journal = dict(
                files=files,
                container=manifest["applicationContainer"],
                containerId=info["Id"],
                manifest=manifest,
                previousWorkers=previous,
                domain=plan["domain"]
            )

            pa_write(
                job / "journal.json",
                json.dumps(journal)
            )

            pa_status(
                job,
                applyStarted=True,
                phase="Apply saved worker and proxy settings"
            )

            for item in files[:2]:
                pa_write(
                    Path(item["path"]),
                    item["new"],
                    item["mode"],
                    item["owner"]
                )

            pa_command(
                ["nginx", "-t"],
                "Validate updated Nginx configuration",
                30
            )

            pa_status(
                job,
                phase="Restart Odoo and verify local login"
            )

            pa_command(
                ["docker", "restart", "--time", "30", info["Id"]],
                "Restart Odoo",
                90
            )

            pa_wait(manifest, spec["workers"])

            pa_status(
                job,
                phase="Reload Nginx and verify origin TLS login"
            )

            pa_command(
                ["systemctl", "reload", "nginx"],
                "Reload Nginx",
                30
            )

            pa_wait(
                manifest,
                spec["workers"],
                plan["domain"]
            )

            item = files[2]

            pa_write(
                Path(item["path"]),
                item["new"],
                item["mode"],
                item["owner"]
            )

            pa_status(
                job,
                state="completed",
                phase=(
                    "Workers and HTTPS route applied; "
                    "origin login verified"
                ),
                workers=spec["workers"],
                websocketPort=plan["newPort"],
                needsRecovery=False,
                completedAt=time.time()
            )

        except Exception as error:
            pa_finalize(job, str(error), True)


if (
    __name__ == "__main__"
    and len(sys.argv) == 3
    and sys.argv[1] in ("--worker", "--finalize")
):
    if os.geteuid() != 0:
        raise RuntimeError(
            "Performance apply requires root access."
        )

    job = Path(sys.argv[2])

    if sys.argv[1] == "--worker":
        pa_worker(job)
    else:
        pa_finalize(job)

    raise SystemExit
