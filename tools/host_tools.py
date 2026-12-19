"""Server tools that read or change the server itself.

Docker overview, disk usage with a folder treemap, log viewer, cron editor, network device
scan, batch renamer, duplicate finder and backup scheduler. All of them are off until
``host_tools.enabled`` is set in settings.yaml, and with the login on only admins may use
them (checked in app.py before any request reaches this file).
"""
from __future__ import annotations

import concurrent.futures as cf
import csv
import fnmatch
import gzip
import hashlib
import http.client
import ipaddress
import json
import os
import re
import shutil
import socket
import stat
import struct
import subprocess
import tarfile
import threading
import time
import uuid
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from flask import Blueprint, jsonify, request

from . import auth, background
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, cancel_job, err, human_size, job_json, load_json, save_json, start_job

bp = Blueprint("host_tools", __name__)

# tool slug -> settings key that switches it (None: only host_tools.enabled)
HOST_TOOLS = {"docker-manager": "docker", "disk-usage": "disks", "log-viewer": "logs", "cron-editor": "cron",
              "network-scan": "network_scan", "backup-scheduler": "backups", "batch-renamer": None, "duplicate-finder": None}


def cfg() -> dict:
    return auth.settings()["host_tools"]


def host_tool_off(slug: str) -> str:
    """Why a host tool can't be used right now ('' when it can)."""
    c = cfg()
    if not c["enabled"]:
        return "off"
    key = HOST_TOOLS.get(slug)
    if key and not c.get(key, True):
        return "tool"
    return ""


def need_changes() -> None:
    if not cfg()["allow_changes"]:
        raise ToolError("Changes are switched off in settings.yaml (host_tools.allow_changes).")


# ---------------------------------------------------------------------------
# Allowed folders
# ---------------------------------------------------------------------------
def roots() -> list[Path]:
    out = []
    for p in cfg()["folders"]:
        try:
            rp = Path(os.path.realpath(p))
        except OSError:
            continue
        if rp.is_dir():
            out.append(rp)
    return out


def safe_path(raw: str, must_exist: bool = True, roots_: list[Path] | None = None) -> Path:
    """Resolve a path and make sure it lies inside one of the allowed folders."""
    if not raw:
        raise ToolError("Please choose a folder.")
    rs = roots_ if roots_ is not None else roots()
    if not rs:
        raise ToolError("No folders are set up. Add them under host_tools.folders in settings.yaml.")
    p = Path(os.path.realpath(raw))
    if not any(p == r or r in p.parents for r in rs):
        raise ToolError("This folder is not in the list of allowed folders (host_tools.folders).")
    if must_exist and not p.exists():
        raise ToolError("This folder does not exist.")
    return p


@bp.get("/api/x/folders")
def folders_api():
    """The allowed folders, shared by all folder tools (gated like any other host tool)."""
    return jsonify(folders=[str(r) for r in roots()], configured=cfg()["folders"], allow_changes=cfg()["allow_changes"])


@bp.get("/api/x/folders/list")
@api
def folders_list():
    p = safe_path(request.args.get("path", ""))
    if not p.is_dir():
        raise ToolError("This folder does not exist.")
    dirs = []
    try:
        for e in sorted(os.scandir(p), key=lambda e: e.name.lower()):
            if e.is_dir(follow_symlinks=False) and not e.name.startswith(".localwow-"):
                dirs.append(e.name)
    except PermissionError:
        raise ToolError("No permission to read this folder.")
    root = next(r for r in roots() if p == r or r in p.parents)
    return jsonify(path=str(p), parent=str(p.parent) if p != root else None, dirs=dirs[:2000])


# ---------------------------------------------------------------------------
# Docker (talks to the Docker Engine API over the unix socket, no extra package)
# ---------------------------------------------------------------------------
DOCKER_SOCK = os.environ.get("DOCKER_HOST", "unix:///var/run/docker.sock").removeprefix("unix://")


class _UnixConn(http.client.HTTPConnection):
    def __init__(self, path: str, timeout: float):
        super().__init__("localhost", timeout=timeout)
        self._path = path

    def connect(self):
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.settimeout(self.timeout)
        s.connect(self._path)
        self.sock = s


def docker(method: str, url: str, timeout: float = 10, raw: bool = False):
    try:
        conn = _UnixConn(DOCKER_SOCK, timeout)
        conn.request(method, url, headers={"Host": "docker"})
        resp = conn.getresponse()
        body = resp.read()
        conn.close()
    except FileNotFoundError:
        raise ToolError("The Docker socket was not found. In Docker, mount /var/run/docker.sock into the LocalWOW container.")
    except PermissionError:
        raise ToolError("No permission for the Docker socket. Add the user that runs LocalWOW to the docker group.")
    except OSError as exc:
        raise ToolError(f"Docker did not answer: {exc}")
    if resp.status >= 400:
        try:
            msg = json.loads(body).get("message", "")
        except ValueError:
            msg = body.decode(errors="replace")[:200]
        raise ToolError(f"Docker: {msg}")
    if raw:
        return body
    return json.loads(body) if body else None


def _demux(body: bytes) -> str:
    """Docker log streams without a TTY have an 8-byte header per frame."""
    out, i = [], 0
    if len(body) >= 8 and body[0] in (0, 1, 2) and body[1:4] == b"\0\0\0":
        while i + 8 <= len(body):
            n = struct.unpack(">I", body[i + 4:i + 8])[0]
            out.append(body[i + 8:i + 8 + n])
            i += 8 + n
        return b"".join(out).decode("utf-8", errors="replace")
    return body.decode("utf-8", errors="replace")


def _cpu_mem(cid: str) -> dict:
    try:
        s = docker("GET", f"/containers/{cid}/stats?stream=false&one-shot=false", timeout=6)
    except ToolError:
        return {}
    cpu = s.get("cpu_stats", {})
    pre = s.get("precpu_stats", {})
    d_cpu = cpu.get("cpu_usage", {}).get("total_usage", 0) - pre.get("cpu_usage", {}).get("total_usage", 0)
    d_sys = cpu.get("system_cpu_usage", 0) - pre.get("system_cpu_usage", 0)
    n = cpu.get("online_cpus") or len(cpu.get("cpu_usage", {}).get("percpu_usage") or []) or 1
    mem = s.get("memory_stats", {})
    used = mem.get("usage", 0) - (mem.get("stats", {}).get("inactive_file", 0) or mem.get("stats", {}).get("cache", 0) or 0)
    return {"cpu": round(d_cpu / d_sys * n * 100, 1) if d_sys > 0 else 0.0, "mem": max(used, 0), "mem_limit": mem.get("limit", 0)}


@bp.get("/api/x/docker-manager/overview")
@api
def docker_overview():
    info = docker("GET", "/info")
    cons = docker("GET", "/containers/json?all=1")
    imgs = docker("GET", "/images/json")
    running = [c["Id"] for c in cons if c.get("State") == "running"]
    stats = {}
    if request.args.get("stats") == "1" and running:
        with cf.ThreadPoolExecutor(8) as ex:
            stats = dict(zip(running, ex.map(_cpu_mem, running)))
    containers = []
    for c in cons:
        labels = c.get("Labels") or {}
        ports = sorted({f"{p.get('PublicPort')}→{p.get('PrivatePort')}/{p.get('Type')}" if p.get("PublicPort") else f"{p.get('PrivatePort')}/{p.get('Type')}"
                        for p in c.get("Ports") or []})
        containers.append({"id": c["Id"][:12], "name": (c.get("Names") or ["?"])[0].lstrip("/"), "image": c.get("Image", ""),
                           "state": c.get("State", ""), "status": c.get("Status", ""), "created": c.get("Created", 0), "ports": ports,
                           "project": labels.get("com.docker.compose.project", ""), "health": "healthy" if "(healthy)" in c.get("Status", "")
                           else "unhealthy" if "(unhealthy)" in c.get("Status", "") else "", **stats.get(c["Id"], {})})
    images = [{"id": i["Id"].split(":")[-1][:12], "tags": [t for t in (i.get("RepoTags") or []) if t != "<none>:<none>"],
               "size": i.get("Size", 0), "created": i.get("Created", 0), "used": i.get("Containers", -1)} for i in imgs]
    images.sort(key=lambda x: -x["size"])
    return jsonify(info={"version": info.get("ServerVersion"), "os": info.get("OperatingSystem"), "cpus": info.get("NCPU"),
                         "memory": info.get("MemTotal"), "running": info.get("ContainersRunning"), "stopped": info.get("ContainersStopped"),
                         "images": info.get("Images"), "name": info.get("Name")},
                   containers=containers, images=images, control=cfg()["docker_control"])


@bp.post("/api/x/docker-manager/container/<cid>/<action>")
@api
def docker_action(cid: str, action: str):
    if not re.fullmatch(r"[0-9a-f]{12,64}", cid) or action not in ("start", "stop", "restart"):
        raise ToolError("Unknown action.")
    if not cfg()["docker_control"]:
        raise ToolError("Starting and stopping containers is switched off in settings.yaml (host_tools.docker_control).")
    docker("POST", f"/containers/{cid}/{action}?t=10", timeout=40)
    return jsonify(ok=True)


@bp.get("/api/x/docker-manager/container/<cid>/logs")
@api
def docker_logs(cid: str):
    if not re.fullmatch(r"[0-9a-f]{12,64}", cid):
        raise ToolError("Unknown action.")
    tail = max(10, min(int(request.args.get("tail", 300) or 300), 5000))
    body = docker("GET", f"/containers/{cid}/logs?stdout=1&stderr=1&timestamps=1&tail={tail}", timeout=15, raw=True)
    return jsonify(text=_demux(body))


# ---------------------------------------------------------------------------
# Disk usage and folder treemap
# ---------------------------------------------------------------------------
REAL_FS = {"ext2", "ext3", "ext4", "xfs", "btrfs", "zfs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "nfs", "nfs4", "cifs",
           "smb3", "f2fs", "reiserfs", "jfs", "hfsplus", "apfs", "9p", "virtiofs", "fuse.mergerfs", "fuse.shfs", "overlay"}


@bp.get("/api/x/disk-usage/mounts")
@api
def disk_mounts():
    seen, out = set(), []
    try:
        lines = Path("/proc/mounts").read_text().splitlines()
    except OSError:
        lines = ["/ / unknown rw 0 0"]
    for line in lines:
        parts = line.split()
        if len(parts) < 3:
            continue
        dev, mnt, fs = parts[0], parts[1].replace("\\040", " "), parts[2]
        if fs not in REAL_FS or mnt.startswith(("/proc", "/sys", "/dev", "/run", "/snap", "/var/lib/docker", "/etc/")):
            continue
        try:
            st = os.statvfs(mnt)
        except OSError:
            continue
        total = st.f_blocks * st.f_frsize
        if total == 0:
            continue
        key = (st.f_blocks, st.f_bfree, st.f_files)
        if key in seen:  # the same disk mounted twice (bind mounts)
            continue
        seen.add(key)
        free = st.f_bavail * st.f_frsize
        used = total - st.f_bfree * st.f_frsize
        out.append({"mount": mnt, "device": dev, "fs": fs, "total": total, "used": used, "free": free,
                    "inodes": st.f_files, "inodes_free": st.f_ffree})
    return jsonify(mounts=out, folders=[str(r) for r in roots()], can_change=cfg()["allow_changes"])


_scan_cache: dict[str, tuple[float, dict]] = {}


def scan_tree(root: Path, job: dict | None = None, max_files: int = 40, top_n: int = 1000) -> dict:
    """Sizes of every folder below root (WizTree style).

    Keeps the biggest files of each folder (the rest is summed up), the biggest files of the whole
    scan and a size breakdown by file type."""
    import heapq

    t0, counter = time.time(), [0]
    exts: dict[str, list[int]] = {}
    top: list[tuple[int, str, float]] = []
    base = len(str(root).rstrip("/")) + 1

    def walk(path: str, depth: int) -> dict:
        node = {"name": os.path.basename(path) or path, "size": 0, "files": 0, "ndirs": 0, "mtime": 0, "dirs": [], "big": [], "rest": 0, "rest_n": 0}
        files = []
        try:
            it = list(os.scandir(path))
        except OSError:
            node["error"] = True
            return node
        for e in it:
            if job and job["cancel"]:
                raise ToolError("Cancelled.")
            try:
                if e.is_symlink():
                    continue
                if e.is_dir(follow_symlinks=False):
                    if os.path.ismount(e.path):
                        continue  # don't wander onto other disks
                    child = walk(e.path, depth + 1)
                    node["dirs"].append(child)
                    node["size"] += child["size"]
                    node["files"] += child["files"]
                    node["ndirs"] += 1 + child["ndirs"]
                    node["mtime"] = max(node["mtime"], child["mtime"])
                elif e.is_file(follow_symlinks=False):
                    st = e.stat(follow_symlinks=False)
                    size = getattr(st, "st_blocks", 0) * 512 or st.st_size
                    files.append((size, e.name, st.st_mtime))
                    node["size"] += size
                    node["files"] += 1
                    node["mtime"] = max(node["mtime"], st.st_mtime)
                    ext = os.path.splitext(e.name)[1].lower()[:12] or "(none)"
                    x = exts.get(ext)
                    if x:
                        x[0] += size
                        x[1] += 1
                    else:
                        exts[ext] = [size, 1]
                    if len(top) < top_n:
                        heapq.heappush(top, (size, e.path[base:], st.st_mtime))
                    elif size > top[0][0]:
                        heapq.heapreplace(top, (size, e.path[base:], st.st_mtime))
            except OSError:
                continue
        counter[0] += len(it)
        if job and (depth <= 2 or counter[0] % 5000 < len(it)):
            job["note"] = f"{counter[0]:,} entries"
        files.sort(reverse=True)
        node["big"] = [{"name": n, "size": s, "mtime": int(m)} for s, n, m in files[:max_files]]
        node["rest"] = sum(f[0] for f in files[max_files:])
        node["rest_n"] = max(0, len(files) - max_files)
        node["dirs"].sort(key=lambda d: -d["size"])
        node["mtime"] = int(node["mtime"])
        return node

    tree = walk(str(root), 0)
    tree["path"], tree["seconds"], tree["entries"] = str(root), round(time.time() - t0, 1), counter[0]
    tree["exts"] = sorted(([k, v[0], v[1]] for k, v in exts.items()), key=lambda x: -x[1])[:300]
    tree["top"] = [{"path": p, "size": s, "mtime": int(m)} for s, p, m in sorted(top, reverse=True)]
    return tree


def _subtree(tree: dict, root: Path, target: Path) -> dict | None:
    node = tree
    for part in target.relative_to(root).parts:
        node = next((d for d in node["dirs"] if d["name"] == part), None)
        if node is None:
            return None
    return node


def _prune(node: dict, depth: int) -> dict:
    out = {k: node.get(k, 0) for k in ("name", "size", "files", "ndirs", "mtime", "big", "rest", "rest_n")}
    out["dirs"] = [_prune(d, depth - 1) for d in node["dirs"][:200]] if depth > 0 else []
    out["more_dirs"] = len(node["dirs"]) if depth <= 0 else max(0, len(node["dirs"]) - 200)
    return out


@bp.post("/api/x/disk-usage/scan")
@api
def disk_scan():
    p = safe_path(request.form.get("path", ""))
    if not p.is_dir():
        raise ToolError("This folder does not exist.")
    # A fresh scan of a parent folder already holds this one.
    for key, (ts, tree) in list(_scan_cache.items()):
        k = Path(key)
        if time.time() - ts < 600 and (p == k or k in p.parents) and request.form.get("fresh") != "1":
            sub = _subtree(tree, k, p)
            if sub is not None:
                rel = str(p.relative_to(k))
                pre = "" if rel == "." else rel + "/"
                return jsonify(cached=True, tree={**_prune(sub, 4), "path": str(p)}, scanned=int(ts),
                               top=[{**f, "path": f["path"][len(pre):]} for f in tree["top"] if f["path"].startswith(pre)])

    def work(job):
        tree = scan_tree(p, job)
        _scan_cache[str(p)] = (time.time(), tree)
        return {"tree": {**_prune(tree, 4), "path": str(p)}, "scanned": int(time.time()), "seconds": tree["seconds"],
                "entries": tree["entries"], "exts": tree["exts"], "top": tree["top"]}

    return jsonify(job=start_job("disk-usage", work))


def remove_paths(paths: list[str], mode: str = "trash") -> tuple[int, int]:
    """Move files or folders to the .localwow-trash folder of their allowed folder, or delete them."""
    removed, freed = 0, 0
    for raw in paths[:5000]:
        p = safe_path(raw)
        root = next((r for r in roots() if r in p.parents), None)
        if root is None:
            raise ToolError("A whole allowed folder can't be removed.")
        if ".localwow-trash" in p.parts:
            raise ToolError("This is already in the trash.")
        size = p.stat().st_size if p.is_file() else sum(f.stat().st_size for f in p.rglob("*") if f.is_file() and not f.is_symlink())
        if mode == "delete":
            shutil.rmtree(p) if p.is_dir() and not p.is_symlink() else p.unlink()
        else:
            dest = root / ".localwow-trash" / p.relative_to(root)
            if dest.exists():
                dest = dest.with_name(f"{dest.name}.{int(time.time())}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(p), dest)
        removed += 1
        freed += size
    _scan_cache.clear()
    return removed, freed


@bp.post("/api/x/disk-usage/remove")
@api
def disk_remove():
    need_changes()
    removed, freed = remove_paths(json.loads(request.form.get("paths", "[]")), request.form.get("mode", "trash"))
    return jsonify(removed=removed, freed=freed)


@bp.get("/api/x/disk-usage/job/<jid>")
def disk_job(jid):
    return job_json(jid, "disk-usage")


@bp.post("/api/x/disk-usage/job/<jid>/cancel")
def disk_job_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Log viewer
# ---------------------------------------------------------------------------
LOG_EXT = re.compile(r"(\.log|\.txt|\.out|\.err|\.json|\.\d+|\.gz)$|^[^.]+$", re.I)


def _log_roots() -> list[Path]:
    return [Path(os.path.realpath(p)) for p in cfg()["log_paths"] if Path(p).is_dir()]


def _log_file(raw: str) -> Path:
    p = safe_path(raw, roots_=_log_roots())
    if not p.is_file():
        raise ToolError("This log file does not exist.")
    return p


@bp.get("/api/x/log-viewer/files")
@api
def log_files():
    out = []
    for root in _log_roots():
        for dirpath, dirnames, filenames in os.walk(root):
            depth = len(Path(dirpath).relative_to(root).parts)
            if depth >= 3:
                dirnames[:] = []
            dirnames[:] = [d for d in dirnames if d not in ("journal",)]
            for f in filenames:
                if not LOG_EXT.search(f) or f.endswith((".pid", ".lock")):
                    continue
                fp = Path(dirpath) / f
                try:
                    st = fp.stat()
                except OSError:
                    continue
                if not stat.S_ISREG(st.st_mode):
                    continue
                out.append({"path": str(fp), "name": str(fp.relative_to(root)), "root": str(root), "size": st.st_size,
                            "mtime": int(st.st_mtime), "readable": os.access(fp, os.R_OK)})
            if len(out) > 3000:
                break
    out.sort(key=lambda x: -x["mtime"])
    return jsonify(files=out, roots=[str(r) for r in _log_roots()], configured=cfg()["log_paths"], journal=bool(shutil.which("journalctl")))


def _tail(path: Path, lines: int) -> tuple[list[str], int]:
    if path.suffix == ".gz":
        with gzip.open(path, "rb") as fh:
            data = fh.read(80 * 1024 * 1024)
        text = data.decode("utf-8", errors="replace").splitlines()
        return text[-lines:], 0
    size = path.stat().st_size
    with open(path, "rb") as fh:
        block, data = 64 * 1024, b""
        pos = size
        while pos > 0 and data.count(b"\n") <= lines and len(data) < 50 * 1024 * 1024:
            step = min(block, pos)
            pos -= step
            fh.seek(pos)
            data = fh.read(step) + data
            block *= 2
    text = data.decode("utf-8", errors="replace").splitlines()
    if pos > 0:
        text = text[1:]  # the first line is probably cut
    return text[-lines:], size


def _filter(lines: list[str], q: str, regex: bool) -> list[str]:
    if not q:
        return lines
    if regex:
        try:
            rx = re.compile(q, re.I)
        except re.error as exc:
            raise ToolError(f"Invalid regular expression: {exc}")
        return [x for x in lines if rx.search(x)]
    ql = q.lower()
    return [x for x in lines if ql in x.lower()]


@bp.get("/api/x/log-viewer/read")
@api
def log_read():
    p = _log_file(request.args.get("path", ""))
    n = max(50, min(int(request.args.get("lines", 1000) or 1000), 20000))
    q = request.args.get("q", "")
    try:
        lines, size = _tail(p, n if not q else 20000)
    except PermissionError:
        raise ToolError("No permission to read this file. LocalWOW needs read access (e.g. the adm group).")
    lines = _filter(lines, q, request.args.get("regex") == "1")[-n:]
    return jsonify(lines=lines, offset=size, size=size, gz=p.suffix == ".gz")


@bp.get("/api/x/log-viewer/follow")
@api
def log_follow():
    p = _log_file(request.args.get("path", ""))
    off = int(request.args.get("offset", 0) or 0)
    size = p.stat().st_size
    if size < off:  # the file was rotated or truncated
        off = 0
    with open(p, "rb") as fh:
        fh.seek(off)
        data = fh.read(min(size - off, 2 * 1024 * 1024))
    cut = data.rfind(b"\n") + 1  # only whole lines
    data = data[:cut]
    lines = data.decode("utf-8", errors="replace").splitlines()
    lines = _filter(lines, request.args.get("q", ""), request.args.get("regex") == "1")
    return jsonify(lines=lines, offset=off + cut)


@bp.get("/api/x/log-viewer/journal")
@api
def log_journal():
    if not shutil.which("journalctl"):
        raise ToolError("journalctl is not available here.")
    n = max(50, min(int(request.args.get("lines", 1000) or 1000), 20000))
    cmd = ["journalctl", "--no-pager", "-o", "short-iso", "-n", str(n)]
    unit = request.args.get("unit", "").strip()
    if unit:
        if not re.fullmatch(r"[\w@.:-]{1,120}", unit):
            raise ToolError("Invalid unit name.")
        cmd += ["-u", unit]
    prio = request.args.get("priority", "")
    if prio in ("0", "1", "2", "3", "4", "5", "6", "7"):
        cmd += ["-p", prio]
    q = request.args.get("q", "")
    if q:
        cmd += ["-g", q if request.args.get("regex") == "1" else re.escape(q), "--case-sensitive=false"]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if r.returncode not in (0, 1):
        raise ToolError(f"journalctl: {r.stderr.strip()[:300]}")
    return jsonify(lines=r.stdout.splitlines()[-n:])


# ---------------------------------------------------------------------------
# Cron editor
# ---------------------------------------------------------------------------
CRON_SPECIAL = {"@reboot", "@yearly", "@annually", "@monthly", "@weekly", "@daily", "@midnight", "@hourly"}
CRON_FIELD = re.compile(r"^(\*|\?|[0-9A-Za-z]+(-[0-9A-Za-z]+)?)(/\d+)?(,(\*|[0-9A-Za-z]+(-[0-9A-Za-z]+)?)(/\d+)?)*$")
ENV_LINE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\s*=")


def _cron_mode() -> tuple[str, Path | None]:
    f = cfg()["cron_file"]
    return ("file", Path(f)) if f else ("user", None)


def _read_crontab() -> str:
    mode, path = _cron_mode()
    if mode == "file":
        try:
            return path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return ""
        except PermissionError:
            raise ToolError(f"No permission to read {path}.")
    if not shutil.which("crontab"):
        raise ToolError("The crontab command is not installed. Set host_tools.cron_file to edit a cron file instead.")
    r = subprocess.run(["crontab", "-l"], capture_output=True, text=True, timeout=10)
    if r.returncode != 0:
        if "no crontab" in r.stderr.lower():
            return ""
        raise ToolError(f"crontab: {r.stderr.strip()[:300]}")
    return r.stdout


def check_cron_line(line: str, with_user: bool) -> str:
    """'' if the job line is valid, else the reason."""
    parts = line.split()
    if not parts:
        return ""
    if parts[0] in CRON_SPECIAL:
        need = 2 + (1 if with_user else 0)
        return "" if len(parts) >= need else "A command is missing."
    if parts[0].startswith("@"):
        return f"Unknown schedule {parts[0]}."
    need = 6 + (1 if with_user else 0)
    if len(parts) < need:
        return "A job needs five time fields" + (", a user" if with_user else "") + " and a command."
    for f in parts[:5]:
        if not CRON_FIELD.match(f):
            return f"Invalid time field: {f}"
    return ""


@bp.get("/api/x/cron-editor/")
@api
def cron_get():
    mode, path = _cron_mode()
    system = []
    for f in [Path("/etc/crontab")] + sorted(Path("/etc/cron.d").glob("*")) if Path("/etc/cron.d").is_dir() else [Path("/etc/crontab")]:
        try:
            if f.is_file() and (path is None or f.resolve() != path.resolve()):
                system.append({"name": str(f), "text": f.read_text(encoding="utf-8", errors="replace")[:20000]})
        except OSError:
            continue
    user = ""
    try:
        import pwd

        user = pwd.getpwuid(os.getuid()).pw_name
    except (ImportError, KeyError):
        pass
    return jsonify(text=_read_crontab(), mode=mode, file=str(path or ""), user=user, system=system,
                   can_save=cfg()["allow_changes"])


@bp.post("/api/x/cron-editor/save")
@api
def cron_save():
    need_changes()
    text = request.form.get("text", "").replace("\r\n", "\n")
    mode, path = _cron_mode()
    problems = []
    for i, line in enumerate(text.split("\n"), 1):
        s = line.strip()
        if not s or s.startswith("#") or ENV_LINE.match(s):
            continue
        why = check_cron_line(s, with_user=mode == "file")
        if why:
            problems.append(f"Line {i}: {why}")
    if problems:
        raise ToolError(" ".join(problems[:5]))
    if not text.endswith("\n"):
        text += "\n"  # cron ignores a last line without a newline
    backup_dir = DATA_DIR / "cron-backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    try:
        old = _read_crontab()
        (backup_dir / f"crontab-{datetime.now():%Y%m%d-%H%M%S}.txt").write_text(old, encoding="utf-8")
        for f in sorted(backup_dir.glob("crontab-*.txt"))[:-30]:
            f.unlink()
    except (ToolError, OSError):
        pass
    if mode == "file":
        try:
            path.write_text(text, encoding="utf-8")
            os.chmod(path, 0o644)
        except PermissionError:
            raise ToolError(f"No permission to write {path}.")
    else:
        r = subprocess.run(["crontab", "-"], input=text, capture_output=True, text=True, timeout=10)
        if r.returncode != 0:
            raise ToolError(f"crontab: {r.stderr.strip()[:300]}")
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Network device scan
# ---------------------------------------------------------------------------
DEVICES_PATH = DATA_DIR / "network-devices.json"
PROBE_PORTS = [80, 443, 22, 445, 139, 8080, 53, 5000, 8443, 62078, 7000, 9100, 631, 3389, 1883, 554, 8008, 8009, 32400, 5353]
_oui: dict[str, str] | None = None


def mac_vendor(mac: str) -> str:
    global _oui
    if _oui is None:
        _oui = {}
        for path in [os.environ.get("LOCALWOW_OUI", ""), "/usr/share/ieee-data/oui.csv", "/usr/share/misc/oui.csv"]:
            if path and Path(path).is_file():
                try:
                    with open(path, newline="", encoding="utf-8", errors="replace") as fh:
                        for row in csv.reader(fh):
                            if len(row) >= 3 and len(row[1]) == 6:
                                _oui[row[1].upper()] = row[2].strip()
                except OSError:
                    pass
                break
    key = mac.replace(":", "").replace("-", "").upper()[:6]
    if len(key) == 6 and int(key[1], 16) & 2:
        return "(private address)"  # randomized MAC (phones, laptops)
    return _oui.get(key, "")


def local_networks() -> list[str]:
    nets = []
    if shutil.which("ip"):
        try:
            out = subprocess.run(["ip", "-o", "-4", "addr", "show", "scope", "global"], capture_output=True, text=True, timeout=5).stdout
            for m in re.finditer(r"inet (\d+\.\d+\.\d+\.\d+/\d+)", out):
                net = ipaddress.ip_interface(m.group(1)).network
                if net.prefixlen < 24:
                    net = ipaddress.ip_interface(m.group(1).split("/")[0] + "/24").network
                if not net.is_loopback and str(net) not in nets and not str(net).startswith("172.17."):
                    nets.append(str(net))
        except (OSError, subprocess.SubprocessError, ValueError):
            pass
    if not nets:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(("10.255.255.255", 1))
                nets.append(str(ipaddress.ip_interface(s.getsockname()[0] + "/24").network))
        except OSError:
            pass
    return nets


def _probe(ip: str) -> dict | None:
    """Alive if any port answers, even with 'connection refused'."""
    t0 = time.time()
    found, alive = [], False
    for port in PROBE_PORTS[:8]:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.35)
        try:
            code = s.connect_ex((ip, port))
        except OSError:
            code = -1
        finally:
            s.close()
        if code == 0:
            found.append(port)
            alive = True
        elif code == 111:  # ECONNREFUSED: the host is there
            alive = True
        if alive and len(found) >= 1 and port == 443:
            break
    ms = None
    if shutil.which("ping"):
        try:
            r = subprocess.run(["ping", "-c", "1", "-W", "1", ip], capture_output=True, text=True, timeout=3)
            m = re.search(r"time[=<]([\d.]+)", r.stdout)
            if r.returncode == 0:
                alive = True
                ms = float(m.group(1)) if m else None
        except (OSError, subprocess.SubprocessError):
            pass
    if not alive:
        return None
    return {"ip": ip, "ports": found, "ms": ms if ms is not None else round((time.time() - t0) * 1000)}


def _arp_table() -> dict[str, str]:
    out = {}
    try:
        for line in Path("/proc/net/arp").read_text().splitlines()[1:]:
            p = line.split()
            if len(p) >= 4 and p[2] != "0x0" and p[3] != "00:00:00:00:00:00":
                out[p[0]] = p[3].upper()
    except OSError:
        pass
    return out


def _netbios_name(ip: str) -> str:
    """Ask a Windows/Samba machine for its name (NBSTAT on UDP 137)."""
    q = struct.pack(">HHHHHH", 0x1337, 0, 1, 0, 0, 0) + b"\x20" + b"CKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" + b"\x00" + struct.pack(">HH", 0x21, 1)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(0.6)
            s.sendto(q, (ip, 137))
            data, _ = s.recvfrom(1024)
        n = data[56]
        for i in range(n):
            entry = data[57 + i * 18:57 + (i + 1) * 18]
            name, suffix, flags = entry[:15].decode("ascii", "replace").strip(), entry[15], entry[16]
            if suffix == 0 and not flags & 0x80:
                return name
    except (OSError, IndexError):
        pass
    return ""


def _rdns(ip: str) -> str:
    try:
        return socket.gethostbyaddr(ip)[0]
    except OSError:
        return ""


def parse_targets(text: str) -> list[str]:
    """192.168.1.0/24, 192.168.1.10-192.168.1.50, 192.168.1.10-50 or single addresses, comma separated."""
    hosts: list[str] = []
    for part in re.split(r"[,\s]+", text.strip()):
        if not part:
            continue
        try:
            if "-" in part:
                a, b = part.split("-", 1)
                start = ipaddress.IPv4Address(a)
                end = ipaddress.IPv4Address(b) if "." in b else ipaddress.IPv4Address(".".join(a.split(".")[:3] + [b]))
                if int(end) < int(start) or int(end) - int(start) > 4096:
                    raise ValueError
                hosts += [str(ipaddress.IPv4Address(i)) for i in range(int(start), int(end) + 1)]
            elif "/" in part:
                net = ipaddress.ip_network(part, strict=False)
                if net.version != 4 or net.num_addresses > 4096:
                    raise ValueError
                hosts += [str(h) for h in (net.hosts() if net.num_addresses > 2 else net)]
            else:
                hosts.append(str(ipaddress.IPv4Address(part)))
        except ValueError:
            raise ToolError("Enter a network like 192.168.1.0/24 or a range like 192.168.1.10-192.168.1.50.")
    hosts = list(dict.fromkeys(hosts))
    if not hosts:
        raise ToolError("Enter a network like 192.168.1.0/24 or a range like 192.168.1.10-192.168.1.50.")
    if len(hosts) > 1024:
        raise ToolError("Up to 1024 addresses (/22) can be scanned at once.")
    return hosts


SCAN_HOOKS: list = []


def scan_network(cidr: str, job: dict | None = None) -> dict:
    hosts = parse_targets(cidr)
    net = cidr.strip()
    found = []
    with cf.ThreadPoolExecutor(96) as ex:
        for i, r in enumerate(ex.map(_probe, hosts)):
            if r:
                found.append(r)
            if job:
                job["progress"] = (i + 1) / len(hosts) * 0.8
                if job["cancel"]:
                    raise ToolError("Cancelled.")
    arp = _arp_table()
    by_ip = {d["ip"]: d for d in found}
    for ip, mac in arp.items():  # devices that only answered ARP (firewalled phones etc.)
        if ip in hosts and ip not in by_ip:
            by_ip[ip] = {"ip": ip, "ports": [], "ms": None}
    devs = list(by_ip.values())
    if job:
        job["note"] = "Looking up names…"
    with cf.ThreadPoolExecutor(32) as ex:
        names = list(ex.map(_rdns, [d["ip"] for d in devs]))
        nb = list(ex.map(_netbios_name, [d["ip"] for d in devs]))
    own = set()
    try:
        own = {a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        pass
    known = load_json(DEVICES_PATH, {})
    now = int(time.time())
    for d, n, b in zip(devs, names, nb):
        d["mac"] = arp.get(d["ip"], "")
        d["vendor"] = mac_vendor(d["mac"]) if d["mac"] else ""
        d["hostname"] = n or b
        d["this_server"] = d["ip"] in own
        key = d["mac"] or d["ip"]
        k = known.get(key) or {"first_seen": now, "label": ""}
        d["new"] = key not in known
        k.update(last_seen=now, ip=d["ip"], hostname=d["hostname"], vendor=d["vendor"])
        known[key] = k
        d["label"], d["first_seen"], d["key"] = k.get("label", ""), k["first_seen"], key
    save_json(DEVICES_PATH, known)
    devs.sort(key=lambda d: tuple(int(x) for x in d["ip"].split(".")))
    seen = {d["key"] for d in devs}
    missing = [{"key": k, **v} for k, v in known.items() if k not in seen and v.get("ip") in hosts]
    out = {"network": str(net), "devices": devs, "missing": missing, "arp": bool(arp), "time": now}
    for hook in SCAN_HOOKS:  # e.g. the scan history
        hook(out)
    return out


@bp.get("/api/x/network-scan/networks")
@api
def netscan_networks():
    return jsonify(networks=local_networks())


@bp.post("/api/x/network-scan/scan")
@api
def netscan_start():
    cidr = request.form.get("network", "")
    return jsonify(job=start_job("network-scan", lambda job: scan_network(cidr, job)))


@bp.get("/api/x/network-scan/job/<jid>")
def netscan_job(jid):
    return job_json(jid, "network-scan")


@bp.post("/api/x/network-scan/label")
@api
def netscan_label():
    known = load_json(DEVICES_PATH, {})
    key = request.form.get("key", "")
    if key not in known:
        raise ToolError("Unknown device.")
    if request.form.get("forget") == "1":
        del known[key]
    else:
        known[key]["label"] = request.form.get("label", "")[:80]
    save_json(DEVICES_PATH, known)
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Batch renamer
# ---------------------------------------------------------------------------
UNDO_PATH = DATA_DIR / "rename-undo.json"
BAD_NAME = re.compile(r'[/\x00]')


def _exif_date(path: Path) -> str:
    if path.suffix.lower() not in (".jpg", ".jpeg", ".tif", ".tiff", ".heic", ".png", ".webp"):
        return ""
    try:
        from PIL import Image

        with Image.open(path) as im:
            ex = im.getexif()
            val = ex.get_ifd(0x8769).get(36867) or ex.get(306)  # DateTimeOriginal, else DateTime
        if val:
            return datetime.strptime(str(val).strip()[:19], "%Y:%m:%d %H:%M:%S").isoformat()
    except Exception:  # noqa: BLE001
        pass
    return ""


@bp.get("/api/x/batch-renamer/list")
@api
def renamer_list():
    p = safe_path(request.args.get("path", ""))
    if not p.is_dir():
        raise ToolError("This folder does not exist.")
    rec = request.args.get("recursive") == "1"
    exif = request.args.get("exif") == "1"
    out = []
    walker = os.walk(p) if rec else [(str(p), [], [e.name for e in os.scandir(p) if e.is_file(follow_symlinks=False)])]
    for dirpath, dirnames, files in walker:
        dirnames[:] = [d for d in dirnames if not d.startswith(".localwow-")]
        for f in sorted(files, key=str.lower):
            fp = Path(dirpath) / f
            try:
                st = fp.stat()
            except OSError:
                continue
            out.append({"path": str(fp), "dir": str(Path(dirpath).relative_to(p)), "name": f, "size": st.st_size,
                        "mtime": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                        "exif": _exif_date(fp) if exif else ""})
            if len(out) >= 5000:
                break
    return jsonify(path=str(p), files=out, truncated=len(out) >= 5000, can_change=cfg()["allow_changes"])


@bp.post("/api/x/batch-renamer/apply")
@api
def renamer_apply():
    need_changes()
    return jsonify(renamed=_rename(json.loads(request.form.get("pairs", "[]"))))


def _rename(pairs: list) -> int:
    if not isinstance(pairs, list) or not pairs:
        raise ToolError("Nothing to rename.")
    moves = []
    for item in pairs[:5000]:
        src = safe_path(str(item.get("from", "")))
        new = str(item.get("to", "")).strip()
        if not new or new in (".", "..") or BAD_NAME.search(new):
            raise ToolError(f"Invalid new name: {new}")
        dst = src.with_name(new)
        if dst == src:
            continue
        moves.append((src, dst))
    targets = [d for _, d in moves]
    if len(set(map(str, targets))) != len(targets):
        raise ToolError("Two files would get the same name.")
    sources = {str(s) for s, _ in moves}
    for d in targets:
        if d.exists() and str(d) not in sources:
            raise ToolError(f"{d.name} already exists.")
    tag = uuid.uuid4().hex[:8]
    temp = []
    for i, (s, d) in enumerate(moves):  # two steps, so a ↔ b swaps work
        t = s.with_name(f".localwow-{tag}-{i}")
        os.rename(s, t)
        temp.append((t, d, s))
    done = []
    for t, d, s in temp:
        os.rename(t, d)
        done.append({"from": str(s), "to": str(d)})
    save_json(UNDO_PATH, {"time": int(time.time()), "moves": done})
    return len(done)


@bp.post("/api/x/batch-renamer/undo")
@api
def renamer_undo():
    need_changes()
    last = load_json(UNDO_PATH, None)
    if not last or not last.get("moves"):
        raise ToolError("There is nothing to undo.")
    pairs = [{"from": m["to"], "to": Path(m["from"]).name} for m in last["moves"] if Path(m["to"]).exists()]
    for m in last["moves"]:
        if Path(m["from"]).parent != Path(m["to"]).parent:
            raise ToolError("Cannot undo this rename.")
    n = _rename(pairs)  # the same safe two-step rename
    UNDO_PATH.unlink(missing_ok=True)
    return jsonify(renamed=n)


# ---------------------------------------------------------------------------
# Duplicate finder
# ---------------------------------------------------------------------------
_dupe_results: dict[str, set[str]] = {}


def _hash(path: Path, limit: int | None = None) -> str:
    h = hashlib.blake2b(digest_size=20)
    with open(path, "rb") as fh:
        if limit:
            h.update(fh.read(limit))
        else:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                h.update(chunk)
    return h.hexdigest()


def find_duplicates(root: Path, min_size: int = 1, pattern: str = "", job: dict | None = None) -> dict:
    by_size: dict[int, list[Path]] = {}
    n = 0
    pats = [p.strip() for p in pattern.split(",") if p.strip()]
    for dirpath, dirnames, files in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.startswith(".localwow-") and not os.path.ismount(os.path.join(dirpath, d))]
        for f in files:
            if pats and not any(fnmatch.fnmatch(f.lower(), p.lower()) for p in pats):
                continue
            fp = Path(dirpath) / f
            try:
                st = fp.lstat()
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode) or st.st_size < min_size:
                continue
            by_size.setdefault(st.st_size, []).append(fp)
            n += 1
        if job:
            job["note"] = f"{n:,} files found"
            if job["cancel"]:
                raise ToolError("Cancelled.")
    cands = [g for g in by_size.values() if len(g) > 1]
    total = sum(len(g) for g in cands) or 1
    done, groups = 0, []
    for g in cands:
        quick: dict[str, list[Path]] = {}
        for p in g:
            try:
                quick.setdefault(_hash(p, 64 * 1024), []).append(p)
            except OSError:
                pass
        for q in quick.values():
            if len(q) < 2:
                continue
            full: dict[str, list[Path]] = {}
            for p in q:
                try:
                    full.setdefault(_hash(p) if p.stat().st_size > 64 * 1024 else "s", []).append(p)
                except OSError:
                    pass
                if job and job["cancel"]:
                    raise ToolError("Cancelled.")
            for same in full.values():
                if len(same) > 1:
                    st = same[0].stat()
                    files = []
                    for p in same:
                        try:
                            files.append({"path": str(p), "rel": str(p.relative_to(root)), "mtime": int(p.stat().st_mtime)})
                        except OSError:
                            pass
                    groups.append({"size": st.st_size, "files": files})
        done += len(g)
        if job:
            job["progress"] = done / total
            job["note"] = f"Comparing {done:,} of {total:,} files"
    groups.sort(key=lambda g: -g["size"] * (len(g["files"]) - 1))
    return {"root": str(root), "scanned": n, "groups": groups[:2000],
            "wasted": sum(g["size"] * (len(g["files"]) - 1) for g in groups)}


@bp.post("/api/x/duplicate-finder/scan")
@api
def dupes_start():
    root = safe_path(request.form.get("path", ""))
    if not root.is_dir():
        raise ToolError("This folder does not exist.")
    min_kb = max(0, int(request.form.get("min_kb", 1) or 0))
    pattern = request.form.get("pattern", "")

    def work(job):
        res = find_duplicates(root, max(1, min_kb * 1024), pattern, job)
        _dupe_results[job["id"]] = {f["path"] for g in res["groups"] for f in g["files"]}
        res["job"] = job["id"]
        res["can_change"] = cfg()["allow_changes"]
        return res

    return jsonify(job=start_job("duplicate-finder", work))


@bp.get("/api/x/duplicate-finder/job/<jid>")
def dupes_job(jid):
    return job_json(jid, "duplicate-finder")


@bp.post("/api/x/duplicate-finder/job/<jid>/cancel")
def dupes_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


@bp.post("/api/x/duplicate-finder/remove")
@api
def dupes_remove():
    need_changes()
    allowed = _dupe_results.get(request.form.get("job", ""), set())
    paths = json.loads(request.form.get("paths", "[]"))
    mode = request.form.get("mode", "trash")
    removed, freed = 0, 0
    for raw in paths:
        if raw not in allowed:
            raise ToolError("Run the scan again before removing files.")
        p = safe_path(raw)
        if not p.is_file():
            continue
        size = p.stat().st_size
        if mode == "delete":
            p.unlink()
        else:
            root = next(r for r in roots() if r in p.parents)
            dest = root / ".localwow-trash" / p.relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(p), dest)
        allowed.discard(raw)
        removed += 1
        freed += size
    return jsonify(removed=removed, freed=freed)


# ---------------------------------------------------------------------------
# Backup scheduler (runs inside LocalWOW; checked every 30 seconds)
# ---------------------------------------------------------------------------
BACKUPS_PATH = DATA_DIR / "backups.json"
_backup_lock = threading.Lock()


def _backups() -> dict:
    return load_json(BACKUPS_PATH, {"jobs": [], "history": []})


def next_run(job: dict, after: datetime) -> datetime:
    hh, mm = (int(x) for x in (job.get("time") or "02:00").split(":"))
    every = job.get("every", "daily")
    if every == "hourly":
        t = after.replace(minute=mm, second=0, microsecond=0)
        return t if t > after else t + timedelta(hours=1)
    t = after.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if every == "weekly":
        wd = int(job.get("weekday", 0))
        t += timedelta(days=(wd - t.weekday()) % 7)
        return t if t > after else t + timedelta(days=7)
    if every == "monthly":
        day = max(1, min(int(job.get("day", 1)), 28))
        t = t.replace(day=day)
        if t <= after:
            t = (t.replace(day=1) + timedelta(days=32)).replace(day=day)
        return t
    return t if t > after else t + timedelta(days=1)


def run_backup(job: dict) -> dict:
    src = safe_path(job["source"])
    dest = safe_path(job["dest"], must_exist=False)
    dest.mkdir(parents=True, exist_ok=True)
    excl = [e.strip() for e in (job.get("exclude") or "").split(",") if e.strip()]
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    safe = re.sub(r"[^\w.-]+", "_", job.get("name") or src.name) or "backup"
    fmt = job.get("format", "tar.gz")
    out = dest / f"{safe}-{stamp}.{fmt}"
    t0 = time.time()
    files = 0

    def skip(rel: str, name: str) -> bool:
        return any(fnmatch.fnmatch(name, e) or fnmatch.fnmatch(rel, e) for e in excl)

    part = out.with_name(out.name + ".part")
    try:
        if fmt == "zip":
            zf = zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED, allowZip64=True)
        else:
            zf = tarfile.open(part, {"tar.gz": "w:gz", "tar.xz": "w:xz", "tar": "w"}.get(fmt, "w:gz"))
        with zf:
            for dirpath, dirnames, filenames in os.walk(src):
                dp = Path(dirpath)
                if dp == dest or dest in dp.parents:
                    dirnames[:] = []
                    continue
                dirnames[:] = [d for d in dirnames if not skip(str((dp / d).relative_to(src)), d) and (dp / d) != dest]
                for f in filenames:
                    fp = dp / f
                    rel = str(fp.relative_to(src))
                    if skip(rel, f) or fp.is_symlink():
                        continue
                    arc = f"{src.name}/{rel}"
                    try:
                        if fmt == "zip":
                            zf.write(fp, arc)
                        else:
                            zf.add(str(fp), arc, recursive=False)
                        files += 1
                    except (OSError, ValueError):
                        continue
        os.replace(part, out)
    except Exception:
        part.unlink(missing_ok=True)
        raise
    keep = max(1, int(job.get("keep", 7) or 7))
    olds = sorted(dest.glob(f"{safe}-*.{fmt}"))
    for old in olds[:-keep]:
        old.unlink(missing_ok=True)
    return {"file": str(out), "size": out.stat().st_size, "files": files, "seconds": round(time.time() - t0, 1),
            "deleted_old": max(0, len(olds) - keep)}


def _record(job_id: str, ok: bool, info: dict | str) -> None:
    data = _backups()
    now = int(time.time())
    for j in data["jobs"]:
        if j["id"] == job_id:
            j["last_run"], j["last_ok"] = now, ok
            j["last"] = info if ok else {"error": str(info)}
            name = j.get("name")
            break
    else:
        return
    data["history"] = ([{"id": job_id, "name": name, "time": now, "ok": ok, **(info if ok else {"error": str(info)})}] + data["history"])[:50]
    save_json(BACKUPS_PATH, data)


def _run_and_record(job: dict) -> None:
    with _backup_lock:
        try:
            _record(job["id"], True, run_backup(job))
        except Exception as exc:  # noqa: BLE001
            _record(job["id"], False, str(exc))


@background.every(30, "backups")
def backup_tick() -> None:
    """Called by the background thread: run every enabled job that is due."""
    c = cfg()
    if not (c["enabled"] and c["backups"] and c["allow_changes"]):
        return
    now = datetime.now()
    for job in _backups()["jobs"]:
        if not job.get("enabled", True):
            continue
        last = datetime.fromtimestamp(job.get("last_run") or job.get("created") or time.time())
        if next_run(job, last) <= now:
            _run_and_record(job)


@bp.get("/api/x/backup-scheduler/jobs")
@api
def backup_jobs():
    data = _backups()
    for j in data["jobs"]:
        last = datetime.fromtimestamp(j.get("last_run") or j.get("created") or time.time())
        j["next"] = int(next_run(j, max(last, datetime.now() - timedelta(minutes=1))).timestamp()) if j.get("enabled", True) else None
    return jsonify(jobs=data["jobs"], history=data["history"], can_change=cfg()["allow_changes"], running=_backup_lock.locked())


@bp.post("/api/x/backup-scheduler/save")
@api
def backup_save():
    need_changes()
    j = json.loads(request.form.get("job", "{}"))
    src = safe_path(j.get("source", ""))
    dest = safe_path(j.get("dest", ""), must_exist=False)
    if dest == src or src in dest.parents:
        raise ToolError("The backup can't be stored in the folder it backs up. Choose another target folder.")
    if not re.fullmatch(r"\d{1,2}:\d{2}", j.get("time", "02:00")):
        raise ToolError("Invalid time.")
    job = {"id": j.get("id") or uuid.uuid4().hex[:10], "name": str(j.get("name") or src.name)[:60], "source": str(src), "dest": str(dest),
           "format": j.get("format") if j.get("format") in ("tar.gz", "tar.xz", "tar", "zip") else "tar.gz",
           "every": j.get("every") if j.get("every") in ("hourly", "daily", "weekly", "monthly") else "daily",
           "time": j.get("time", "02:00"), "weekday": int(j.get("weekday", 0) or 0), "day": int(j.get("day", 1) or 1),
           "keep": max(1, min(int(j.get("keep", 7) or 7), 999)), "exclude": str(j.get("exclude", ""))[:500],
           "enabled": j.get("enabled", True) is not False}
    data = _backups()
    old = next((x for x in data["jobs"] if x["id"] == job["id"]), None)
    if old:
        job.update({k: old[k] for k in ("created", "last_run", "last_ok", "last") if k in old})
        data["jobs"] = [job if x["id"] == job["id"] else x for x in data["jobs"]]
    else:
        job["created"] = int(time.time())
        data["jobs"].append(job)
    save_json(BACKUPS_PATH, data)
    return jsonify(ok=True, id=job["id"])


@bp.post("/api/x/backup-scheduler/delete")
@api
def backup_delete():
    need_changes()
    data = _backups()
    data["jobs"] = [x for x in data["jobs"] if x["id"] != request.form.get("id")]
    save_json(BACKUPS_PATH, data)
    return jsonify(ok=True)


@bp.post("/api/x/backup-scheduler/run")
@api
def backup_run_now():
    need_changes()
    job = next((x for x in _backups()["jobs"] if x["id"] == request.form.get("id")), None)
    if not job:
        raise ToolError("Unknown backup.")
    if _backup_lock.locked():
        raise ToolError("Another backup is running. Try again in a moment.")
    threading.Thread(target=_run_and_record, args=(job,), daemon=True).start()
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
HOST_APPS = [
    ("docker-manager", "Docker Overview", "Docker", "server", "See containers and images, start, stop and read logs",
     "Status, ports, CPU and memory of every container, with start, stop, restart and logs. Uses the Docker socket."),
    ("disk-usage", "Disk Usage & Treemap", "System", "chart", "See which folders fill up your disks, WizTree-style",
     "Free space of every disk, then a fast scan of a folder: expandable folder tree, the 1000 largest files, a file type breakdown "
     "and a colored treemap you can zoom into. Select files and folders to move them to the trash folder or delete them."),
    ("log-viewer", "Log Viewer", "System", "list", "Read, search and follow server log files",
     "Tail log files live, filter by text or level, also rotated .gz files and the systemd journal."),
    ("cron-editor", "Cron Job Editor", "System", "clock", "Edit the server's cron jobs with a readable schedule",
     "Shows when each job runs next in plain words. A backup is saved before every change."),
    ("batch-renamer", "Batch File Renamer", "Files", "edit", "Rename many files in a server folder at once",
     "Find and replace, regular expressions, numbering, dates from EXIF or the file, and a preview before anything changes. One undo."),
    ("duplicate-finder", "Duplicate File Finder", "Files", "layers", "Find identical files in server folders and free up space",
     "Compares the content, not just names. Move duplicates to a trash folder or delete them."),
    ("backup-scheduler", "Backup Scheduler", "Backup", "download", "Back up folders on a schedule, with old copies cleaned up",
     "Hourly, daily, weekly or monthly as .tar.gz or .zip. Keeps the last copies you choose."),
]
for slug, name, group, icon, desc, long in HOST_APPS:
    register(Tool(slug, name, "server", desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
register(Tool("network-scan", "Network & IP Range Scanner", "network", "Find every device in your network, with a scan history", [], handler=None,
              group="Devices", icon="search", page="app", needs_files=False, multiple=False,
              long_description="Networks or IP ranges: IP, name, MAC address, maker and open ports of each device. Keeps a history of every scan, "
                               "shows which devices came and went, and can scan on a schedule and notify you about new devices."))
