import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit
import uuid
import tempfile

def git(args, raw=False):
    env = {
        k: v for k, v in os.environ.items()
        if not k.startswith("GIT_")
    }
    env.update(
        GIT_TERMINAL_PROMPT="0",
        GIT_ASKPASS="/bin/false",
        GIT_CONFIG_NOSYSTEM="1",
        GIT_CONFIG_GLOBAL="/dev/null",
        GIT_OPTIONAL_LOCKS="0"
    )
    command = [
        "git",
        "-c", "credential.helper=",
        "-c", "core.fsmonitor=false",
        "-c", "core.hooksPath=/dev/null",
        "-c", "http.followRedirects=false"
    ]
    result = subprocess.run(
        command + args,
        env=env,
        capture_output=True,
        text=not raw,
        timeout=45
    )
    if result.returncode:
        raise RuntimeError(
            "Git check failed. Verify the saved public URL and branch. "
            "Private repositories are not supported by this check yet."
        )
    return result.stdout if raw else result.stdout.strip()

def file_preview(url, current, latest):
    if current == latest:
        return {
            "changes": [],
            "changeCount": 0,
            "changesTruncated": False
        }

    with tempfile.TemporaryDirectory(
        prefix="orbit-addon-diff-"
    ) as folder:
        git(["init", "--bare", folder])
        command = ["-C", folder]

        try:
            git(command + [
                "fetch",
                "--no-tags",
                "--no-recurse-submodules",
                "--depth=1",
                "--",
                url,
                current,
                latest
            ])
        except RuntimeError:
            raise RuntimeError(
                "Cannot download both exact commits for comparison. "
                "An older commit may be unavailable."
            )

        for commit in (current, latest):
            resolved = git(command + [
                "rev-parse", "--verify", commit + "^{commit}"
            ])
            if resolved != commit:
                raise RuntimeError(
                    "Comparison commit verification failed."
                )

        output = git(command + [
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--name-status",
            "--no-renames",
            "-z",
            current,
            latest,
            "--"
        ], raw=True)

        parts = output.split(b"\0")
        if parts[-1] == b"":
            parts.pop()

        if len(parts) % 2:
            raise RuntimeError("Unexpected Git file-list format.")

        changes = []
        used = 0
        labels = {
            "A": "Added",
            "M": "Modified",
            "D": "Deleted",
            "T": "Type changed"
        }

        for index in range(0, len(parts), 2):
            status = parts[index].decode("ascii", errors="replace")
            path = parts[index + 1].decode("utf-8", errors="replace")
            row = {
                "status": labels.get(status, "Changed"),
                "path": path
            }
            row_size = len(json.dumps(row).encode("utf-8"))

            if len(changes) >= 200 or used + row_size > 64 * 1024:
                break

            changes.append(row)
            used += row_size

        count = len(parts) // 2
        return {
            "changes": changes,
            "changeCount": count,
            "changesTruncated": len(changes) < count
        }

def check(payload):
    identifier = str(uuid.UUID(payload["id"]))
    if identifier != payload["id"]:
        raise RuntimeError("Invalid instance ID.")

    name = payload.get("name", "")
    if not re.fullmatch(r"[a-z][a-z0-9_-]{2,39}", name):
        raise RuntimeError("Invalid repository name.")

    base = Path("/opt/orbit/instances") / identifier
    extra = base / "extra-addons"

    if base.is_symlink() or extra.is_symlink():
        raise RuntimeError("Unexpected instance directory link.")

    prefix = "orbit-" + identifier.replace("-", "")[:16]

    with open("/run/lock/" + prefix + "-control.lock", "a") as lock:
        try:
            fcntl.flock(
                lock.fileno(),
                fcntl.LOCK_EX | fcntl.LOCK_NB
            )
        except BlockingIOError:
            raise RuntimeError(
                "An instance operation is running. Retry afterward."
            )

        manifest = json.loads((base / "manifest.json").read_text())
        if (
            manifest.get("id") != identifier
            or manifest.get("status") != "ready"
            or (base / "delete-state.json").exists()
        ):
            raise RuntimeError("Open a ready, undeleted instance.")

        rows = json.loads((base / "repositories.json").read_text())
        repo = next(
            (row for row in rows if row.get("name") == name),
            None
        )
        if not repo:
            raise RuntimeError("Repository not found.")

        url = repo["url"]
        branch = repo["branch"]
        current = repo["commit"]
        parsed = urlsplit(url)

        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
        ):
            raise RuntimeError(
                "A saved HTTPS Git URL without credentials is required."
            )

        if not re.fullmatch(r"[a-fA-F0-9]{40}", current):
            raise RuntimeError("Recorded commit is invalid.")

        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,99}", branch):
            raise RuntimeError("Recorded branch is invalid.")

        git(["check-ref-format", "--branch", branch])

        reference = "refs/heads/" + branch
        lines = git([
            "ls-remote", "--exit-code", "--heads",
            "--", url, reference
        ]).splitlines()

        latest = next(
            (
                line.split()[0]
                for line in lines
                if len(line.split()) == 2
                and line.split()[1] == reference
            ),
            ""
        )
        if not re.fullmatch(r"[a-f0-9]{40}", latest):
            raise RuntimeError("The saved branch was not found.")

        checkout = extra / name
        if checkout.is_symlink():
            raise RuntimeError("Unexpected repository directory link.")

        local, dirty = "", None
        metadata = checkout / ".git"

        if (
            checkout.is_dir()
            and metadata.is_dir()
            and not metadata.is_symlink()
        ):
            local = git([
                "-C", str(checkout), "rev-parse", "--verify", "HEAD"
            ])
            dirty = bool(git([
                "-C", str(checkout), "status",
                "--porcelain", "--untracked-files=normal"
            ]))

        result = {
            "name": name,
            "branch": branch,
            "currentCommit": current.lower(),
            "latestCommit": latest,
            "different": current.lower() != latest,
            "localCommit": local,
            "localChanges": dirty
        }

        try:
            result.update(
                file_preview(url, current.lower(), latest)
            )
        except (RuntimeError, subprocess.TimeoutExpired):
            result.update(
                changes=[],
                changeCount=None,
                changesTruncated=False,
                previewError=(
                    "File comparison failed. Both exact commits "
                    "must be accessible. Retry; if it persists, "
                    "the older commit may be unavailable."
                )
            )

        return result


if __name__ == "__main__":
    try:
        print(json.dumps({
            "success": True,
            "data": check(PAYLOAD)
        }))
    except Exception as error:
        print(json.dumps({
            "success": False,
            "error": str(error)
        }))