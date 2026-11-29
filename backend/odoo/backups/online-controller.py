# Loaded inside the existing backup worker.

maintenance_worker = worker
maintenance_finalize = finalize
original_api = api
original_write_json = write_json




def write_json(filename, data):
    if (
        filename.name == "status.json"
        and data.get("state") == "queued"
        and "mode" not in data
    ):
        data = dict(data)

        data["mode"] = globals().get(
            "PAYLOAD", {}
        ).get("mode", "maintenance")

        data["verification"] = "restore_not_tested"

    original_write_json(filename, data)


def online_helper_name(job):
    return (
        "orbit-online-"
        + valid_id(job.name).replace("-", "")
    )


def cleanup_online_helper(job):
    try:
        result = subprocess.run([
            "docker", "rm", "-f",
            online_helper_name(job)
        ],
            capture_output=True,
            text=True,
            timeout=30
        )

        if (
            result.returncode != 0
            and "No such container" not in result.stderr
        ):
            update(
                job,
                cleanupError=(
                    "Backup helper cleanup could not "
                    "be confirmed. Check Docker."
                )
            )

    except Exception:
        update(
            job,
            cleanupError=(
                "Backup helper cleanup could not "
                "be confirmed. Check Docker."
            )
        )

def application_start_state(application):
    value = json.loads(run([
        "docker",
        "inspect",
        "--format",
        "{{json .State}}",
        application
    ], "Read Odoo running state"))

    if (
        not value.get("Running")
        or not value.get("StartedAt")
    ):
        raise RuntimeError(
            "Odoo must be running for an online backup."
        )

    return value["StartedAt"]

def online_worker(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    identifier = valid_id(data["instanceId"])
    backup_id = valid_id(data["id"])

    base = Path("/opt/orbit/instances") / identifier

    prefix = (
        "orbit-"
        + identifier.replace("-", "")[:16]
    )
    database = prefix + "-db"

    stage = job / "staging"

    target = (
        Path("/var/backups/orbit") / identifier
    )

    partial = target / (backup_id + ".partial")
    archive = target / (backup_id + ".tar.gz")

    lock_file = None

    try:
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
                "Another instance operation is running."
            )

        update(
            job,
            state="running",
            phase="Preparing online snapshot"
        )

        metadata = json.loads(
            (base / "manifest.json").read_text()
        )

        if metadata["version"] != "16.0":
            raise RuntimeError(
                "Online snapshot mode currently "
                "supports Odoo 16 only."
            )

        if not running(database):
            raise RuntimeError(
                "PostgreSQL must be running."
            )

        application = metadata["applicationContainer"]

        started_before = application_start_state(
            application
        )

        update(
            job,
            applicationStartedBefore=started_before
        )

        image = metadata["odooDigest"]

        import re

        if not re.fullmatch(
            r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
            image
        ):
            raise RuntimeError(
                "Unexpected Odoo image reference."
            )

        target.mkdir(
            parents=True,
            mode=0o700,
            exist_ok=True
        )

        database_bytes = int(run([
            "docker", "exec", database,
            "psql",
            "-U", "postgres",
            "-d", "postgres",
            "-At",
            "-c", "SELECT pg_database_size('odoo');"
        ], "Database size check"))

        volume = run([
            "docker", "volume", "inspect",
            "--format", "{{.Mountpoint}}",
            prefix + "-data"
        ], "Filestore lookup")

        filestore_root = Path(volume) / "filestore"

        if filestore_root.is_symlink():
            raise RuntimeError(
                "Filestore parent is a symbolic link."
            )

        estimated = (
            database_bytes
            + tree_size(filestore_root / "odoo")
            + tree_size(base / "extra-addons")
        )

        if (
            shutil.disk_usage(target).free
            < estimated * 3 + 512 * 1024**2
        ):
            raise RuntimeError(
                "Not enough free space for staging "
                "and the archive."
            )

        stage.mkdir(mode=0o700)

        engine = job / "online-engine.py"

        engine.write_bytes(
            base64.b64decode(ONLINE_ENGINE_SOURCE)
        )
        engine.chmod(0o600)

        update(
            job,
            phase="Exporting online snapshot"
        )

        run([
            "docker", "run", "-d", "--rm",
            "--name", online_helper_name(job),
            "--network", prefix + "-network",
            "--user", "0",
            "--cpus", "1",
            "--memory", "1g",
            "--volume",
            str(base / "odoo.conf") + ":/etc/odoo/odoo.conf:ro",
            "--volume",
            prefix + "-data:/var/lib/odoo:ro",
            "--volume",
            str(stage) + ":/backup",
            "--volume",
            str(engine) + ":/online-engine.py:ro",
            "--entrypoint", "python3",
            image,
            "/online-engine.py"
        ], "Start snapshot coordinator", 60)

        result_file = stage / "online-result.json"

        def wait_for_snapshot_file(filename, timeout):
            deadline = time.monotonic() + timeout

            while not filename.is_file():
                if result_file.is_file():
                    early = json.loads(result_file.read_text())

                    if not early.get("success"):
                        raise RuntimeError(
                            early.get(
                                "error",
                                "Snapshot coordinator failed."
                            )
                        )

                if time.monotonic() >= deadline:
                    raise RuntimeError(
                        "Timed out waiting for snapshot coordinator."
                    )

                try:
                    active = running(online_helper_name(job))
                except Exception:
                    active = False

                if not active and not filename.is_file():
                    raise RuntimeError(
                        "Snapshot coordinator exited unexpectedly."
                    )

                time.sleep(1)

            return json.loads(filename.read_text())

        ready = wait_for_snapshot_file(
            stage / "snapshot-ready.json",
            120
        )

        snapshot_id = ready.get("snapshot", "")

        if (
            not isinstance(snapshot_id, str)
            or not re.fullmatch(
                r"[0-9A-Fa-f-]{3,100}",
                snapshot_id
            )
        ):
            raise RuntimeError(
                "Invalid exported PostgreSQL snapshot identifier."
            )

        dump_tool = run([
            "docker", "exec", database,
            "pg_dump", "--version"
        ], "Dump tool version")

        restore_tool = run([
            "docker", "exec", database,
            "pg_restore", "--version"
        ], "Restore tool version")

        server_major = int(run([
            "docker", "exec", database,
            "psql",
            "-U", "postgres",
            "-d", "postgres",
            "-At",
            "-c", "SHOW server_version_num;"
        ], "Database server version")) // 10000

        for tool in (dump_tool, restore_tool):
            match = re.search(
                r"\(PostgreSQL\)\s+(\d+)",
                tool
            )

            if (
                not match
                or int(match.group(1)) != server_major
            ):
                raise RuntimeError(
                    "Database-container dump and restore tools "
                    "must match its server major version."
                )

        update(
            job,
            phase="Dumping shared snapshot with matching PostgreSQL tools"
        )

        try:
            with (stage / "database.dump").open("wb") as output:
                dumped = subprocess.run([
                    "docker", "exec", database,
                    "pg_dump",
                    "-U", "postgres",
                    "-d", "odoo",
                    "--format=custom",
                    "--no-owner",
                    "--no-acl",
                    "--lock-wait-timeout=10s",
                    "--snapshot=" + snapshot_id
                ],
                    stdout=output,
                    stderr=subprocess.PIPE,
                    timeout=3600
                )

            if dumped.returncode != 0:
                details = dumped.stderr.decode(
                    "utf-8",
                    errors="replace"
                )[-2000:]

                raise RuntimeError(
                    "Database snapshot dump failed: " + details
                )

        except Exception:
            write_json(
                stage / "dump-result.json",
                {"success": False}
            )
            raise

        write_json(
            stage / "dump-result.json",
            {"success": True}
        )

        update(job, phase="Exporting online snapshot")

        result = wait_for_snapshot_file(
            result_file,
            5400
        )

        if not result.get("success"):
            raise RuntimeError(
                result.get("error", "Online snapshot failed.")
            )

        for filename in (
            "snapshot-ready.json",
            "dump-result.json"
        ):
            (stage / filename).unlink(missing_ok=True)

        update(
            job,
            phase="Checking database dump",
            verifiedFiles=result["verifiedFiles"]
        )

        dump = stage / "database.dump"

        with (
            dump.open("rb") as source,
            tempfile.TemporaryFile() as output
        ):
            run([
                "docker", "exec", "-i",
                database,
                "pg_restore", "--list"
            ],
                "Dump validation",
                120,
                stdin=source,
                stdout=output
            )

        update(
            job,
            phase="Copying addon source and configuration"
        )

        copy_tree(
            base / "extra-addons",
            stage / "addons"
        )

        shutil.copy2(
            base / "odoo.conf",
            stage / "odoo.conf"
        )

        repositories = base / "repositories.json"

        if repositories.exists():
            shutil.copy2(
                repositories,
                stage / "repositories.json"
            )

        write_json(stage / "manifest.json", {
            "format": "orbit-odoo-backup-v1",
            "mode": "online-snapshot",
            "id": backup_id,
            "instanceId": identifier,
            "createdAt": data["createdAt"],
            "database": "odoo",
            "databaseFormat": "pg_dump-custom",
            "version": metadata["version"],
            "odooDigest": image,
            "postgresDigest": metadata["postgresDigest"],
            "databaseSha256": digest(dump), "dumpTool": dump_tool, "restoreTool": restore_tool,
            "snapshot": result["snapshot"],
            "verifiedFiles": result["verifiedFiles"],
            "modules": result["modules"],
            "verification": "restore_not_tested",
            "contains": [
                "database",
                "filestore",
                "addons",
                "configuration"
            ]
        })

        (stage / "progress.json").unlink(
            missing_ok=True
        )

        update(
            job,
            phase="Compressing archive"
        )

        with partial.open("xb") as output:
            os.chmod(partial, 0o600)

            with tarfile.open(
                fileobj=output,
                mode="w:gz"
            ) as bundle:
                for child in sorted(stage.iterdir()):
                    bundle.add(
                        child,
                        arcname=child.name
                    )

        update(
            job,
            phase="Calculating archive checksum"
        )

        checksum = digest(partial)

        started_after = application_start_state(
            application
        )

        update(
            job,
            applicationStartedAfter=started_after,
            applicationStartUnchanged=(
                    started_before == started_after
            )
        )

        os.replace(partial, archive)

        update(
            job,
            state="completed",
            phase="Online backup complete",
            archivePath=str(archive),
            sizeBytes=archive.stat().st_size,
            sha256=checksum,
            completedAt=time.time()
        )

    except Exception as error:
        update(
            job,
            state="failed",
            phase="Online backup failed",
            error=str(error),
            completedAt=time.time()
        )

    finally:
        cleanup_online_helper(job)

        if stage.exists():
            shutil.rmtree(stage)

        partial.unlink(missing_ok=True)

        if lock_file:
            lock_file.close()


def worker(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    if data.get("mode", "maintenance") == "online":
        online_worker(job)
    else:
        maintenance_worker(job)


def finalize(job):
    data = json.loads(
        (job / "status.json").read_text()
    )

    if data.get("mode", "maintenance") != "online":
        maintenance_finalize(job)
        return

    cleanup_online_helper(job)

    if data["state"] not in ("completed", "failed"):
        update(
            job,
            state="failed",
            phase="Online backup interrupted",
            error=(
                "Background service ended "
                "before completion."
            ),
            completedAt=time.time()
        )

    shutil.rmtree(
        job / "staging",
        ignore_errors=True
    )

    partial = (
        Path("/var/backups/orbit")
        / valid_id(data["instanceId"])
        / (valid_id(data["id"]) + ".partial")
    )

    partial.unlink(missing_ok=True)


def api(payload, worker_source):
    mode = payload.get("mode", "maintenance")

    if mode not in ("maintenance", "online"):
        raise RuntimeError(
            "Unsupported backup mode."
        )

    result = original_api(payload, worker_source)

    if payload["action"] == "list":
        for row in result:
            if (
                row.get("mode") == "online"
                and row["state"] == "running"
                and row["phase"] == "Exporting online snapshot"
            ):
                progress_file = (
                    Path("/opt/orbit/instances")
                    / valid_id(payload["id"])
                    / "backup-jobs"
                    / valid_id(row["id"])
                    / "staging"
                    / "progress.json"
                )

                if progress_file.exists():
                    try:
                        progress = json.loads(
                            progress_file.read_text()
                        )

                        row["phase"] = progress["phase"]

                        row["verifiedFiles"] = progress.get(
                            "verifiedFiles", 0
                        )

                    except (
                        OSError,
                        ValueError,
                        KeyError
                    ):
                        pass

    return result