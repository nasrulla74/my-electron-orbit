import json
from pathlib import Path
import re
import uuid


def prepare_performance_route(
    base, manifest, workers,
    available_root=Path("/etc/nginx/sites-available"),
    enabled_root=Path("/etc/nginx/sites-enabled")
):
    identifier = str(uuid.UUID(base.name))

    if identifier != base.name or manifest.get("id") != identifier:
        raise RuntimeError("Instance identity mismatch.")

    if type(workers) is not int or not 0 <= workers <= 8:
        raise RuntimeError("Choose 0–8 workers.")

    if (
        manifest.get("status") != "ready"
        or manifest.get("version") != "16.0"
        or manifest.get("isolatedRestore")
        or manifest.get("neutralized")
    ):
        raise RuntimeError(
            "Use a ready, published Odoo 16 instance."
        )

    if (base / "delete-state.json").exists():
        raise RuntimeError("Instance deletion has started.")

    expected = (
        "orbit-" + identifier.replace("-", "")[:16] + "-odoo"
    )

    if manifest.get("applicationContainer") != expected:
        raise RuntimeError(
            "Application container identity mismatch."
        )

    for key in ("httpPort", "websocketPort"):
        if (
            type(manifest.get(key)) is not int
            or not 1024 <= manifest[key] <= 65535
        ):
            raise RuntimeError("Invalid recorded port.")

    if manifest["httpPort"] == manifest["websocketPort"]:
        raise RuntimeError(
            "HTTP and WebSocket host ports must differ."
        )

    filename = (
        "orbit-domain-"
        + identifier.replace("-", "")
        + ".conf"
    )

    site = available_root / filename
    enabled = enabled_root / filename
    settings_path = base / "domain/settings.json"

    if any(
        path.is_symlink()
        for path in (base, base / "domain", site, settings_path)
    ):
        raise RuntimeError("Unexpected configuration link.")

    if not site.is_file() or not settings_path.is_file():
        raise RuntimeError(
            "The published domain configuration is missing."
        )

    if not enabled.is_symlink() or enabled.readlink() != site:
        raise RuntimeError(
            "The enabled Nginx route is not owned by this instance."
        )

    text = site.read_text()

    if not text.startswith("# Orbit domain " + identifier + "\n"):
        raise RuntimeError(
            "The Nginx configuration is not owned by Orbit."
        )

    settings_text = settings_path.read_text()
    settings = json.loads(settings_text)
    domain = settings.get("domain", "")

    if (
        settings.get("enabled") is not True
        or not isinstance(domain, str)
        or len(domain) > 253
        or "." not in domain
        or not all(
            re.fullmatch(
                r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?",
                label
            )
            for label in domain.split(".")
        )
    ):
        raise RuntimeError(
            "The saved domain is invalid or disabled."
        )

    names = re.findall(
        r"(?m)^server_name\s+([^;]+);",
        text
    )

    if (
        len(names) != 2
        or any(name.strip() != domain for name in names)
    ):
        raise RuntimeError(
            "Nginx hostname settings differ from the saved domain."
        )

    pattern = re.compile(
        r"(location ~ \^/\(websocket\|longpolling\)\(/\|\$\) \{\s*"
        r"proxy_pass http://127\.0\.0\.1:)(\d+)(;)"
    )

    matches = list(pattern.finditer(text))

    if len(matches) != 1:
        raise RuntimeError(
            "The WebSocket route has changed. "
            "Review the Nginx configuration first."
        )

    old_port = int(matches[0].group(2))

    if (
        old_port not in (
            manifest["httpPort"],
            manifest["websocketPort"]
        )
        or settings.get("websocketPort") != old_port
        or settings.get("httpPort") != manifest["httpPort"]
    ):
        raise RuntimeError(
            "Saved domain ports and the Nginx route do not match."
        )

    new_port = (
        manifest["websocketPort"]
        if workers else manifest["httpPort"]
    )

    replacement = pattern.sub(
        lambda match: (
            match.group(1)
            + str(new_port)
            + match.group(3)
        ),
        text
    )

    updated = dict(settings, websocketPort=new_port)

    return dict(
        site=site,
        settingsPath=settings_path,
        domain=domain,
        previousSite=text,
        previousSettings=settings_text,
        newSite=replacement,
        newSettings=updated,
        previousPort=old_port,
        newPort=new_port
    )
