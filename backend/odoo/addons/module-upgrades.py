def module_finalize(
    job,
    locked=False,
    error="Upgrade interrupted. Review the pre-upgrade backup."
):
    spec = read(job / "spec.json")

    if not locked:
        with lock(spec["id"], "-addons", wait=30):
            return module_finalize(job, True, error)

    data = read(job / "status.json")
    base = Path("/opt/orbit/instances") / spec["id"]
    marker = base / "module-upgrade-block.json"
    hold = read(marker)

    if (
        data.get("state") == "completed"
        and hold.get("jobId") != job.name
    ):
        return

    if data.get("state") == "failed":
        error = data.get("error") or error

    errors = []
    cleanup_required = False

    try:
        module_cleanup(job)
    except Exception as failure:
        errors.append(str(failure))
        cleanup_required = True

    if data.get("moduleUpgradeVerified"):
        try:
            if hold.get("jobId") == job.name:
                with lock(spec["id"], "-control", wait=30):
                    run([
                        "docker", "update",
                        "--restart=" + module_policy(hold["policy"]),
                        hold["container"]
                    ])
                    module_marker(marker)

            update(
                job,
                state="completed",
                phase="Module upgrade verified; check current Odoo status.",
                error=""
            )
            return

        except Exception as failure:
            errors.append(str(failure))
            update(job, moduleUpgradeVerified=False)

    if (
        data.get("state") not in ("queued", "running")
        and hold.get("jobId") != job.name
    ):
        return

    held = hold.get("jobId") == job.name

    if held:
        with lock(spec["id"], "-control", wait=30):
            commands = (
                [
                    "docker", "update",
                    "--restart=no", hold["container"]
                ],
                [
                    "docker", "stop", "--time", "30",
                    hold["container"]
                ]
            )

            for command in commands:
                try:
                    run(command, 45)
                except Exception as failure:
                    errors.append(str(failure))

            schedule = base / "backup-schedule/settings.json"

            if schedule.exists():
                settings = read(schedule)
                settings["enabled"] = False
                atomic(schedule, json.dumps(settings).encode())

            prefix = (
                "orbit-"
                + spec["id"].replace("-", "")[:16]
            )

            subprocess.run(
                [
                    "systemctl", "disable", "--now",
                    prefix + "-backup.timer"
                ],
                capture_output=True,
                timeout=20
            )

    update(
        job,
        state="failed",
        phase=(
            "Upgrade failed; database recovery required"
            if held else "Upgrade did not start"
        ),
        error=error + (
            " " + "; ".join(errors) if errors else ""
        ),
        needsRecovery=False,
        databaseRestoreRequired=held,
        helperCleanupRequired=cleanup_required
    )


def module_worker(job):
    spec = read(job / "spec.json")
    module_action = spec.get("moduleAction", "upgrade")
    base = Path("/opt/orbit/instances") / spec["id"]
    names = spec["modules"]

    with lock(spec["id"], "-addons", wait=30):
        update(
            job,
            state="running",
            phase="Validate selected modules",
            moduleAction=module_action
        )

        try:
            if (base / "module-upgrade-block.json").exists():
                raise RuntimeError(
                    "This instance requires database recovery first."
                )

            with lock(spec["id"], "-control", wait=30):
                module_conflicts(base)
                manifest, app = module_context(base)

                current_selection = module_selection(
                    base, manifest, names, module_action
                )

                if current_selection != spec["expected"]:
                    raise RuntimeError(
                        "Module state changed. Refresh and review again."
                    )

                before = module_snapshot(base)
                secrets = module_config(base, job)

                update(
                    job,
                    phase="Check manifests/dependencies in the pinned image"
                )

                source_versions = module_paths(
                    base,
                    job,
                    manifest,
                    app,
                    names,
                    module_catalog(
                        base, manifest, include_available=True
                    ),
                    secrets,
                    spec["expected"] if module_action == "upgrade" else {}
                )

            archive = backup(job, spec, base)

            with lock(spec["id"], "-control", wait=30):
                module_conflicts(base)
                manifest, app = module_context(base)

                current_selection = module_selection(
                    base, manifest, names, module_action
                )

                if (
                    module_snapshot(base) != before
                    or current_selection != spec["expected"]
                ):
                    raise RuntimeError(
                        "Source/configuration/module state changed "
                        "during backup. Refresh and review again."
                    )

                for repo in read(base / "repositories.json"):
                    if set(repo.get("modules", [])) & set(names):
                        verify_archive(
                            archive,
                            repo["name"],
                            fingerprint(base, repo["name"])
                        )

                policy = app["HostConfig"]["RestartPolicy"]
                module_policy(policy)

                helper = "orbit-module-" + job.name.replace("-", "")

                run([
                    "docker", "create",
                    "--name", helper,
                    "--restart=no",
                    "--label", "orbit.module-upgrade=" + job.name,
                    "--network", manifest["network"],
                    "--user", app["Config"]["User"],
                    "--cap-drop=ALL",
                    "--security-opt=no-new-privileges",
                    "--memory=4g",
                    "--cpus=2",
                    "--pids-limit=256",
                    "--log-driver=json-file",
                    "--log-opt=max-size=10m",
                    "--log-opt=max-file=2",
                    "--volume",
                    str(job / "upgrade.conf") + ":/etc/odoo/odoo.conf:ro",
                    "--volume",
                    str(base / "extra-addons") + ":/mnt/extra-addons:ro",
                    "--volume",
                    manifest["dataVolume"] + ":/var/lib/odoo",
                    "--entrypoint", "odoo",
                    manifest["odooDigest"],
                    "-c", "/etc/odoo/odoo.conf",
                    "-d", "odoo",
                    "-i" if module_action == "install" else "-u",
                    ",".join(names),
                    "--stop-after-init",
                    "--without-demo" if manifest["version"] in ("19.0", "20.0") else "--without-demo=all",
                    "--no-http",
                    "--workers=0",
                    "--max-cron-threads=0"
                ])

                marker = base / "module-upgrade-block.json"

                module_marker(
                    marker,
                    dict(
                        jobId=job.name,
                        backupId=read(job / "status.json")["backupId"],
                        container=manifest["applicationContainer"],
                        policy=policy
                    )
                )

                update(
                    job,
                    phase="Stop Odoo for module " + module_action
                )

                run([
                    "docker", "update", "--restart=no",
                    manifest["applicationContainer"]
                ])

                run([
                    "docker", "stop", "--time", "30",
                    manifest["applicationContainer"]
                ], 45)

                current = json.loads(run([
                    "docker", "inspect",
                    manifest["applicationContainer"]
                ]))[0]

                if current["State"]["Running"]:
                    raise RuntimeError(
                        "Odoo did not stop. Module operation was not started."
                    )

                current_selection = module_selection(
                    base, manifest, names, module_action
                )

                if current_selection != spec["expected"]:
                    raise RuntimeError(
                        "Module state changed before the operation. "
                        "Review the pre-operation backup."
                    )

                update(
                    job,
                    databaseMayHaveChanged=True,
                    phase=(
                        "Run module " + module_action
                        + "; HTTP and cron disabled"
                    )
                )

                run(["docker", "start", helper])

                for attempt in range(1800):
                    info = json.loads(run([
                        "docker", "inspect", helper
                    ]))[0]

                    module_log(job, secrets)

                    if info["State"].get("Dead"):
                        raise RuntimeError(
                            "Module helper became unavailable. "
                            "Database recovery is required."
                        )

                    if info["State"].get("Status") == "exited":
                        if info["State"]["ExitCode"] != 0:
                            raise RuntimeError(
                                "Module operation exited with code "
                                + str(info["State"]["ExitCode"])
                                + ". Review its log and restore "
                                "the pre-operation backup."
                            )
                        break

                    time.sleep(2)
                else:
                    raise RuntimeError(
                        "Module operation timed out. "
                        "Database recovery is required."
                    )

                # Both install and upgrade must finish with installed modules.
                if module_versions(base, manifest, names) != source_versions:
                    raise RuntimeError("Installed versions do not match the reviewed addon sources.")
                module_cleanup(job)

                if spec.get("failureTest") is True:
                    update(
                        job,
                        failureTestTriggered=True,
                        phase="Recovery test: simulate failure after module changes"
                    )

                    raise RuntimeError(
                        "Recovery test: simulated failure after module changes. "
                        "Restore the pre-operation backup as a new instance."
                    )

                update(
                    job,
                    phase="Start Odoo and verify installed versions/login"
                )

                run([
                    "docker", "start",
                    manifest["applicationContainer"]
                ])

                wait_login(manifest["httpPort"])
                versions = module_versions(base, manifest, names)
                if versions != source_versions:
                    raise RuntimeError("Installed versions changed after Odoo restarted.")

                if module_snapshot(base) != before:
                    raise RuntimeError(
                        "Source/configuration changed during module operation."
                    )

                update(
                    job,
                    moduleUpgradeVerified=True,
                    upgradedVersions=versions,
                    databaseRestoreRequired=False
                )

                run([
                    "docker", "update",
                    "--restart=" + module_policy(policy),
                    manifest["applicationContainer"]
                ])

                module_marker(marker)

                update(
                    job,
                    state="completed",
                    phase=(
                        "Module " + module_action
                        + " completed; Odoo login passed. "
                        "Verify business workflows."
                    ),
                    completedAt=time.time()
                )

        except Exception as error:
            module_finalize(job, True, str(error))

_code_reconcile = reconcile


def reconcile(folder, states):
    for value in states:
        if value.get("kind") != "module_upgrade":
            continue

        if (
            value.get("state") == "failed"
            and value.get("helperCleanupRequired")
        ):
            module_finalize(
                folder / identity(value["id"]),
                True
            )
            value.update(read(
                folder / value["id"] / "status.json"
            ))
            continue

        if value.get("state") not in ("queued", "running"):
            continue

        unit = value.get("unit", "")

        if not re.fullmatch(
            r"orbit-addon-[a-f0-9]{32}",
            unit
        ):
            raise RuntimeError(
                "Invalid module upgrade service identity."
            )

        result = subprocess.run(
            [
                "systemctl", "is-active",
                unit + ".service"
            ],
            capture_output=True,
            text=True,
            timeout=10
        )

        if (
            result.returncode in (3, 4)
            and result.stdout.strip()
            in ("inactive", "failed", "unknown")
        ):
            module_finalize(
                folder / identity(value["id"]),
                True
            )
            value.update(read(
                folder / value["id"] / "status.json"
            ))

    _code_reconcile(
        folder,
        [
            value for value in states
            if value.get("kind") != "module_upgrade"
        ]
    )


def module_api(payload, base):
    manifest = read(base / "manifest.json")

    expected_db = (
        "orbit-"
        + payload["id"].replace("-", "")[:16]
        + "-db"
    )

    if (
        manifest.get("id") != payload["id"]
        or manifest.get("databaseContainer") != expected_db
    ):
        raise RuntimeError("Instance/database identity mismatch.")

    if manifest.get("version") not in ("16.0", "17.0", "18.0", "19.0", "20.0"):
        raise RuntimeError(
            "Module operations support Odoo 16.0 through 20.0."
        )

    folder = base / "addon-jobs"

    def states():
        return sorted(
            [
                read(path)
                for path in folder.glob("*/status.json")
            ],
            key=lambda row: row.get("createdAt", 0),
            reverse=True
        )

    if payload["action"] == "moduleInfo":
        rows = states()
        modules = None
        catalog_error = ""
        busy = False

        try:
            with lock(payload["id"], "-addons"):
                reconcile(folder, rows)

                if not (
                    base / "module-upgrade-block.json"
                ).exists():
                    try:
                        modules = module_catalog(
                            base, manifest, include_available=True
                        )
                    except Exception as error:
                        catalog_error = str(error)

        except RuntimeError as error:
            if str(error) != "Another instance operation is running.":
                raise
            busy = True

        jobs = [
            row for row in rows
            if row.get("kind") == "module_upgrade"
        ][:10]

        selected = (
            payload.get("jobId")
            or (jobs[0]["id"] if jobs else "")
        )

        log = ""

        if selected:
            selected = identity(selected)

            if any(row["id"] == selected for row in jobs):
                path = folder / selected / "upgrade.log"

                if path.is_file():
                    with path.open("rb") as stream:
                        stream.seek(max(
                            0, path.stat().st_size - 8000
                        ))
                        log = stream.read(8000).decode(
                            "utf-8",
                            errors="replace"
                        )

        hold = read(base / "module-upgrade-block.json")

        return dict(
            modules=modules,
            jobs=jobs,
            log=log,
            selectedId=selected,
            busy=busy,
            catalogError=catalog_error,
            blocked=(
                {
                    key: hold.get(key)
                    for key in ("jobId", "backupId")
                }
                if hold else None
            )
        )

    if payload["action"] != "moduleStart":
        raise RuntimeError("Unsupported module operation.")

    with lock(payload["id"], "-addons"):
        if (
            payload.get("reviewed") is not True
            or (base / "module-upgrade-block.json").exists()
        ):
            raise RuntimeError(
                "Review the upgrade, or restore the existing "
                "pre-upgrade backup first."
            )

        rows = states()
        reconcile(folder, rows)

        if any(
            row.get("state") in ("queued", "running")
            or row.get("needsRecovery")
            for row in rows
        ):
            raise RuntimeError(
                "Finish the existing instance operation/recovery first."
            )

        if (
            "failureTest" in payload
            and type(payload["failureTest"]) is not bool
        ):
            raise RuntimeError("Invalid module failure test flag.")
        names = payload.get("modules")

        if (
            not isinstance(names, list)
            or not 1 <= len(names) <= 20
            or any(
                not isinstance(name, str)
                or not re.fullmatch(
                    r"[A-Za-z_][A-Za-z0-9_]{0,99}", name
                )
                or name == "all"
                for name in names
            )
        ):
            raise RuntimeError(
                "Select 1–20 installed custom module names. "
                "'all' is not supported."
            )

        names = sorted(set(names))
        module_action = payload.get("moduleAction", "upgrade")

        expected = module_selection(
            base, manifest, names, module_action
        )
        operation = str(uuid.uuid4())
        job = folder / operation

        job.mkdir(parents=True, mode=0o700)

        spec = dict(
            id=payload["id"],
            kind="module_upgrade",
            moduleAction=module_action,
            modules=names,
            expected=expected,
            failureTest=payload.get("failureTest") is True
        )
        atomic(
            job / "spec.json",
            json.dumps(spec).encode()
        )

        atomic(
            job / "worker.py",
            base64.b64decode(WORKER_SOURCE)
        )

        update(
            job,
            id=operation,
            kind="module_upgrade",
            name="Modules: " + ", ".join(names),
            modules=names,
            state="queued",
            moduleAction=module_action,
            createdAt=time.time(),
            needsRecovery=False
        )

        launch(job, "--worker")

        return {"id": operation}
