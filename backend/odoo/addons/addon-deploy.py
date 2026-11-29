import ast
import base64
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import time
import urllib.request
import uuid

helpers = {"__name__": "orbit_git_helpers"}
exec(base64.b64decode(GIT_SOURCE), helpers)
git = helpers["git"]


def identity(value):
    if str(uuid.UUID(value)) != value:
        raise RuntimeError("Invalid identity.")
    return value


def read(path):
    if path.is_symlink():
        raise RuntimeError("Unexpected file link.")
    return json.loads(path.read_text()) if path.is_file() else {}


def atomic(path, content, mode=0o600, owner=None):
    temporary = path.with_name(path.name + ".tmp")
    if path.is_symlink() or temporary.is_symlink():
        raise RuntimeError("Unexpected file link.")
    with temporary.open("wb") as stream:
        os.fchmod(stream.fileno(), mode)
        if owner:
            os.fchown(stream.fileno(), *owner)
        stream.write(content)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)


def update(job, **values):
    data = read(job / "status.json")
    data.update(values)
    atomic(job / "status.json", json.dumps(data).encode())


@contextlib.contextmanager
def lock(identifier, suffix, wait=0):
    name = "orbit-" + identifier.replace("-", "")[:16] + suffix
    with open("/run/lock/" + name + ".lock", "a") as stream:
        for attempt in range(wait + 1):
            try:
                fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if attempt == wait:
                    raise RuntimeError("Another instance operation is running.")
                time.sleep(1)
        yield


def run(args, timeout=60):
    result = subprocess.run(
        args, capture_output=True, text=True, timeout=timeout
    )
    if result.returncode:
        raise RuntimeError("Command failed: " + " ".join(args[:2]))
    return result.stdout


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(part)
    return value.hexdigest()

def inventory(folder, normalize=False):
    result, total = {}, 0
    if folder.is_symlink() or not folder.is_dir():
        raise RuntimeError("A regular addon directory is required.")

    for directory, folders, files in os.walk(folder):
        folders[:] = [name for name in folders if name != ".git"]
        for name in folders + files:
            if (Path(directory) / name).is_symlink():
                raise RuntimeError("Symlinks are not supported by this updater.")

        if normalize:
            Path(directory).chmod(0o755)

        for name in files:
            path = Path(directory) / name
            if not stat.S_ISREG(path.stat().st_mode):
                raise RuntimeError("Unsupported addon file type.")

            total += path.stat().st_size
            if total > 2 * 1024**3 or len(result) >= 50000:
                raise RuntimeError("Addon tree exceeds the 2 GB / 50,000 file limit.")

            executable = bool(path.stat().st_mode & 0o111)
            if normalize:
                path.chmod(0o755 if executable else 0o644)

            result[path.relative_to(folder).as_posix()] = [
                digest(path), executable
            ]
    return result


def fingerprint(base, name):
    return {
        "files": inventory(base / "extra-addons" / name),
        "config": digest(base / "odoo.conf"),
        "records": digest(base / "repositories.json")
    }


def compatible(old, new, version):
    if requirements(old) != requirements(new):
        raise RuntimeError(
            "Python requirements changed. "
            "Dependency installation is not included in this updater."
        )
    def manifests(folder):
        return {
            path.relative_to(folder).as_posix():
                ast.literal_eval(path.read_text(encoding="utf-8-sig"))
            for path in folder.rglob("__manifest__.py")
            if ".git" not in path.relative_to(folder).parts
        }

    previous, proposed = manifests(old), manifests(new)
    if not previous or set(previous) != set(proposed):
        raise RuntimeError(
            "This updater requires unchanged addon folders. "
            "Adding/removing addons is a separate step."
        )

    for path, value in proposed.items():
        declared = str(value.get("version", "")).strip()
        parts = declared.split(".")

        # Four/five-part versions normally include an Odoo prefix,
        # for example 16.0.1.0.0. Generic 1.0.0 has no Odoo prefix.
        previous_version = str(
            previous[path].get("version", "")
        ).strip()


        if (
            declared != previous_version
            and len(parts) >= 4
            and not declared.startswith(version + ".")
        ):
            raise RuntimeError(
                "Incompatible addon: "
                + path
                + " | Declared version: "
                + declared
                + " | Required Odoo: "
                + version
            )

        for key in ("depends", "external_dependencies", "installable"):
            if previous[path].get(key) != value.get(key):
                raise RuntimeError(
                    "Addon dependencies/installability changed. "
                    "Review them separately before deployment."
                )

def requirements(folder):
    return {
        path.relative_to(folder).as_posix(): digest(path)
            for path in folder.rglob("*")
            if path.is_file()
            and ".git" not in path.relative_to(folder).parts
            and (
                path.name.startswith("requirements")
                or path.name in ("pyproject.toml", "setup.py", "setup.cfg")
           )
        }


def backup(job, spec, base):
    backup_id = str(uuid.uuid4())
    manifest = read(base / "manifest.json")
    version = manifest.get("version")
    if version not in ("16.0", "17.0", "18.0", "19.0", "20.0"):
        raise RuntimeError("Unsupported Odoo backup version.")
    mode = "online" if version == "16.0" else "maintenance"
    update(job, backupId=backup_id, backupMode=mode,
           phase="Create fresh " + mode + " backup")

    payload = {
        "id": spec["id"],
        "action": "start",
        "mode": mode,
        "backupId": backup_id
    }
    source = (
        "import base64,json\nPAYLOAD=" + repr(payload)
        + "\nWORKER_SOURCE=" + repr(BACKUP_SOURCE)
        + "\n" + base64.b64decode(BACKUP_SOURCE).decode()
    )
    result = json.loads(run_backup(source))
    if not result.get("success"):
        raise RuntimeError(result.get("error", "Backup could not start."))

    status = base / "backup-jobs" / backup_id / "status.json"
    for attempt in range(1800):
        record = read(status)
        if record.get("state") == "failed":
            raise RuntimeError(
                "Pre-deployment backup failed. No code was deployed."
            )
        if record.get("state") == "completed":
            break
        time.sleep(2)
    else:
        raise RuntimeError("Backup is still pending. No code was deployed.")

    archive = (
        Path("/var/backups/orbit")
        / spec["id"] / (backup_id + ".tar.gz")
    )
    if (
        archive.is_symlink()
        or str(archive) != record.get("archivePath")
        or archive.stat().st_size != record.get("sizeBytes")
        or digest(archive) != record.get("sha256")
        or record.get("mode") != mode
        or record.get("restoreNeeded")
        or record.get("restartError")
        or (mode == "online" and record.get("applicationStartUnchanged") is not True)
        or (mode == "maintenance" and record.get("snapshotVerified") is not True)
    ):
        raise RuntimeError("Fresh backup verification failed.")

    wait_login(manifest["httpPort"])
    return archive


def run_backup(source):
    result = subprocess.run(
        ["/usr/bin/python3", "-"],
        input=source, capture_output=True, text=True, timeout=60
    )
    if result.returncode:
        raise RuntimeError("Backup request failed.")
    return result.stdout


def verify_archive(archive, name, before):
    files, hashes = {}, {}
    prefix = "addons/" + name + "/"

    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            path = member.name.removeprefix("./")
            if (
                path.startswith(prefix)
                and ".git" not in Path(path[len(prefix):]).parts
            ):
                if member.issym() or member.islnk():
                    raise RuntimeError("Unexpected backup source link.")

                if member.isfile():
                    stream = bundle.extractfile(member)
                    value = hashlib.sha256()
                    for part in iter(lambda: stream.read(1024 * 1024), b""):
                        value.update(part)
                    files[path[len(prefix):]] = [
                        value.hexdigest(), bool(member.mode & 0o111)
                    ]

            if path in ("odoo.conf", "repositories.json") and member.isfile():
                hashes[path] = hashlib.sha256(
                    bundle.extractfile(member).read()
                ).hexdigest()

    if (
        files != before["files"]
        or hashes.get("odoo.conf") != before["config"]
        or hashes.get("repositories.json") != before["records"]
    ):
        raise RuntimeError(
            "The fresh backup does not match the current code/configuration."
        )
def healthy(port):
    try:
        opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({})
        )
        url = (
            "http://127.0.0.1:" + str(port)
            + "/web/login?db=odoo"
        )
        with opener.open(url, timeout=5) as response:
            return response.status == 200
    except Exception:
        return False


def wait_login(port):
    for attempt in range(60):
        if healthy(port):
            return
        time.sleep(2)
    raise RuntimeError("Odoo login did not become healthy.")


def rollback(job):
    journal = read(job / "journal.json")
    if not journal or read(job / "status.json").get("rolledBack"):
        return

    spec = read(job / "spec.json")
    base = Path("/opt/orbit/instances") / spec["id"]
    destination = base / "extra-addons" / spec["name"]
    old = job / "previous"

    if (
        not old.exists()
        and fingerprint(base, spec["name"]) != journal["before"]
    ):
        raise RuntimeError(
            "Previous code is unavailable. "
            "Restore the verified backup as a new instance."
        )

    run(["docker", "stop", "--time", "30", journal["container"]], 45)

    if old.exists():
        if destination.exists():
            os.replace(
                destination,
                job / ("failed-" + uuid.uuid4().hex[:8])
            )
        shutil.copytree(old, destination)

    for filename in ("odoo.conf", "repositories.json"):
        mode, owner = journal["attributes"][filename]
        atomic(
            base / filename,
            (job / filename).read_bytes(),
            mode, owner
        )

    run(["docker", "start", journal["container"]])
    wait_login(journal["port"])

    if (
        fingerprint(base, spec["name"]) != journal["before"]
        or git([
            "-C", str(destination), "rev-parse", "HEAD"
        ]) != spec["previous"]
    ):
        raise RuntimeError(
            "Rollback verification failed. "
            "Review the previous code/configuration before continuing."
        )

    update(
        job,
        rolledBack=True,
        needsRecovery=False,
        rollbackVerified=True,
        rollbackCommit=spec["previous"],
        phase=(
            "Previous code/configuration restored. "
            "Database writes were not reversed."
        )
    )

def deploy(job, spec):
    base = Path("/opt/orbit/instances") / spec["id"]
    checked = helpers["check"]({
        "id": spec["id"], "name": spec["name"]
    })
    if (
        checked["currentCommit"] != spec["previous"]
        or checked["latestCommit"] != spec["target"]
        or checked["localCommit"] != spec["previous"]
        or checked["localChanges"] is not False
        or checked.get("previewError")
    ):
        raise RuntimeError(
            "The preview is stale or local changes exist. "
            "Check the revision again."
        )

    manifest = read(base / "manifest.json")
    if manifest.get("version") not in ("16.0", "17.0", "18.0", "19.0", "20.0"):
        raise RuntimeError("Addon deployment supports Odoo 16.0 through 20.0.")

    if not re.fullmatch(
        r"(?:docker.io/library/)?odoo@sha256:[a-f0-9]{64}",
        manifest.get("odooDigest", "")
    ):
        raise RuntimeError("A pinned official Odoo image is required.")

    container = "orbit-" + spec["id"].replace("-", "")[:16] + "-odoo"
    info = json.loads(run(["docker", "inspect", container]))[0]
    image = json.loads(run([
        "docker", "image", "inspect", manifest["odooDigest"]
    ]))[0]["Id"]

    if (
        manifest.get("applicationContainer") != container
        or info["Image"] != image
        or not info.get("State", {}).get("Running")
        or not any(
            m.get("Source") == str(base / "extra-addons")
            and m.get("Destination") == "/mnt/extra-addons"
            for m in info.get("Mounts", [])
        )
        or not any(
            m.get("Source") == str(base / "odoo.conf")
            and m.get("Destination") == "/etc/odoo/odoo.conf"
            for m in info.get("Mounts", [])
        )
    ):
        raise RuntimeError(
            "Odoo container identity/mount/running-state check failed."
        )

    if not healthy(manifest["httpPort"]):
        raise RuntimeError("Odoo login must be healthy before deployment.")

    before = fingerprint(base, spec["name"])
    update(job, phase="Download exact reviewed commit")
    stage = job / "staged"
    git(["init", str(stage)])

    rows = read(base / "repositories.json")
    repo = next(row for row in rows if row["name"] == spec["name"])

    git([
        "-C", str(stage), "fetch",
        "--no-tags", "--no-recurse-submodules", "--depth=1",
        "--", repo["url"], spec["target"]
    ])
    git(["-C", str(stage), "checkout", "--detach", "FETCH_HEAD"])

    if (
        git(["-C", str(stage), "rev-parse", "HEAD"]) != spec["target"]
        or (stage / ".gitmodules").exists()
    ):
        raise RuntimeError("Unexpected commit or unsupported Git submodules.")

    inventory(stage, normalize=True)
    compatible(base / "extra-addons" / spec["name"], stage, manifest["version"])

    for path in stage.rglob("*"):
        if path.is_file() and ".git" not in path.relative_to(stage).parts:
            with path.open("rb") as stream:
                if stream.read(100).startswith(
                    b"version https://git-lfs.github.com/spec/v1"
                ):
                    raise RuntimeError("Git LFS pointers are not supported.")

    archive = backup(job, spec, base)

    with lock(spec["id"], "-control", wait=30):
        if (
            fingerprint(base, spec["name"]) != before
            or (base / "delete-state.json").exists()
        ):
            raise RuntimeError(
                "Source/configuration changed during backup. "
                "No code was deployed."
            )

        verify_archive(archive, spec["name"], before)
        actual = json.loads(run(["docker", "inspect", container]))[0]
        local = base / "extra-addons" / spec["name"]

        if (
            not actual.get("State", {}).get("Running")
            or actual["Image"] != image
            or git(["-C", str(local), "rev-parse", "HEAD"]) != spec["previous"]
            or git([
                "-C", str(local), "status",
                "--porcelain", "--untracked-files=normal"
            ])
        ):
            raise RuntimeError(
                "The running instance/checkout changed during backup. "
                "No code was deployed."
            )

        attributes = {}
        for filename in ("odoo.conf", "repositories.json"):
            source = base / filename
            info = source.stat()
            attributes[filename] = [
                stat.S_IMODE(info.st_mode),
                [info.st_uid, info.st_gid]
            ]
            atomic(job / filename, source.read_bytes())

        atomic(job / "journal.json", json.dumps({
            "before": before,
            "attributes": attributes,
            "container": container,
            "port": manifest["httpPort"]
        }).encode())

        update(job, phase="Restart Odoo with reviewed source")
        run(["docker", "stop", "--time", "30", container], 45)
        os.replace(
            base / "extra-addons" / spec["name"],
            job / "previous"
        )
        os.replace(stage, base / "extra-addons" / spec["name"])

        repo["commit"] = spec["target"]
        atomic(base / "repositories.json", json.dumps(rows).encode())

        run(["docker", "start", container])
        wait_login(manifest["httpPort"])
        if spec.get("rollbackTest") is True:
            update(
                job,
                rollbackTestTriggered=True,
                phase="Rollback test: simulate failed post-deployment health check"
            )
            raise RuntimeError(
                "Rollback test: simulated post-deployment health-check failure."
            )

        update(
            job,
            phase=(
                "Reviewed commit deployed; login passed. "
                "Verify business workflows. "
                "No database modules were upgraded."
            )
        )
def worker(job, recover=False):
    spec = read(job / "spec.json")

    if spec.get("kind") == "module_upgrade":
        return module_worker(job)

    with lock(spec["id"], "-addons", wait=30):
        marker = (
            Path("/opt/orbit/instances")
            / spec["id"]
            / "module-upgrade-block.json"
        )

        if marker.exists():
            update(
                job,
                state="failed",
                needsRecovery=False,
                databaseRestoreRequired=True,
                error=(
                    "Database recovery is required. Restore the "
                    "pre-upgrade backup as a new instance."
                )
            )
            return
        update(
            job,
            state="running",
            error="",
            rollbackTest=spec.get("rollbackTest") is True
        )
        try:
            if recover:
                with lock(spec["id"], "-control", wait=30):
                    rollback(job)
            else:
                deploy(job, spec)

            update(job, state="completed", completedAt=time.time())

        except Exception as error:
            message = str(error)
            if (job / "journal.json").exists():
                try:
                    with lock(spec["id"], "-control", wait=30):
                        rollback(job)
                except Exception as rollback_error:
                    message += " Recovery needed: " + str(rollback_error)

            update(
                job,
                state="failed",
                error=message,
                phase=(
                    "Deployment failed; rollback verified"
                    if read(job / "status.json").get("rollbackVerified")
                    else "Deployment failed"
                ),
                needsRecovery=(
                    (job / "journal.json").exists()
                    and not read(job / "status.json").get("rolledBack", False)
                )
            )


def launch(job, mode):
    unit = "orbit-addon-" + uuid.uuid4().hex
    update(job, state="queued", phase="Queued", unit=unit, error="")
    try:
        run([
            "systemd-run",
            "--unit=" + unit,
            "--collect",
            "--property=Type=exec",
            "--property=UMask=0077",
            "--property=RuntimeMaxSec=7200",
            "--property=ExecStopPost=/usr/bin/python3 "
            + str(job / "worker.py") + " --finalize " + str(job),
            "/usr/bin/python3",
            str(job / "worker.py"),
            mode,
            str(job)
        ], 20)
    except Exception as error:
        update(job, state="failed", error=str(error))
        raise


def reconcile(folder, states):
    for value in states:
        if value.get("state") not in ("queued", "running"):
            continue

        unit = value.get("unit", "")
        if not re.fullmatch(r"orbit-addon-[a-f0-9]{32}", unit):
            raise RuntimeError("Invalid deployment service identity.")

        result = subprocess.run(
            ["systemctl", "is-active", unit + ".service"],
            capture_output=True, text=True, timeout=10
        )
        if (
            result.returncode in (3, 4)
            and result.stdout.strip() in ("inactive", "failed", "unknown")
        ):
            job = folder / identity(value["id"])
            update(
                job,
                state="failed",
                error="VPS job interrupted. Review and recover before retrying.",
                needsRecovery=(
                    (job / "journal.json").exists()
                    and not value.get("rolledBack", False)
                )
            )
            value.update(read(job / "status.json"))

def api(payload):
    if os.geteuid() != 0:
        raise RuntimeError("Deployment requires root SSH access.")

    identifier = identity(payload["id"])
    base = Path("/opt/orbit/instances") / identifier

    if (
        base.is_symlink()
        or read(base / "manifest.json").get("status") != "ready"
        or (base / "delete-state.json").exists()
    ):
        raise RuntimeError("Open a ready, undeleted instance.")

    if payload["action"] in ("moduleInfo", "moduleStart"):
        return module_api(payload, base)

    if (
        payload["action"] != "status"
        and (base / "module-upgrade-block.json").exists()
    ):
        raise RuntimeError(
            "Database recovery is required. Restore the "
            "pre-upgrade backup as a new instance."
        )

    folder = base / "addon-jobs"
    states = sorted(
        [read(path) for path in folder.glob("*/status.json")],
        key=lambda row: row.get("createdAt", 0),
        reverse=True
    )

    if payload["action"] == "status":
        try:
            with lock(identifier, "-addons"):
                reconcile(folder, states)
        except RuntimeError as error:
            if str(error) != "Another instance operation is running.":
                raise
        return states[:10]

    with lock(identifier, "-addons"):
        if (
            read(base / "manifest.json").get("status") != "ready"
            or (base / "delete-state.json").exists()
        ):
            raise RuntimeError("The instance is no longer available.")

        if (base / "module-upgrade-block.json").exists():
            raise RuntimeError(
                "Database recovery is required. Restore the "
                "pre-upgrade backup as a new instance."
            )

        states = sorted(
            [read(path) for path in folder.glob("*/status.json")],
            key=lambda row: row.get("createdAt", 0),
            reverse=True
        )
        reconcile(folder, states)

        if any(v.get("state") in ("queued", "running") for v in states):
            raise RuntimeError("A deployment is already pending.")

        if payload.get("reviewed") is not True:
            raise RuntimeError(
                "Review and confirm the deployment/recovery first."
            )

        if payload["action"] == "recover":
            job = folder / identity(payload["jobId"])
            if not read(job / "status.json").get("needsRecovery"):
                raise RuntimeError("This job does not require code recovery.")
            launch(job, "--recover")
            return {"id": job.name}

        if any(v.get("needsRecovery") for v in states):
            raise RuntimeError("Recover the interrupted deployment first.")

        if (
            payload["action"] != "start"
            or not re.fullmatch(
                r"[a-z][a-z0-9_-]{2,39}", payload.get("name", "")
            )
        ):
            raise RuntimeError("Invalid deployment request.")

        for key in ("previous", "target"):
            if not re.fullmatch(r"[a-f0-9]{40}", payload.get(key, "")):
                raise RuntimeError("Full reviewed commit hashes are required.")

        if payload["previous"] == payload["target"]:
            raise RuntimeError("There is no new commit to deploy.")

        operation = str(uuid.uuid4())
        job = folder / operation
        job.mkdir(parents=True, mode=0o700)

        atomic(job / "spec.json", json.dumps(payload).encode())
        atomic(job / "worker.py", base64.b64decode(WORKER_SOURCE))
        update(
            job,
            id=operation,
            name=payload["name"],
            rollbackTest=payload.get("rollbackTest") is True,
            createdAt=time.time(),
            needsRecovery=False
        )
        launch(job, "--worker")
        return {"id": operation}


if __name__ == "__main__":
    if (
        len(sys.argv) == 3
        and sys.argv[1] in ("--worker", "--recover", "--finalize")
    ):
        job = Path(sys.argv[2])

        if sys.argv[1] != "--finalize":
            worker(job, recover=sys.argv[1] == "--recover")

        elif read(job / "status.json").get("kind") == "module_upgrade":
            module_finalize(job)

        elif read(job / "status.json").get("state") in ("queued", "running"):
            spec = read(job / "spec.json")
            try:
                with (
                    lock(spec["id"], "-addons", wait=30),
                    lock(spec["id"], "-control", wait=30)
                ):
                    rollback(job)
            finally:
                update(
                    job,
                    state="failed",
                    error="Deployment interrupted; review code recovery.",
                    needsRecovery=(
                        (job / "journal.json").exists()
                        and not read(job / "status.json").get("rolledBack", False)
                    )
                )
    else:
        try:
            print(json.dumps({
                "success": True,
                "data": api(PAYLOAD)
            }))
        except Exception as error:
            print(json.dumps({
                "success": False,
                "error": str(error)
            }))
