"""Network and server checks: ping & traceroute, SMB/NFS share tester, SSL certificate checker,
uptime monitor and WireGuard keys."""
from __future__ import annotations

import base64
import concurrent.futures as cf
import hashlib
import json
import re
import shutil
import socket
import ssl
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, Response, jsonify, request

from . import background
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, clean_host, load_json, save_json

bp = Blueprint("net_tools", __name__)


# ---------------------------------------------------------------------------
# Ping & traceroute (streamed line by line)
# ---------------------------------------------------------------------------
def _stream(cmd: list[str], timeout: float):
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    t0 = time.time()
    try:
        for line in proc.stdout:
            yield line
            if time.time() - t0 > timeout:
                yield "\n[stopped after %d seconds]\n" % timeout
                break
    finally:
        proc.kill()
        proc.wait()


def _tcp_ping(host: str, port: int, count: int):
    yield f"TCP connect to {host}:{port}\n"
    times = []
    for i in range(count):
        t0 = time.time()
        try:
            with socket.create_connection((host, port), timeout=3):
                ms = (time.time() - t0) * 1000
                times.append(ms)
                yield f"seq={i + 1} connected in {ms:.1f} ms\n"
        except OSError as exc:
            yield f"seq={i + 1} failed: {exc}\n"
        time.sleep(0.5)
    if times:
        yield f"\n{len(times)}/{count} ok, min/avg/max = {min(times):.1f}/{sum(times) / len(times):.1f}/{max(times):.1f} ms\n"
    else:
        yield f"\n0/{count} ok\n"


@bp.get("/api/x/ping-traceroute/run")
def ping_run():
    try:
        host = clean_host(request.args.get("host", ""))
        mode = request.args.get("mode", "ping")
        count = max(1, min(int(request.args.get("count", 4) or 4), 50))
        port = max(1, min(int(request.args.get("port", 443) or 443), 65535))
    except (ToolError, ValueError) as exc:
        return Response(f"{exc}\n", mimetype="text/plain", status=400)
    v6 = ":" in host
    if mode == "tcp":
        gen = _tcp_ping(host, port, count)
    elif mode == "traceroute":
        if shutil.which("traceroute"):
            gen = _stream(["traceroute", "-6" if v6 else "-4", "-w", "2", "-q", "1", "-m", "30", host], 90)
        elif shutil.which("tracepath"):
            gen = _stream(["tracepath", "-6" if v6 else "-4", host], 90)
        else:
            return Response("traceroute is not installed on the server (apt install traceroute).\n", mimetype="text/plain", status=400)
    else:
        if not shutil.which("ping"):
            return Response("ping is not installed on the server (apt install iputils-ping). Use TCP ping instead.\n",
                            mimetype="text/plain", status=400)
        gen = _stream(["ping", "-6" if v6 else "-4", "-c", str(count), "-i", "0.5", "-W", "2", host], 60)
    return Response(gen, mimetype="text/plain", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------------------
# SMB / NFS share tester
# ---------------------------------------------------------------------------
def _port(host: str, port: int) -> tuple[bool, str]:
    t0 = time.time()
    try:
        with socket.create_connection((host, port), timeout=3):
            return True, f"{(time.time() - t0) * 1000:.0f} ms"
    except OSError as exc:
        return False, str(exc)


def test_smb(host: str, user: str, password: str, domain: str, share: str, write: bool) -> list[dict]:
    steps = []
    ok445, d = _port(host, 445)
    steps.append({"step": "Port 445 (SMB)", "ok": ok445, "detail": d})
    if not ok445:
        ok139, d = _port(host, 139)
        steps.append({"step": "Port 139 (NetBIOS)", "ok": ok139, "detail": d})
        return steps
    try:
        from smb.SMBConnection import SMBConnection
    except ImportError:
        steps.append({"step": "Sign in", "ok": False, "detail": "The Python package pysmb is not installed."})
        return steps
    conn = SMBConnection(user or "guest", password, "LOCALWOW", host, domain=domain, use_ntlm_v2=True, is_direct_tcp=True)
    try:
        if not conn.connect(socket.gethostbyname(host), 445, timeout=8):
            steps.append({"step": "Sign in", "ok": False, "detail": "The user name or password was not accepted."})
            return steps
    except Exception as exc:  # noqa: BLE001
        steps.append({"step": "Sign in", "ok": False, "detail": str(exc) or exc.__class__.__name__})
        return steps
    try:
        steps.append({"step": "Sign in", "ok": True, "detail": f"as {user or 'guest'}" + (f" ({domain})" if domain else "")})
        try:
            shares = [s for s in conn.listShares(timeout=8)]
            names = [f"{s.name}" + (f" – {s.comments}" if s.comments else "") for s in shares if not s.isSpecial and not s.name.endswith("$")]
            steps.append({"step": "List shares", "ok": True, "detail": ", ".join(names) or "none", "shares": names})
        except Exception as exc:  # noqa: BLE001
            steps.append({"step": "List shares", "ok": False, "detail": str(exc)[:200]})
        if share:
            try:
                items = [f.filename for f in conn.listPath(share, "/", timeout=10) if f.filename not in (".", "..")]
                steps.append({"step": f"Read {share}", "ok": True, "detail": f"{len(items)} entries: " + ", ".join(items[:8])})
            except Exception as exc:  # noqa: BLE001
                steps.append({"step": f"Read {share}", "ok": False, "detail": str(exc)[:200]})
            if write:
                import io

                name = f"localwow-test-{uuid.uuid4().hex[:6]}.txt"
                try:
                    conn.storeFile(share, name, io.BytesIO(b"LocalWOW write test"), timeout=10)
                    conn.deleteFiles(share, name, timeout=10)
                    steps.append({"step": f"Write {share}", "ok": True, "detail": "created and deleted a test file"})
                except Exception as exc:  # noqa: BLE001
                    steps.append({"step": f"Write {share}", "ok": False, "detail": str(exc)[:200]})
    finally:
        conn.close()
    return steps


def test_nfs(host: str) -> list[dict]:
    steps = []
    ok, d = _port(host, 2049)
    steps.append({"step": "Port 2049 (NFS)", "ok": ok, "detail": d})
    ok111, d = _port(host, 111)
    steps.append({"step": "Port 111 (rpcbind)", "ok": ok111, "detail": d + ("" if ok111 else " (NFSv4-only servers don't need it)")})
    if shutil.which("showmount"):
        r = subprocess.run(["showmount", "-e", "--no-headers", host], capture_output=True, text=True, timeout=15)
        if r.returncode == 0:
            exports = [ln.strip() for ln in r.stdout.splitlines() if ln.strip()]
            steps.append({"step": "Exports", "ok": bool(exports), "detail": "; ".join(exports) or "none", "shares": exports})
        else:
            steps.append({"step": "Exports", "ok": False, "detail": (r.stderr or r.stdout).strip()[:200]})
    else:
        steps.append({"step": "Exports", "ok": None, "detail": "showmount is not installed on the server (apt install nfs-common)."})
    return steps


@bp.post("/api/x/share-tester/test")
@api
def share_test():
    f = request.form
    host = clean_host(f.get("host", ""))
    try:
        addr = socket.gethostbyname(host)
    except OSError:
        raise ToolError("The host name could not be resolved.")
    steps = [{"step": "Resolve name", "ok": True, "detail": addr}]
    if f.get("protocol") == "nfs":
        steps += test_nfs(host)
    else:
        share = f.get("share", "").strip().strip("\\/")
        steps += test_smb(host, f.get("user", "").strip(), f.get("password", ""), f.get("domain", "").strip(), share, f.get("write") == "on")
    return jsonify(host=host, steps=steps)


# ---------------------------------------------------------------------------
# SSL certificate checker
# ---------------------------------------------------------------------------
def _cert_info(der: bytes) -> dict:
    from cryptography import x509
    from cryptography.hazmat.primitives.asymmetric import ec, rsa

    c = x509.load_der_x509_certificate(der)
    try:
        san = c.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        names = san.get_values_for_type(x509.DNSName) + [str(i) for i in san.get_values_for_type(x509.IPAddress)]
    except x509.ExtensionNotFound:
        names = []
    key = c.public_key()
    kdesc = f"RSA {key.key_size}" if isinstance(key, rsa.RSAPublicKey) else f"EC {key.curve.name}" if isinstance(key, ec.EllipticCurvePublicKey) else key.__class__.__name__.replace("PublicKey", "")
    nb = c.not_valid_before_utc
    na = c.not_valid_after_utc
    now = datetime.now(timezone.utc)
    return {"subject": c.subject.rfc4514_string(), "issuer": c.issuer.rfc4514_string(), "names": names,
            "not_before": nb.isoformat(), "not_after": na.isoformat(), "days_left": (na - now).days, "expired": na < now,
            "not_yet": nb > now, "serial": format(c.serial_number, "X"), "key": kdesc,
            "signature": c.signature_hash_algorithm.name if c.signature_hash_algorithm else "",
            "sha256": hashlib.sha256(der).hexdigest().upper(), "self_signed": c.subject == c.issuer}


def _starttls(sock: socket.socket, proto: str) -> None:
    f = sock.makefile("rb")
    if proto == "smtp":
        f.readline()
        sock.sendall(b"EHLO localwow\r\n")
        while True:
            line = f.readline()
            if not line or line[3:4] != b"-":
                break
        sock.sendall(b"STARTTLS\r\n")
        if not f.readline().startswith(b"220"):
            raise ToolError("The server does not offer STARTTLS.")
    elif proto == "imap":
        f.readline()
        sock.sendall(b"a1 STARTTLS\r\n")
        if b"OK" not in f.readline():
            raise ToolError("The server does not offer STARTTLS.")
    elif proto == "ftp":
        f.readline()
        sock.sendall(b"AUTH TLS\r\n")
        if not f.readline().startswith(b"234"):
            raise ToolError("The server does not offer STARTTLS.")


def check_ssl(host: str, port: int, proto: str = "") -> dict:
    def connect(ctx):
        raw = socket.create_connection((host, port), timeout=8)
        if proto:
            _starttls(raw, proto)
        return ctx.wrap_socket(raw, server_hostname=host if not re.fullmatch(r"[\d.:]+", host) else None)

    verify_error = ""
    try:
        with connect(ssl.create_default_context()):
            pass
    except ssl.SSLCertVerificationError as exc:
        verify_error = exc.verify_message or str(exc)
    except ssl.SSLError as exc:
        verify_error = str(exc)
    except OSError as exc:
        raise ToolError(f"Could not connect to {host}:{port}: {exc}")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        s = connect(ctx)
    except (OSError, ssl.SSLError) as exc:
        raise ToolError(f"No TLS connection to {host}:{port}: {exc}")
    with s:
        version, cipher = s.version(), s.cipher()
        chain = []
        getter = getattr(s, "get_unverified_chain", None) or getattr(getattr(s, "_sslobj", None), "get_unverified_chain", None)
        if getter:
            try:
                chain = [c if isinstance(c, bytes) else c.public_bytes(ssl._ssl.ENCODING_DER) for c in getter() or []]
            except Exception:  # noqa: BLE001
                chain = []
        if not chain:
            chain = [s.getpeercert(binary_form=True)]
    certs = [_cert_info(d) for d in chain]
    leaf = certs[0]
    names = leaf["names"]
    match = any(n == host or (n.startswith("*.") and host.split(".", 1)[-1] == n[2:] and host.count(".") == n.count(".")) for n in names)
    return {"host": host, "port": port, "tls": version, "cipher": cipher[0] if cipher else "", "trusted": not verify_error,
            "error": verify_error, "hostname_ok": match, "chain": certs}


@bp.post("/api/x/ssl-checker/check")
@api
def ssl_check():
    f = request.form
    if f.get("pem", "").strip():
        from cryptography import x509

        pem = f["pem"].strip().encode()
        try:
            certs = x509.load_pem_x509_certificates(pem)
        except ValueError:
            raise ToolError("This is not a PEM certificate (-----BEGIN CERTIFICATE-----).")
        from cryptography.hazmat.primitives.serialization import Encoding

        return jsonify(chain=[_cert_info(c.public_bytes(Encoding.DER)) for c in certs], pasted=True)
    raw = f.get("host", "")
    m = re.search(r":(\d+)\s*$", raw.strip().split("/", 3)[2] if "://" in raw else raw.strip())
    host = clean_host(raw)
    port = int(f.get("port") or (m.group(1) if m else 443))
    if not 1 <= port <= 65535:
        raise ToolError("Invalid port.")
    proto = f.get("starttls", "")
    return jsonify(check_ssl(host, port, proto if proto in ("smtp", "imap", "ftp") else ""))


# ---------------------------------------------------------------------------
# Uptime monitor
# ---------------------------------------------------------------------------
UPTIME_PATH = DATA_DIR / "uptime.json"
HISTORY_PATH = DATA_DIR / "uptime-history.json"
_mon_lock = threading.Lock()
_history: dict[str, list] | None = None  # id -> [[ts, ok, ms], ...]
_events: list[dict] = []
_last_save = [0.0]
MAX_POINTS = 2880


def _monitors() -> list[dict]:
    return load_json(UPTIME_PATH, {"monitors": []}).get("monitors", [])


def _hist() -> dict:
    global _history, _events
    if _history is None:
        h = load_json(HISTORY_PATH, {})
        _history, _events = h.get("points", {}), h.get("events", [])
    return _history


def _save_history(force: bool = False) -> None:
    if force or time.time() - _last_save[0] > 300:
        _last_save[0] = time.time()
        save_json(HISTORY_PATH, {"points": _hist(), "events": _events[:300]})


def run_check(m: dict) -> tuple[bool, float | None, str]:
    t0 = time.time()
    timeout = max(2, min(int(m.get("timeout", 10) or 10), 60))
    try:
        kind = m.get("type", "http")
        if kind == "http":
            req = urllib.request.Request(m["target"], method="GET", headers={"User-Agent": "LocalWOW-Uptime/1.0"})
            ctx = ssl.create_default_context()
            if m.get("ignore_tls"):
                ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
            try:
                with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
                    status, body = r.status, r.read(512 * 1024)
            except urllib.error.HTTPError as e:
                status, body = e.code, b""
            ms = (time.time() - t0) * 1000
            lo, _, hi = (m.get("expect") or "200-399").partition("-")
            if not int(lo) <= status <= int(hi or lo):
                return False, ms, f"HTTP {status}"
            if m.get("keyword") and m["keyword"].encode() not in body:
                return False, ms, "keyword not found"
            return True, ms, f"HTTP {status}"
        if kind == "tcp":
            host, _, port = m["target"].rpartition(":")
            with socket.create_connection((host.strip("[]"), int(port)), timeout=timeout):
                return True, (time.time() - t0) * 1000, "open"
        if kind == "ping":
            if not shutil.which("ping"):
                return False, None, "ping is not installed"
            r = subprocess.run(["ping", "-c", "1", "-W", str(min(timeout, 10)), m["target"]], capture_output=True, text=True, timeout=timeout + 2)
            t = re.search(r"time[=<]([\d.]+)", r.stdout)
            return r.returncode == 0, float(t.group(1)) if t else None, "reply" if r.returncode == 0 else "no reply"
        if kind == "dns":
            socket.getaddrinfo(m["target"], None)
            return True, (time.time() - t0) * 1000, "resolved"
    except Exception as exc:  # noqa: BLE001
        return False, None, str(getattr(exc, "reason", exc))[:120]
    return False, None, "unknown type"


def _notify(m: dict, ok: bool, msg: str) -> None:
    url = (m.get("notify") or "").strip()
    if not url:
        return
    text = f"{'✅ UP' if ok else '🔴 DOWN'}: {m.get('name') or m['target']} ({msg})"
    fmt = m.get("notify_format", "ntfy")
    if fmt == "discord":
        data, ctype = json.dumps({"content": text}).encode(), "application/json"
    elif fmt == "slack":
        data, ctype = json.dumps({"text": text}).encode(), "application/json"
    elif fmt == "json":
        data, ctype = json.dumps({"monitor": m.get("name"), "target": m["target"], "up": ok, "message": msg, "text": text}).encode(), "application/json"
    else:
        data, ctype = text.encode(), "text/plain; charset=utf-8"
    try:
        urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"Content-Type": ctype, "Title": "LocalWOW"}), timeout=10).close()
    except Exception as exc:  # noqa: BLE001
        _events.insert(0, {"id": m["id"], "time": int(time.time()), "ok": False, "msg": f"Notification failed: {exc}"[:150], "notice": True})


def _check_and_store(m: dict) -> None:
    ok, ms, msg = run_check(m)
    now = int(time.time())
    with _mon_lock:
        pts = _hist().setdefault(m["id"], [])
        prev = pts[-1][1] if pts else None
        pts.append([now, ok, round(ms, 1) if ms is not None else None, msg])
        del pts[:-MAX_POINTS]
        if prev is not None and prev != ok:
            _events.insert(0, {"id": m["id"], "time": now, "ok": ok, "msg": msg})
            del _events[300:]
            changed = True
        else:
            changed = False
    if changed:
        _notify(m, ok, msg)
        _save_history(force=True)


@background.every(5, "uptime")
def uptime_tick() -> None:
    now = time.time()
    due = []
    for m in _monitors():
        if not m.get("enabled", True):
            continue
        pts = _hist().get(m["id"])
        if not pts or now - pts[-1][0] >= max(20, int(m.get("interval", 60) or 60)):
            due.append(m)
    if due:
        with cf.ThreadPoolExecutor(min(16, len(due))) as ex:
            list(ex.map(_check_and_store, due))
        _save_history()


def _summary(m: dict) -> dict:
    pts = _hist().get(m["id"], [])
    now = time.time()

    def uptime(sec):
        sel = [p for p in pts if p[0] >= now - sec]
        return round(sum(1 for p in sel if p[1]) / len(sel) * 100, 2) if sel else None

    ms = [p[2] for p in pts[-60:] if p[2] is not None]
    return {**m, "up": pts[-1][1] if pts else None, "last": pts[-1] if pts else None, "uptime_24h": uptime(86400), "uptime_1h": uptime(3600),
            "avg_ms": round(sum(ms) / len(ms)) if ms else None, "points": pts[-120:]}


@bp.get("/api/x/uptime-monitor/status")
@api
def uptime_status():
    background.start()
    return jsonify(monitors=[_summary(m) for m in _monitors()], events=_events[:50])


def _validate_monitor(j: dict) -> dict:
    kind = j.get("type") if j.get("type") in ("http", "tcp", "ping", "dns") else "http"
    target = str(j.get("target", "")).strip()
    if kind == "http":
        if not re.match(r"^https?://[^\s/]+", target):
            raise ToolError("Enter an address starting with http:// or https://.")
    elif kind == "tcp":
        host, _, port = target.rpartition(":")
        if not host or not port.isdigit():
            raise ToolError("Enter host:port, for example 192.168.1.10:22.")
        clean_host(host.strip("[]"))
    else:
        target = clean_host(target)
    expect = str(j.get("expect") or "200-399")
    if not re.fullmatch(r"\d{3}(-\d{3})?", expect):
        raise ToolError("Expected status: e.g. 200 or 200-399.")
    notify = str(j.get("notify") or "").strip()
    if notify and not re.match(r"^https?://", notify):
        raise ToolError("The notification address must start with http:// or https://.")
    return {"id": j.get("id") or uuid.uuid4().hex[:10], "name": str(j.get("name") or target)[:60], "type": kind, "target": target,
            "interval": max(20, min(int(j.get("interval", 60) or 60), 86400)), "timeout": max(2, min(int(j.get("timeout", 10) or 10), 60)),
            "expect": expect, "keyword": str(j.get("keyword") or "")[:200], "ignore_tls": bool(j.get("ignore_tls")),
            "notify": notify, "notify_format": j.get("notify_format") if j.get("notify_format") in ("ntfy", "discord", "slack", "json") else "ntfy",
            "enabled": j.get("enabled", True) is not False}


@bp.post("/api/x/uptime-monitor/save")
@api
def uptime_save():
    m = _validate_monitor(json.loads(request.form.get("monitor", "{}")))
    mons = _monitors()
    mons = [m if x["id"] == m["id"] else x for x in mons] if any(x["id"] == m["id"] for x in mons) else mons + [m]
    save_json(UPTIME_PATH, {"monitors": mons})
    background.start()
    threading.Thread(target=_check_and_store, args=(m,), daemon=True).start()
    return jsonify(ok=True, id=m["id"])


@bp.post("/api/x/uptime-monitor/delete")
@api
def uptime_delete():
    mid = request.form.get("id", "")
    save_json(UPTIME_PATH, {"monitors": [x for x in _monitors() if x["id"] != mid]})
    with _mon_lock:
        _hist().pop(mid, None)
    _save_history(force=True)
    return jsonify(ok=True)


@bp.post("/api/x/uptime-monitor/test")
@api
def uptime_test():
    m = _validate_monitor(json.loads(request.form.get("monitor", "{}")))
    ok, ms, msg = run_check(m)
    return jsonify(ok=ok, ms=round(ms) if ms is not None else None, msg=msg)


# ---------------------------------------------------------------------------
# WireGuard keys (the browser can't do X25519 over plain http)
# ---------------------------------------------------------------------------
def wg_keypair() -> tuple[str, str]:
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat

    k = X25519PrivateKey.generate()
    priv = k.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    pub = k.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    return base64.b64encode(priv).decode(), base64.b64encode(pub).decode()


def wg_public(priv_b64: str) -> str:
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

    try:
        raw = base64.b64decode(priv_b64.strip(), validate=True)
        if len(raw) != 32:
            raise ValueError
    except ValueError:
        raise ToolError("That is not a WireGuard private key (44 characters, base64).")
    return base64.b64encode(X25519PrivateKey.from_private_bytes(raw).public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode()


@bp.post("/api/x/wireguard-config/keys")
@api
def wg_keys():
    if request.form.get("private"):
        return jsonify(public=wg_public(request.form["private"]))
    n = max(1, min(int(request.form.get("n", 1) or 1), 254))
    pairs = [wg_keypair() for _ in range(n)]
    psk = [base64.b64encode(__import__("os").urandom(32)).decode() for _ in range(n)]
    return jsonify(keys=[{"private": a, "public": b, "psk": p} for (a, b), p in zip(pairs, psk)])


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
for slug, name, cat, group, icon, desc, long in [
    ("ping-traceroute", "Ping & Traceroute", "network", "Test", "bolt", "Ping a host or trace the route to it",
     "ICMP ping, TCP ping to a port and traceroute, live from the server."),
    ("share-tester", "SMB & NFS Share Tester", "network", "Test", "folder", "Check that a Windows/Samba or NFS share works",
     "Tests the ports, the sign-in, lists the shares and can try reading and writing, step by step."),
    ("ssl-checker", "SSL Certificate Checker", "server", "Monitor", "shield", "Check a site's certificate, expiry date and chain",
     "Works for internal servers too, and for mail servers with STARTTLS. Or paste a PEM certificate to read it."),
    ("uptime-monitor", "Uptime Monitor", "server", "Monitor", "chart", "Watch your services and get told when one goes down",
     "HTTP, TCP port, ping and DNS checks with response times, uptime in percent and notifications via ntfy, Discord, Slack or a webhook."),
    ("wireguard-config", "WireGuard Config Generator", "server", "Config", "lock", "Create a WireGuard server and client configs with QR codes",
     "Keys are generated for you. Scan the QR code with the WireGuard app on your phone."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
