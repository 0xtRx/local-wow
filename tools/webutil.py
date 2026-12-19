"""Small helpers shared by the tool blueprints (JSON errors, uploads, data folders).

Every browser app that needs the server gets its own URL space ``/api/x/<tool-slug>/...``.
The login gate in app.py lets a user call it only if they may use that tool, so new
endpoints never need their own access checks.
"""
from __future__ import annotations

import functools
import json
import logging
import os
import re
import tempfile
import threading
from pathlib import Path
from typing import Any, Callable

from flask import g, jsonify, request
from werkzeug.utils import secure_filename

from .i18n import translate
from .registry import ToolError

log = logging.getLogger("localtools")

DATA_DIR = Path(os.environ.get("LOCALWOW_DATA", Path(__file__).resolve().parent.parent / "data"))

# app.py replaces this with its own language detection.
get_lang: Callable[[], str] = lambda: "en"  # noqa: E731


def err(msg: str, status: int = 400):
    return jsonify(error=translate(msg, get_lang())), status


def api(fn):
    """Turn ToolError into a 400 with a translated message, and bugs into a logged 500."""
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        try:
            return fn(*a, **kw)
        except ToolError as exc:
            return err(str(exc))
        except Exception:
            log.exception("%s failed", request.path)
            return err("Something went wrong while processing the file. Check the server console.", 500)
    return wrapper


def owner() -> str:
    info = g.get("user")
    return info["user"] if info else ""


def save_upload(up, folder: Path, accept: list[str] | None = None) -> Path:
    original = Path((up.filename or "file").replace("\\", "/")).name
    ext = Path(original).suffix.lower()
    if accept and ext not in accept:
        raise ToolError(f"{original}: unsupported file type. Allowed: {', '.join(accept)}")
    stem = Path(original).stem.strip() or secure_filename(original) or "file"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{stem}{ext}"
    up.save(path)
    return path


def uploads(name: str = "files") -> list:
    return [f for f in request.files.getlist(name) if f and f.filename]


def workdir() -> Path:
    return Path(tempfile.mkdtemp(prefix="localwow-"))


_json_lock = threading.Lock()


def load_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save_json(path: Path, data: Any) -> None:
    """Write atomically so a crash never leaves half a file."""
    with _json_lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, path)


HOST_RE = re.compile(r"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62})?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62})?)*\.?$")
IP6_RE = re.compile(r"^[0-9A-Fa-f:.%a-zA-Z0-9]+$")


def clean_host(host: str) -> str:
    """A host name or IP that is safe to hand to ping, traceroute and friends."""
    import ipaddress

    host = (host or "").strip()
    host = re.sub(r"^[a-z][a-z0-9+.-]*://", "", host, flags=re.I).split("/")[0]
    if host.startswith("[") and "]" in host:
        host = host[1:host.index("]")]
    elif host.count(":") == 1:
        host = host.split(":")[0]
    if not host:
        raise ToolError("Please enter a host name or IP address.")
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        pass
    if host.startswith("-") or not HOST_RE.match(host):
        raise ToolError("That is not a valid host name or IP address.")
    return host


def human_size(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} PB"


# ---------------------------------------------------------------------------
# Background jobs with progress, for work that takes longer than a request should.
# ---------------------------------------------------------------------------
import secrets  # noqa: E402
import time  # noqa: E402

_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def start_job(kind: str, fn: Callable[[dict], Any]) -> str:
    """Run fn(job) in a thread. fn may update job["progress"] (0..1) and job["note"], and should
    check job["cancel"]. Its return value becomes job["result"]."""
    jid = secrets.token_urlsafe(12)
    job = {"id": jid, "kind": kind, "owner": owner(), "progress": 0.0, "note": "", "done": False, "error": "",
           "result": None, "cancel": False, "t": time.time()}
    with _jobs_lock:
        for k in [k for k, j in _jobs.items() if j["done"] and time.time() - j["t"] > 3600]:
            del _jobs[k]
        _jobs[jid] = job

    def run():
        try:
            job["result"] = fn(job)
        except ToolError as exc:
            job["error"] = str(exc)
        except Exception as exc:  # noqa: BLE001
            log.exception("Job %s failed", kind)
            job["error"] = f"Something went wrong: {exc}"
        finally:
            job["done"], job["t"] = True, time.time()

    threading.Thread(target=run, daemon=True, name=f"job-{kind}").start()
    return jid


def job_json(jid: str, kind: str):
    job = _jobs.get(jid)
    if not job or job["kind"] != kind or job["owner"] != owner():
        return err("This job was not found. It may have expired.", 404)
    return jsonify(progress=round(job["progress"], 3), note=translate(job["note"], get_lang()) if job["note"] else "",
                   done=job["done"], error=translate(job["error"], get_lang()) if job["error"] else "",
                   result=job["result"] if job["done"] else None)


def cancel_job(jid: str) -> None:
    job = _jobs.get(jid)
    if job and job["owner"] == owner():
        job["cancel"] = True
