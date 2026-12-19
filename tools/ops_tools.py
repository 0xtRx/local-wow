"""Batch 7 server tools: Docker image update checker, certificate expiry calendar (with an ICS feed)
and S.M.A.R.T. history for the disk health tool."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, Response, abort, jsonify, request

from . import background, webutil
from .i18n import translate
from .host_tools import HOST_TOOLS, cfg, docker, host_tool_off, safe_path
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, load_json, save_json

bp = Blueprint("ops_tools", __name__)
HOST_TOOLS.update({"docker-updates": "docker", "cert-calendar": "ca"})
_lock = threading.Lock()


# ---------------------------------------------------------------------------
# Docker image update checker: compares the digest of the local image with the registry's
# ---------------------------------------------------------------------------
DU_PATH = DATA_DIR / "docker-updates.json"
MANIFEST_TYPES = ", ".join([
    "application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.docker.distribution.manifest.v2+json", "application/vnd.oci.image.manifest.v1+json"])


def parse_ref(ref: str) -> dict | None:
    """'nginx' -> docker.io/library/nginx:latest; 'ghcr.io/a/b:1' -> ghcr.io a/b 1. None for digests and image ids."""
    ref = ref.strip()
    if not ref or "@" in ref or re.fullmatch(r"(sha256:)?[0-9a-f]{12,64}", ref):
        return None
    first, _, rest = ref.partition("/")
    if rest and ("." in first or ":" in first or first == "localhost"):
        registry, path = first, rest
    else:
        registry, path = "docker.io", ref
    name, tag = path, "latest"
    if ":" in path.rsplit("/", 1)[-1]:
        name, tag = path.rsplit(":", 1)
    if registry == "docker.io" and "/" not in name:
        name = "library/" + name
    api_host = "registry-1.docker.io" if registry in ("docker.io", "index.docker.io") else registry
    return {"registry": registry, "api": api_host, "repo": name.lower(), "tag": tag}


def _bearer(header: str) -> dict:
    return dict(re.findall(r'(\w+)="([^"]*)"', header or ""))


def remote_digest(ref: dict, timeout: float = 15) -> str:
    url = f"https://{ref['api']}/v2/{ref['repo']}/manifests/{ref['tag']}"
    headers = {"Accept": MANIFEST_TYPES, "User-Agent": "LocalWOW"}

    def call(method: str, hdrs: dict):
        req = urllib.request.Request(url, method=method, headers=hdrs)
        return urllib.request.urlopen(req, timeout=timeout)  # noqa: S310 - registry URL built from the image name
    for attempt in range(2):
        try:
            with call("HEAD", headers) as r:
                dig = r.headers.get("Docker-Content-Digest")
            if dig:
                return dig
            with call("GET", headers) as r:
                return r.headers.get("Docker-Content-Digest") or "sha256:" + hashlib.sha256(r.read()).hexdigest()
        except urllib.error.HTTPError as exc:
            if exc.code == 401 and attempt == 0:
                b = _bearer(exc.headers.get("WWW-Authenticate", ""))
                if not b.get("realm"):
                    raise ToolError("The registry wants a login.") from exc
                q = {"service": b.get("service", ""), "scope": b.get("scope") or f"repository:{ref['repo']}:pull"}
                try:
                    with urllib.request.urlopen(b["realm"] + "?" + urllib.parse.urlencode(q), timeout=timeout) as tr:  # noqa: S310
                        tok = json.loads(tr.read())
                except (OSError, ValueError) as exc2:
                    raise ToolError(f"No token from the registry: {exc2}") from exc2
                headers["Authorization"] = "Bearer " + (tok.get("token") or tok.get("access_token") or "")
                continue
            if exc.code == 404:
                raise ToolError("Tag not found in the registry.") from exc
            if exc.code in (401, 403):
                raise ToolError("Private image: the registry wants a login.") from exc
            if exc.code == 429:
                raise ToolError("The registry's rate limit was reached. Try again later.") from exc
            raise ToolError(f"Registry error HTTP {exc.code}.") from exc
        except OSError as exc:
            raise ToolError(f"Registry not reachable: {exc}") from exc
    raise ToolError("The registry wants a login.")


def check_updates() -> dict:
    cons = docker("GET", "/containers/json?all=1")
    images: dict[str, dict] = {}
    for c in cons:
        ref = c.get("Image", "")
        e = images.setdefault(ref, {"image": ref, "containers": [], "image_id": c.get("ImageID", "")})
        e["containers"].append({"name": (c.get("Names") or ["?"])[0].lstrip("/"), "state": c.get("State", ""),
                                "project": (c.get("Labels") or {}).get("com.docker.compose.project", "")})
    results = []
    for ref, e in images.items():
        p = parse_ref(ref)
        row = {**e, "status": "", "error": "", "local": [], "remote": ""}
        if not p:
            row["status"] = "pinned"
            results.append(row)
            continue
        try:
            info = docker("GET", f"/images/{urllib.parse.quote(ref, safe='')}/json")
            row["local"] = [d.split("@", 1)[1] for d in info.get("RepoDigests") or [] if "@" in d]
            row["created"] = info.get("Created", "")
            labels = (info.get("Config") or {}).get("Labels") or {}
            row["version"] = labels.get("org.opencontainers.image.version", "")
            if e["image_id"] and info.get("Id") and info["Id"] != e["image_id"]:
                row["status"] = "recreate"  # a newer image is pulled already, the container still runs the old one
        except ToolError as exc:
            row["error"] = str(exc)
        if not row["local"]:
            row["status"] = row["status"] or "local"  # built locally, no registry digest
            results.append(row)
            continue
        try:
            row["remote"] = remote_digest(p)
            if row["status"] != "recreate":
                row["status"] = "current" if row["remote"] in row["local"] else "update"
        except ToolError as exc:
            row["status"], row["error"] = "error", str(exc)
        results.append(row)
    order = {"update": 0, "recreate": 1, "error": 2, "current": 3, "local": 4, "pinned": 5}
    results.sort(key=lambda r: (order.get(r["status"], 9), r["image"]))
    data = load_json(DU_PATH, {})
    data.update({"checked": int(time.time()), "results": results})
    save_json(DU_PATH, data)
    return data


def _tr_rows(rows: list[dict]) -> list[dict]:
    lang = webutil.get_lang()
    return [{**r, "error": translate(r["error"], lang) if r.get("error") else ""} for r in rows]


@bp.get("/api/x/docker-updates/")
@api
def du_get():
    data = load_json(DU_PATH, {})
    return jsonify(checked=data.get("checked"), results=_tr_rows(data.get("results", [])), auto=data.get("auto", True),
                   control=cfg()["docker_control"])


@bp.post("/api/x/docker-updates/check")
@api
def du_check():
    with _lock:
        data = check_updates()
    return jsonify(checked=data["checked"], results=_tr_rows(data["results"]), auto=data.get("auto", True), control=cfg()["docker_control"])


@bp.post("/api/x/docker-updates/auto")
@api
def du_auto():
    with _lock:
        data = load_json(DU_PATH, {})
        data["auto"] = request.form.get("on") == "1"
        save_json(DU_PATH, data)
    return jsonify(ok=True)


@bp.post("/api/x/docker-updates/pull")
@api
def du_pull():
    if not cfg()["docker_control"]:
        raise ToolError("Pulling images is switched off in settings.yaml (host_tools.docker_control).")
    p = parse_ref(request.form.get("image", ""))
    if not p:
        raise ToolError("This image can't be pulled by name.")
    name = (p["registry"] + "/" if p["registry"] != "docker.io" else "") + p["repo"].removeprefix("library/")
    body = docker("POST", f"/images/create?fromImage={urllib.parse.quote(name, safe='')}&tag={urllib.parse.quote(p['tag'], safe='')}", timeout=900, raw=True)
    lines = [json.loads(x) for x in body.decode(errors="replace").splitlines() if x.strip().startswith("{")]
    errs = [x.get("error") for x in lines if x.get("error")]
    if errs:
        raise ToolError("Docker: " + errs[-1])
    return jsonify(ok=True, status=(lines[-1].get("status") if lines else ""))


@background.every(12 * 3600, "docker-updates")
def du_tick() -> None:
    if host_tool_off("docker-updates") or not load_json(DU_PATH, {}).get("auto", True):
        return
    if not os.path.exists(os.environ.get("DOCKER_HOST", "unix:///var/run/docker.sock").removeprefix("unix://")):
        return
    with _lock:
        check_updates()


# ---------------------------------------------------------------------------
# Certificate expiry calendar
# ---------------------------------------------------------------------------
CC_PATH = DATA_DIR / "cert-calendar.json"
CERT_EXT = {".pem", ".crt", ".cer", ".der"}


def _cc() -> dict:
    d = load_json(CC_PATH, {})
    d.setdefault("hosts", [])
    d.setdefault("certs", [])
    d.setdefault("token", secrets.token_urlsafe(16))
    return d


def _summ(cert, **extra) -> dict:
    from cryptography import x509  # noqa: PLC0415

    try:
        cn = cert.subject.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value
    except (IndexError, ValueError):
        cn = cert.subject.rfc4514_string()
    try:
        san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        names = san.get_values_for_type(x509.DNSName)[:20]
    except x509.ExtensionNotFound:
        names = []
    try:
        icn = cert.issuer.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value
    except (IndexError, ValueError):
        icn = cert.issuer.rfc4514_string()
    return {"cn": cn, "names": names, "issuer": icn, "not_after": int(cert.not_valid_after_utc.timestamp()),
            "serial": format(cert.serial_number, "X"), **extra}


def parse_certs(data: bytes) -> list:
    from cryptography import x509  # noqa: PLC0415

    if b"-----BEGIN CERTIFICATE-----" in data:
        out = []
        for m in re.finditer(rb"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----", data, re.S):
            try:
                out.append(x509.load_pem_x509_certificate(m.group(0)))
            except ValueError:
                pass
        return out
    try:
        return [x509.load_der_x509_certificate(data)]
    except ValueError:
        return []


def check_host(h: dict) -> dict:
    from .net_tools import check_ssl  # noqa: PLC0415

    try:
        r = check_ssl(h["host"], int(h["port"]), h.get("proto", ""))
        leaf = r["chain"][0]
        na = int(datetime.fromisoformat(leaf["not_after"]).timestamp())
        cn = next((x.split("=", 1)[1] for x in leaf["subject"].split(",") if x.startswith("CN=")), leaf["subject"])
        iss = next((x.split("=", 1)[1] for x in leaf["issuer"].split(",") if x.startswith("CN=")), leaf["issuer"])
        return {"cn": cn, "names": leaf["names"][:20], "issuer": iss, "not_after": na, "trusted": r["trusted"] and r["hostname_ok"],
                "error": "" if r["trusted"] and r["hostname_ok"] else (r["error"] or "Name does not match"), "checked": int(time.time())}
    except ToolError as exc:
        return {"error": str(exc), "checked": int(time.time())}


def calendar_entries(d: dict) -> list[dict]:
    out = []
    for h in d["hosts"]:
        r = h.get("result") or {}
        out.append({"id": h["id"], "source": "host", "label": h.get("label") or f"{h['host']}:{h['port']}", "host": h["host"], "port": h["port"],
                    **{k: r.get(k) for k in ("cn", "names", "issuer", "not_after", "error", "checked", "trusted")}})
    for c in d["certs"]:
        out.append({**c, "source": c.get("source", "file")})
    try:
        from .server_more import CA_DIR, _ca_index  # noqa: PLC0415
        for ca in _ca_index()["cas"]:
            for c in ca.get("certs", []):
                out.append({"id": f"ca-{c['id']}", "source": "ca", "label": c.get("cn", ""), "cn": c.get("cn", ""),
                            "issuer": ca.get("name", ""), "not_after": c.get("not_after"), "names": c.get("sans", [])})
            certs = parse_certs((CA_DIR / ca["id"] / "ca.crt").read_bytes())
            if certs:
                out.append(_summ(certs[0], id=f"ca-{ca['id']}", source="ca", label=ca.get("name", "") + " (CA)"))
    except Exception:  # noqa: BLE001 - the CA is optional
        pass
    now = time.time()
    lang = webutil.get_lang()
    for e in out:
        if e.get("error"):
            e["error"] = translate(e["error"], lang)
        e["days_left"] = int((e["not_after"] - now) // 86400) if e.get("not_after") else None
    out.sort(key=lambda e: (e["days_left"] is None, e["days_left"] if e["days_left"] is not None else 0))
    return out


@bp.get("/api/x/cert-calendar/")
@api
def cc_list():
    d = _cc()
    save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d), token=d["token"])


@bp.post("/api/x/cert-calendar/host")
@api
def cc_add_host():
    raw = request.form.get("host", "").strip()
    raw = re.sub(r"^https?://", "", raw).split("/")[0]
    host, _, port = raw.rpartition(":") if re.search(r":\d+$", raw) else (raw, "", "443")
    if not re.fullmatch(r"[\w.-]+|\[[0-9a-fA-F:]+\]", host or ""):
        raise ToolError("Please enter a host name like example.com or 192.168.1.10:8443.")
    h = {"id": uuid.uuid4().hex[:10], "host": host.strip("[]"), "port": int(port or 443), "label": request.form.get("label", "")[:80],
         "proto": request.form.get("proto", "") if request.form.get("proto") in ("smtp", "imap", "ftp") else ""}
    h["result"] = check_host(h)
    with _lock:
        d = _cc()
        d["hosts"].append(h)
        save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d))


@bp.post("/api/x/cert-calendar/pem")
@api
def cc_add_pem():
    blobs = [(f.filename or "certificate", f.read()) for f in request.files.getlist("files") if f and f.filename]
    if request.form.get("text"):
        blobs.append((request.form.get("label") or translate("Pasted certificate", webutil.get_lang()), request.form["text"].encode()))
    added = []
    for name, data in blobs:
        for c in parse_certs(data)[:20]:
            added.append(_summ(c, id=uuid.uuid4().hex[:10], source="file", label=request.form.get("label") or name))
    if not added:
        raise ToolError("No certificate found. Use PEM (.pem, .crt) or DER (.cer, .der) files.")
    with _lock:
        d = _cc()
        d["certs"].extend(added)
        save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d), added=len(added))


def scan_folder(root: Path, limit: int = 3000) -> list[dict]:
    found = []
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if not x.startswith(".") or x in (".well-known",)]
        for f in files:
            p = Path(dirpath) / f
            if p.suffix.lower() not in CERT_EXT or "privkey" in f or "key" == p.stem.lower():
                continue
            try:
                if p.stat().st_size > 200_000:
                    continue
                certs = parse_certs(p.read_bytes())
            except OSError:
                continue
            if certs:  # the first certificate of a chain file is the server's own
                found.append(_summ(certs[0], id=uuid.uuid4().hex[:10], source="folder", label=str(p), path=str(p)))
            if len(found) >= limit:
                return found
    return found


@bp.post("/api/x/cert-calendar/scan")
@api
def cc_scan():
    root = safe_path(request.form.get("path", ""))
    found = scan_folder(root)
    with _lock:
        d = _cc()
        d["certs"] = [c for c in d["certs"] if not (c.get("source") == "folder" and str(c.get("path", "")).startswith(str(root)))] + found
        save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d), added=len(found))


@bp.post("/api/x/cert-calendar/delete")
@api
def cc_delete():
    i = request.form.get("id", "")
    with _lock:
        d = _cc()
        d["hosts"] = [h for h in d["hosts"] if h["id"] != i]
        d["certs"] = [c for c in d["certs"] if c["id"] != i]
        save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d))


@bp.post("/api/x/cert-calendar/check")
@api
def cc_check():
    with _lock:
        d = _cc()
        for h in d["hosts"]:
            h["result"] = check_host(h)
        save_json(CC_PATH, d)
    return jsonify(entries=calendar_entries(d))


@bp.post("/api/x/cert-calendar/token")
@api
def cc_token():
    with _lock:
        d = _cc()
        d["token"] = secrets.token_urlsafe(16)
        save_json(CC_PATH, d)
    return jsonify(token=d["token"])


def _ics_text(s: str) -> str:
    return re.sub(r"([,;\\])", r"\\\1", s).replace("\n", "\\n")


def build_ics(entries: list[dict], warn_days: int = 14) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LocalWOW//Certificate calendar//EN", "CALSCALE:GREGORIAN",
             "X-WR-CALNAME:Certificates (LocalWOW)"]
    for e in entries:
        if not e.get("not_after"):
            continue
        day = datetime.fromtimestamp(e["not_after"], timezone.utc).strftime("%Y%m%d")
        name = e.get("label") or e.get("cn") or "certificate"
        lines += ["BEGIN:VEVENT", f"UID:{e['id']}-{e['not_after']}@localwow", f"DTSTAMP:{stamp}", f"DTSTART;VALUE=DATE:{day}",
                  f"SUMMARY:{_ics_text('Certificate expires: ' + name)}",
                  f"DESCRIPTION:{_ics_text('CN: ' + str(e.get('cn') or '') + chr(10) + 'Issuer: ' + str(e.get('issuer') or '') + chr(10) + 'Names: ' + ', '.join(e.get('names') or []))}",
                  "BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{_ics_text(name + ' expires in ' + str(warn_days) + ' days')}",
                  f"TRIGGER:-P{warn_days}D", "END:VALARM", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


@bp.get("/api/x/cert-calendar/calendar.ics")
def cc_ics_download():
    return Response(build_ics(calendar_entries(_cc())), mimetype="text/calendar",
                    headers={"Content-Disposition": 'attachment; filename="certificates.ics"'})


@bp.get("/cal/<token>.ics")
def cc_ics_feed(token: str):
    """Subscription URL for Outlook, Thunderbird or a phone: a secret link, works without the login."""
    d = _cc()
    if not secrets.compare_digest(token, d["token"]) or host_tool_off("cert-calendar"):
        abort(404)
    return Response(build_ics(calendar_entries(d)), mimetype="text/calendar")


@background.every(24 * 3600, "cert-calendar")
def cc_tick() -> None:
    if host_tool_off("cert-calendar"):
        return
    with _lock:
        d = _cc()
        if not d["hosts"]:
            return
        for h in d["hosts"]:
            h["result"] = check_host(h)
        save_json(CC_PATH, d)


# ---------------------------------------------------------------------------
# S.M.A.R.T. history for the disk health tool (a sample every 6 hours)
# ---------------------------------------------------------------------------
SH_PATH = DATA_DIR / "smart-history.json"
SH_KEYS = ("temperature", "hours", "reallocated", "pending", "offline_uncorrectable", "media_errors", "crc_errors", "life_left", "written")
SH_KEEP = 4 * 365 * 2  # two years at 4 samples a day


def record_smart(drives: list[dict]) -> None:
    with _lock:
        hist = load_json(SH_PATH, {})
        now = int(time.time())
        for dr in drives:
            if dr.get("error") or not (dr.get("serial") or dr.get("device")):
                continue
            key = dr.get("serial") or dr["device"]
            h = hist.setdefault(key, {"samples": []})
            h.update({"model": dr.get("model", ""), "device": dr.get("device", ""), "kind": dr.get("kind", "")})
            if h["samples"] and now - h["samples"][-1]["t"] < 3000:
                continue
            h["samples"].append({"t": now, **{k: dr.get(k) for k in SH_KEYS if dr.get(k) is not None}})
            del h["samples"][:-SH_KEEP]
        save_json(SH_PATH, hist)


@background.every(6 * 3600, "smart-history")
def sh_tick() -> None:
    if host_tool_off("disk-health") or not shutil.which("smartctl"):
        return
    from .server_extra import _run, smart_device  # noqa: PLC0415

    r = _run(["smartctl", "--scan-open", "-j"], 30)
    try:
        devs = json.loads(r.stdout or "{}").get("devices", [])
    except ValueError:
        return
    drives = []
    for d in devs[:40]:
        try:
            drives.append(smart_device(d["name"], d.get("type", "")))
        except ToolError:
            pass
    record_smart(drives)


@bp.get("/api/x/disk-health/history")
@api
def sh_get():
    return jsonify(drives=load_json(SH_PATH, {}))


# ---------------------------------------------------------------------------
for slug, name, group, icon, desc, long in [
    ("docker-updates", "Docker Image Updates", "Docker", "download", "See which containers run an outdated image",
     "Compares the digest of each container's image with Docker Hub, GHCR or your own registry, without pulling. Checks twice a day, "
     "pulls new images on request and tells you which containers still need to be recreated."),
    ("cert-calendar", "Certificate Expiry Calendar", "Security", "calendar", "All your certificates and when they expire, in a calendar",
     "Watches HTTPS hosts, certificates from your local CA, uploaded files and certificate folders on the server. Month view, list by days left "
     "and a calendar feed (ICS) for Outlook or your phone with a reminder 14 days before."),
]:
    register(Tool(slug, name, "server", desc, [], handler=None, group=group, icon=icon,
                  page="app", needs_files=False, multiple=False, long_description=long))
