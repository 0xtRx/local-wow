"""Files: drop folder with expiring links, Pastebin, create and open archives."""
from __future__ import annotations

import bz2
import gzip
import lzma
import os
import re
import secrets
import shutil
import subprocess
import tarfile
import threading
import time
import zipfile
from pathlib import Path

from flask import Blueprint, abort, jsonify, render_template, request, send_file
from werkzeug.security import check_password_hash, generate_password_hash

from . import background
from .registry import Option, Tool, ToolError, register
from .webutil import DATA_DIR, api, human_size, load_json, owner, save_json, save_upload, uploads, workdir

bp = Blueprint("share_tools", __name__)

DROP_DIR = DATA_DIR / "drop"
DROP_META = DATA_DIR / "drop.json"
PASTE_DIR = DATA_DIR / "pastes"
EXPIRY = {"1h": 3600, "1d": 86400, "7d": 7 * 86400, "30d": 30 * 86400, "never": 0}
_lock = threading.Lock()


def _admin() -> bool:
    from flask import g

    return g.get("allowed") is None or g.get("is_admin", False)


def _expires(key: str, default: str = "1d") -> int:
    secs = EXPIRY.get(key, EXPIRY[default])
    return int(time.time()) + secs if secs else 0


def _expired(item: dict) -> bool:
    if item.get("expires") and item["expires"] < time.time():
        return True
    return bool(item.get("max_downloads") and item.get("downloads", 0) >= item["max_downloads"])


# ---------------------------------------------------------------------------
# Drop folder
# ---------------------------------------------------------------------------
def _drops() -> dict:
    return load_json(DROP_META, {})


def _public(d: dict, mine: bool) -> dict:
    out = {k: d.get(k) for k in ("id", "name", "size", "created", "expires", "max_downloads", "downloads", "note", "by")}
    out["password"] = bool(d.get("password"))
    out["mine"] = mine
    out["url"] = f"/d/{d['id']}"
    return out


@bp.post("/api/x/file-drop/upload")
@api
def drop_upload():
    ups = uploads()
    if not ups:
        raise ToolError("Please choose at least one file.")
    f = request.form
    pw = f.get("password", "")
    maxd = max(0, min(int(f.get("max_downloads", 0) or 0), 1000))
    out = []
    with _lock:
        data = _drops()
        for up in ups[:100]:
            did = secrets.token_urlsafe(9)
            path = save_upload(up, DROP_DIR / did)
            item = {"id": did, "name": path.name, "size": path.stat().st_size, "created": int(time.time()),
                    "expires": _expires(f.get("expires", "1d")), "password": generate_password_hash(pw) if pw else "",
                    "max_downloads": maxd, "downloads": 0, "note": f.get("note", "")[:300], "owner": owner(), "by": owner()}
            data[did] = item
            out.append(_public(item, True))
        save_json(DROP_META, data)
    return jsonify(files=out)


@bp.get("/api/x/file-drop/list")
@api
def drop_list():
    me = owner()
    items = [_public(d, d.get("owner", "") == me) for d in _drops().values() if not _expired(d)]
    items.sort(key=lambda x: -x["created"])
    return jsonify(files=items)


@bp.post("/api/x/file-drop/delete")
@api
def drop_delete():
    did = request.form.get("id", "")
    with _lock:
        data = _drops()
        d = data.get(did)
        if not d:
            raise ToolError("This file was not found. It may have expired.")
        if d.get("owner", "") != owner() and not _admin():
            raise ToolError("Only the person who shared the file can delete it.")
        data.pop(did)
        save_json(DROP_META, data)
    shutil.rmtree(DROP_DIR / did, ignore_errors=True)
    return jsonify(ok=True)


@background.every(600, "share-cleanup")
def cleanup() -> None:
    with _lock:
        data = _drops()
        gone = [k for k, d in data.items() if _expired(d)]
        for k in gone:
            data.pop(k)
            shutil.rmtree(DROP_DIR / k, ignore_errors=True)
        if gone:
            save_json(DROP_META, data)
        if DROP_DIR.is_dir():  # files whose entry is missing
            for sub in DROP_DIR.iterdir():
                if sub.name not in data:
                    shutil.rmtree(sub, ignore_errors=True)
    if PASTE_DIR.is_dir():
        for p in PASTE_DIR.glob("*.json"):
            item = load_json(p, None)
            if not item or _expired(item):
                p.unlink(missing_ok=True)
    for d in Path(OPEN_DIR).glob("*") if OPEN_DIR.is_dir() else []:
        if time.time() - d.stat().st_mtime > 3600:
            shutil.rmtree(d, ignore_errors=True)


@bp.route("/d/<did>", methods=["GET", "POST"])
def drop_page(did: str):
    d = _drops().get(did)
    if not d or _expired(d):
        return render_template("share/gone.html"), 404
    error = ""
    ok = not d.get("password")
    if request.method == "POST" and d.get("password"):
        ok = check_password_hash(d["password"], request.form.get("password", ""))
        error = "" if ok else "Wrong password."
    token = ""
    if ok:
        token = secrets.token_urlsafe(16)
        _tokens[token] = (did, time.time())
    return render_template("share/drop.html", item=d, size=human_size(d["size"]), unlocked=ok, error=error, token=token)


_tokens: dict[str, tuple[str, float]] = {}


@bp.get("/d/<did>/file")
def drop_file(did: str):
    with _lock:
        data = _drops()
        d = data.get(did)
        if not d or _expired(d):
            abort(404)
        if d.get("password"):
            tok = _tokens.get(request.args.get("t", ""))
            if not tok or tok[0] != did or time.time() - tok[1] > 3600:
                abort(403)
        path = DROP_DIR / did / d["name"]
        if not path.is_file():
            abort(404)
        d["downloads"] = d.get("downloads", 0) + 1
        save_json(DROP_META, data)
    return send_file(path, as_attachment=request.args.get("view") != "1", download_name=d["name"], conditional=True)


# ---------------------------------------------------------------------------
# Pastebin
# ---------------------------------------------------------------------------
PASTE_LANGS = [("auto", "Detect automatically"), ("text", "Plain text"), ("bash", "Bash / Shell"), ("python", "Python"),
               ("javascript", "JavaScript"), ("typescript", "TypeScript"), ("json", "JSON"), ("yaml", "YAML"), ("html", "HTML"),
               ("css", "CSS"), ("sql", "SQL"), ("php", "PHP"), ("java", "Java"), ("csharp", "C#"), ("c", "C"), ("cpp", "C++"),
               ("go", "Go"), ("rust", "Rust"), ("powershell", "PowerShell"), ("batch", "Batch"), ("ini", "INI / .env"),
               ("nginx", "Nginx"), ("docker", "Dockerfile"), ("xml", "XML"), ("markdown", "Markdown"), ("diff", "Diff"), ("toml", "TOML")]


def _paste_path(pid: str) -> Path:
    if not re.fullmatch(r"[\w-]{6,30}", pid):
        abort(404)
    return PASTE_DIR / f"{pid}.json"


def highlight(text: str, lang: str) -> tuple[str, str]:
    from pygments import highlight as hl
    from pygments.formatters import HtmlFormatter
    from pygments.lexers import TextLexer, get_lexer_by_name, guess_lexer
    from pygments.util import ClassNotFound

    try:
        if lang == "auto":
            lexer = guess_lexer(text[:20000])
            if lexer.analyse_text(text[:20000]) < 0.1:
                lexer = TextLexer()
        else:
            lexer = get_lexer_by_name(lang)
    except ClassNotFound:
        lexer = TextLexer()
    html = hl(text, lexer, HtmlFormatter(cssclass="hl", linenos="table", lineanchors="L", anchorlinenos=True, wrapcode=True))
    return html, lexer.name


@bp.post("/api/x/pastebin/create")
@api
def paste_create():
    f = request.form
    text = f.get("text", "")
    if not text.strip():
        raise ToolError("The paste is empty.")
    if len(text.encode()) > 5 * 1024 * 1024:
        raise ToolError("A paste can be up to 5 MB.")
    pid = secrets.token_urlsafe(6)
    pw = f.get("password", "")
    item = {"id": pid, "title": f.get("title", "")[:120], "text": text, "lang": f.get("lang", "auto") if f.get("lang") in dict(PASTE_LANGS) else "auto",
            "created": int(time.time()), "expires": _expires(f.get("expires", "7d"), "7d"), "burn": f.get("burn") == "on",
            "password": generate_password_hash(pw) if pw else "", "owner": owner(), "listed": f.get("listed") == "on", "views": 0}
    PASTE_DIR.mkdir(parents=True, exist_ok=True)
    save_json(_paste_path(pid), item)
    return jsonify(id=pid, url=f"/p/{pid}")


@bp.get("/api/x/pastebin/list")
@api
def paste_list():
    me, out = owner(), []
    if PASTE_DIR.is_dir():
        for p in PASTE_DIR.glob("*.json"):
            it = load_json(p, None)
            if not it or _expired(it) or not (it.get("listed") or (me and it.get("owner") == me)):
                continue
            out.append({"id": it["id"], "title": it.get("title") or it["text"].strip().splitlines()[0][:60], "lang": it["lang"],
                        "created": it["created"], "expires": it["expires"], "burn": it["burn"], "password": bool(it["password"]),
                        "lines": it["text"].count("\n") + 1, "mine": it.get("owner") == me, "url": f"/p/{it['id']}"})
    out.sort(key=lambda x: -x["created"])
    return jsonify(pastes=out[:200], langs=PASTE_LANGS)


@bp.post("/api/x/pastebin/delete")
@api
def paste_delete():
    p = _paste_path(request.form.get("id", ""))
    it = load_json(p, None)
    if not it:
        raise ToolError("This paste was not found. It may have expired.")
    if it.get("owner", "") != owner() and not _admin():
        raise ToolError("Only the person who created the paste can delete it.")
    p.unlink(missing_ok=True)
    return jsonify(ok=True)


@bp.route("/p/<pid>", methods=["GET", "POST"])
def paste_page(pid: str):
    path = _paste_path(pid)
    it = load_json(path, None)
    if not it or _expired(it):
        return render_template("share/gone.html"), 404
    error, unlocked = "", not it["password"]
    if request.method == "POST" and it["password"]:
        unlocked = check_password_hash(it["password"], request.form.get("password", ""))
        error = "" if unlocked else "Wrong password."
    # burn-after-reading pastes are only shown after a click, so link previews don't destroy them
    reveal = not it["burn"] or (request.method == "POST" and request.form.get("reveal") == "1")
    html = lang_name = ""
    if unlocked and reveal:
        html, lang_name = highlight(it["text"], it["lang"])
        it["views"] = it.get("views", 0) + 1
        if it["burn"]:
            path.unlink(missing_ok=True)
        else:
            save_json(path, it)
    from pygments.formatters import HtmlFormatter

    css = HtmlFormatter(style="github-dark").get_style_defs(".hl") + "\n" + \
        "\n".join(f'[data-theme="light"] {r}' for r in HtmlFormatter(style="friendly").get_style_defs(".hl").splitlines() if r.startswith("."))
    return render_template("share/paste.html", item=it, html=html, lang_name=lang_name, unlocked=unlocked, reveal=reveal,
                           error=error, css=css, raw_text=it["text"] if unlocked and reveal else "")


@bp.post("/p/<pid>/raw")
def paste_raw(pid: str):
    it = load_json(_paste_path(pid), None)
    if not it or _expired(it) or it["burn"]:
        abort(404)
    if it["password"] and not check_password_hash(it["password"], request.form.get("password", "")):
        abort(403)
    return it["text"], 200, {"Content-Type": "text/plain; charset=utf-8"}


@bp.get("/p/<pid>/raw")
def paste_raw_get(pid: str):
    it = load_json(_paste_path(pid), None)
    if not it or _expired(it) or it["burn"] or it["password"]:
        abort(404)
    return it["text"], 200, {"Content-Type": "text/plain; charset=utf-8"}


# ---------------------------------------------------------------------------
# Archives
# ---------------------------------------------------------------------------
EXTRACT_LIMIT = int(float(os.environ.get("EXTRACT_LIMIT_GB", "20")) * 1024 ** 3)
MAX_ENTRIES = 200_000
ARCHIVE_EXT = [".zip", ".7z", ".tar", ".gz", ".tgz", ".bz2", ".tbz", ".tbz2", ".xz", ".txz", ".rar", ".jar", ".apk", ".cbz", ".epub", ".docx", ".xlsx", ".pptx", ".odt"]
OPEN_DIR = Path(os.environ.get("TMPDIR", "/tmp")) / "localwow-archives"


def _unique(name: str, used: set[str]) -> str:
    base, ext = os.path.splitext(name)
    n, out = 1, name
    while out.lower() in used:
        n += 1
        out = f"{base} ({n}){ext}"
    used.add(out.lower())
    return out


def create_archive(files, opts, outdir):
    fmt = opts["format"]
    name = re.sub(r'[\\/:*?"<>|]+', "_", (opts.get("name") or "").strip()) or (files[0].stem if len(files) == 1 else "archive")
    used: set[str] = set()
    arcnames = [_unique(f.name, used) for f in files]
    out = outdir / f"{name}.{fmt}"
    level = opts.get("level", "normal")
    if fmt == "zip":
        lvl = {"store": 0, "fast": 1, "normal": 6, "max": 9}[level]
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED if lvl == 0 else zipfile.ZIP_DEFLATED, compresslevel=lvl or None, allowZip64=True) as zf:
            for f, a in zip(files, arcnames):
                zf.write(f, a)
    elif fmt == "7z":
        import py7zr

        lvl = {"store": 0, "fast": 1, "normal": 5, "max": 9}[level]
        filters = [{"id": py7zr.FILTER_COPY}] if lvl == 0 else [{"id": py7zr.FILTER_LZMA2, "preset": lvl}]
        pw = opts.get("password") or None
        if pw:
            filters = filters + [{"id": py7zr.FILTER_CRYPTO_AES256_SHA256}]
        with py7zr.SevenZipFile(out, "w", filters=filters, password=pw, header_encryption=bool(pw)) as z:
            for f, a in zip(files, arcnames):
                z.write(f, a)
    else:
        mode = {"tar.gz": "w:gz", "tar.xz": "w:xz", "tar.bz2": "w:bz2", "tar": "w"}[fmt]
        kw = {} if fmt == "tar" else {"preset": {"store": 0, "fast": 1, "normal": 6, "max": 9}[level]} if fmt == "tar.xz" \
            else {"compresslevel": {"store": 1, "fast": 1, "normal": 6, "max": 9}[level]}
        with tarfile.open(out, mode, **kw) as tf:
            for f, a in zip(files, arcnames):
                tf.add(str(f), a)
    return [out]


def _check_member(name: str) -> str:
    name = name.replace("\\", "/")
    parts = [p for p in name.split("/") if p not in ("", ".")]
    if not parts or ".." in parts or name.startswith("/") or re.match(r"^[A-Za-z]:", name):
        raise ToolError(f"The archive contains an unsafe path: {name}")
    return "/".join(parts)


def extract_archive(path: Path, dest: Path, password: str = "") -> None:
    """Extract safely: no paths outside dest, no links, a size limit against zip bombs."""
    dest.mkdir(parents=True, exist_ok=True)
    low = path.name.lower()
    pw = password or None
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ENTRIES or sum(i.file_size for i in infos) > EXTRACT_LIMIT:
                raise ToolError("The archive is too big to unpack here.")
            for i in infos:
                if i.is_dir():
                    continue
                rel = _check_member(i.filename)
                target = dest / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                try:
                    with zf.open(i, pwd=pw.encode() if pw else None) as src, open(target, "wb") as dst:
                        shutil.copyfileobj(src, dst, 1024 * 1024)
                except RuntimeError as exc:
                    if "password" in str(exc).lower() or "encrypted" in str(exc).lower():
                        raise ToolError("This archive is password protected. Enter the password." if not pw else "Wrong password.")
                    raise
                except NotImplementedError:
                    raise ToolError("This ZIP uses an encryption that can't be opened here (AES). Try 7-Zip.")
        return
    if low.endswith(".7z"):
        import py7zr

        try:
            with py7zr.SevenZipFile(path, "r", password=pw) as z:
                if z.needs_password() and not pw:
                    raise ToolError("This archive is password protected. Enter the password.")
                info = z.list()
                if len(info) > MAX_ENTRIES or sum(i.uncompressed or 0 for i in info) > EXTRACT_LIMIT:
                    raise ToolError("The archive is too big to unpack here.")
                for i in info:
                    _check_member(i.filename)
                z.extractall(dest)
        except py7zr.exceptions.PasswordRequired:
            raise ToolError("This archive is password protected. Enter the password.")
        except ToolError:
            raise
        except (py7zr.exceptions.Bad7zFile, lzma.LZMAError, TypeError, ValueError, KeyError, EOFError) as exc:
            # a wrong password garbles the encrypted header, which py7zr reports in many ways
            raise ToolError("Wrong password." if pw else f"The 7z file is damaged: {exc}")
        return
    try:
        is_tar = tarfile.is_tarfile(path)
    except OSError:
        is_tar = False
    if is_tar:
        with tarfile.open(path) as tf:
            members = tf.getmembers()
            if len(members) > MAX_ENTRIES or sum(m.size for m in members) > EXTRACT_LIMIT:
                raise ToolError("The archive is too big to unpack here.")
            safe = []
            for m in members:
                if m.isfile() or m.isdir():
                    m.name = _check_member(m.name)
                    safe.append(m)
            if hasattr(tarfile, "data_filter"):
                tf.extractall(dest, members=safe, filter="data")
            else:
                tf.extractall(dest, members=safe)
        return
    opener = gzip.open if low.endswith(".gz") else bz2.open if low.endswith(".bz2") else lzma.open if low.endswith(".xz") else None
    if opener:
        target = dest / (Path(path.stem).name or "file")
        written = 0
        with opener(path, "rb") as src, open(target, "wb") as dst:
            for chunk in iter(lambda: src.read(1024 * 1024), b""):
                written += len(chunk)
                if written > EXTRACT_LIMIT:
                    raise ToolError("The archive is too big to unpack here.")
                dst.write(chunk)
        return
    seven = shutil.which("7z") or shutil.which("7zz") or shutil.which("7za")
    if low.endswith(".rar") and (seven or shutil.which("unar")):
        if seven:
            cmd = [seven, "x", "-y", f"-o{dest}", f"-p{password}", str(path)]
        else:
            cmd = ["unar", "-q", "-o", str(dest), "-p", password, str(path)] if password else ["unar", "-q", "-o", str(dest), str(path)]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
        if r.returncode != 0:
            msg = (r.stderr or r.stdout).lower()
            raise ToolError("Wrong password." if "password" in msg and password else
                            "This archive is password protected. Enter the password." if "password" in msg else f"Could not unpack: {r.stderr.strip()[:200]}")
        for p in dest.rglob("*"):
            if p.is_symlink():
                p.unlink()
        return
    if low.endswith(".rar"):
        raise ToolError("RAR needs 7-Zip or unar on the server (apt install 7zip or unar).")
    raise ToolError("This file is not an archive LocalWOW can open.")


@bp.post("/api/x/extract-archive/open")
@api
def archive_open():
    ups = uploads("file")
    if not ups:
        raise ToolError("Please choose at least one file.")
    work = workdir()
    tok = secrets.token_urlsafe(12)
    dest = OPEN_DIR / tok
    try:
        path = save_upload(ups[0], work / "in", ARCHIVE_EXT)
        extract_archive(path, dest / "x", request.form.get("password", ""))
    except Exception:
        shutil.rmtree(dest, ignore_errors=True)
        raise
    finally:
        shutil.rmtree(work, ignore_errors=True)
    (dest / "owner").write_text(owner())
    (dest / "name").write_text(path.stem)
    entries = []
    for p in sorted((dest / "x").rglob("*")):
        if p.is_file():
            entries.append({"path": str(p.relative_to(dest / "x")).replace(os.sep, "/"), "size": p.stat().st_size})
    background.start()
    return jsonify(token=tok, name=path.name, entries=entries[:20000], total=sum(e["size"] for e in entries), count=len(entries))


def _opened(tok: str) -> Path:
    if not re.fullmatch(r"[\w-]{10,30}", tok):
        abort(404)
    d = OPEN_DIR / tok
    if not (d / "x").is_dir() or (d / "owner").read_text() != owner():
        abort(404)
    return d


@bp.get("/api/x/extract-archive/<tok>/file")
def archive_file(tok: str):
    d = _opened(tok)
    rel = _check_member(request.args.get("path", ""))
    p = (d / "x" / rel).resolve()
    if (d / "x").resolve() not in p.parents or not p.is_file():
        abort(404)
    return send_file(p, as_attachment=True, download_name=p.name)


@bp.get("/api/x/extract-archive/<tok>/all.zip")
def archive_all(tok: str):
    d = _opened(tok)
    out = d / "all.zip"
    if not out.exists():
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
            for p in sorted((d / "x").rglob("*")):
                if p.is_file():
                    zf.write(p, str(p.relative_to(d / "x")))
    return send_file(out, as_attachment=True, download_name=f"{(d / 'name').read_text()}.zip")


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
register(Tool("create-archive", "Create Archive", "files", "Pack files into ZIP, 7z or tar.gz", [], create_archive,
              group="Archives", icon="compress", formats=("Files", "ZIP · 7Z · TAR"),
              long_description="ZIP for Windows, 7z for the smallest size and an optional password, tar.gz or tar.xz for Linux.",
              options=[Option("format", "Format", default="zip", choices=[("zip", "ZIP"), ("7z", "7z"), ("tar.gz", "tar.gz"), ("tar.xz", "tar.xz"),
                                                                          ("tar.bz2", "tar.bz2"), ("tar", "tar (no compression)")]),
                       Option("level", "Compression", default="normal", choices=[("store", "None (fastest)"), ("fast", "Fast"), ("normal", "Normal"), ("max", "Maximum (slow)")]),
                       Option("password", "Password (optional, encrypts names too)", type="password", default="", show_if=("format", "7z")),
                       Option("name", "Archive name", type="text", default="")]))

for slug, name, group, icon, desc, long in [
    ("extract-archive", "Open Archive", "Archives", "folder", "Unpack ZIP, 7z, RAR, tar.gz and more",
     "See what's inside, download single files or everything as a ZIP. Password-protected archives work too."),
    ("file-drop", "Drop Folder", "Share", "upload", "Share files in your network with links that expire",
     "Upload on one device, open the link or scan the QR code on another. Optional password and download limit."),
    ("pastebin", "Pastebin", "Share", "code", "Share text and code snippets with a link",
     "Syntax highlighting, expiry, password and burn after reading. Nothing leaves your server."),
    ("file-type-identifier", "File Type Identifier", "Identify", "search", "Find out what a file really is, whatever its extension",
     "Reads the first bytes (the magic number) in your browser. Nothing is uploaded."),
]:
    register(Tool(slug, name, "files", desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
