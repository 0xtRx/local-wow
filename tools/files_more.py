"""File tools, batch 6: an encrypted file vault (encrypted in the browser), folder compare and
sync, a large file finder and a checksum library for ISO and disk images."""
from __future__ import annotations

import fnmatch
import hashlib
import os
import re
import shutil
import threading
import time
import urllib.request
import uuid
from pathlib import Path

from flask import Blueprint, Response, jsonify, request, send_file

from . import host_tools
from .host_tools import HOST_TOOLS, cfg, need_changes, roots, safe_path
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, cancel_job, job_json, load_json, owner, save_json, start_job

bp = Blueprint("files_more", __name__)

HOST_TOOLS.update({"folder-compare": "files", "large-file-finder": "disks", "iso-library": "files"})


# ---------------------------------------------------------------------------
# Encrypted file vault. The browser encrypts names and contents with a key derived from the
# passphrase; the server only ever sees random ids, sizes and ciphertext.
# ---------------------------------------------------------------------------
VAULT_DIR = DATA_DIR / "vault"
VAULT_MAX = 4 * 1024 ** 3
_vault_lock = threading.Lock()


def _vdir() -> Path:
    who = owner() or "_shared"
    return VAULT_DIR / hashlib.sha256(who.encode()).hexdigest()[:16]


def _vindex() -> dict:
    return load_json(_vdir() / "index.json", {"salt": "", "check": "", "items": []})


@bp.get("/api/x/file-vault/index")
@api
def vault_index():
    d = _vindex()
    return jsonify(salt=d["salt"], check=d["check"], items=d["items"], used=sum(i["size"] for i in d["items"]))


@bp.post("/api/x/file-vault/init")
@api
def vault_init():
    salt, check = request.form.get("salt", ""), request.form.get("check", "")
    if request.form.get("reset") == "1" and not salt:  # forgot the passphrase: wipe everything
        with _vault_lock:
            shutil.rmtree(_vdir(), ignore_errors=True)
        return jsonify(ok=True)
    if not re.fullmatch(r"[A-Za-z0-9+/=]{16,200}", salt) or not re.fullmatch(r"[A-Za-z0-9+/=]{16,2000}", check):
        raise ToolError("Unknown entry.")
    with _vault_lock:
        d = _vindex()
        if d["salt"] and d["items"] and request.form.get("reset") != "1":
            raise ToolError("This vault already has a passphrase.")
        if request.form.get("reset") == "1":
            shutil.rmtree(_vdir(), ignore_errors=True)
            d = {"items": []}
        d.update(salt=salt, check=check)
        _vdir().mkdir(parents=True, exist_ok=True)
        save_json(_vdir() / "index.json", d)
    return jsonify(ok=True)


@bp.post("/api/x/file-vault/upload")
@api
def vault_upload():
    f = request.files.get("blob")
    meta = request.form.get("meta", "")
    if not f or not re.fullmatch(r"[A-Za-z0-9+/=]{16,20000}", meta):
        raise ToolError("Unknown entry.")
    vid = uuid.uuid4().hex
    path = _vdir() / f"{vid}.bin"
    path.parent.mkdir(parents=True, exist_ok=True)
    f.save(path)
    size = path.stat().st_size
    with _vault_lock:
        d = _vindex()
        if sum(i["size"] for i in d["items"]) + size > VAULT_MAX:
            path.unlink(missing_ok=True)
            raise ToolError("The vault is full (4 GB).")
        d["items"].append({"id": vid, "meta": meta, "size": size, "created": int(time.time())})
        save_json(_vdir() / "index.json", d)
    return jsonify(id=vid)


@bp.get("/api/x/file-vault/blob/<vid>")
@api
def vault_blob(vid):
    if not re.fullmatch(r"[0-9a-f]{32}", vid) or not (_vdir() / f"{vid}.bin").exists():
        raise ToolError("Unknown entry.")
    return send_file(_vdir() / f"{vid}.bin", mimetype="application/octet-stream")


@bp.post("/api/x/file-vault/delete")
@api
def vault_delete():
    vid = request.form.get("id", "")
    with _vault_lock:
        d = _vindex()
        d["items"] = [i for i in d["items"] if i["id"] != vid]
        save_json(_vdir() / "index.json", d)
    if re.fullmatch(r"[0-9a-f]{32}", vid):
        (_vdir() / f"{vid}.bin").unlink(missing_ok=True)
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Folder compare and sync
# ---------------------------------------------------------------------------
_cmp_results: dict[str, dict] = {}


def _listing(root: Path, job: dict | None, ignore: list[str]) -> dict[str, tuple[int, float]]:
    out = {}
    for dp, dns, fns in os.walk(root):
        if job and job["cancel"]:
            raise ToolError("Cancelled.")
        dns[:] = [d for d in dns if d != ".localwow-trash" and not any(fnmatch.fnmatch(d, p) for p in ignore)]
        for fn in fns:
            if any(fnmatch.fnmatch(fn, p) for p in ignore):
                continue
            p = os.path.join(dp, fn)
            try:
                st = os.stat(p, follow_symlinks=False)
            except OSError:
                continue
            out[os.path.relpath(p, root)] = (st.st_size, st.st_mtime)
        if job:
            job["note"] = f"{len(out):,} files"
    return out


def _hash(p: Path, job: dict | None = None) -> str:
    h = hashlib.blake2b(digest_size=20)
    with open(p, "rb") as f:
        while chunk := f.read(1 << 20):
            if job and job["cancel"]:
                raise ToolError("Cancelled.")
            h.update(chunk)
    return h.hexdigest()


def compare_folders(a: Path, b: Path, content: bool = False, ignore: list[str] | None = None, job: dict | None = None) -> dict:
    ignore = ignore or []
    la, lb = _listing(a, job, ignore), _listing(b, job, ignore)
    only_a = sorted(set(la) - set(lb))
    only_b = sorted(set(lb) - set(la))
    differ, same = [], 0
    both = sorted(set(la) & set(lb))
    for i, rel in enumerate(both):
        (sa, ma), (sb, mb) = la[rel], lb[rel]
        diff = sa != sb or (not content and abs(ma - mb) > 2)
        if content and sa == sb:
            if job:
                job["progress"] = i / max(1, len(both))
                job["note"] = f"Comparing contents: {rel}"
            diff = _hash(a / rel, job) != _hash(b / rel, job)
        if diff:
            differ.append({"path": rel, "size_a": sa, "size_b": sb, "mtime_a": int(ma), "mtime_b": int(mb),
                           "newer": "a" if ma > mb + 2 else "b" if mb > ma + 2 else ""})
        else:
            same += 1
    f = lambda rels, lst: [{"path": r, "size": lst[r][0], "mtime": int(lst[r][1])} for r in rels]  # noqa: E731
    return {"a": str(a), "b": str(b), "only_a": f(only_a, la)[:20000], "only_b": f(only_b, lb)[:20000], "differ": differ[:20000],
            "same": same, "content": content}


@bp.post("/api/x/folder-compare/start")
@api
def fc_start():
    a, b = safe_path(request.form.get("a", "")), safe_path(request.form.get("b", ""))
    if not a.is_dir() or not b.is_dir():
        raise ToolError("Please choose two folders.")
    if a == b or a in b.parents or b in a.parents:
        raise ToolError("Choose two separate folders (one is inside the other).")
    content = request.form.get("content") == "1"
    ignore = [x.strip() for x in request.form.get("ignore", "").split(",") if x.strip()]

    def work(job):
        r = compare_folders(a, b, content, ignore, job)
        _cmp_results[job["id"]] = r
        return r
    return jsonify(job=start_job("folder-compare", work))


@bp.get("/api/x/folder-compare/job/<jid>")
def fc_job(jid):
    return job_json(jid, "folder-compare")


@bp.post("/api/x/folder-compare/job/<jid>/cancel")
def fc_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


@bp.post("/api/x/folder-compare/sync")
@api
def fc_sync():
    """Copy files between the two compared folders: items = [{path, dir: 'a2b'|'b2a'|'del_a'|'del_b'}]."""
    import json

    need_changes()
    r = _cmp_results.get(request.form.get("job", ""))
    if not r:
        raise ToolError("Run the comparison again first.")
    a, b = safe_path(r["a"]), safe_path(r["b"])
    known = {x["path"] for k in ("only_a", "only_b", "differ") for x in r[k]}
    done = 0
    for it in json.loads(request.form.get("items", "[]"))[:20000]:
        rel, d = it.get("path", ""), it.get("dir")
        if rel not in known or ".." in Path(rel).parts:
            continue
        src, dst = (a / rel, b / rel) if d == "a2b" else (b / rel, a / rel) if d == "b2a" else (None, None)
        if src:
            safe_path(str(dst.parent), must_exist=False)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        elif d in ("del_a", "del_b"):
            target = (a if d == "del_a" else b) / rel
            root = next(x for x in roots() if x == target or x in target.parents)
            trash = root / ".localwow-trash" / target.relative_to(root)
            trash.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(target), trash)
        else:
            continue
        done += 1
    return jsonify(done=done)


# ---------------------------------------------------------------------------
# Large file finder
# ---------------------------------------------------------------------------
def find_large(root: Path, min_size: int, older_days: int = 0, exts: list[str] | None = None, name: str = "",
               job: dict | None = None, limit: int = 5000) -> dict:
    cutoff = time.time() - older_days * 86400 if older_days else None
    exts = [e.lower().lstrip(".") for e in (exts or []) if e]
    found, scanned, total = [], 0, 0
    for dp, dns, fns in os.walk(root):
        if job and job["cancel"]:
            raise ToolError("Cancelled.")
        dns[:] = [d for d in dns if d != ".localwow-trash" and not os.path.ismount(os.path.join(dp, d))]
        for fn in fns:
            scanned += 1
            p = os.path.join(dp, fn)
            try:
                st = os.stat(p, follow_symlinks=False)
            except OSError:
                continue
            if st.st_size < min_size or (cutoff and st.st_mtime > cutoff):
                continue
            if exts and fn.rsplit(".", 1)[-1].lower() not in exts:
                continue
            if name and name.lower() not in fn.lower():
                continue
            found.append({"path": os.path.relpath(p, root), "size": st.st_size, "mtime": int(st.st_mtime), "atime": int(st.st_atime)})
            total += st.st_size
        if job and scanned % 2000 < len(fns):
            job["note"] = f"{scanned:,} files checked, {len(found):,} found"
    found.sort(key=lambda f: -f["size"])
    return {"root": str(root), "files": found[:limit], "count": len(found), "total": total, "scanned": scanned}


@bp.post("/api/x/large-file-finder/search")
@api
def lf_search():
    root = safe_path(request.form.get("path", ""))
    if not root.is_dir():
        raise ToolError("This folder does not exist.")
    min_size = int(float(request.form.get("min_mb") or 100) * 1024 * 1024)
    older = int(request.form.get("older_days") or 0)
    exts = [e.strip() for e in re.split(r"[,\s]+", request.form.get("exts", "")) if e.strip()]
    name = request.form.get("name", "").strip()
    return jsonify(job=start_job("large-file-finder", lambda job: find_large(root, min_size, older, exts, name, job)))


@bp.get("/api/x/large-file-finder/job/<jid>")
def lf_job(jid):
    return job_json(jid, "large-file-finder")


@bp.post("/api/x/large-file-finder/remove")
@api
def lf_remove():
    import json

    need_changes()
    removed, freed = host_tools.remove_paths(json.loads(request.form.get("paths", "[]")), request.form.get("mode", "trash"))
    return jsonify(removed=removed, freed=freed)


# ---------------------------------------------------------------------------
# ISO / disk image checksum library
# ---------------------------------------------------------------------------
IMAGE_EXT = (".iso", ".img", ".img.xz", ".img.gz", ".img.zst", ".raw", ".qcow2", ".vmdk", ".vdi", ".vhd", ".vhdx", ".dmg", ".wim", ".esd", ".ova", ".xz")
HASH_CACHE = DATA_DIR / "iso-hashes.json"
_hash_lock = threading.Lock()


def _cache() -> dict:
    return load_json(HASH_CACHE, {"files": {}, "expected": {}})


def _sidecar_sums(folder: Path) -> dict[str, str]:
    """Read SHA256SUMS, *.sha256 and similar files next to the images: {file name: hash}."""
    out = {}
    for p in folder.iterdir():
        n = p.name.lower()
        if not p.is_file() or p.stat().st_size > 2_000_000 or not (("sha256" in n or "sha512" in n or "checksum" in n or n.endswith((".sha", ".sum")))):
            continue
        try:
            text = p.read_text(errors="replace")
        except OSError:
            continue
        out.update(parse_sums(text, default_name=p.name.rsplit(".", 1)[0]))
    return out


def parse_sums(text: str, default_name: str = "") -> dict[str, str]:
    """GNU style (hash  name / hash *name), BSD style (SHA256 (name) = hash) or a bare hash."""
    out = {}
    for line in text.splitlines():
        line = line.strip()
        m = re.match(r"^SHA(?:256|512) \((.+)\) = ([0-9a-fA-F]{64,128})$", line)
        if m:
            out[Path(m.group(1)).name] = m.group(2).lower()
            continue
        m = re.match(r"^([0-9a-fA-F]{64}|[0-9a-fA-F]{128})\s+\*?(.+)$", line)
        if m:
            out[Path(m.group(2).strip()).name] = m.group(1).lower()
            continue
        m = re.fullmatch(r"([0-9a-fA-F]{64}|[0-9a-fA-F]{128})", line)
        if m and default_name:
            out[default_name] = m.group(1).lower()
    return out


@bp.post("/api/x/iso-library/list")
@api
def iso_list():
    folder = safe_path(request.form.get("path", ""))
    if not folder.is_dir():
        raise ToolError("This folder does not exist.")
    cache = _cache()
    items, sums_by_dir = [], {}
    for dp, dns, fns in os.walk(folder):
        dns[:] = [d for d in dns if d != ".localwow-trash"]
        for fn in fns:
            if not fn.lower().endswith(IMAGE_EXT):
                continue
            p = Path(dp) / fn
            st = p.stat()
            c = cache["files"].get(str(p))
            fresh = c and c["size"] == st.st_size and int(c["mtime"]) == int(st.st_mtime)
            if dp not in sums_by_dir:
                sums_by_dir[dp] = _sidecar_sums(Path(dp))
            exp = cache["expected"].get(str(p)) or sums_by_dir[dp].get(fn)
            h = c if fresh else {}
            status = ""
            if exp and (h.get("sha256") or h.get("sha512")):
                status = "ok" if exp in (h.get("sha256"), h.get("sha512")) else "bad"
            items.append({"path": str(p), "rel": str(p.relative_to(folder)), "size": st.st_size, "mtime": int(st.st_mtime),
                          "sha256": h.get("sha256", ""), "sha512": h.get("sha512", ""), "hashed": h.get("time", 0), "expected": exp or "",
                          "expected_src": "manual" if cache["expected"].get(str(p)) else ("file" if exp else ""), "status": status,
                          "note": cache.get("notes", {}).get(str(p), "")})
        if len(items) > 2000:
            break
    items.sort(key=lambda i: i["rel"].lower())
    return jsonify(items=items, can_change=cfg()["allow_changes"])


@bp.post("/api/x/iso-library/hash")
@api
def iso_hash():
    import json

    paths = [safe_path(p) for p in json.loads(request.form.get("paths", "[]"))[:200]]
    algo = "sha512" if request.form.get("algo") == "sha512" else "sha256"

    def work(job):
        total = sum(p.stat().st_size for p in paths) or 1
        done = 0
        for p in paths:
            st = p.stat()
            h = hashlib.new(algo)
            with open(p, "rb") as f:
                while chunk := f.read(4 << 20):
                    if job["cancel"]:
                        raise ToolError("Cancelled.")
                    h.update(chunk)
                    done += len(chunk)
                    job["progress"] = done / total
                    job["note"] = p.name
            with _hash_lock:
                c = _cache()
                e = c["files"].get(str(p)) or {}
                if e.get("size") != st.st_size or int(e.get("mtime", 0)) != int(st.st_mtime):
                    e = {}
                e.update(size=st.st_size, mtime=st.st_mtime, time=int(time.time()), **{algo: h.hexdigest()})
                c["files"][str(p)] = e
                save_json(HASH_CACHE, c)
        return {"ok": True}
    return jsonify(job=start_job("iso-library", work))


@bp.get("/api/x/iso-library/job/<jid>")
def iso_job(jid):
    return job_json(jid, "iso-library")


@bp.post("/api/x/iso-library/job/<jid>/cancel")
def iso_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


@bp.post("/api/x/iso-library/expected")
@api
def iso_expected():
    """Set the expected checksum: a pasted hash or SHA256SUMS text, or the address of a checksum file."""
    p = safe_path(request.form.get("path", ""))
    text, url = request.form.get("text", "").strip(), request.form.get("url", "").strip()
    if url:
        if not re.match(r"^https?://", url):
            raise ToolError("Enter an address like https://example.com.")
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "LocalWOW"}), timeout=20) as r:
                text = r.read(2_000_000).decode("utf-8", "replace")
        except Exception as exc:  # noqa: BLE001
            raise ToolError(f"The site is not reachable: {getattr(exc, 'reason', exc)}")
    sums = parse_sums(text, default_name=p.name)
    exp = sums.get(p.name) or (next(iter(sums.values())) if len(sums) == 1 else "")
    if text and not exp:
        raise ToolError("No checksum for this file was found in the text.")
    with _hash_lock:
        c = _cache()
        if exp:
            c["expected"][str(p)] = exp
        else:
            c["expected"].pop(str(p), None)
        if "note" in request.form:
            c.setdefault("notes", {})[str(p)] = request.form["note"][:200]
        save_json(HASH_CACHE, c)
    return jsonify(expected=exp)


# ---------------------------------------------------------------------------
for slug, cat, name, group, icon, desc, long in [
    ("file-vault", "security", "Encrypted File Vault", "Encryption", "lock", "Keep files on the server, encrypted with your passphrase",
     "Files and their names are encrypted in your browser (AES-256-GCM) before upload. The server only stores scrambled data, "
     "so without the passphrase nobody can open them, not even an admin. Up to 4 GB."),
    ("folder-compare", "server", "Folder Compare & Sync", "Files", "split", "Compare two folders and copy what is missing or newer",
     "Finds files that exist on one side only, and files that differ by size, date or content. Copy them over in either "
     "direction, or move extra files to a trash folder. Works on folders inside the allowed folders."),
    ("large-file-finder", "server", "Large File Finder", "Files", "search", "Find big and old files that fill up your disk",
     "Filter by size, age, file type and name. Sort the list, then move files to a trash folder or delete them."),
    ("iso-library", "server", "ISO & Image Checksum Library", "Files", "hash", "Keep your ISO and disk images verified with checksums",
     "Lists all ISO, IMG, QCOW2 and other images in a folder, calculates SHA-256 or SHA-512 once and compares them with "
     "SHA256SUMS files next to them, pasted checksums or the checksum address of the download page."),
]:
    register(Tool(slug, name, cat, desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long))
