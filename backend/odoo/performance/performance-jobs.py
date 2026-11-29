import base64
import re


def pa_rows(base):
    folder = base / "performance-jobs"

    if base.is_symlink() or folder.is_symlink():
        raise RuntimeError("Unexpected performance directory link.")

    rows = []

    for path in folder.glob("*/status.json"):
        if path.parent.is_symlink():
            raise RuntimeError("Unexpected performance job link.")

        value = pa_read(path)

        if value.get("id") != str(uuid.UUID(path.parent.name)):
            raise RuntimeError("Invalid performance job identity.")

        rows.append(value)

    return sorted(
        rows,
        key=lambda row: row.get("createdAt", 0),
        reverse=True
    )


def pa_launch(job, mode):
    unit = "orbit-performance-" + uuid.uuid4().hex

    pa_status(
        job,
        state="queued",
        unit=unit,
        phase="Queued " + mode.removeprefix("--")
    )

    try:
        pa_command([
            "systemd-run",
            "--unit=" + unit,
            "--collect",
            "--property=Type=exec",
            "--property=UMask=0077",
            "--property=RuntimeMaxSec=600",
            "--property=TimeoutStopSec=420",
            "--property=ExecStopPost=/usr/bin/python3 "
            + str(job / "worker.py")
            + " --finalize " + str(job),
            "/usr/bin/python3",
            str(job / "worker.py"),
            mode,
            str(job)
        ], "Launch performance service", 20)

    except Exception:
        pa_status(
            job,
            phase=(
                "Service launch unconfirmed; "
                "refresh status before retrying"
            )
        )

        raise RuntimeError(
            "Performance service launch was not confirmed. "
            "Refresh job status before retrying."
        ) from None


def pa_reconcile(base, rows):
    for row in rows:
        if row.get("state") not in ("queued", "running"):
            continue

        unit = row.get("unit", "")

        if not re.fullmatch(
            r"orbit-performance-[a-f0-9]{32}", unit
        ):
            raise RuntimeError(
                "Invalid performance service identity."
            )

        result = subprocess.run(
            ["systemctl", "is-active", unit + ".service"],
            capture_output=True,
            text=True,
            timeout=10
        )

        if (
            result.returncode in (3, 4)
            and result.stdout.strip()
            in ("inactive", "failed", "unknown")
        ):
            pa_launch(
                base / "performance-jobs" / row["id"],
                "--finalize"
            )


def performance_jobs_api(payload, base):
    if os.geteuid() != 0:
        raise RuntimeError(
            "Performance jobs require root SSH access."
        )

    if (
        str(uuid.UUID(base.name)) != base.name
        or base.is_symlink()
    ):
        raise RuntimeError("Invalid instance location.")

    manifest = pa_read(base / "manifest.json")

    if (
        manifest.get("id") != base.name
        or manifest.get("status") != "ready"
    ):
        raise RuntimeError("Open a ready instance.")

    if (base / "delete-state.json").exists():
        raise RuntimeError("Instance deletion has started.")

    prefix = "orbit-" + base.name.replace("-", "")[:16]

    with open(
        "/run/lock/" + prefix + "-performance-api.lock", "a"
    ) as stream:
        try:
            fcntl.flock(
                stream.fileno(),
                fcntl.LOCK_EX | fcntl.LOCK_NB
            )
        except BlockingIOError:
            raise RuntimeError(
                "Another performance request is running. "
                "Refresh shortly."
            ) from None

        rows = pa_rows(base)
        pa_reconcile(base, rows)
        rows = pa_rows(base)
        action = payload["action"]

        if action == "performanceStatus":
            return dict(
                jobs=rows[:10],
                recovery=pa_read(
                    base / "performance-recovery.json"
                ),
                message=""
            )

        if payload.get("reviewed") is not True:
            raise RuntimeError(
                "Review the downtime and recovery plan "
                "before applying."
            )

        if any(
            row.get("state") in ("queued", "running")
            for row in rows
        ):
            raise RuntimeError(
                "A performance operation is already queued or running."
            )

        if action == "performanceRecover":
            operation = str(uuid.UUID(payload.get("jobId", "")))
            job = base / "performance-jobs" / operation

            if not any(
                row["id"] == operation
                and row.get("needsRecovery")
                for row in rows
            ):
                raise RuntimeError(
                    "This job does not require performance recovery."
                )

            pa_launch(job, "--finalize")

            return dict(
                id=operation,
                message="Previous-settings recovery queued."
            )

        if action != "performanceApply":
            raise RuntimeError(
                "Unsupported performance job action."
            )

        if (
            (base / "performance-recovery.json").exists()
            or any(row.get("needsRecovery") for row in rows)
        ):
            raise RuntimeError(
                "Recover the previous performance operation first."
            )

        with pa_locks(base):
            workers = payload.get("workers")
            prepare_performance_route(base, manifest, workers)

            if (base / "module-upgrade-block.json").exists():
                raise RuntimeError(
                    "Finish database recovery or module maintenance first."
                )

            config = base / "odoo.conf"
            revision = payload.get("revision", "")

            if (
                not isinstance(revision, str)
                or not re.fullmatch(r"[a-f0-9]{64}", revision)
                or config.is_symlink()
                or pa_hash(config) != revision
            ):
                raise RuntimeError(
                    "Configuration changed. Reload and review again."
                )

            operation = str(uuid.uuid4())
            folder = base / "performance-jobs"
            folder.mkdir(mode=0o700, exist_ok=True)

            if folder.is_symlink():
                raise RuntimeError(
                    "Unexpected performance directory link."
                )

            job = folder / operation
            job.mkdir(mode=0o700)

            pa_write(
                job / "spec.json",
                json.dumps(dict(
                    workers=workers,
                    revision=revision
                ))
            )

            pa_write(
                job / "worker.py",
                base64.b64decode(
                    PERFORMANCE_APPLY_SOURCE
                ).decode("utf-8")
            )

            pa_status(
                job,
                id=operation,
                instanceId=base.name,
                workers=workers,
                state="queued",
                phase="Prepare background apply",
                createdAt=time.time(),
                needsRecovery=False
            )

            pa_launch(job, "--worker")

            return dict(
                id=operation,
                message="Performance apply queued; Odoo will restart."
            )
