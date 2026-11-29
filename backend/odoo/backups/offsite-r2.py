# Loaded after online-controller.py and before backup-schedules.py.
import re

R2_IMAGE = "restic/restic@sha256:136600b6ff6843d61d355f7f71f460a166429f35de6fd11b568fece3c9a4d510"

_r2_api = api
_r2_worker = worker


def r2_paths(identifier):
    base = Path("/opt/orbit/instances") / valid_id(identifier)
    return base, base / "offsite-r2"


def r2_lock(identifier, blocking=True):
    lock = open(
        "/run/lock/orbit-r2-" + valid_id(identifier) + ".lock",
        "a"
    )

    try:
        fcntl.flock(
            lock.fileno(),
            fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB)
        )
    except BlockingIOError:
        lock.close()
        raise RuntimeError(
            "An R2 operation is already running. Wait for it to finish."
        )

    return lock


def r2_settings(identifier):
    base, folder = r2_paths(identifier)
    filename = folder / "settings.json"

    return (
        json.loads(filename.read_text())
        if filename.exists()
        else None
    )


def r2_repository(identifier, settings):
    return (
        "s3:"
        + settings["endpoint"]
        + "/"
        + settings["bucket"]
        + "/orbit/"
        + valid_id(identifier)
    )


def r2_status(identifier):
    base, folder = r2_paths(identifier)
    settings = r2_settings(identifier)
    status = folder / "status.json"

    result = (
        json.loads(status.read_text())
        if status.exists()
        else {}
    )

    result.update(
        configured=bool(settings),
        enabled=bool(settings and settings["enabled"]),
        endpoint=settings["endpoint"] if settings else "",
        bucket=settings["bucket"] if settings else "",
        repository=(
            r2_repository(identifier, settings)
            if settings
            else ""
        ),
        repoId=settings.get("repoId", "") if settings else ""
    )

    return result


def r2_validate(identifier, value):
    old = r2_settings(identifier)
    endpoint = str(value.get("endpoint", "")).strip().rstrip("/")
    bucket = str(value.get("bucket", "")).strip()

    if not re.fullmatch(
        r"https://[a-f0-9]{32}(?:\.(?:eu|us|fedramp))?\.r2\.cloudflarestorage\.com",
        endpoint
    ):
        raise RuntimeError(
            "Enter the HTTPS S3 API endpoint shown by Cloudflare R2."
        )

    if not re.fullmatch(
        r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]",
        bucket
    ):
        raise RuntimeError("Enter a valid R2 bucket name.")

    if old and (
        endpoint != old["endpoint"]
        or bucket != old["bucket"]
    ):
        raise RuntimeError(
            "This instance already has an R2 repository. "
            "Keep its existing endpoint and bucket."
        )

    if type(value.get("enabled")) is not bool:
        raise RuntimeError("Invalid enabled setting.")

    # Disabling must work without contacting R2 or changing saved secrets.
    if old and not value["enabled"]:
        return dict(old, enabled=False)

    result = {
        "endpoint": endpoint,
        "bucket": bucket,
        "enabled": value["enabled"]
    }

    for key in ("accessKey", "secretKey", "password"):
        field = value.get(key) or (old.get(key) if old else "")

        if (
            not isinstance(field, str)
            or len(field) < (20 if key == "password" else 16)
            or len(field) > 300
            or any(character in field for character in "\r\n\0")
        ):
            raise RuntimeError(
                "Enter valid credentials and an encryption "
                "password of at least 20 characters."
            )

        result[key] = field

    if old:
        result["repoId"] = old["repoId"]

    return result


def r2_remove_container(name):
    try:
        subprocess.run(
            ["docker", "rm", "-f", name],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30
        )
    except Exception:
        pass


def r2_exec(
    identifier,
    operation,
    settings,
    arguments,
    timeout=180,
    output=None,
    archive=None
):
    base, folder = r2_paths(identifier)
    name = "orbit-r2-" + valid_id(operation).replace("-", "")

    descriptor, env_name = tempfile.mkstemp(
        dir=str(folder),
        prefix="restic-",
        suffix=".env"
    )

    try:
        with os.fdopen(descriptor, "w") as file:
            values = {
                "AWS_ACCESS_KEY_ID": settings["accessKey"],
                "AWS_SECRET_ACCESS_KEY": settings["secretKey"],
                "AWS_DEFAULT_REGION": "auto",
                "RESTIC_PASSWORD": settings["password"],
                "RESTIC_REPOSITORY": r2_repository(
                    identifier,
                    settings
                )
            }

            file.write(
                "".join(
                    key + "=" + value + "\n"
                    for key, value in values.items()
                )
            )

        args = [
            "docker", "run", "--rm",
            "--name", name,
            "--network", "bridge",
            "--cpus", "1",
            "--memory", "1g",
            "--read-only",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m",
            "--env-file", env_name
        ]

        if archive is not None:
            args += [
                "--volume",
                str(archive) + ":/orbit/archive.tar.gz:ro"
            ]

        args += [
            R2_IMAGE,
            "--no-cache",
            "-o", "s3.region=auto",
            "-o", "s3.bucket-lookup=path"
        ] + arguments

        result = subprocess.run(
            args,
            stdout=output if output is not None else subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout
        )

        if result.returncode != 0:
            detail = result.stderr.decode(
                "utf-8",
                errors="replace"
            )[-8000:]

            for secret in (
                settings["accessKey"],
                settings["secretKey"],
                settings["password"]
            ):
                detail = detail.replace(secret, "[redacted]")

            diagnostic = folder / operation / "restic-error.log"

            if diagnostic.parent.exists():
                diagnostic.write_text(detail)
                diagnostic.chmod(0o600)

            raise RuntimeError(
                "R2/Restic operation failed (exit "
                + str(result.returncode)
                + "). Check credentials, encryption password, "
                "endpoint, and bucket access."
            )

        return (
            result.stdout.decode("utf-8", errors="replace")
            if output is None
            else ""
        )

    finally:
        r2_remove_container(name)
        Path(env_name).unlink(missing_ok=True)


def r2_launch(
    identifier,
    kind,
    worker_source,
    value=None,
    backup_id=None
):
    if os.geteuid() != 0:
        raise RuntimeError(
            "R2 backup jobs require root SSH access."
        )

    base, folder = r2_paths(identifier)
    folder.mkdir(mode=0o700, exist_ok=True)

    operation = str(uuid.uuid4())
    job = folder / operation

    with r2_lock(identifier, blocking=False):
        for status in folder.glob("*/status.json"):
            record = json.loads(status.read_text())

            if record.get("state") in ("queued", "running"):
                unit = (
                    "orbit-r2-"
                    + valid_id(status.parent.name).replace("-", "")
                    + ".service"
                )

                active = subprocess.run(
                    [
                        "systemctl", "show", unit,
                        "--property=ActiveState", "--value"
                    ],
                    capture_output=True,
                    text=True,
                    timeout=15
                )

                if (
                    active.returncode == 0
                    and active.stdout.strip() in (
                        "active",
                        "activating",
                        "deactivating"
                    )
                ):
                    raise RuntimeError(
                        "An R2 operation is already running. "
                        "Wait for it to finish."
                    )

        candidate = (
            r2_validate(identifier, value)
            if kind == "configure"
            else None
        )

        if kind != "configure":
            settings = r2_settings(identifier)

            if not settings or not settings["enabled"]:
                raise RuntimeError(
                    "Configure and enable R2 first."
                )

            valid_id(backup_id)

            status = (
                base / "backup-jobs"
                / backup_id / "status.json"
            )

            record = json.loads(status.read_text())

            if (
                record.get("state") != "completed"
                or record.get("instanceId") != identifier
            ):
                raise RuntimeError(
                    "Select a completed local backup."
                )

        job.mkdir(mode=0o700)

        (job / "worker.py").write_bytes(
            base64.b64decode(worker_source)
        )

        (job / "worker.py").chmod(0o600)

        write_json(job / "spec.json", {
            "instanceId": identifier,
            "operation": operation,
            "kind": kind,
            "backupId": backup_id
        })

        if candidate:
            write_json(job / "candidate.json", candidate)

        status_record = {
            "operation": operation,
            "state": "queued",
            "phase": "Queued",
            "error": "",
            "kind": kind
        }

        write_json(job / "status.json", status_record)
        write_json(folder / "status.json", status_record)

        if backup_id:
            status = (
                base / "backup-jobs"
                / backup_id / "status.json"
            )

            record = json.loads(status.read_text())

            if (
                record.get("state") != "completed"
                or record.get("instanceId") != identifier
            ):
                raise RuntimeError(
                    "Select a completed local backup."
                )

            update(
                status.parent,
                offsiteState="queued",
                offsiteError=""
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
                "Launch encrypted R2 job",
                20
            )

        except Exception:
            r2_finish(
                job,
                "failed",
                "Could not launch R2 service. Refresh before retrying."
            )

            raise

    return {"operation": operation}


def r2_progress(job, phase):
    spec = json.loads((job / "spec.json").read_text())
    base, folder = r2_paths(spec["instanceId"])
    record = json.loads((job / "status.json").read_text())

    record.update(state="running", phase=phase)

    write_json(job / "status.json", record)
    write_json(folder / "status.json", record)


def r2_finish(job, state, error=""):
    spec = json.loads((job / "spec.json").read_text())
    base, folder = r2_paths(spec["instanceId"])

    r2_remove_container(
        "orbit-r2-" + spec["operation"].replace("-", "")
    )

    (job / "candidate.json").unlink(missing_ok=True)

    for file in folder.glob("restic-*.env"):
        file.unlink(missing_ok=True)

    record = json.loads((job / "status.json").read_text())

    if record.get("state") in ("completed", "failed"):
        return

    record.update(
        state=state,
        phase=(
            "R2 job complete"
            if state == "completed"
            else "R2 job failed"
        ),
        error=error,
        completedAt=time.time()
    )

    write_json(job / "status.json", record)
    write_json(folder / "status.json", record)

    if spec.get("backupId") and state == "failed":
        status = (
            base / "backup-jobs"
            / spec["backupId"] / "status.json"
        )

        update(
            status.parent,
            offsiteState="failed",
            offsiteError=error
        )


def r2_job(job):
    spec = json.loads((job / "spec.json").read_text())

    identifier = valid_id(spec["instanceId"])
    operation = valid_id(spec["operation"])

    base, folder = r2_paths(identifier)

    try:
        with r2_lock(identifier):
            if spec["kind"] == "configure":
                candidate = json.loads(
                    (job / "candidate.json").read_text()
                )

                old = r2_settings(identifier)

                if candidate["enabled"] or old is None:
                    r2_progress(
                        job,
                        "Preparing pinned Restic image"
                    )

                    available = subprocess.run(
                        [
                            "docker",
                            "image",
                            "inspect",
                            R2_IMAGE
                        ],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=30
                    )

                    if available.returncode != 0:
                        result = subprocess.run(
                            ["docker", "pull", R2_IMAGE],
                            capture_output=True,
                            timeout=300
                        )

                        if result.returncode != 0:
                            raise RuntimeError(
                                "Could not download the pinned Restic image."
                            )

                    r2_progress(
                        job,
                        "Connecting to encrypted R2 repository"
                    )

                    if old is None:
                        try:
                            r2_exec(
                                identifier,
                                operation,
                                candidate,
                                ["init"]
                            )
                        except RuntimeError:
                            # A previous attempt may already have
                            # initialized this repository prefix.
                            pass

                    repository = json.loads(
                        r2_exec(
                            identifier,
                            operation,
                            candidate,
                            ["cat", "config"]
                        )
                    )

                    if (
                        candidate.get("repoId")
                        and candidate["repoId"] != repository["id"]
                    ):
                        raise RuntimeError(
                            "R2 repository identity changed."
                        )

                    candidate["repoId"] = repository["id"]

                # Update the existing saved schedule's worker as well.
                schedule_worker = (
                    base / "backup-schedule" / "worker.py"
                )

                if schedule_worker.exists():
                    prefix = (
                        "orbit-"
                        + identifier.replace("-", "")[:16]
                    )

                    with schedule_lock(prefix):
                        pending = schedule_worker.with_name(
                            "worker.r2pending"
                        )

                        pending.write_bytes(
                            (job / "worker.py").read_bytes()
                        )

                        pending.chmod(0o600)
                        os.replace(pending, schedule_worker)

                write_json(
                    folder / "settings.json",
                    candidate
                )

            else:
                settings = r2_settings(identifier)

                if not settings or not settings["enabled"]:
                    raise RuntimeError(
                        "R2 backup is disabled."
                    )

                backup_id = valid_id(spec["backupId"])
                source_job = base / "backup-jobs" / backup_id

                record = json.loads(
                    (source_job / "status.json").read_text()
                )

                archive = (
                    Path("/var/backups/orbit")
                    / identifier
                    / (backup_id + ".tar.gz")
                )

                lock = open(
                    "/run/lock/orbit-"
                    + identifier.replace("-", "")[:16]
                    + "-archives.lock",
                    "a"
                )

                try:
                    fcntl.flock(
                        lock.fileno(),
                        fcntl.LOCK_SH
                    )

                    if (
                        record.get("state") != "completed"
                        or record.get("archivePath") != str(archive)
                        or archive.is_symlink()
                        or not archive.is_file()
                    ):
                        raise RuntimeError(
                            "Completed local archive is unavailable."
                        )

                    if (
                        archive.stat().st_size != record["sizeBytes"]
                        or digest(archive) != record["sha256"]
                    ):
                        raise RuntimeError(
                            "Local archive checksum mismatch. "
                            "R2 upload canceled."
                        )

                    repository = json.loads(
                        r2_exec(
                            identifier,
                            operation,
                            settings,
                            ["cat", "config"]
                        )
                    )

                    if repository["id"] != settings["repoId"]:
                        raise RuntimeError(
                            "R2 repository identity changed."
                        )

                    r2_progress(
                        job,
                        "Encrypting and uploading archive"
                    )

                    update(
                        source_job,
                        offsiteState="uploading",
                        offsiteError=""
                    )

                    output = r2_exec(
                        identifier,
                        operation,
                        settings,
                        [
                            "backup",
                            "/orbit/archive.tar.gz",
                            "--host", "orbit-" + identifier,
                            "--tag", "orbit",
                            "--tag", "backup:" + backup_id,
                            "--json"
                        ],
                        timeout=10800,
                        archive=archive
                    )

                    summary = [
                        json.loads(line)
                        for line in output.splitlines()
                        if line.strip()
                    ]

                    snapshot = next(
                        (
                            item.get("snapshot_id")
                            for item in reversed(summary)
                            if item.get("message_type") == "summary"
                        ),
                        None
                    )

                    if (
                        not isinstance(snapshot, str)
                        or not re.fullmatch(
                            r"[a-f0-9]{64}",
                            snapshot
                        )
                    ):
                        raise RuntimeError(
                            "Restic did not confirm an uploaded snapshot."
                        )

                    update(
                        source_job,
                        offsiteState="verifying",
                        offsiteSnapshot=snapshot,
                        offsiteRepoId=settings["repoId"]
                    )

                    r2_progress(
                        job,
                        "Downloading from R2 and verifying SHA-256"
                    )

                    if (
                        shutil.disk_usage(folder).free
                        < record["sizeBytes"] + 512 * 1024**2
                    ):
                        raise RuntimeError(
                            "Insufficient free space for "
                            "the R2 round-trip verification."
                        )

                    with tempfile.TemporaryFile(
                        dir=str(folder)
                    ) as downloaded:
                        r2_exec(
                            identifier,
                            operation,
                            settings,
                            [
                                "dump",
                                snapshot,
                                "/orbit/archive.tar.gz"
                            ],
                            timeout=10800,
                            output=downloaded
                        )

                        size = downloaded.tell()
                        downloaded.seek(0)

                        checksum = hashlib.sha256()

                        for chunk in iter(
                            lambda: downloaded.read(1024 * 1024),
                            b""
                        ):
                            checksum.update(chunk)

                    if (
                        size != record["sizeBytes"]
                        or checksum.hexdigest() != record["sha256"]
                    ):
                        raise RuntimeError(
                            "Downloaded R2 archive checksum mismatch."
                        )

                    update(
                        source_job,
                        offsiteState="verified",
                        offsiteError="",
                        offsiteVerifiedAt=time.time(),
                        offsiteRepository=r2_repository(
                            identifier,
                            settings
                        )
                    )

                finally:
                    lock.close()

        r2_finish(job, "completed")

        if spec.get("backupId"):
            record = json.loads(
                (
                    base / "backup-jobs"
                    / spec["backupId"] / "status.json"
                ).read_text()
            )

            if (
                record.get("scheduled")
                and record.get("applicationStartUnchanged") is True
            ):
                try:
                    prune_scheduled(identifier)
                except Exception:
                    update(
                        base / "backup-jobs" / spec["backupId"],
                        retentionError=(
                            "R2 copy verified, but local retention failed."
                        )
                    )

    except Exception as error:
        r2_finish(job, "failed", str(error))
        raise


def worker(job):
    _r2_worker(job)

    record = json.loads(
        (job / "status.json").read_text()
    )

    settings = r2_settings(record["instanceId"])

    if (
        record["state"] == "completed"
        and settings
        and settings["enabled"]
    ):
        try:
            r2_launch(
                record["instanceId"],
                "upload",
                base64.b64encode(
                    Path(__file__).read_bytes()
                ).decode(),
                backup_id=record["id"]
            )
        except Exception:
            update(
                job,
                offsiteState="failed",
                offsiteError=(
                    "R2 upload could not be launched. "
                    "Retry from the backup card."
                )
            )


def api(payload, worker_source):
    action = payload["action"]

    if action.startswith("r2"):
        identifier = valid_id(payload["id"])

        if os.geteuid() != 0:
            raise RuntimeError(
                "R2 operations require root SSH access."
            )

        if action == "r2Get":
            return r2_status(identifier)

        if action == "r2Save":
            return r2_launch(
                identifier,
                "configure",
                worker_source,
                value=payload["settings"]
            )

        if action == "r2Upload":
            return r2_launch(
                identifier,
                "upload",
                worker_source,
                backup_id=payload["backupId"]
            )

        raise RuntimeError("Unsupported R2 action.")

    return _r2_api(payload, worker_source)


# OFFSITE_DISPATCH
if (
    __name__ == "__main__"
    and len(sys.argv) == 3
    and sys.argv[1] in ("--r2-job", "--r2-finalize")
):
    if sys.argv[1] == "--r2-job":
        r2_job(Path(sys.argv[2]))
    else:
        record = json.loads(
            (Path(sys.argv[2]) / "status.json").read_text()
        )

        if record["state"] not in ("completed", "failed"):
            r2_finish(
                Path(sys.argv[2]),
                "failed",
                "R2 job was interrupted. Local backup was kept."
            )

    raise SystemExit(0)