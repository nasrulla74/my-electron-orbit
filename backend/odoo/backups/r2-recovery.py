# Loaded after the R2 definitions and before backup-schedules.py.
_recovery_api = api
_recovery_job = r2_job
_recovery_finish = r2_finish
_recovery_status = r2_status


def r2_status(identifier):
    result = _recovery_status(identifier)

    if result.get("state") not in ("queued", "running"):
        return result

    try:
        lock = r2_lock(identifier, blocking=False)
    except RuntimeError:
        return result

    with lock:
        operation = valid_id(result["operation"])

        unit = (
            "orbit-r2-"
            + operation.replace("-", "")
            + ".service"
        )

        active = subprocess.run(
            ["systemctl", "is-active", unit],
            capture_output=True,
            text=True,
            timeout=15
        )

        if (
            active.returncode in (3, 4)
            and active.stdout.strip() in (
                "inactive",
                "failed",
                "unknown"
            )
        ):
            base, folder = r2_paths(identifier)
            job = folder / operation

            data = json.loads(
                (job / "status.json").read_text()
            )

            if data["state"] in ("completed", "failed"):
                write_json(folder / "status.json", data)
            else:
                r2_finish(
                    job,
                    "failed",
                    "R2 service ended before completion. "
                    "Retry the operation; the source backup was kept."
                )

    return _recovery_status(identifier)


def recover_r2_launch(identifier, backup_id, worker_source):
    identifier = valid_id(identifier)
    backup_id = valid_id(backup_id)

    base, folder = r2_paths(identifier)
    settings = r2_settings(identifier)

    if not settings:
        raise RuntimeError("Configure the R2 repository first.")

    status = (
        base / "backup-jobs"
        / backup_id / "status.json"
    )

    record = json.loads(status.read_text())

    if (
        record.get("id") != backup_id
        or record.get("instanceId") != identifier
        or record.get("state") not in ("completed", "pruned")
    ):
        raise RuntimeError(
            "Select a completed or locally pruned backup "
            "belonging to this instance."
        )

    if (
        record.get("offsiteState") != "verified"
        or record.get("offsiteRepoId") != settings["repoId"]
    ):
        raise RuntimeError(
            "This backup has no verified copy "
            "in the configured R2 repository."
        )

    if (
        not re.fullmatch(
            r"[a-f0-9]{64}",
            record.get("offsiteSnapshot", "")
        )
        or not re.fullmatch(
            r"[a-f0-9]{64}",
            record.get("sha256", "")
        )
    ):
        raise RuntimeError(
            "R2 snapshot or backup checksum is missing."
        )

    if (
        type(record.get("sizeBytes")) is not int
        or record["sizeBytes"] <= 0
    ):
        raise RuntimeError("Backup archive size is missing.")

    operation = str(uuid.uuid4())
    job = folder / operation

    with r2_lock(identifier, blocking=False):
        for pending in folder.glob("*/status.json"):
            data = json.loads(pending.read_text())

            if data.get("state") in ("queued", "running"):
                unit = (
                    "orbit-r2-"
                    + valid_id(pending.parent.name).replace("-", "")
                    + ".service"
                )

                result = subprocess.run(
                    [
                        "systemctl", "show", unit,
                        "--property=ActiveState",
                        "--value"
                    ],
                    capture_output=True,
                    text=True,
                    timeout=15
                )

                if (
                    result.returncode == 0
                    and result.stdout.strip() in (
                        "active",
                        "activating",
                        "deactivating"
                    )
                ):
                    raise RuntimeError(
                        "An R2 operation is already running. "
                        "Wait for it to finish."
                    )

        job.mkdir(mode=0o700)

        (job / "worker.py").write_bytes(
            base64.b64decode(worker_source)
        )

        (job / "worker.py").chmod(0o600)

        write_json(job / "spec.json", {
            "instanceId": identifier,
            "operation": operation,
            "kind": "recover",
            "backupId": backup_id,
            "snapshot": record["offsiteSnapshot"],
            "sha256": record["sha256"],
            "repoId": settings["repoId"]
        })

        data = {
            "operation": operation,
            "state": "queued",
            "phase": "R2 recovery queued",
            "error": "",
            "kind": "recover"
        }

        write_json(job / "status.json", data)
        write_json(folder / "status.json", data)

        update(
            status.parent,
            r2RecoveryState="queued",
            r2RecoveryError=""
        )

        try:
            run(
                [
                    "systemd-run",
                    "--unit=orbit-r2-"
                    + operation.replace("-", ""),
                    "--collect",
                    "--property=Type=exec",
                    "--property=RuntimeMaxSec=14400",
                    (
                        "--property=ExecStopPost=/usr/bin/python3 "
                        + str(job / "worker.py")
                        + " --r2-finalize "
                        + str(job)
                    ),
                    "/usr/bin/python3",
                    str(job / "worker.py"),
                    "--r2-job",
                    str(job)
                ],
                "Launch R2 recovery",
                20
            )
        except Exception:
            r2_finish(
                job,
                "failed",
                "Could not launch R2 recovery. "
                "Refresh before retrying."
            )
            raise

    return {"operation": operation}


def r2_finish(job, state, error=""):
    spec = json.loads((job / "spec.json").read_text())

    if spec["kind"] != "recover":
        return _recovery_finish(job, state, error)

    base, folder = r2_paths(spec["instanceId"])

    r2_remove_container(
        "orbit-r2-"
        + valid_id(spec["operation"]).replace("-", "")
    )

    for file in folder.glob("restic-*.env"):
        file.unlink(missing_ok=True)

    data = json.loads((job / "status.json").read_text())

    partial = (
        Path("/var/backups/orbit-r2-recovery")
        / spec["instanceId"]
        / spec["backupId"]
        / spec["operation"]
        / "archive.part"
    )

    partial.unlink(missing_ok=True)

    if data.get("state") in ("completed", "failed"):
        return

    data.update(
        state=state,
        phase=(
            "R2 archive recovered and verified"
            if state == "completed"
            else "R2 recovery failed"
        ),
        error=error,
        completedAt=time.time()
    )

    write_json(job / "status.json", data)
    write_json(folder / "status.json", data)

    backup = base / "backup-jobs" / spec["backupId"]

    if state == "failed":
        update(
            backup,
            r2RecoveryState="failed",
            r2RecoveryError=error
        )


def recover_r2_job(job):
    spec = json.loads((job / "spec.json").read_text())

    identifier = valid_id(spec["instanceId"])
    backup_id = valid_id(spec["backupId"])
    operation = valid_id(spec["operation"])

    base, folder = r2_paths(identifier)
    source_job = base / "backup-jobs" / backup_id

    try:
        with r2_lock(identifier):
            settings = r2_settings(identifier)

            if (
                not settings
                or settings["repoId"] != spec["repoId"]
            ):
                raise RuntimeError(
                    "The configured R2 repository changed."
                )

            record = json.loads(
                (source_job / "status.json").read_text()
            )

            if (
                record.get("instanceId") != identifier
                or record.get("id") != backup_id
                or record.get("sha256") != spec["sha256"]
            ):
                raise RuntimeError(
                    "Backup identity or checksum changed."
                )

            r2_progress(
                job,
                "Checking R2 repository and snapshot identity"
            )

            update(
                source_job,
                r2RecoveryState="downloading",
                r2RecoveryError=""
            )

            repository = json.loads(
                r2_exec(
                    identifier,
                    operation,
                    settings,
                    ["cat", "config"]
                )
            )

            if repository["id"] != spec["repoId"]:
                raise RuntimeError(
                    "R2 repository identity changed."
                )

            snapshot = json.loads(
                r2_exec(
                    identifier,
                    operation,
                    settings,
                    ["cat", "snapshot", spec["snapshot"]]
                )
            )

            if (
                snapshot.get("hostname") != "orbit-" + identifier
                or "backup:" + backup_id
                not in snapshot.get("tags", [])
            ):
                raise RuntimeError(
                    "R2 snapshot does not belong "
                    "to this instance and backup."
                )

            target = (
                Path("/var/backups/orbit-r2-recovery")
                / identifier
                / backup_id
                / operation
            )

            target.mkdir(parents=True, mode=0o700)

            if (
                shutil.disk_usage(target).free
                < record["sizeBytes"] + 512 * 1024**2
            ):
                raise RuntimeError(
                    "Insufficient free space "
                    "to recover the R2 archive."
                )

            partial = target / "archive.part"
            archive = target / "archive.tar.gz"

            r2_progress(
                job,
                "Downloading and decrypting the R2 archive"
            )

            with partial.open("xb") as output:
                partial.chmod(0o600)

                r2_exec(
                    identifier,
                    operation,
                    settings,
                    [
                        "dump",
                        spec["snapshot"],
                        "/orbit/archive.tar.gz"
                    ],
                    timeout=10800,
                    output=output
                )

                output.flush()
                os.fsync(output.fileno())

            if (
                partial.stat().st_size != record["sizeBytes"]
                or digest(partial) != spec["sha256"]
            ):
                raise RuntimeError(
                    "Recovered R2 archive SHA-256 "
                    "or size mismatch."
                )

            with tarfile.open(partial, "r:gz") as bundle:
                member = bundle.getmember("manifest.json")

                if (
                    not member.isfile()
                    or member.size > 1024 * 1024
                ):
                    raise RuntimeError(
                        "Invalid recovered backup manifest."
                    )

                manifest = json.load(
                    bundle.extractfile(member)
                )

            if (
                manifest.get("id") != backup_id
                or manifest.get("instanceId") != identifier
                or manifest.get("format")
                != "orbit-odoo-backup-v1"
            ):
                raise RuntimeError(
                    "Recovered archive belongs "
                    "to a different instance or backup."
                )

            os.replace(partial, archive)

            update(
                source_job,
                r2RecoveryState="verified",
                r2RecoveryError="",
                r2RecoveryId=operation,
                r2RecoveredPath=str(archive),
                r2RecoveredSha256=spec["sha256"],
                r2RecoveredSnapshot=spec["snapshot"],
                r2RecoveredRepoId=spec["repoId"],
                r2RecoveredAt=time.time()
            )

        r2_finish(job, "completed")

    except Exception as error:
        r2_finish(job, "failed", str(error))
        raise


def r2_job(job):
    spec = json.loads((job / "spec.json").read_text())

    if spec["kind"] == "recover":
        return recover_r2_job(job)

    return _recovery_job(job)


def api(payload, worker_source):
    if payload["action"] == "r2Recover":
        if os.geteuid() != 0:
            raise RuntimeError(
                "R2 recovery requires root SSH access."
            )

        return recover_r2_launch(
            payload["id"],
            payload["backupId"],
            worker_source
        )

    return _recovery_api(payload, worker_source)