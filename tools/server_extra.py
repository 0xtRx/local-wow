"""More server tools (batch 5): disk health (S.M.A.R.T.), systemd services, open ports,
backup status and a Home Assistant board.

Like the other server tools they are off until ``host_tools.enabled`` is set in settings.yaml,
each has its own switch, and with the login on only admins may use them (app.py checks that).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

from flask import Blueprint, jsonify, request

from .host_tools import HOST_TOOLS, _backups, cfg, need_changes, next_run, safe_path
from .registry import Tool, ToolError, register
from . import webutil
from .i18n import translate
from .webutil import DATA_DIR, api, human_size, load_json, save_json

bp = Blueprint("server_extra", __name__)

HOST_TOOLS.update({"disk-health": "smart", "systemd-services": "systemd", "open-ports": "ports",
                   "backup-status": "backups", "home-assistant": "home_assistant"})


def _run(cmd: list[str], timeout: int = 20) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError:
        raise ToolError(f"{cmd[0]} is not installed on the server.")
    except subprocess.TimeoutExpired:
        raise ToolError(f"{cmd[0]} did not answer in time.")


# ---------------------------------------------------------------------------
# Disk health (smartctl -j)
# ---------------------------------------------------------------------------
ATA_KEYS = {5: "reallocated", 187: "uncorrectable_reported", 188: "command_timeout", 197: "pending", 198: "offline_uncorrectable",
            199: "crc_errors", 177: "wear_leveling", 231: "life_left", 233: "media_wearout", 241: "lbas_written"}


def smart_device(dev: str, dtype: str = "") -> dict:
    cmd = ["smartctl", "-a", "-j", dev] + (["-d", dtype] if dtype else [])
    r = _run(cmd, 40)
    try:
        j = json.loads(r.stdout or "{}")
    except ValueError:
        j = {}
    msgs = [m.get("string", "") for m in j.get("smartctl", {}).get("messages", [])]
    if not j.get("device") and not j.get("model_name"):
        raise ToolError("; ".join(msgs) or r.stderr.strip() or "smartctl could not read this drive.")
    out = {"device": dev, "type": dtype or j.get("device", {}).get("type", ""), "model": j.get("model_name") or j.get("model_family") or "",
           "serial": j.get("serial_number", ""), "firmware": j.get("firmware_version", ""),
           "capacity": (j.get("user_capacity") or {}).get("bytes") or j.get("nvme_total_capacity") or 0,
           "rotation": j.get("rotation_rate"), "passed": (j.get("smart_status") or {}).get("passed"),
           "temperature": (j.get("temperature") or {}).get("current"), "hours": (j.get("power_on_time") or {}).get("hours"),
           "cycles": j.get("power_cycle_count"), "messages": msgs, "attributes": [], "warnings": []}
    out["kind"] = "NVMe" if "nvme" in (out["type"] or dev) else "HDD" if isinstance(out["rotation"], int) and out["rotation"] > 0 else "SSD"
    for a in (j.get("ata_smart_attributes") or {}).get("table", []):
        raw = (a.get("raw") or {}).get("value", 0)
        out["attributes"].append({"id": a.get("id"), "name": a.get("name"), "value": a.get("value"), "worst": a.get("worst"),
                                  "thresh": a.get("thresh"), "raw": (a.get("raw") or {}).get("string", str(raw)),
                                  "failing": bool(a.get("when_failed"))})
        key = ATA_KEYS.get(a.get("id"))
        if key:
            out[key] = raw if key not in ("wear_leveling", "life_left", "media_wearout") else a.get("value")
    nv = j.get("nvme_smart_health_information_log")
    if nv:
        out["used_percent"] = nv.get("percentage_used")
        out["spare"] = nv.get("available_spare")
        out["media_errors"] = nv.get("media_errors")
        out["unsafe_shutdowns"] = nv.get("unsafe_shutdowns")
        out["written"] = (nv.get("data_units_written") or 0) * 512_000
        for k, v in nv.items():
            if isinstance(v, (int, float)):
                out["attributes"].append({"id": "", "name": k.replace("_", " "), "value": v, "raw": str(v)})
    elif out.get("lbas_written"):
        out["written"] = out["lbas_written"] * (j.get("logical_block_size") or 512)
    if out.get("life_left") is None:
        for k in ("wear_leveling", "media_wearout"):
            if out.get(k) is not None and out["kind"] != "HDD":
                out["life_left"] = out[k]
                break
    if out.get("used_percent") is not None:
        out["life_left"] = max(0, 100 - out["used_percent"])
    tests = ((j.get("ata_smart_self_test_log") or {}).get("standard") or {}).get("table") or \
        ((j.get("nvme_self_test_log") or {}).get("table")) or []
    out["self_tests"] = [{"type": (t.get("type") or t.get("self_test_code") or {}).get("string", ""),
                          "status": (t.get("status") or t.get("self_test_result") or {}).get("string", ""),
                          "hours": t.get("lifetime_hours") or t.get("power_on_hours")} for t in tests[:5]]
    # what a person should know
    w = out["warnings"]
    if out["passed"] is False:
        w.append("The drive reports that it is failing. Back up now and replace it.")
    for key, text in (("reallocated", "{n} reallocated sectors"), ("pending", "{n} sectors waiting to be reallocated"),
                      ("offline_uncorrectable", "{n} sectors that can't be read"), ("media_errors", "{n} media errors")):
        if (out.get(key) or 0) > 0:
            w.append(text.replace("{n}", str(out[key])))
    if (out.get("crc_errors") or 0) > 0:
        w.append(f"{out['crc_errors']} cable errors (CRC). Check the SATA cable.")
    if out.get("life_left") is not None and out["life_left"] <= 10:
        w.append(f"Only {out['life_left']} % of the rated life is left.")
    if out["temperature"] and out["temperature"] >= (70 if out["kind"] == "NVMe" else 55):
        w.append(f"Running hot: {out['temperature']} °C.")
    out["warnings"] = [translate(x, webutil.get_lang()) for x in w]
    out["status"] = "bad" if out["passed"] is False or any(a["failing"] for a in out["attributes"]) else "warn" if w else "ok"
    return out


@bp.get("/api/x/disk-health/")
@api
def smart_list():
    if not shutil.which("smartctl"):
        raise ToolError("smartctl is not installed on the server (apt install smartmontools).")
    r = _run(["smartctl", "--scan-open", "-j"], 30)
    try:
        devs = json.loads(r.stdout or "{}").get("devices", [])
    except ValueError:
        devs = []
    drives = []
    for d in devs[:40]:
        try:
            drives.append(smart_device(d["name"], d.get("type", "")))
        except ToolError as exc:
            drives.append({"device": d["name"], "error": str(exc), "status": "unknown"})
    try:  # keep a history for the graphs (at most one sample per hour)
        from .ops_tools import record_smart  # noqa: PLC0415
        record_smart(drives)
    except Exception:  # noqa: BLE001
        pass
    note = ""
    if not devs:
        note = "No drives found. smartctl needs root rights; in Docker the container also needs privileged: true."
    elif all(d.get("error") for d in drives):
        note = "smartctl could not read the drives. It needs root rights (run LocalWOW as root or allow smartctl via sudo)."
    return jsonify(drives=drives, note=note)


@bp.post("/api/x/disk-health/test")
@api
def smart_test():
    need_changes()
    dev = request.form.get("device", "")
    if not re.fullmatch(r"/dev/[\w/-]+", dev):
        raise ToolError("Unknown drive.")
    kind = "long" if request.form.get("kind") == "long" else "short"
    r = _run(["smartctl", "-t", kind, dev], 30)
    if r.returncode & 0b11:
        raise ToolError((r.stdout + r.stderr).strip()[-300:] or "The self-test could not be started.")
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# systemd services
# ---------------------------------------------------------------------------
UNIT_RX = re.compile(r"^[\w@.\\:-]+\.service$")


def _systemctl(*args: str, timeout: int = 20) -> str:
    if not shutil.which("systemctl"):
        raise ToolError("systemctl is not available. systemd services can't be seen from inside Docker.")
    r = _run(["systemctl", "--no-pager", *args], timeout)
    text = (r.stderr or "").strip()
    if r.returncode and ("not been booted with systemd" in text or "Failed to connect to bus" in text):
        raise ToolError("systemd is not running here. In Docker, systemd services of the host can't be seen; run LocalWOW directly on the server for this tool.")
    return r.stdout


@bp.get("/api/x/systemd-services/list")
@api
def sd_list():
    units = {}
    out = _systemctl("list-units", "--type=service", "--all", "--plain", "--no-legend")
    for line in out.splitlines():
        parts = line.split(None, 4)
        if len(parts) >= 4 and parts[0].endswith(".service"):
            units[parts[0]] = {"unit": parts[0], "load": parts[1], "active": parts[2], "sub": parts[3],
                               "description": parts[4] if len(parts) > 4 else "", "enabled": ""}
    files = _systemctl("list-unit-files", "--type=service", "--plain", "--no-legend")
    for line in files.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith(".service"):
            u = units.setdefault(parts[0], {"unit": parts[0], "load": "", "active": "inactive", "sub": "dead", "description": "", "enabled": ""})
            u["enabled"] = parts[1]
    lst = sorted(units.values(), key=lambda u: (u["active"] != "failed", u["active"] != "active", u["unit"]))
    return jsonify(units=lst, can_control=cfg()["systemd_control"] and cfg()["allow_changes"])


@bp.get("/api/x/systemd-services/status")
@api
def sd_status():
    unit = request.args.get("unit", "")
    if not UNIT_RX.match(unit):
        raise ToolError("Invalid unit name.")
    props = "Id,Description,LoadState,ActiveState,SubState,UnitFileState,MainPID,MemoryCurrent,CPUUsageNSec,TasksCurrent," \
            "ActiveEnterTimestamp,InactiveEnterTimestamp,NRestarts,FragmentPath,ExecStart,User,Restart,Result"
    info = {}
    for line in _systemctl("show", unit, f"--property={props}").splitlines():
        k, _, v = line.partition("=")
        info[k] = v
    for k in ("MemoryCurrent", "CPUUsageNSec", "TasksCurrent", "MainPID", "NRestarts"):
        if not info.get(k, "").isdigit():
            info[k] = None
        else:
            info[k] = int(info[k])
    m = re.search(r"path=([^ ;]+).*?argv\[\]=([^;]*)", info.get("ExecStart", ""))
    info["ExecStart"] = m.group(2).strip() if m else info.get("ExecStart", "")[:300]
    log = ""
    if shutil.which("journalctl"):
        r = _run(["journalctl", "--no-pager", "-o", "short-iso", "-n", "150", "-u", unit], 20)
        log = r.stdout or r.stderr
    return jsonify(info=info, log=log[-60000:])


@bp.post("/api/x/systemd-services/action")
@api
def sd_action():
    need_changes()
    if not cfg()["systemd_control"]:
        raise ToolError("Starting and stopping services is switched off in settings.yaml (host_tools.systemd_control).")
    unit, action = request.form.get("unit", ""), request.form.get("action", "")
    if not UNIT_RX.match(unit) or action not in ("start", "stop", "restart", "enable", "disable"):
        raise ToolError("Unknown action.")
    r = _run(["systemctl", action, unit], 60)
    if r.returncode:
        raise ToolError((r.stderr or r.stdout).strip()[-400:] or f"systemctl {action} failed.")
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Open ports
# ---------------------------------------------------------------------------
WELL_KNOWN = {22: "SSH", 53: "DNS", 80: "HTTP", 443: "HTTPS", 445: "SMB", 139: "NetBIOS", 111: "rpcbind", 2049: "NFS", 3306: "MySQL",
              5432: "PostgreSQL", 6379: "Redis", 27017: "MongoDB", 8080: "HTTP (alt)", 8443: "HTTPS (alt)", 9000: "Portainer / MinIO",
              9090: "Prometheus / Cockpit", 3000: "Grafana / dev server", 8123: "Home Assistant", 32400: "Plex", 8096: "Jellyfin",
              1883: "MQTT", 51820: "WireGuard", 25: "SMTP", 587: "SMTP (submission)", 993: "IMAPS", 631: "CUPS (printing)",
              5353: "mDNS", 5000: "LocalWOW / dev server", 3389: "Remote Desktop", 5900: "VNC", 19999: "Netdata", 8000: "HTTP (alt)",
              67: "DHCP", 68: "DHCP client", 123: "NTP", 137: "NetBIOS", 138: "NetBIOS", 1900: "SSDP / UPnP", 2375: "Docker API (unencrypted!)",
              2376: "Docker API (TLS)", 6443: "Kubernetes API", 10050: "Zabbix agent", 161: "SNMP", 21: "FTP", 23: "Telnet (unencrypted!)"}
RISKY = {23, 2375, 21, 3306, 5432, 6379, 27017, 5900, 161}


def _service(port: int, proto: str) -> str:
    if port in WELL_KNOWN:
        return WELL_KNOWN[port]
    try:
        return socket.getservbyport(port, proto)
    except OSError:
        return ""


def _split_addr(a: str) -> tuple[str, int]:
    host, _, port = a.rpartition(":")
    host = host.strip("[]").split("%")[0]
    return host or "*", int(port) if port.isdigit() else 0


@bp.get("/api/x/open-ports/")
@api
def ports_list():
    rows = []
    if shutil.which("ss"):
        r = _run(["ss", "-tulpnH"], 15)
        for line in r.stdout.splitlines():
            p = line.split()
            if len(p) < 5:
                continue
            proto, state, local = p[0], p[1], p[4]
            host, port = _split_addr(local)
            procs = re.findall(r'\("([^"]+)",pid=(\d+)', line)
            rows.append({"proto": proto, "state": state, "address": host, "port": port,
                         "process": ", ".join(sorted({n for n, _ in procs})), "pid": procs[0][1] if procs else ""})
    else:
        for proto in ("tcp", "tcp6", "udp", "udp6"):
            try:
                lines = Path(f"/proc/net/{proto}").read_text().splitlines()[1:]
            except OSError:
                continue
            for line in lines:
                f = line.split()
                if proto.startswith("tcp") and f[3] != "0A":
                    continue
                hexip, hexport = f[1].split(":")
                ip = socket.inet_ntop(socket.AF_INET6 if proto.endswith("6") else socket.AF_INET,
                                      bytes.fromhex(hexip)[::-1] if len(hexip) == 8 else b"".join(bytes.fromhex(hexip[i:i + 8])[::-1] for i in range(0, 32, 8)))
                rows.append({"proto": proto[:3], "state": "LISTEN" if proto.startswith("tcp") else "UNCONN", "address": ip,
                             "port": int(hexport, 16), "process": "", "pid": ""})
    seen, out = set(), []
    for r in rows:
        if r["proto"] == "udp" and r["state"] not in ("UNCONN", "LISTEN"):
            continue
        key = (r["proto"], r["address"], r["port"])
        if key in seen:
            continue
        seen.add(key)
        local = r["address"].startswith("127.") or r["address"] in ("::1", "localhost")
        r["scope"] = "local" if local else "all" if r["address"] in ("*", "0.0.0.0", "::") else "address"
        r["service"] = _service(r["port"], r["proto"])
        r["risky"] = r["port"] in RISKY and not local
        out.append(r)
    out.sort(key=lambda r: (r["scope"] == "local", r["port"], r["proto"]))
    note = "" if any(r["process"] for r in out) or not out else \
        translate("Program names are hidden: LocalWOW needs root rights to see which program owns a port.", webutil.get_lang())
    if os.path.exists("/.dockerenv"):
        note = (note + " " if note else "") + translate("LocalWOW runs in Docker: without network_mode: host you only see the container's own ports.", webutil.get_lang())
    return jsonify(ports=out, note=note, host=socket.gethostname())


# ---------------------------------------------------------------------------
# Backup status
# ---------------------------------------------------------------------------
WATCH_PATH = DATA_DIR / "backup-watch.json"


def _newest(folder: Path) -> dict:
    newest, count, total = None, 0, 0
    for dirpath, dirnames, files in os.walk(folder):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for f in files:
            try:
                st = (Path(dirpath) / f).stat()
            except OSError:
                continue
            count += 1
            total += st.st_size
            if not newest or st.st_mtime > newest[1]:
                newest = (str(Path(dirpath, f).relative_to(folder)), st.st_mtime, st.st_size)
            if count > 200_000:
                break
    return {"count": count, "total": total, "newest": newest[0] if newest else "", "newest_time": int(newest[1]) if newest else None,
            "newest_size": newest[2] if newest else 0}


@bp.get("/api/x/backup-status/")
@api
def bstatus():
    now = time.time()
    items = []
    for j in _backups()["jobs"]:
        st = "ok" if j.get("last_ok") else "bad" if j.get("last_run") else "waiting"
        nxt = next_run(j, datetime.now()) if j.get("enabled", True) else None
        limit = {"hourly": 2 * 3600, "daily": 30 * 3600, "weekly": 8 * 86400, "monthly": 32 * 86400}.get(j.get("every", "daily"), 30 * 3600)
        if st == "ok" and now - j["last_run"] > limit:
            st = "old"
        dest = Path(j["dest"])
        files = sorted(dest.glob(f"*.{j.get('format', 'tar.gz')}")) if dest.is_dir() else []
        items.append({"kind": "localwow", "id": j["id"], "name": j.get("name"), "path": j["dest"], "status": st,
                      "last": j.get("last_run"), "next": int(nxt.timestamp()) if nxt else None, "copies": len(files),
                      "size": sum(f.stat().st_size for f in files), "detail": (j.get("last") or {}).get("error", ""),
                      "every": j.get("every")})
    for w in load_json(WATCH_PATH, {"watch": []})["watch"]:
        p = Path(w["path"])
        if not p.is_dir():
            items.append({"kind": "folder", "id": w["id"], "name": w["name"], "path": w["path"], "status": "bad", "detail": "missing",
                          "max_hours": w["max_hours"]})
            continue
        info = _newest(p)
        age = (now - info["newest_time"]) / 3600 if info["newest_time"] else None
        st = "bad" if age is None else "old" if age > w["max_hours"] else "ok"
        items.append({"kind": "folder", "id": w["id"], "name": w["name"], "path": w["path"], "status": st, "last": info["newest_time"],
                      "copies": info["count"], "size": info["total"], "newest": info["newest"], "max_hours": w["max_hours"]})
    disk = {}
    for it in items:
        try:
            du = shutil.disk_usage(it["path"] if Path(it["path"]).exists() else Path(it["path"]).parent)
            disk[it["path"]] = {"free": du.free, "total": du.total}
        except OSError:
            pass
    return jsonify(items=items, disk=disk)


@bp.post("/api/x/backup-status/watch")
@api
def bstatus_watch():
    data = load_json(WATCH_PATH, {"watch": []})
    if request.form.get("delete"):
        data["watch"] = [w for w in data["watch"] if w["id"] != request.form["delete"]]
    else:
        p = safe_path(request.form.get("path", ""))
        hours = max(1, min(int(request.form.get("max_hours", 26) or 26), 24 * 400))
        data["watch"].append({"id": uuid.uuid4().hex[:8], "name": request.form.get("name", "")[:60] or p.name, "path": str(p), "max_hours": hours})
    save_json(WATCH_PATH, data)
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Home Assistant
# ---------------------------------------------------------------------------
def _ha(path: str, data: dict | None = None):
    c = cfg()
    if not c["home_assistant_url"] or not c["home_assistant_token"]:
        raise ToolError("Set home_assistant_url and home_assistant_token in settings.yaml (host_tools).")
    req = urllib.request.Request(c["home_assistant_url"] + path, data=json.dumps(data).encode() if data is not None else None,
                                 headers={"Authorization": f"Bearer {c['home_assistant_token']}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise ToolError("Home Assistant refused the token (401). Create a new long-lived access token.")
        raise ToolError(f"Home Assistant answered with HTTP {exc.code}.")
    except (urllib.error.URLError, OSError) as exc:
        raise ToolError(f"Home Assistant is not reachable: {getattr(exc, 'reason', exc)}")


@bp.get("/api/x/home-assistant/states")
@api
def ha_states():
    states = _ha("/api/states")
    out = []
    for s in states:
        eid = s.get("entity_id", "")
        dom = eid.split(".")[0]
        if dom in ("zone", "persistent_notification", "update", "tts", "conversation", "event", "stt", "wake_word", "todo"):
            continue
        a = s.get("attributes") or {}
        out.append({"id": eid, "domain": dom, "name": a.get("friendly_name") or eid, "state": s.get("state"),
                    "unit": a.get("unit_of_measurement", ""), "device_class": a.get("device_class", ""), "icon": a.get("icon", ""),
                    "changed": s.get("last_changed", ""), "brightness": a.get("brightness"),
                    "attrs": {k: a[k] for k in ("current_temperature", "temperature", "hvac_action", "media_title", "battery_level") if k in a}})
    return jsonify(entities=out, can_control=cfg()["allow_changes"], url=cfg()["home_assistant_url"])


@bp.post("/api/x/home-assistant/toggle")
@api
def ha_toggle():
    need_changes()
    eid = request.form.get("entity", "")
    dom = eid.split(".")[0]
    if not re.fullmatch(r"[a-z_]+\.[\w]+", eid) or dom not in ("light", "switch", "fan", "input_boolean", "script", "scene", "automation", "cover", "button", "lock"):
        raise ToolError("This entity can't be switched.")
    service = {"script": "turn_on", "scene": "turn_on", "button": "press", "cover": "toggle", "lock": "unlock" if request.form.get("state") == "locked" else "lock"}.get(dom, "toggle")
    _ha(f"/api/services/{dom}/{service}", {"entity_id": eid})
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
for slug, name, group, icon, desc, long in [
    ("disk-health", "Disk Health (S.M.A.R.T.)", "Monitor", "shield", "See if your hard drives and SSDs are healthy",
     "Temperature, power-on hours, bad sectors, SSD wear and self-tests for every drive, with plain warnings. Needs smartctl."),
    ("systemd-services", "Systemd Service Viewer", "System", "server", "See which services run, failed or are enabled",
     "Status, memory, CPU time, restarts and the last log lines of every service. Optional start, stop and restart."),
    ("open-ports", "Open Ports Overview", "System", "lock", "See which programs listen on which ports",
     "TCP and UDP ports of the server with the program behind them, and whether they are open to the network or only local."),
    ("backup-status", "Backup Status Dashboard", "Backup", "chart", "See at a glance if your backups are up to date",
     "The LocalWOW backup jobs and any backup folders you add (e.g. from Borg, restic or a NAS), with the age of the newest file."),
    ("home-assistant", "Home Assistant Board", "Monitor", "bolt", "Your Home Assistant sensors and switches on one page",
     "Pin the entities you care about, switch lights and plugs, see temperatures and batteries. Uses a long-lived access token."),
]:
    register(Tool(slug, name, "server", desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
