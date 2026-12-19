"""Server tools, batch 6: a certificate manager with your own CA, resource graphs, the SSH/sudo
login log with Fail2ban, and ZFS / RAID / Btrfs status.

Like the other server tools they are off until ``host_tools.enabled`` is set in settings.yaml,
each has its own switch, and with the login on only admins may use them (app.py checks that).
"""
from __future__ import annotations

import gzip
import ipaddress
import json
import os
import re
import shutil
import threading
import time
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Blueprint, Response, jsonify, request

from . import background
from .host_tools import HOST_TOOLS, cfg, need_changes
from .registry import Tool, ToolError, register
from .server_extra import _run
from .webutil import DATA_DIR, api, load_json, save_json

bp = Blueprint("server_more", __name__)

HOST_TOOLS.update({"cert-manager": "ca", "resource-graphs": "metrics", "auth-log": "auth_logs", "storage-status": "storage"})


# ---------------------------------------------------------------------------
# Certificate manager: your own CA for the home lab
# ---------------------------------------------------------------------------
CA_DIR = DATA_DIR / "ca"
_ca_lock = threading.Lock()


def _ca_index() -> dict:
    return load_json(CA_DIR / "index.json", {"cas": []})


def _save_index(data: dict) -> None:
    CA_DIR.mkdir(parents=True, exist_ok=True)
    save_json(CA_DIR / "index.json", data)


def _write_secret(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _new_key(kind: str):
    from cryptography.hazmat.primitives.asymmetric import ec, rsa

    if kind == "rsa4096":
        return rsa.generate_private_key(public_exponent=65537, key_size=4096)
    if kind == "rsa2048":
        return rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return ec.generate_private_key(ec.SECP256R1())


def _pem_key(key) -> bytes:
    from cryptography.hazmat.primitives import serialization

    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())


def _pem_cert(cert) -> bytes:
    from cryptography.hazmat.primitives import serialization

    return cert.public_bytes(serialization.Encoding.PEM)


def _name(cn: str, org: str = "", country: str = ""):
    from cryptography import x509
    from cryptography.x509.oid import NameOID

    attrs = [x509.NameAttribute(NameOID.COMMON_NAME, cn[:64])]
    if org:
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATION_NAME, org[:64]))
    if re.fullmatch(r"[A-Za-z]{2}", country or ""):
        attrs.append(x509.NameAttribute(NameOID.COUNTRY_NAME, country.upper()))
    return x509.Name(attrs)


def _cert_summary(cert) -> dict:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes

    try:
        sans = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        names = [str(v) for v in sans.get_values_for_type(x509.DNSName)] + [str(v) for v in sans.get_values_for_type(x509.IPAddress)]
    except x509.ExtensionNotFound:
        names = []
    after = cert.not_valid_after_utc
    return {"subject": cert.subject.rfc4514_string(), "serial": format(cert.serial_number, "x"), "sans": names,
            "not_before": int(cert.not_valid_before_utc.timestamp()), "not_after": int(after.timestamp()),
            "days_left": (after - datetime.now(timezone.utc)).days, "sha256": cert.fingerprint(hashes.SHA256()).hex(":").upper()}


def create_ca(name: str, org: str = "", country: str = "", years: int = 10, kind: str = "ec") -> dict:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes

    if not name.strip():
        raise ToolError("Please enter a name.")
    key = _new_key(kind)
    subject = _name(name.strip(), org, country)
    now = datetime.now(timezone.utc)
    ski = x509.SubjectKeyIdentifier.from_public_key(key.public_key())
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(minutes=5))
            .not_valid_after(now + timedelta(days=365 * max(1, min(years, 30))))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, key_cert_sign=True, crl_sign=True, content_commitment=False,
                                         key_encipherment=False, data_encipherment=False, key_agreement=False,
                                         encipher_only=False, decipher_only=False), critical=True)
            .add_extension(ski, critical=False)
            .sign(key, hashes.SHA256()))
    cid = uuid.uuid4().hex[:10]
    d = CA_DIR / cid
    _write_secret(d / "ca.key", _pem_key(key))
    (d / "ca.crt").write_bytes(_pem_cert(cert))
    entry = {"id": cid, "name": name.strip(), "created": int(time.time()), "certs": []}
    with _ca_lock:
        data = _ca_index()
        data["cas"].append(entry)
        _save_index(data)
    return entry


def _load_ca(cid: str):
    from cryptography import x509
    from cryptography.hazmat.primitives import serialization

    if not re.fullmatch(r"[0-9a-f]{10}", cid or "") or not (CA_DIR / cid / "ca.crt").exists():
        raise ToolError("Unknown CA.")
    cert = x509.load_pem_x509_certificate((CA_DIR / cid / "ca.crt").read_bytes())
    key = serialization.load_pem_private_key((CA_DIR / cid / "ca.key").read_bytes(), None)
    return cert, key


def _parse_sans(raw: str) -> tuple[list, list[str]]:
    from cryptography import x509

    out, shown = [], []
    for part in re.split(r"[\s,;]+", raw or ""):
        part = part.strip().lower()
        if not part:
            continue
        try:
            out.append(x509.IPAddress(ipaddress.ip_address(part)))
        except ValueError:
            if not re.fullmatch(r"(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*", part):
                raise ToolError(f"Not a valid host name or IP address: {part}")
            out.append(x509.DNSName(part))
        shown.append(part)
    return out, shown


def issue_cert(cid: str, cn: str, sans: str, days: int = 397, kind: str = "ec", usage: str = "server", csr_pem: bytes | None = None) -> dict:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.x509.oid import ExtendedKeyUsageOID

    ca_cert, ca_key = _load_ca(cid)
    key = None
    if csr_pem:
        try:
            csr = x509.load_pem_x509_csr(csr_pem)
        except ValueError:
            raise ToolError("This is not a valid certificate request (CSR).")
        if not csr.is_signature_valid:
            raise ToolError("The signature of the CSR is not valid.")
        pub = csr.public_key()
        subject = csr.subject
        cn = cn or next((a.value for a in subject if a.oid._name == "commonName"), "")
        if not sans:
            try:
                ext = csr.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
                sans = " ".join([str(v) for v in ext.get_values_for_type(x509.DNSName)] + [str(v) for v in ext.get_values_for_type(x509.IPAddress)])
            except x509.ExtensionNotFound:
                pass
    else:
        if not cn.strip():
            raise ToolError("Please enter a name for the certificate.")
        key = _new_key(kind)
        pub = key.public_key()
        subject = _name(cn.strip())
    # Browsers only look at the SANs, so the main name always goes in there too (for server certificates).
    names = (sans or "").split()
    if usage != "client" and cn.strip() and cn.strip().lower() not in [n.lower() for n in names]:
        names.insert(0, cn.strip())
    san_list, shown = _parse_sans(" ".join(names))
    now = datetime.now(timezone.utc)
    days = max(1, min(int(days or 397), 3650))
    eku = {"server": [ExtendedKeyUsageOID.SERVER_AUTH], "client": [ExtendedKeyUsageOID.CLIENT_AUTH],
           "both": [ExtendedKeyUsageOID.SERVER_AUTH, ExtendedKeyUsageOID.CLIENT_AUTH]}.get(usage, [ExtendedKeyUsageOID.SERVER_AUTH])
    b = (x509.CertificateBuilder().subject_name(subject).issuer_name(ca_cert.subject).public_key(pub)
         .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(minutes=5))
         .not_valid_after(min(now + timedelta(days=days), ca_cert.not_valid_after_utc))
         .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
         .add_extension(x509.ExtendedKeyUsage(eku), critical=False)
         .add_extension(x509.SubjectKeyIdentifier.from_public_key(pub), critical=False)
         .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False))
    if san_list:
        b = b.add_extension(x509.SubjectAlternativeName(san_list), critical=False)
    cert = b.sign(ca_key, hashes.SHA256())
    xid = uuid.uuid4().hex[:10]
    d = CA_DIR / cid / "certs"
    (d / f"{xid}.crt").parent.mkdir(parents=True, exist_ok=True)
    (d / f"{xid}.crt").write_bytes(_pem_cert(cert))
    if key is not None:
        _write_secret(d / f"{xid}.key", _pem_key(key))
    entry = {"id": xid, "cn": cn.strip() or shown[0] if shown else cn, "sans": shown, "usage": usage, "created": int(time.time()),
             "not_after": int(cert.not_valid_after_utc.timestamp()), "has_key": key is not None, "from_csr": bool(csr_pem)}
    with _ca_lock:
        data = _ca_index()
        ca = next(c for c in data["cas"] if c["id"] == cid)
        ca["certs"].append(entry)
        _save_index(data)
    return entry


@bp.get("/api/x/cert-manager/list")
@api
def ca_list():
    from cryptography import x509

    out = []
    for ca in _ca_index()["cas"]:
        try:
            info = _cert_summary(x509.load_pem_x509_certificate((CA_DIR / ca["id"] / "ca.crt").read_bytes()))
        except OSError:
            continue
        certs = [{**c, "days_left": int((c["not_after"] - time.time()) // 86400)} for c in ca["certs"]]
        out.append({**ca, "info": info, "certs": sorted(certs, key=lambda c: -c["created"])})
    return jsonify(cas=out)


@bp.post("/api/x/cert-manager/create-ca")
@api
def ca_create():
    need_changes()
    f = request.form
    return jsonify(ca=create_ca(f.get("name", ""), f.get("org", ""), f.get("country", ""), int(f.get("years") or 10), f.get("kind", "ec")))


@bp.post("/api/x/cert-manager/issue")
@api
def ca_issue():
    need_changes()
    f = request.form
    csr = request.files.get("csr")
    csr_pem = csr.read(100_000) if csr else (f.get("csr_text", "").encode() or None)
    return jsonify(cert=issue_cert(f.get("ca", ""), f.get("cn", ""), f.get("sans", ""), int(f.get("days") or 397), f.get("kind", "ec"),
                                   f.get("usage", "server"), csr_pem))


@bp.post("/api/x/cert-manager/delete")
@api
def ca_delete():
    need_changes()
    cid, xid = request.form.get("ca", ""), request.form.get("cert", "")
    _load_ca(cid)
    with _ca_lock:
        data = _ca_index()
        if xid:
            for ca in data["cas"]:
                if ca["id"] == cid:
                    ca["certs"] = [c for c in ca["certs"] if c["id"] != xid]
            for ext in ("crt", "key"):
                (CA_DIR / cid / "certs" / f"{re.sub(r'[^0-9a-f]', '', xid)}.{ext}").unlink(missing_ok=True)
        else:
            data["cas"] = [c for c in data["cas"] if c["id"] != cid]
            shutil.rmtree(CA_DIR / cid, ignore_errors=True)
        _save_index(data)
    return jsonify(ok=True)


@bp.route("/api/x/cert-manager/<cid>/<what>", methods=["GET", "POST"])
@api
def ca_download(cid, what):
    """Downloads: ca.crt, <cert>.crt, <cert>.key, <cert>.fullchain.pem, <cert>.pfx (password posted as a form field)."""
    ca_cert, _ = _load_ca(cid)
    ca_pem = _pem_cert(ca_cert)
    safe = re.sub(r"[^\w.-]+", "-", next((c["name"] for c in _ca_index()["cas"] if c["id"] == cid), "ca"))
    if what == "ca.crt":
        return Response(ca_pem, mimetype="application/x-x509-ca-cert", headers={"Content-Disposition": f'attachment; filename="{safe}-root-ca.crt"'})
    m = re.fullmatch(r"([0-9a-f]{10})\.(crt|key|fullchain\.pem|pfx)", what)
    if not m:
        raise ToolError("Unknown entry.")
    xid, kind = m.groups()
    entry = next((c for ca in _ca_index()["cas"] if ca["id"] == cid for c in ca["certs"] if c["id"] == xid), None)
    if not entry:
        raise ToolError("Unknown entry.")
    base = CA_DIR / cid / "certs" / xid
    name = re.sub(r"[^\w.-]+", "-", entry["cn"].replace("*", "wildcard")) or "cert"
    crt = (base.with_suffix(".crt")).read_bytes()
    if kind == "crt":
        data, fn, mime = crt, f"{name}.crt", "application/x-x509-user-cert"
    elif kind == "fullchain.pem":
        data, fn, mime = crt + ca_pem, f"{name}.fullchain.pem", "application/x-pem-file"
    else:
        if not base.with_suffix(".key").exists():
            raise ToolError("The private key of this certificate is not on the server (it was made from a CSR).")
        key_pem = base.with_suffix(".key").read_bytes()
        if kind == "key":
            data, fn, mime = key_pem, f"{name}.key", "application/x-pem-file"
        else:
            from cryptography import x509
            from cryptography.hazmat.primitives import serialization
            from cryptography.hazmat.primitives.serialization import pkcs12

            pw = request.form.get("password", "")
            enc = serialization.BestAvailableEncryption(pw.encode()) if pw else serialization.NoEncryption()
            data = pkcs12.serialize_key_and_certificates(name.encode(), serialization.load_pem_private_key(key_pem, None),
                                                         x509.load_pem_x509_certificate(crt), [ca_cert], enc)
            fn, mime = f"{name}.pfx", "application/x-pkcs12"
    return Response(data, mimetype=mime, headers={"Content-Disposition": f'attachment; filename="{fn}"'})


# ---------------------------------------------------------------------------
# Resource graphs: samples every 15 s in the background
# ---------------------------------------------------------------------------
METRICS_PATH = DATA_DIR / "metrics.json"
RAW_KEEP = 6 * 3600 // 15        # 6 hours of 15 s samples
AVG_KEEP = 30 * 24 * 12          # 30 days of 5 minute averages
FIELDS = ("cpu", "mem", "swap", "load", "rx", "tx", "rd", "wr", "temp", "disk")
_m = {"raw": [], "avg": [], "prev": None, "loaded": False, "saved": 0}
_m_lock = threading.Lock()


def _read(path: str) -> str:
    try:
        return Path(path).read_text()
    except OSError:
        return ""


def _counters() -> dict:
    cpu = [int(x) for x in _read("/proc/stat").splitlines()[0].split()[1:]] if _read("/proc/stat") else [0] * 8
    rx = tx = 0
    for line in _read("/proc/net/dev").splitlines()[2:]:
        name, _, rest = line.partition(":")
        name = name.strip()
        if name == "lo" or name.startswith(("veth", "docker", "br-", "virbr")):
            continue
        v = rest.split()
        if len(v) >= 9:
            rx += int(v[0])
            tx += int(v[8])
    rd = wr = 0
    for line in _read("/proc/diskstats").splitlines():
        v = line.split()
        if len(v) >= 10 and re.fullmatch(r"(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+|hd[a-z]+)", v[2]):
            rd += int(v[5]) * 512
            wr += int(v[9]) * 512
    return {"t": time.time(), "cpu": cpu, "rx": rx, "tx": tx, "rd": rd, "wr": wr}


def _temperature() -> float | None:
    best = None
    for p in list(Path("/sys/class/hwmon").glob("hwmon*/temp*_input")) + list(Path("/sys/class/thermal").glob("thermal_zone*/temp")):
        try:
            v = int(p.read_text().strip()) / 1000
        except (OSError, ValueError):
            continue
        if 0 < v < 130:
            best = max(best or 0, v)
    return round(best, 1) if best is not None else None


def sample() -> dict | None:
    now = _counters()
    prev, _m["prev"] = _m["prev"], now
    if not prev:
        return None
    dt = max(0.5, now["t"] - prev["t"])
    d = [a - b for a, b in zip(now["cpu"], prev["cpu"])]
    total = sum(d) or 1
    idle = d[3] + (d[4] if len(d) > 4 else 0)
    mem = {}
    for line in _read("/proc/meminfo").splitlines():
        k, _, v = line.partition(":")
        mem[k] = int(v.split()[0]) * 1024 if v.split() else 0
    mt, ma = mem.get("MemTotal", 1) or 1, mem.get("MemAvailable", 0)
    st, sf = mem.get("SwapTotal", 0), mem.get("SwapFree", 0)
    try:
        fs = os.statvfs("/")
        disk = round((1 - fs.f_bavail / fs.f_blocks) * 100, 1) if fs.f_blocks else None
    except OSError:
        disk = None
    rate = lambda k: max(0, round((now[k] - prev[k]) / dt))  # noqa: E731
    return {"t": int(now["t"]), "cpu": round((1 - idle / total) * 100, 1), "mem": round((1 - ma / mt) * 100, 1),
            "swap": round((st - sf) / st * 100, 1) if st else 0, "load": float((_read("/proc/loadavg").split() or [0])[0]),
            "rx": rate("rx"), "tx": rate("tx"), "rd": rate("rd"), "wr": rate("wr"), "temp": _temperature(), "disk": disk,
            "mem_total": mt, "cores": os.cpu_count() or 1}


def _load_metrics() -> None:
    if not _m["loaded"]:
        d = load_json(METRICS_PATH, {"raw": [], "avg": []})
        _m["raw"], _m["avg"], _m["loaded"] = d.get("raw", [])[-RAW_KEEP:], d.get("avg", [])[-AVG_KEEP:], True


def _average(rows: list[dict]) -> dict:
    out = {"t": rows[-1]["t"]}
    for k in FIELDS:
        vals = [r[k] for r in rows if r.get(k) is not None]
        out[k] = round(sum(vals) / len(vals), 2) if vals else None
    return out


@background.every(15, "metrics")
def metrics_tick() -> None:
    try:
        c = cfg()
    except Exception:  # noqa: BLE001
        return
    if not (c["enabled"] and c.get("metrics", True)):
        _m["prev"] = None
        return
    s = sample()
    if not s:
        return
    with _m_lock:
        _load_metrics()
        _m["raw"].append({k: s[k] for k in ("t", *FIELDS)})
        del _m["raw"][:-RAW_KEEP]
        _m["info"] = {"mem_total": s["mem_total"], "cores": s["cores"]}
        last_avg = _m["avg"][-1]["t"] if _m["avg"] else 0
        if s["t"] - last_avg >= 300:
            rows = [r for r in _m["raw"] if r["t"] > s["t"] - 300]
            _m["avg"].append(_average(rows))
            del _m["avg"][:-AVG_KEEP]
        if time.time() - _m["saved"] > 300:
            _m["saved"] = time.time()
            save_json(METRICS_PATH, {"raw": _m["raw"], "avg": _m["avg"]})


@bp.get("/api/x/resource-graphs/data")
@api
def metrics_data():
    rng = {"1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400}.get(request.args.get("range", "1h"), 3600)
    with _m_lock:
        _load_metrics()
        since = time.time() - rng
        rows = _m["raw"] if rng <= 6 * 3600 else _m["avg"]
        rows = [r for r in rows if r["t"] >= since]
        if rng > 86400 and len(rows) > 700:  # thin out for the browser
            step = len(rows) // 600 + 1
            rows = [_average(rows[i:i + step]) for i in range(0, len(rows), step)]
        info = dict(_m.get("info") or {"mem_total": 0, "cores": os.cpu_count() or 1})
    return jsonify(rows=rows, info=info, interval=15 if rng <= 6 * 3600 else 300, now=int(time.time()))


# ---------------------------------------------------------------------------
# Login log (sshd, sudo) and Fail2ban
# ---------------------------------------------------------------------------
SYSLOG_TS = re.compile(r"^(\w{3})\s+(\d{1,2}) (\d\d:\d\d:\d\d) (\S+) ([\w./-]+)(?:\[\d+\])?: (.*)$")
ISO_TS = re.compile(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(?:([+-]\d\d:?\d\d)|Z)? (\S+) ([\w./-]+)(?:\[\d+\])?: (.*)$")
MONTHS = {m: i for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), 1)}
PATTERNS = [
    ("fail", re.compile(r"Failed (?:password|publickey|keyboard-interactive/pam) for (?:invalid user )?(\S*) from (\S+)")),
    ("invalid", re.compile(r"Invalid user (\S*) from (\S+)")),
    ("ok", re.compile(r"Accepted (\S+) for (\S+) from (\S+)")),
    ("preauth", re.compile(r"(?:Connection closed|Disconnected) by (?:invalid |authenticating )?user (\S+) (\S+) port \d+ \[preauth\]")),
    ("sudo", re.compile(r"^\s*(\S+) : (?:.*?; )?TTY=\S+ ; PWD=(\S+) ; USER=(\S+) ; COMMAND=(.*)$")),
    ("sudo_fail", re.compile(r"^\s*(\S+) : (\d+) incorrect password attempts")),
]


def _auth_files() -> list[Path]:
    out = []
    for base in cfg()["log_paths"]:
        b = Path(base)
        for name in ("auth.log", "auth.log.1", "secure", "secure.1", "auth.log.2.gz"):
            p = b / name
            if p.is_file():
                out.append(p)
    return out


def _lines(p: Path, limit: int = 30_000_000) -> list[str]:
    try:
        if p.suffix == ".gz":
            with gzip.open(p, "rt", errors="replace") as f:
                return f.read(limit).splitlines()
        with open(p, "rb") as f:
            size = p.stat().st_size
            if size > limit:
                f.seek(size - limit)
            return f.read().decode("utf-8", "replace").splitlines()
    except PermissionError:
        raise ToolError(f"No permission to read {p}.")
    except OSError:
        return []


def parse_auth(lines: list[str], year: int | None = None) -> list[dict]:
    year = year or datetime.now().year
    now = datetime.now()
    out = []
    for line in lines:
        m = ISO_TS.match(line)
        if m:
            try:
                ts = datetime.fromisoformat(m.group(1))
            except ValueError:
                continue
            prog, msg = m.group(4), m.group(5)
        else:
            m = SYSLOG_TS.match(line)
            if not m or m.group(1) not in MONTHS:
                continue
            ts = datetime.strptime(f"{year}-{MONTHS[m.group(1)]:02d}-{int(m.group(2)):02d} {m.group(3)}", "%Y-%m-%d %H:%M:%S")
            if ts > now + timedelta(days=2):  # last year's lines at the start of January
                ts = ts.replace(year=year - 1)
            prog, msg = m.group(5), m.group(6)
        prog = prog.rsplit("/", 1)[-1]
        for kind, rx in PATTERNS:
            if kind.startswith("sudo") != (prog == "sudo"):
                continue
            mm = rx.search(msg)
            if not mm:
                continue
            g = mm.groups()
            ev = {"t": int(ts.timestamp()), "kind": kind}
            if kind in ("fail", "invalid"):
                ev.update(user=g[0], ip=g[1])
            elif kind == "ok":
                ev.update(method=g[0], user=g[1], ip=g[2])
            elif kind == "preauth":
                ev.update(user=g[0], ip=g[1])
            elif kind == "sudo":
                ev.update(user=g[0], pwd=g[1], as_user=g[2], cmd=g[3][:300])
            else:
                ev.update(user=g[0], count=int(g[1]))
            out.append(ev)
            break
    return out


def _fail2ban() -> dict:
    if not shutil.which("fail2ban-client"):
        return {"installed": False, "jails": []}
    r = _run(["fail2ban-client", "status"], 15)
    if r.returncode != 0:
        return {"installed": True, "error": (r.stderr or r.stdout).strip()[:300], "jails": []}
    m = re.search(r"Jail list:\s*(.*)", r.stdout)
    jails = []
    for name in [j.strip() for j in (m.group(1) if m else "").split(",") if j.strip()]:
        s = _run(["fail2ban-client", "status", name], 15).stdout
        num = lambda label: int((re.search(label + r":\s*(\d+)", s) or [0, 0])[1])  # noqa: E731
        banned = (re.search(r"Banned IP list:\s*(.*)", s) or [0, ""])[1].split()
        jails.append({"name": name, "failed_now": num("Currently failed"), "failed_total": num("Total failed"),
                      "banned_now": num("Currently banned"), "banned_total": num("Total banned"), "banned": banned})
    return {"installed": True, "jails": jails}


def summarize_auth(events: list[dict], days: int) -> dict:
    since = time.time() - days * 86400
    ev = [e for e in events if e["t"] >= since]
    bad = [e for e in ev if e["kind"] in ("fail", "invalid", "preauth")]
    ips: dict[str, dict] = defaultdict(lambda: {"fails": 0, "ok": 0, "users": Counter(), "last": 0})
    for e in ev:
        if "ip" not in e:
            continue
        x = ips[e["ip"]]
        x["last"] = max(x["last"], e["t"])
        if e["kind"] == "ok":
            x["ok"] += 1
        elif e["kind"] in ("fail", "invalid"):
            x["fails"] += 1
            x["users"][e.get("user", "")] += 1

    def private(ip: str) -> bool:
        try:
            return ipaddress.ip_address(ip).is_private
        except ValueError:
            return False
    top_ips = sorted(({"ip": ip, "fails": v["fails"], "ok": v["ok"], "last": v["last"], "local": private(ip),
                       "users": [u for u, _ in v["users"].most_common(5)]} for ip, v in ips.items()), key=lambda x: (-x["fails"], -x["ok"]))
    bucket = 3600 if days <= 2 else 86400
    hist: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for e in ev:
        if e["kind"] in ("fail", "invalid"):
            hist[e["t"] // bucket * bucket][0] += 1
        elif e["kind"] == "ok":
            hist[e["t"] // bucket * bucket][1] += 1
    return {"counts": {"fail": sum(1 for e in ev if e["kind"] in ("fail", "invalid")), "ok": sum(1 for e in ev if e["kind"] == "ok"),
                       "sudo": sum(1 for e in ev if e["kind"] == "sudo"), "sudo_fail": sum(1 for e in ev if e["kind"] == "sudo_fail"),
                       "ips": sum(1 for v in top_ips if v["fails"])},
            "ips": top_ips[:200], "users": Counter(e.get("user", "") for e in bad if e["kind"] != "preauth").most_common(30),
            "logins": [e for e in reversed(ev) if e["kind"] == "ok"][:200],
            "sudo": [e for e in reversed(ev) if e["kind"] in ("sudo", "sudo_fail")][:200],
            "timeline": sorted([k, v[0], v[1]] for k, v in hist.items()), "bucket": bucket}


@bp.get("/api/x/auth-log/")
@api
def auth_log():
    days = max(1, min(int(request.args.get("days", 7) or 7), 90))
    files = _auth_files()
    events: list[dict] = []
    source = ""
    if files:
        for p in reversed(files):
            events += parse_auth(_lines(p))
        source = ", ".join(str(p) for p in files)
    elif shutil.which("journalctl"):
        r = _run(["journalctl", "-q", "--no-pager", "-o", "short-iso", "--since", f"-{days}d", "_COMM=sshd", "+", "_COMM=sudo"], 40)
        events = parse_auth(r.stdout.splitlines())
        source = "journalctl"
    else:
        raise ToolError("No login log found. Add the folder of auth.log to log_paths in settings.yaml.")
    out = summarize_auth(sorted(events, key=lambda e: e["t"]), days)
    out.update(source=source, fail2ban=_fail2ban(), can_control=cfg()["fail2ban_control"] and cfg()["allow_changes"])
    return jsonify(out)


@bp.post("/api/x/auth-log/fail2ban")
@api
def auth_ban():
    need_changes()
    if not cfg()["fail2ban_control"]:
        raise ToolError("Banning and unbanning is switched off in settings.yaml (host_tools.fail2ban_control).")
    jail, ip, action = request.form.get("jail", ""), request.form.get("ip", ""), request.form.get("action", "unban")
    try:
        ipaddress.ip_address(ip)
    except ValueError:
        raise ToolError("Not a valid IP address.")
    if not re.fullmatch(r"[\w.-]{1,60}", jail) or action not in ("ban", "unban"):
        raise ToolError("Unknown entry.")
    r = _run(["fail2ban-client", "set", jail, f"{action}ip", ip], 20)
    if r.returncode != 0:
        raise ToolError(f"fail2ban-client: {(r.stderr or r.stdout).strip()[:300]}")
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# ZFS, mdadm RAID and Btrfs
# ---------------------------------------------------------------------------
def parse_zpool_status(text: str) -> list[dict]:
    pools, cur, in_cfg, last = [], None, False, ""
    for line in text.splitlines():
        m = re.match(r"\s*pool:\s*(\S+)", line)
        if m:
            cur = {"name": m.group(1), "state": "", "scan": "", "errors": "", "status": "", "action": "", "devices": []}
            pools.append(cur)
            in_cfg = False
            continue
        if cur is None:
            continue
        m = re.match(r"\s*(state|scan|errors|status|action):\s*(.*)", line)
        if m:
            cur[m.group(1)] = m.group(2).strip()
            in_cfg = False
            last = m.group(1)
            continue
        if re.match(r"\s*config:", line):
            in_cfg = True
            continue
        if in_cfg:
            m = re.match(r"^(\t| +)(\s*)(\S+)\s+(\S+)(?:\s+(\S+)\s+(\S+)\s+(\S+))?(.*)$", line)
            if m and m.group(3) not in ("NAME",):
                cur["devices"].append({"depth": len(m.group(2).expandtabs(2)) // 2, "name": m.group(3), "state": m.group(4),
                                       "read": m.group(5) or "", "write": m.group(6) or "", "cksum": m.group(7) or "", "note": m.group(8).strip()})
        elif line.startswith("\t") or line.startswith("        "):
            if cur and last in ("scan", "status", "action"):  # continued lines
                cur[last] += " " + line.strip()
    return pools


def parse_mdstat(text: str) -> list[dict]:
    arrays, cur = [], None
    for line in text.splitlines():
        m = re.match(r"^(md\S+)\s*:\s*(\w+)\s+(?:\((\S+)\)\s+)?(raid\d+|linear|multipath)?\s*(.*)$", line)
        if m:
            disks = re.findall(r"(\w+)\[\d+\](\([FSW]\))?", m.group(5))
            cur = {"name": m.group(1), "active": m.group(2) == "active", "readonly": m.group(3) or "", "level": m.group(4) or "",
                   "disks": [{"name": d, "failed": f == "(F)", "spare": f == "(S)"} for d, f in disks], "state": "", "progress": ""}
            arrays.append(cur)
            continue
        if cur is None:
            continue
        m = re.search(r"\[(\d+)/(\d+)\]\s*\[([U_]+)\]", line)
        if m:
            cur.update(expected=int(m.group(1)), working=int(m.group(2)), state=m.group(3))
            cur["size_blocks"] = int((re.search(r"(\d+) blocks", line) or [0, 0])[1])
        m = re.search(r"(resync|recovery|reshape|check)\s*=\s*([\d.]+)%.*?finish=([\d.]+min)?", line)
        if m:
            cur["progress"] = f"{m.group(1)} {m.group(2)} %" + (f", {m.group(3)}" if m.group(3) else "")
    for a in arrays:
        a["degraded"] = "_" in a.get("state", "") or any(d["failed"] for d in a["disks"])
    return arrays


def storage_status() -> dict:
    out: dict = {"zfs": None, "md": None, "btrfs": []}
    if shutil.which("zpool"):
        r = _run(["zpool", "list", "-H", "-p", "-o", "name,size,alloc,free,frag,cap,dedup,health"], 20)
        pools = []
        for line in r.stdout.splitlines():
            v = line.split("\t")
            if len(v) >= 8:
                pools.append({"name": v[0], "size": int(v[1] or 0), "alloc": int(v[2] or 0), "free": int(v[3] or 0),
                              "frag": v[4], "cap": v[5], "dedup": v[6], "health": v[7]})
        status = {p["name"]: p for p in parse_zpool_status(_run(["zpool", "status", "-P"], 20).stdout)}
        for p in pools:
            p.update({k: v for k, v in status.get(p["name"], {}).items() if k != "name"})
        ds = _run(["zfs", "list", "-H", "-p", "-o", "name,used,avail,refer,mountpoint,compressratio"], 20).stdout if shutil.which("zfs") else ""
        snaps = Counter(n.split("@")[0] for n in _run(["zfs", "list", "-H", "-t", "snapshot", "-o", "name"], 30).stdout.split()) if ds else Counter()
        datasets = []
        for line in ds.splitlines():
            v = line.split("\t")
            if len(v) >= 6:
                datasets.append({"name": v[0], "used": int(v[1] or 0), "avail": int(v[2] or 0), "refer": int(v[3] or 0), "mount": v[4],
                                 "ratio": v[5], "snapshots": snaps.get(v[0], 0)})
        out["zfs"] = {"pools": pools, "datasets": datasets, "error": r.stderr.strip()[:300] if r.returncode else ""}
    md = _read("/proc/mdstat")
    if md and "md" in md:
        out["md"] = parse_mdstat(md)
    seen = set()
    for line in _read("/proc/mounts").splitlines():
        v = line.split()
        if len(v) > 2 and v[2] == "btrfs" and v[0] not in seen and shutil.which("btrfs"):
            seen.add(v[0])
            r = _run(["btrfs", "device", "stats", v[1]], 20)
            errs = {}
            for s in r.stdout.splitlines():
                m = re.match(r"\[(\S+)\]\.(\w+)\s+(\d+)", s)
                if m and int(m.group(3)):
                    errs[f"{m.group(1)} {m.group(2)}"] = int(m.group(3))
            st = os.statvfs(v[1])
            out["btrfs"].append({"device": v[0], "mount": v[1], "errors": errs, "size": st.f_blocks * st.f_frsize,
                                 "free": st.f_bavail * st.f_frsize, "error": r.stderr.strip()[:200] if r.returncode else ""})
    return out


@bp.get("/api/x/storage-status/")
@api
def storage_api():
    s = storage_status()
    if s["zfs"] is None and s["md"] is None and not s["btrfs"]:
        s["note"] = "No ZFS pools, mdadm RAID arrays or Btrfs file systems found on this server."
    s["can_change"] = cfg()["allow_changes"]
    return jsonify(s)


@bp.post("/api/x/storage-status/scrub")
@api
def storage_scrub():
    need_changes()
    pool = request.form.get("pool", "")
    if not re.fullmatch(r"[\w.:-]{1,100}", pool):
        raise ToolError("Unknown entry.")
    r = _run(["zpool", "scrub", pool], 30)
    if r.returncode != 0:
        raise ToolError(f"zpool: {(r.stderr or r.stdout).strip()[:300]}")
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
for slug, name, group, icon, desc, long in [
    ("cert-manager", "Certificate Manager (local CA)", "Security", "key", "Create your own CA and sign HTTPS certificates for your LAN",
     "One root certificate for all your devices, then certificates for NAS, router or Home Assistant with names and IP addresses. "
     "Download as CRT, key, full chain or PFX, sign CSRs, and see when they expire."),
    ("resource-graphs", "Resource Graphs", "Monitor", "chart", "CPU, memory, network, disk and temperature over time",
     "Measures the server every 15 seconds in the background and keeps 30 days. Live view, zoom from 1 hour to 30 days, no Prometheus needed."),
    ("auth-log", "Login & Fail2ban Log", "Security", "shield", "See SSH logins, failed attempts, sudo use and Fail2ban bans",
     "Reads auth.log (or the journal): who logged in from where, which addresses try passwords, the user names they guess, "
     "sudo commands and the Fail2ban jails with ban and unban."),
    ("storage-status", "ZFS & RAID Status", "Monitor", "layers", "Health of ZFS pools, mdadm RAID arrays and Btrfs",
     "Pool state, capacity, fragmentation, scrub results, read/write/checksum errors per disk, datasets with snapshots, "
     "degraded RAID arrays and rebuild progress."),
]:
    register(Tool(slug, name, "server", desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long))
