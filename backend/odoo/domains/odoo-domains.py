"""Orbit-managed Nginx HTTPS routes."""

import base64
import configparser
import fcntl
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import socket
import ssl
import stat
import subprocess
import sys
import time
import urllib.request
import uuid
import urllib.error

WEBROOT = Path("/var/lib/orbit-acme")

HOOK = Path(
    "/etc/letsencrypt/renewal-hooks/deploy/orbit-nginx"
)

HOOK_TEXT = (
    "#!/bin/sh\n"
    "# Orbit certificate deployment hook\n"
    "/usr/sbin/nginx -t && "
    "/bin/systemctl reload nginx\n"
)

TERMINAL = ("completed", "failed")


def uid(value):
    result = str(uuid.UUID(value))

    if result != value:
        raise RuntimeError("Invalid instance identity.")

    return result


def hostname(value):
    value = str(value or "").strip().lower().rstrip(".")

    if (
        len(value) > 253
        or "." not in value
        or not all(
            re.fullmatch(
                r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?",
                label
            )
            for label in value.split(".")
        )
    ):
        raise RuntimeError(
            "Enter a hostname such as "
            "orbit.maladiwabeach.com, "
            "without https:// or a path."
        )

    try:
        ipaddress.ip_address(value)
    except ValueError:
        return value

    raise RuntimeError(
        "Use a domain name, not an IP address."
    )


def paths(identifier):
    identifier = uid(identifier)
    base = Path("/opt/orbit/instances") / identifier

    if (
        base.is_symlink()
        or (base / "domain").is_symlink()
    ):
        raise RuntimeError(
            "Instance directory identity could not be verified."
        )

    filename = (
        "orbit-domain-"
        + identifier.replace("-", "")
        + ".conf"
    )

    return (
        base,
        base / "domain",
        Path("/etc/nginx/sites-available") / filename,
        Path("/etc/nginx/sites-enabled") / filename
    )


def read(path):
    if path.is_symlink():
        raise RuntimeError(
            "Refusing an unexpected file link: "
            + str(path)
        )

    return (
        json.loads(path.read_text())
        if path.is_file()
        else {}
    )


def atomic(path, content, mode=0o644, owner=None):
    if path.is_symlink():
        raise RuntimeError(
            "Refusing an unexpected file link: "
            + str(path)
        )

    temporary = path.with_name(
        path.name + ".orbit-tmp"
    )

    fd = os.open(
        temporary,
        os.O_CREAT
        | os.O_WRONLY
        | os.O_TRUNC
        | os.O_NOFOLLOW,
        mode
    )

    with os.fdopen(fd, "wb") as stream:
        os.fchmod(stream.fileno(), mode)

        if owner is not None:
            os.fchown(stream.fileno(), *owner)

        stream.write(content)
        stream.flush()
        os.fsync(stream.fileno())

    os.replace(temporary, path)


def write(path, value):
    path.parent.mkdir(
        parents=True,
        exist_ok=True,
        mode=0o700
    )

    atomic(
        path,
        json.dumps(value).encode(),
        0o600
    )


def run(args, label, timeout=60):
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=timeout,
        env=dict(
            os.environ,
            DEBIAN_FRONTEND="noninteractive"
        )
    )

    if result.returncode:
        raise RuntimeError(
            label
            + " failed. "
            + (result.stderr or result.stdout)[-1800:]
        )

    return result.stdout


def lock(name):
    stream = open(
        "/run/lock/" + name + ".lock",
        "a"
    )

    try:
        fcntl.flock(
            stream.fileno(),
            fcntl.LOCK_EX | fcntl.LOCK_NB
        )
    except BlockingIOError:
        stream.close()

        raise RuntimeError(
            "Another domain, backup or instance operation "
            "is running. Wait and retry."
        )

    return stream


def manifest(identifier):
    base, folder, available, enabled = paths(identifier)

    item = read(base / "manifest.json")

    if item.get("id") != identifier:
        raise RuntimeError(
            "Instance manifest identity mismatch."
        )

    if (
        (base / "delete-state.json").exists()
        or item.get("status") != "ready"
    ):
        raise RuntimeError(
            "Only a ready, undeleted instance "
            "can receive a domain."
        )

    if (
        item.get("isolatedRestore")
        or item.get("neutralized")
    ):
        raise RuntimeError(
            "Restored test instances stay isolated. "
            "Do not publish them as production."
        )

    expected = (
        "orbit-"
        + identifier.replace("-", "")[:16]
        + "-odoo"
    )

    if item.get("applicationContainer") != expected:
        raise RuntimeError(
            "Application container identity mismatch."
        )

    for key in ("httpPort", "websocketPort"):
        if (
            type(item.get(key)) is not int
            or not 1024 <= item[key] <= 65535
        ):
            raise RuntimeError(
                "Invalid recorded instance port."
            )

    return item


def config(identifier):
    base = paths(identifier)[0]
    path = base / "odoo.conf"

    if path.is_symlink() or not path.is_file():
        raise RuntimeError(
            "Odoo configuration file is unavailable."
        )

    parser = configparser.ConfigParser(
        interpolation=None,
        strict=True
    )

    try:
        parser.read_string(path.read_text())

        if not parser.has_section("options"):
            raise ValueError()

        workers = parser.getint(
            "options",
            "workers",
            fallback=0
        )

        if workers < 0:
            raise ValueError()

    except Exception:
        raise RuntimeError(
            "Odoo configuration could not be parsed. "
            "Review it in Settings."
        )

    return path, parser, workers


def marker(identifier):
    return "# Orbit domain " + uid(identifier) + "\n"


def verify_site(identifier):
    base, folder, available, enabled = paths(identifier)

    if (
        available.is_symlink()
        or (
            available.exists()
            and not available.read_text().startswith(
                marker(identifier)
            )
        )
    ):
        raise RuntimeError(
            "The target Nginx configuration "
            "is not owned by Orbit."
        )

    if enabled.exists() or enabled.is_symlink():
        if (
            not enabled.is_symlink()
            or os.readlink(enabled) != str(available)
        ):
            raise RuntimeError(
                "The enabled Nginx route "
                "is not owned by this instance."
            )


def nginx_conflicts(identifier, domain):
    if not shutil.which("nginx"):
        return

    output = run(
        ["nginx", "-T"],
        "Inspect Nginx configuration",
        30
    )

    own_paths = {
        str(paths(identifier)[2]),
        str(paths(identifier)[3])
    }

    sections = re.split(
        r"^# configuration file (.+):$",
        output,
        flags=re.M
    )

    for index in range(1, len(sections), 2):
        if sections[index] in own_paths:
            continue

        clean = "\n".join(
            line.split("#", 1)[0]
            for line in sections[index + 1].splitlines()
        )

        for group in re.findall(
            r"\bserver_name\s+([^;]+);",
            clean
        ):
            for value in group.lower().split():
                if value.startswith("~"):
                    raise RuntimeError(
                        "Existing regex Nginx hostnames "
                        "need manual review before "
                        "publishing another domain."
                    )

                matches = (
                    value == domain
                    or (
                        value.startswith("*.")
                        and domain.endswith(value[1:])
                    )
                    or (
                        value.startswith(".")
                        and (
                            domain == value[1:]
                            or domain.endswith(value)
                        )
                    )
                )

                if matches:
                    raise RuntimeError(
                        "This hostname already belongs "
                        "to another Nginx site."
                    )


def dns_check(domain, server_host):
    resolved = sorted({
        item[4][0]
        for item in socket.getaddrinfo(
            domain,
            80,
            type=socket.SOCK_STREAM
        )
    })

    if (
        not resolved
        or any(
            not ipaddress.ip_address(address).is_global
            for address in resolved
        )
    ):
        raise RuntimeError(
            "Domain DNS must resolve to public VPS addresses."
        )

    expected = {
        item[4][0]
        for item in socket.getaddrinfo(
            server_host,
            22,
            type=socket.SOCK_STREAM
        )
    }

    interfaces = json.loads(run(
        ["ip", "-j", "address", "show"],
        "Inspect VPS addresses",
        15
    ))

    for interface in interfaces:
        for address in interface.get("addr_info", []):
            value = address.get("local", "")

            if (
                value
                and ipaddress.ip_address(value).is_global
            ):
                expected.add(value)

    correct = set(resolved).issubset(expected)

    return {
        "addresses": resolved,
        "expected": sorted(expected),
        "ok": correct,
        "detail": (
            "DNS matches this VPS."
            if correct
            else (
                "DNS does not directly match this VPS. "
                "Set the Cloudflare record to DNS only "
                "(gray cloud), then check again. "
                "Remove any incorrect AAAA record."
            )
        )
    }


def readiness(identifier, domain, server_host):
    item = manifest(identifier)
    path, parser, workers = config(identifier)

    verify_site(identifier)

    for file in Path("/opt/orbit/instances").glob(
        "*/domain/settings.json"
    ):
        saved = read(file)

        if (
            file.parent.parent.name != identifier
            and saved.get("enabled")
            and saved.get("domain") == domain
        ):
            raise RuntimeError(
                "This domain is already assigned "
                "to another Orbit instance."
            )

    saved = read(
        paths(identifier)[1] / "settings.json"
    )

    if (
        saved.get("enabled")
        and saved.get("domain") != domain
    ):
        raise RuntimeError(
            "Remove the current domain route "
            "before assigning a different domain."
        )

    info = json.loads(run(
        [
            "docker",
            "container",
            "inspect",
            item["applicationContainer"]
        ],
        "Inspect Odoo",
        20
    ))[0]

    if not any(
        mount.get("Source")
        == str(paths(identifier)[0] / "odoo.conf")
        and mount.get("Destination")
        == "/etc/odoo/odoo.conf"
        for mount in info.get("Mounts", [])
    ):
        raise RuntimeError(
            "The Odoo container does not use "
            "this instance configuration file."
        )

    if not info.get("State", {}).get("Running"):
        raise RuntimeError(
            "Start Odoo before configuring HTTPS."
        )

    bindings = (
        info.get("NetworkSettings", {})
        .get("Ports", {})
        .get("8069/tcp")
        or []
    )

    if (
        not bindings
        or any(
            binding.get("HostIp")
            not in ("127.0.0.1", "::1")
            for binding in bindings
        )
        or not any(
            binding.get("HostPort")
            == str(item["httpPort"])
            for binding in bindings
        )
    ):
        raise RuntimeError(
            "Odoo must use its recorded "
            "loopback-only Docker port."
        )

    listeners = run(
        ["ss", "-H", "-ltnp"],
        "Inspect HTTP listeners",
        15
    )

    for line in listeners.splitlines():
        columns = line.split()

        if (
            len(columns) >= 4
            and columns[3].rsplit(":", 1)[-1]
            in ("80", "443")
            and '"nginx"' not in line
        ):
            raise RuntimeError(
                "Port 80 or 443 is used by another service. "
                "No existing service will be replaced."
            )

    nginx_conflicts(identifier, domain)
    dns = dns_check(domain, server_host)

    return {
        "ready": dns["ok"],
        "dns": dns,
        "httpPort": item["httpPort"],
        "websocketPort": (
            item["websocketPort"]
            if workers
            else item["httpPort"]
        ),
        "workers": workers,
        "nginxInstalled": bool(shutil.which("nginx")),
        "certbotInstalled": bool(shutil.which("certbot")),
        "message": (
            "Ready to configure HTTPS."
            if dns["ok"]
            else dns["detail"]
        )
    }


def stage(job, label):
    value = read(job / "status.json")
    value.update(state="running", phase=label)
    write(job / "status.json", value)


def enable_site(identifier, content):
    base, folder, available, enabled = paths(identifier)

    verify_site(identifier)

    available.parent.mkdir(
        parents=True,
        exist_ok=True
    )

    enabled.parent.mkdir(
        parents=True,
        exist_ok=True
    )

    atomic(available, content.encode())

    if not enabled.is_symlink():
        enabled.symlink_to(available)

    run(["nginx", "-t"], "Validate Nginx", 30)

    run(
        ["systemctl", "reload", "nginx"],
        "Reload Nginx",
        30
    )


def site_text(identifier, domain, ports, certificate=None):
    ipv6 = Path(
        "/proc/sys/net/ipv6/conf/all/disable_ipv6"
    ).read_text().strip() == "0"

    challenge = (
        "location ^~ /.well-known/acme-challenge/ { "
        "root " + str(WEBROOT) + "; "
        "default_type text/plain; "
        "try_files $uri =404; }\n"
    )

    http = (
        marker(identifier)
        + "server {\n"
        + "listen 80;\n"
        + ("listen [::]:80;\n" if ipv6 else "")
        + "server_name " + domain + ";\n"
        + "if ($host != " + domain + ") { return 444; }\n"
        + challenge
    )

    if not certificate:
        return (
            http
            + "location / { return 503; }\n"
            + "}\n"
        )

    text = (
        http
        + "location / { return 301 https://"
        + domain
        + "$request_uri; }\n"
        + "}\n"
    )

    cert = "/etc/letsencrypt/live/" + certificate

    headers = (
        "proxy_set_header Host " + domain + ";\n"
        "proxy_set_header X-Forwarded-Host " + domain + ";\n"
        "proxy_set_header X-Forwarded-Proto https;\n"
        "proxy_set_header X-Forwarded-Port 443;\n"
        "proxy_set_header X-Real-IP $remote_addr;\n"
        "proxy_set_header X-Forwarded-For $remote_addr;\n"
        "proxy_read_timeout 720s;\n"
        "proxy_send_timeout 720s;\n"
        "proxy_redirect off;\n"
    )

    text += (
        "server {\n"
        + "listen 443 ssl;\n"
        + ("listen [::]:443 ssl;\n" if ipv6 else "")
    )

    text += (
        "server_name " + domain + ";\n"
        "if ($host != " + domain + ") { return 444; }\n"
        "ssl_certificate " + cert + "/fullchain.pem;\n"
        "ssl_certificate_key " + cert + "/privkey.pem;\n"
        "ssl_protocols TLSv1.2 TLSv1.3;\n"
        "ssl_session_tickets off;\n"
        "client_max_body_size 128m;\n"
        "add_header X-Content-Type-Options nosniff;\n"
    )

    # Also serve challenges over HTTPS for Cloudflare redirects.
    text += challenge

    text += (
        "location ^~ /web/database { return 404; }\n"
    )

    text += (
        "location ~ ^/(websocket|longpolling)(/|$) {\n"
        "proxy_pass http://127.0.0.1:"
        + str(ports["websocketPort"]) + ";\n"
        "proxy_http_version 1.1;\n"
        "proxy_set_header Upgrade $http_upgrade;\n"
        'proxy_set_header Connection "upgrade";\n'
        + headers
        + "}\n"
    )

    text += (
        "location / {\n"
        "proxy_pass http://127.0.0.1:"
        + str(ports["httpPort"]) + ";\n"
        "proxy_http_version 1.1;\n"
        'proxy_set_header Connection "";\n'
        + headers
        + "}\n"
        "}\n"
    )

    return text


def journal(identifier, job):
    base, folder, available, enabled = paths(identifier)

    verify_site(identifier)

    path, parser, workers = config(identifier)
    info = path.stat()

    value = {
        "site": (
            base64.b64encode(
                available.read_bytes()
            ).decode()
            if available.exists()
            else None
        ),
        "enabled": enabled.is_symlink(),
        "settings": read(folder / "settings.json"),
        "config": base64.b64encode(
            path.read_bytes()
        ).decode(),
        "mode": stat.S_IMODE(info.st_mode),
        "owner": [info.st_uid, info.st_gid],
        "configChanged": False
    }

    write(job / "rollback.json", value)


def rollback(identifier, job):
    value = read(job / "rollback.json")

    if not value:
        return

    base, folder, available, enabled = paths(identifier)
    errors = []

    try:
        verify_site(identifier)

        if enabled.is_symlink():
            enabled.unlink()

        if value["site"] is None:
            available.unlink(missing_ok=True)
        else:
            atomic(
                available,
                base64.b64decode(value["site"])
            )

        if value["enabled"]:
            enabled.symlink_to(available)

        if shutil.which("nginx"):
            run(
                ["nginx", "-t"],
                "Validate restored Nginx configuration",
                30
            )

            run(
                ["systemctl", "reload", "nginx"],
                "Reload restored Nginx configuration",
                30
            )

    except Exception as error:
        errors.append(str(error))

    try:
        if value.get("configChanged"):
            atomic(
                base / "odoo.conf",
                base64.b64decode(value["config"]),
                value["mode"],
                value["owner"]
            )

            run(
                [
                    "docker",
                    "restart",
                    "orbit-"
                    + identifier.replace("-", "")[:16]
                    + "-odoo"
                ],
                "Restore Odoo configuration",
                60
            )

    except Exception as error:
        errors.append(str(error))

    try:
        if value["settings"]:
            write(
                folder / "settings.json",
                value["settings"]
            )
        else:
            (folder / "settings.json").unlink(
                missing_ok=True
            )

    except Exception as error:
        errors.append(str(error))

    if errors:
        raise RuntimeError("; ".join(errors))


def tls_login(domain):
    context = ssl.create_default_context()

    with socket.create_connection(
        ("127.0.0.1", 443),
        timeout=10
    ) as connection:
        with context.wrap_socket(
            connection,
            server_hostname=domain
        ) as secure:
            expiry = ssl.cert_time_to_seconds(
                secure.getpeercert()["notAfter"]
            )

            secure.sendall((
                "GET /web/login?db=odoo HTTP/1.1\r\n"
                "Host: " + domain + "\r\n"
                "Accept-Encoding: identity\r\n"
                "Connection: close\r\n\r\n"
            ).encode())

            response = http.client.HTTPResponse(secure)
            response.begin()

            body = response.read(262144)
            status = response.status

    if (
        status != 200
        or not re.search(
            br'name\s*=\s*["\x27]login["\x27]',
            body
        )
    ):
        raise RuntimeError(
            "The HTTPS Odoo login check did not pass."
        )

    return expiry

class NoChallengeRedirect(
    urllib.request.HTTPRedirectHandler
):
    def redirect_request(
        self,
        req,
        fp,
        code,
        msg,
        headers,
        newurl
    ):
        return None


def verify_http_challenge(
    url,
    token,
    label,
    host=None
):
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        NoChallengeRedirect()
    )

    headers = {
        "Cache-Control": "no-cache",
        "Connection": "close"
    }

    if host:
        headers["Host"] = host

    last = "No response received."

    for attempt in range(20):
        try:
            req = urllib.request.Request(
                url,
                headers=headers
            )

            with opener.open(
                req,
                timeout=3
            ) as response:
                body = response.read(200)

                if (
                    response.status == 200
                    and response.geturl() == url
                    and body == token.encode("ascii")
                ):
                    return

                last = (
                    "HTTP "
                    + str(response.status)
                    + "; response did not contain "
                    "the expected token."
                )

        except urllib.error.HTTPError as error:
            last = "HTTP " + str(error.code)

            location = error.headers.get(
                "Location",
                ""
            )

            if location:
                last += (
                    "; redirect to "
                    + location[:250]
                )

            error.close()

        except (
            urllib.error.URLError,
            TimeoutError,
            OSError
        ) as error:
            last = str(error)[:350]

        if attempt < 19:
            time.sleep(1)

    if host:
        hint = (
            " Check the Nginx route and "
            "challenge-directory permissions."
        )
    else:
        hint = (
            " Local Nginx already passed. "
            "Check public DNS, Cloudflare DNS-only "
            "mode, and any upstream proxy."
        )

    raise RuntimeError(
        label
        + " failed after 20 attempts. "
        + last
        + " URL: "
        + url
        + hint
    )

def worker(job):
    spec = read(job / "spec.json")
    identifier = uid(spec["id"])

    prefix = (
        "orbit-"
        + identifier.replace("-", "")[:16]
    )

    handles = []

    try:
        handles.append(lock("orbit-domains"))
        handles.append(lock(prefix + "-control"))

        item = manifest(identifier)
        base, folder, available, enabled = paths(identifier)

        if (
            spec["action"] == "setup"
            and (base / "module-upgrade-block.json").exists()
        ):
            raise RuntimeError(
                "Finish module-upgrade maintenance or database "
                "recovery before changing the domain configuration."
            )

        if spec["action"] == "remove":
            stage(job, "Remove HTTPS route")
            journal(identifier, job)

            if enabled.is_symlink():
                enabled.unlink()

                run(
                    ["nginx", "-t"],
                    "Validate Nginx",
                    30
                )

                run(
                    ["systemctl", "reload", "nginx"],
                    "Reload Nginx",
                    30
                )

            settings = read(folder / "settings.json")

            settings.update(
                enabled=False,
                removedAt=time.time()
            )

            write(folder / "settings.json", settings)

        elif spec["action"] == "renewTest":
            stage(
                job,
                "Test certificate renewal without "
                "replacing the live certificate"
            )

            saved = read(folder / "settings.json")
            domain = hostname(saved.get("domain"))

            expected = (
                "orbit-"
                + identifier.replace("-", "")
                + "-"
                + hashlib.sha256(
                    domain.encode()
                ).hexdigest()[:10]
            )

            if (
                not saved.get("enabled")
                or saved.get("certificate") != expected
            ):
                raise RuntimeError(
                    "Configured certificate identity "
                    "could not be verified."
                )

            run(
                [
                    "certbot",
                    "renew",
                    "--cert-name",
                    expected,
                    "--dry-run",
                    "--non-interactive"
                ],
                "Certificate renewal test",
                360
            )

        else:
            stage(
                job,
                "Check DNS and instance readiness"
            )

            domain = hostname(spec["domain"])

            check = readiness(
                identifier,
                domain,
                spec["serverHost"]
            )

            if not check["ready"]:
                raise RuntimeError(check["message"])

            stage(job, "Prepare Nginx and Certbot")

            if (
                not shutil.which("nginx")
                or not shutil.which("certbot")
            ):
                run(
                    ["apt-get", "update"],
                    "Update package index",
                    600
                )

                run(
                    [
                        "apt-get",
                        "install",
                        "-y",
                        "--no-install-recommends",
                        "nginx",
                        "certbot"
                    ],
                    "Install Nginx and Certbot",
                    900
                )

            nginx_conflicts(identifier, domain)

            run(
                ["systemctl", "enable", "--now", "nginx"],
                "Start Nginx",
                30
            )

            if (
                "sites-enabled/*"
                not in Path(
                    "/etc/nginx/nginx.conf"
                ).read_text()
            ):
                raise RuntimeError(
                    "Nginx does not include sites-enabled/*. "
                    "Review its configuration manually."
                )

            journal(identifier, job)

            challenge = (
                    WEBROOT
                    / ".well-known"
                    / "acme-challenge"
            )

            for directory in (
                    WEBROOT,
                    WEBROOT / ".well-known",
                    challenge
            ):
                if directory.is_symlink():
                    raise RuntimeError(
                        "The certificate challenge directory "
                        "is an unexpected link."
                    )

                directory.mkdir(
                    parents=True,
                    exist_ok=True,
                    mode=0o755
                )

                # These directories contain public
                # ACME challenge tokens only.
                directory.chmod(0o755)

            token = uuid.uuid4().hex

            file = challenge / (
                    "orbit-" + token
            )

            atomic(
                file,
                token.encode("ascii"),
                0o644
            )

            challenge_path = (
                    "/.well-known/acme-challenge/"
                    + file.name
            )

            try:
                stage(
                    job,
                    "Configure HTTP certificate challenge"
                )

                enable_site(
                    identifier,
                    site_text(
                        identifier,
                        domain,
                        check
                    )
                )

                stage(
                    job,
                    "Verify local Nginx certificate challenge"
                )

                verify_http_challenge(
                    "http://127.0.0.1" + challenge_path,
                    token,
                    "Local Nginx challenge check",
                    host=domain
                )

                stage(
                    job,
                    "Verify public domain certificate challenge"
                )

                verify_http_challenge(
                    "http://" + domain + challenge_path,
                    token,
                    "Public domain challenge check"
                )

            finally:
                file.unlink(missing_ok=True)

            stage(
                job,
                "Issue or reuse Let's Encrypt certificate"
            )

            certificate = (
                "orbit-"
                + identifier.replace("-", "")
                + "-"
                + hashlib.sha256(
                    domain.encode()
                ).hexdigest()[:10]
            )

            run(
                [
                    "certbot",
                    "certonly",
                    "--webroot",
                    "-w",
                    str(WEBROOT),
                    "--cert-name",
                    certificate,
                    "-d",
                    domain,
                    "--non-interactive",
                    "--agree-tos",
                    "--email",
                    spec["email"],
                    "--keep-until-expiring"
                ],
                "Certificate issuance",
                300
            )

            stage(
                job,
                "Enable Odoo proxy mode and restart Odoo"
            )

            path, parser, workers = config(identifier)

            previous = read(job / "rollback.json")
            previous["configChanged"] = True

            write(job / "rollback.json", previous)

            # Preserve comments and all other configuration.
            lines = path.read_text().splitlines(
                keepends=True
            )

            inside = False
            insertion = len(lines)
            changed = False

            for index, line in enumerate(lines):
                section = re.match(
                    r"\s*\[([^]]+)\]",
                    line
                )

                if section:
                    if inside:
                        insertion = index
                        break

                    inside = (
                        section.group(1) == "options"
                    )

                elif inside and re.match(
                    r"\s*proxy_mode\s*=",
                    line,
                    re.I
                ):
                    lines[index] = "proxy_mode = True\n"
                    changed = True

            if not changed:
                lines.insert(
                    insertion,
                    "\nproxy_mode = True\n"
                )

            atomic(
                path,
                "".join(lines).encode(),
                previous["mode"],
                previous["owner"]
            )

            run(
                [
                    "docker",
                    "restart",
                    item["applicationContainer"]
                ],
                "Restart Odoo",
                60
            )

            stage(
                job,
                "Enable HTTPS proxy and verify Odoo login"
            )

            enable_site(
                identifier,
                site_text(
                    identifier,
                    domain,
                    check,
                    certificate
                )
            )

            expiry = None

            for attempt in range(30):
                try:
                    expiry = tls_login(domain)
                    break
                except Exception:
                    time.sleep(2)

            if expiry is None:
                raise RuntimeError(
                    "HTTPS login verification failed. "
                    "The previous route and Odoo "
                    "configuration will be restored."
                )

            HOOK.parent.mkdir(
                parents=True,
                exist_ok=True
            )

            if (
                HOOK.is_symlink()
                or (
                    HOOK.exists()
                    and HOOK.read_text() != HOOK_TEXT
                )
            ):
                raise RuntimeError(
                    "The renewal hook already exists "
                    "with different content. Inspect manually."
                )

            atomic(
                HOOK,
                HOOK_TEXT.encode(),
                0o750
            )

            run(
                [
                    "systemctl",
                    "enable",
                    "--now",
                    "certbot.timer"
                ],
                "Enable certificate renewal timer",
                30
            )

            write(
                folder / "settings.json",
                {
                    "enabled": True,
                    "domain": domain,
                    "email": spec["email"],
                    "certificate": certificate,
                    "expiresAt": expiry,
                    "verifiedAt": time.time(),
                    "httpPort": check["httpPort"],
                    "websocketPort": check["websocketPort"]
                }
            )

        if spec["action"] == "remove":
            phase = "HTTPS route removed"
        elif spec["action"] == "renewTest":
            phase = "Certificate renewal dry-run passed"
        else:
            phase = (
                "HTTPS login verified; "
                "certificate renewal enabled"
            )

        value = read(job / "status.json")

        value.update(
            state="completed",
            phase=phase,
            completedAt=time.time()
        )

        write(job / "status.json", value)

    except Exception as error:
        message = str(error)

        try:
            rollback(identifier, job)
        except Exception as recovery_error:
            message += (
                " Rollback needs review: "
                + str(recovery_error)
            )

        value = read(job / "status.json")

        value.update(
            state="failed",
            phase="Domain operation failed",
            error=message[-4000:],
            completedAt=time.time()
        )

        write(job / "status.json", value)

    finally:
        for handle in reversed(handles):
            handle.close()


def api(payload):
    if os.geteuid() != 0:
        raise RuntimeError(
            "Domain setup requires root SSH access."
        )

    identifier = uid(payload["id"])
    base, folder, available, enabled = paths(identifier)

    if payload["action"] == "status":
        jobs = [
            read(path)
            for path in (folder / "jobs").glob(
                "*/status.json"
            )
        ]

        jobs.sort(
            key=lambda item: item.get("createdAt", 0),
            reverse=True
        )

        # A VPS reboot can remove a transient systemd unit.
        if jobs and jobs[0].get("state") not in TERMINAL:
            try:
                with lock("orbit-domains"):
                    operation = uid(
                        jobs[0]["operation"]
                    )

                    result = subprocess.run(
                        [
                            "systemctl",
                            "is-active",
                            "orbit-domain-"
                            + operation.replace("-", "")
                            + ".service"
                        ],
                        capture_output=True,
                        text=True,
                        timeout=15
                    )

                    if (
                        result.returncode in (3, 4)
                        and result.stdout.strip()
                        in ("inactive", "failed", "unknown")
                    ):
                        jobs[0].update(
                            state="failed",
                            phase="Interrupted",
                            error=(
                                "The VPS operation was interrupted. "
                                "Configuration may be partial. "
                                "Check readiness and retry to finish "
                                "setup, or inspect the VPS."
                            )
                        )

                        write(
                            folder
                            / "jobs"
                            / operation
                            / "status.json",
                            jobs[0]
                        )

            except RuntimeError:
                pass

        settings = read(folder / "settings.json")
        tls_ok = None
        tls_error = ""

        if settings.get("enabled"):
            try:
                domain = hostname(settings["domain"])

                with socket.create_connection(
                    ("127.0.0.1", 443),
                    timeout=3
                ) as connection:
                    with ssl.create_default_context().wrap_socket(
                        connection,
                        server_hostname=domain
                    ) as secure:
                        settings["expiresAt"] = (
                            ssl.cert_time_to_seconds(
                                secure.getpeercert()["notAfter"]
                            )
                        )

                tls_ok = True

            except Exception:
                tls_ok = False
                tls_error = (
                    "The origin TLS check did not pass. "
                    "Inspect the route and certificate."
                )

        timer = (
            subprocess.run(
                [
                    "systemctl",
                    "is-active",
                    "certbot.timer"
                ],
                capture_output=True,
                text=True,
                timeout=10
            )
            if settings.get("enabled")
            else None
        )

        return {
            "settings": settings,
            "job": jobs[0] if jobs else None,
            "tlsOk": tls_ok,
            "tlsError": tls_error,
            "renewalActive": bool(
                timer and timer.returncode == 0
            )
        }

    domain = hostname(
        read(folder / "settings.json").get("domain")
        if payload["action"] == "renewTest"
        else payload.get("domain")
    )

    if payload["action"] == "check":
        return readiness(
            identifier,
            domain,
            payload["serverHost"]
        )

    if payload["action"] not in (
        "setup",
        "remove",
        "renewTest"
    ):
        raise RuntimeError(
            "Unsupported domain operation."
        )

    manifest(identifier)

    with lock("orbit-domains"):
        for path in (folder / "jobs").glob(
            "*/status.json"
        ):
            value = read(path)

            if value.get("state") not in TERMINAL:
                raise RuntimeError(
                    "A domain operation is still pending. "
                    "Check its status before retrying."
                )

        if payload["action"] == "setup":
            if (
                payload.get("agree") is not True
                or not re.fullmatch(
                    r"[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,40}",
                    str(payload.get("email", ""))
                )
            ):
                raise RuntimeError(
                    "Enter a contact email and accept "
                    "the Let's Encrypt subscriber agreement."
                )

        elif payload["action"] == "remove":
            saved = read(folder / "settings.json")

            if (
                not saved.get("enabled")
                or saved.get("domain") != domain
                or payload.get("confirmation") != domain
            ):
                raise RuntimeError(
                    "Type the currently configured domain "
                    "to remove its public route."
                )

        operation = str(uuid.uuid4())

        job = (
            folder
            / "jobs"
            / operation
        )

        job.mkdir(
            parents=True,
            mode=0o700
        )

        write(job / "spec.json", payload)

        write(
            job / "status.json",
            {
                "operation": operation,
                "state": "queued",
                "phase": "Queued",
                "createdAt": time.time(),
                "error": ""
            }
        )

        atomic(
            job / "worker.py",
            base64.b64decode(WORKER_SOURCE),
            0o600
        )

        try:
            run(
                [
                    "systemd-run",
                    "--unit=orbit-domain-"
                    + operation.replace("-", ""),
                    "--collect",
                    "--property=Type=exec",
                    "--property=RuntimeMaxSec=2400",
                    "--property=ExecStopPost=/usr/bin/python3 "
                    + str(job / "worker.py")
                    + " --finalize "
                    + str(job),
                    "/usr/bin/python3",
                    str(job / "worker.py"),
                    "--worker",
                    str(job)
                ],
                "Launch domain job",
                20
            )

        except Exception as error:
            value = read(job / "status.json")
            value.update(
                state="failed",
                error=str(error)
            )
            write(job / "status.json", value)
            raise

        return {"operation": operation}


if __name__ == "__main__":
    if (
        len(sys.argv) == 3
        and sys.argv[1] in ("--worker", "--finalize")
    ):
        job = Path(sys.argv[2])

        if sys.argv[1] == "--worker":
            worker(job)

        elif (
            read(job / "status.json").get("state")
            not in TERMINAL
        ):
            spec = read(job / "spec.json")

            try:
                with lock("orbit-domains"):
                    with lock(
                        "orbit-"
                        + uid(spec["id"]).replace("-", "")[:16]
                        + "-control"
                    ):
                        rollback(spec["id"], job)

                message = (
                    "Domain job was interrupted. "
                    "Previous configuration restored."
                )

            except Exception as error:
                message = (
                    "Domain job was interrupted. "
                    "Inspect the server before retrying: "
                    + str(error)
                )

            value = read(job / "status.json")

            value.update(
                state="failed",
                phase="Interrupted",
                error=message,
                completedAt=time.time()
            )

            write(job / "status.json", value)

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
