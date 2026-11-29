# Loaded after online-controller.py.
import re
from zoneinfo import ZoneInfo

_schedule_api = api
_schedule_worker = worker
_schedule_finalize = finalize
_schedule_write_json = write_json


def schedule_paths(identifier):
    identifier = valid_id(identifier)
    base = Path("/opt/orbit/instances") / identifier
    prefix = "orbit-" + identifier.replace("-", "")[:16]

    return base, base / "backup-schedule", prefix


def schedule_settings(value):
    clock = value.get("time", "02:00")
    zone = value.get("timezone", "Asia/Karachi")
    keep = value.get("retain", 7)

    if (
        not isinstance(clock, str)
        or not re.fullmatch(
            r"(?:[01]\d|2[0-3]):[0-5]\d",
            clock
        )
    ):
        raise RuntimeError("Select a valid daily time.")

    if (
        not isinstance(zone, str)
        or not re.fullmatch(
            r"[A-Za-z0-9_+-]+(?:/[A-Za-z0-9_+-]+)*",
            zone
        )
    ):
        raise RuntimeError(
            "Enter an IANA timezone, such as Asia/Karachi."
        )

    try:
        ZoneInfo(zone)
    except Exception:
        raise RuntimeError(
            "This timezone is unavailable on the VPS."
        )

    if type(keep) is not int or not 2 <= keep <= 60:
        raise RuntimeError(
            "Keep between 2 and 60 successful scheduled archives."
        )

    if type(value.get("enabled", False)) is not bool:
        raise RuntimeError("Invalid enabled setting.")

    return {
        "enabled": value.get("enabled", False),
        "time": clock,
        "timezone": zone,
        "retain": keep
    }


def schedule_lock(prefix, suffix="schedule"):
    lock = open(
        "/run/lock/" + prefix + "-" + suffix + ".lock",
        "a"
    )

    try:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
    except Exception:
        lock.close()
        raise

    return lock


def schedule_event(
    identifier,
    state,
    message,
    backup_id=""
):
    base, folder, prefix = schedule_paths(identifier)
    folder.mkdir(mode=0o700, exist_ok=True)

    with schedule_lock(prefix, "schedule-events"):
        filename = folder / "events.json"

        events = (
            json.loads(filename.read_text())
            if filename.exists()
            else []
        )

        events.insert(0, {
            "at": time.time(),
            "state": state,
            "message": message,
            "backupId": backup_id
        })

        write_json(filename, events[:40])


def schedule_read(identifier):
    base, folder, prefix = schedule_paths(identifier)
    filename = folder / "settings.json"

    return schedule_settings(
        json.loads(filename.read_text())
        if filename.exists()
        else {}
    )


def schedule_status(identifier):
    base, folder, prefix = schedule_paths(identifier)
    timer = prefix + "-backup.timer"

    next_run = subprocess.run(
        [
            "systemctl", "show", timer,
            "--property=NextElapseUSecRealtime",
            "--value"
        ],
        capture_output=True,
        text=True,
        timeout=15
    )

    active = subprocess.run(
        [
            "systemctl",
            "is-active",
            "--quiet",
            timer
        ],
        capture_output=True,
        timeout=15
    ).returncode == 0

    events = folder / "events.json"

    return {
        "settings": schedule_read(identifier),
        "timerActive": active,
        "nextRun": (
            next_run.stdout.strip()
            if next_run.returncode == 0
            else ""
        ),
        "events": (
            json.loads(events.read_text())
            if events.exists()
            else []
        )
    }


def schedule_save(identifier, value, worker_source):
    base, folder, prefix = schedule_paths(identifier)
    settings = schedule_settings(value)

    manifest = json.loads(
        (base / "manifest.json").read_text()
    )

    if manifest.get("version") != "16.0":
        raise RuntimeError(
            "Scheduled online backups currently support Odoo 16 only."
        )

    engine = base64.b64decode(worker_source)
    constants = repr(online_worker.__code__.co_consts)

    if (
        "applicationStartedBefore" not in constants
        or "applicationStartedAfter" not in constants
    ):
        raise RuntimeError(
            "Install the backup restart-verification update first."
        )

    calendar = (
        "*-*-* "
        + settings["time"]
        + ":00 "
        + settings["timezone"]
    )

    run(
        ["systemd-analyze", "calendar", calendar],
        "Validate calendar",
        20
    )

    folder.mkdir(mode=0o700, exist_ok=True)

    service_name = prefix + "-backup.service"
    timer_name = prefix + "-backup.timer"

    service = Path("/etc/systemd/system") / service_name
    timer = Path("/etc/systemd/system") / timer_name

    files = [
        folder / "settings.json",
        folder / "worker.py",
        service,
        timer
    ]

    with schedule_lock(prefix):
        previous = {
            file: file.read_bytes() if file.exists() else None
            for file in files
        }

        old_enabled = schedule_read(identifier)["enabled"]

        try:
            # This stops the timer, not an already launched backup.
            if timer.exists():
                run(
                    [
                        "systemctl",
                        "disable",
                        "--now",
                        timer_name
                    ],
                    "Pause previous timer",
                    20
                )

            write_json(
                folder / "settings.json",
                settings
            )

            temporary = folder / "worker.pending"
            temporary.write_bytes(engine)
            temporary.chmod(0o600)

            os.replace(
                temporary,
                folder / "worker.py"
            )

            service.write_text(
                "[Unit]\n"
                "Description=Orbit scheduled online backup\n"
                "After=docker.service\n"
                "Requires=docker.service\n"
                "[Service]\n"
                "Type=oneshot\n"
                "UMask=0077\n"
                "TimeoutStartSec=120\n"
                "ExecStart=/usr/bin/python3 "
                + str(folder / "worker.py")
                + " --scheduled "
                + identifier
                + "\n"
            )

            timer.write_text(
                "[Unit]\n"
                "Description=Orbit daily backup timer\n"
                "[Timer]\n"
                "OnCalendar="
                + calendar
                + "\n"
                "Persistent=true\n"
                "AccuracySec=1min\n"
                "Unit="
                + service_name
                + "\n"
                "[Install]\n"
                "WantedBy=timers.target\n"
            )

            service.chmod(0o644)
            timer.chmod(0o644)

            run(
                ["systemctl", "daemon-reload"],
                "Reload backup timer",
                20
            )

            if settings["enabled"]:
                run(
                    [
                        "systemctl",
                        "enable",
                        "--now",
                        timer_name
                    ],
                    "Enable backup timer",
                    20
                )

        except Exception:
            subprocess.run(
                [
                    "systemctl",
                    "disable",
                    "--now",
                    timer_name
                ],
                capture_output=True,
                timeout=20
            )

            for file, content in previous.items():
                if content is None:
                    file.unlink(missing_ok=True)
                else:
                    file.write_bytes(content)

            subprocess.run(
                ["systemctl", "daemon-reload"],
                capture_output=True,
                timeout=20
            )

            if old_enabled:
                subprocess.run(
                    [
                        "systemctl",
                        "enable",
                        "--now",
                        timer_name
                    ],
                    capture_output=True,
                    timeout=20
                )

            raise

    schedule_event(
        identifier,
        "saved",
        "Daily online schedule "
        + ("enabled" if settings["enabled"] else "disabled")
    )

    return schedule_status(identifier)


def active_backup(identifier):
    base, folder, prefix = schedule_paths(identifier)
    jobs = base / "backup-jobs"

    if not jobs.exists():
        return False

    for status in jobs.glob("*/status.json"):
        record = json.loads(status.read_text())

        if record.get("state") not in ("queued", "running"):
            continue

        backup_id = valid_id(record["id"])

        unit = (
            "orbit-backup-"
            + backup_id.replace("-", "")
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
                "reloading",
                "deactivating"
            )
        ):
            return True

    return False


def start_backup(payload, worker_source):
    identifier = valid_id(payload["id"])
    base, folder, prefix = schedule_paths(identifier)

    with schedule_lock(prefix):
        if (base / "delete-state.json").exists():
            raise RuntimeError(
                "Instance deletion has started. "
                "Backups cannot start."
            )
        if active_backup(identifier):
            if payload.get("scheduled"):
                schedule_event(
                    identifier,
                    "skipped",
                    "Another backup is already running."
                )

                return {"skipped": True}

            raise RuntimeError(
                "Another backup is already running. "
                "Wait for it to finish."
            )

        settings = (
            schedule_read(identifier)
            if payload.get("scheduled")
            else None
        )

        if (
            settings is not None
            and not settings["enabled"]
        ):
            schedule_event(
                identifier,
                "skipped",
                "Schedule is disabled."
            )

            return {"skipped": True}

        previous_payload = globals().get("PAYLOAD")
        globals()["PAYLOAD"] = payload

        try:
            result = _schedule_api(
                payload,
                worker_source
            )
        finally:
            if previous_payload is None:
                globals().pop("PAYLOAD", None)
            else:
                globals()["PAYLOAD"] = previous_payload

        if payload.get("scheduled"):
            schedule_event(
                identifier,
                "started",
                "Scheduled online backup launched.",
                result["id"]
            )

        return result


def write_json(filename, data):
    if (
        filename.name == "status.json"
        and data.get("state") == "queued"
        and globals().get("PAYLOAD", {}).get("scheduled")
    ):
        data = dict(data, scheduled=True)

    return _schedule_write_json(filename, data)


def _prune_scheduled(identifier):
    base, folder, prefix = schedule_paths(identifier)
    settings = schedule_read(identifier)

    if not settings["enabled"]:
        return

    offsite = globals().get("r2_settings")

    destination = (
        offsite(identifier)
        if offsite
        else None
    )

    lock = open(
        "/run/lock/" + prefix + "-archives.lock",
        "a"
    )

    try:
        try:
            fcntl.flock(
                lock.fileno(),
                fcntl.LOCK_EX | fcntl.LOCK_NB
            )
        except BlockingIOError:
            schedule_event(
                identifier,
                "retention",
                "Retention postponed: an archive is in use."
            )

            return

        records = []

        for status in (
            base / "backup-jobs"
        ).glob("*/status.json"):
            record = json.loads(status.read_text())

            if (
                record.get("instanceId") == identifier
                and record.get("state") == "completed"
                and record.get("scheduled") is True
            ):
                valid_id(record["id"])
                records.append((status, record))

        records.sort(
            key=lambda item: item[1].get(
                "completedAt",
                item[1]["createdAt"]
            ),
            reverse=True
        )

        protected = {
            record["id"]
            for _, record in records[:settings["retain"]]
        }

        if destination and destination["enabled"]:
            protected.update(
                record["id"]
                for _, record in records
                if (
                    record.get("offsiteState") != "verified"
                    or record.get("offsiteRepoId")
                    != destination["repoId"]
                )
            )

        verified = next(
            (
                record
                for _, record in records
                if record.get("verification")
                == "restored_on_test_instance"
            ),
            None
        )

        if verified:
            protected.add(verified["id"])

        removed = 0

        for status, record in records:
            if record["id"] in protected:
                continue

            archive = (
                Path("/var/backups/orbit")
                / identifier
                / (record["id"] + ".tar.gz")
            )

            if (
                not archive.exists()
                or archive.is_symlink()
                or not archive.is_file()
            ):
                continue

            if record.get("archivePath") != str(archive):
                continue

            archive.unlink()

            record.update(
                state="pruned",
                phase="Scheduled archive removed by retention",
                prunedAt=time.time()
            )

            write_json(status, record)
            removed += 1

        if removed:
            schedule_event(
                identifier,
                "retention",
                "Removed "
                + str(removed)
                + " old scheduled archive(s). "
                "Manual archives were kept."
            )

    finally:
        lock.close()


def prune_scheduled(identifier):
    base, folder, prefix = schedule_paths(identifier)

    with schedule_lock(prefix):
        _prune_scheduled(identifier)


def scheduled_finished(job):
    record = json.loads(
        (job / "status.json").read_text()
    )

    if not record.get("scheduled"):
        return

    identifier = record["instanceId"]

    schedule_event(
        identifier,
        record["state"],
        record.get("error") or record["phase"],
        record["id"]
    )

    if (
        record["state"] == "completed"
        and record.get("applicationStartUnchanged") is True
    ):

        offsite = globals().get("r2_settings")

        destination = (
            offsite(identifier)
            if offsite
            else None
        )

        if (
            destination
            and destination["enabled"]
            and record.get("offsiteState") != "verified"
        ):
            schedule_event(
                identifier,
                "retention",
                "Local retention will run after R2 verification.",
                record["id"]
            )

            return

        try:
            prune_scheduled(identifier)
        except Exception as error:
            update(
                job,
                retentionError="Retention failed: " + str(error)
            )

            schedule_event(
                identifier,
                "warning",
                "Backup completed but retention failed. "
                "Existing archives may remain.",
                record["id"]
            )

    elif record["state"] == "completed":
        schedule_event(
            identifier,
            "warning",
            "Backup completed; restart verification "
            "did not pass, so retention was skipped.",
            record["id"]
        )


def worker(job):
    _schedule_worker(job)
    scheduled_finished(job)


def finalize(job):
    before = json.loads(
        (job / "status.json").read_text()
    )["state"]

    _schedule_finalize(job)

    if before not in ("completed", "failed"):
        scheduled_finished(job)


def api(payload, worker_source):
    action = payload["action"]
    identifier = valid_id(payload["id"])

    if (
        action.startswith("schedule")
        and os.geteuid() != 0
    ):
        raise RuntimeError(
            "Backup scheduling requires root SSH access."
        )

    if action == "scheduleGet":
        return schedule_status(identifier)

    if action == "scheduleSave":
        return schedule_save(
            identifier,
            payload["settings"],
            worker_source
        )

    if action == "scheduleRun":
        base, folder, prefix = schedule_paths(identifier)

        if not schedule_read(identifier)["enabled"]:
            raise RuntimeError(
                "Save and enable the schedule before testing it."
            )

        run(
            [
                "systemctl",
                "start",
                "--no-block",
                prefix + "-backup.service"
            ],
            "Launch scheduled backup",
            20
        )

        return {"started": True}

    if action == "start":
        return start_backup(
            payload,
            worker_source
        )

    return _schedule_api(payload, worker_source)


if (
    __name__ == "__main__"
    and len(sys.argv) == 3
    and sys.argv[1] == "--scheduled"
):
    identifier = valid_id(sys.argv[2])

    encoded_worker = base64.b64encode(
        Path(__file__).read_bytes()
    ).decode()

    try:
        start_backup(
            {
                "id": identifier,
                "action": "start",
                "mode": "online",
                "scheduled": True,
                "backupId": str(uuid.uuid4())
            },
            encoded_worker
        )
    except Exception as error:
        schedule_event(
            identifier,
            "failed",
            str(error)
        )

        raise

    raise SystemExit(0)