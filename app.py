"""LocalWOW: a self-hosted collection of file tools.

Run:  python app.py   then open http://127.0.0.1:5000
Files are processed in a temporary folder on this machine and deleted
right after the result is sent back. Nothing leaves your computer.
"""
from __future__ import annotations

import base64
import io
import json
import socket
import logging
import os
import shutil
import tempfile
import time
import zipfile
from pathlib import Path

from flask import Flask, Response, abort, g, jsonify, redirect, render_template, request, send_file, session, url_for
from werkzeug.utils import secure_filename

from tools import CATEGORIES, TOOLS, ToolError
from tools.registry import POPULAR, SECTIONS
from tools.i18n import DE, JS_KEYS, LANGS, t, translate
from tools import auth, background, webutil
from tools.host_tools import HOST_TOOLS, host_tool_off

# The site name lives here only; templates read it as {{ site_name }}.
SITE_NAME = os.environ.get("SITE_NAME", "LocalWOW")
# Footer credit. Leave AUTHOR_URL empty to show the name without a link.
AUTHOR_NAME = os.environ.get("AUTHOR_NAME", "tRx")
AUTHOR_URL = os.environ.get("AUTHOR_URL", "https://github.com/0xtRx")

app = Flask(__name__)
app.json.sort_keys = False  # keep metadata sections in order
app.config["MAX_CONTENT_LENGTH"] = int(os.environ.get("MAX_UPLOAD_MB", "2048")) * 1024 * 1024
log = logging.getLogger("localtools")
app.secret_key = auth.secret_key()
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_NAME="localwow_session")
auth.ensure_settings_file()
auth.ensure_host_tools_block()


def get_lang() -> str:
    """Saved choice (cookie) wins; otherwise German only if the browser's first language is German."""
    saved = request.cookies.get("lang")
    if saved in LANGS:
        return saved
    first = next(iter(request.accept_languages.values()), "") or ""
    return "de" if first.lower().startswith("de") else "en"


webutil.get_lang = get_lang
from tools import dev_extra, home_tools, host_tools, media_extra, media_tools, net_tools, office_tools, server_extra, server_more, net_more, files_more, media_more, dev_more, sec_more, photo_tools, ops_tools, collab_tools, share_tools  # noqa: E402

for _bp in (host_tools.bp, net_tools.bp, share_tools.bp, media_tools.bp, office_tools.bp, server_extra.bp, dev_extra.bp, home_tools.bp,
            media_extra.bp, server_more.bp, net_more.bp, files_more.bp, media_more.bp, dev_more.bp, sec_more.bp, photo_tools.bp, ops_tools.bp, collab_tools.bp):
    app.register_blueprint(_bp)


PREFS_PATH = webutil.DATA_DIR / "user-prefs.json"


def user_prefs() -> dict:
    """Favorites and recently used tools of the signed-in user (synced across devices)."""
    p = webutil.load_json(PREFS_PATH, {}).get(g.user["user"], {})
    return {"favs": p.get("favs", []), "recent": p.get("recent", [])}


@app.post("/api/prefs")
def save_prefs():
    if not g.get("user"):
        return jsonify(error=translate("Please sign in.", get_lang())), 401
    clean = lambda v: [s for s in (v if isinstance(v, list) else []) if isinstance(s, str) and s in TOOLS][:200]  # noqa: E731
    body = request.get_json(silent=True) or {}
    data = webutil.load_json(PREFS_PATH, {})
    mine = data.setdefault(g.user["user"], {})
    for k in ("favs", "recent"):
        if k in body:
            mine[k] = clean(body[k])[: 12 if k == "recent" else 200]
    webutil.save_json(PREFS_PATH, data)
    return jsonify(user_prefs())


@app.context_processor
def inject_globals():
    lang = get_lang()
    allowed = g.get("allowed")
    return {"categories": CATEGORIES, "site_name": SITE_NAME, "author_name": AUTHOR_NAME, "author_url": AUTHOR_URL,
            "tool_count": len(TOOLS) if allowed is None else len(allowed), "lang": lang,
            "current_user": g.get("user"), "is_admin": g.get("is_admin", False),
            "user_prefs": user_prefs() if g.get("user") else None,
            "_": lambda text, **kw: t(text, lang, **kw),
            "i18n_js": {k: DE[k] for k in JS_KEYS} if lang == "de" else {}}


def card(tool, lang: str) -> dict:
    """A tool card in the visitor's language; search text holds both languages."""
    c = tool.to_card()
    words = " ".join([c["name"], c["description"], c["category_name"], c["group"]])
    for key in ("name", "description", "category_name", "group"):
        c[key] = t(c[key], lang)
    c["search"] = (words + " " + " ".join([c["name"], c["description"], c["category_name"], c["group"]])).lower()
    return c


def visible(tool) -> bool:
    """With the login on, only the tools this user may use are shown (server tools: admins only)."""
    allowed = g.get("allowed")
    if allowed is not None and tool.slug in HOST_TOOLS and not g.get("is_admin"):
        return False
    return allowed is None or tool.slug in allowed


def catalog(lang: str) -> list[dict]:
    """Categories -> groups -> cards, skipping anything empty."""
    sections = []
    for key, cat in CATEGORIES.items():
        tools = [x for x in TOOLS.values() if x.category == key and visible(x)]
        if not tools:
            continue
        order = cat.get("groups", [])
        names = order + sorted({x.group for x in tools} - set(order))
        groups = [{"name": t(g, lang), "id": f"{key}-{g.lower().replace(' & ', '-').replace(' ', '-')}",
                   "cards": [card(x, lang) for x in tools if x.group == g]} for g in names]
        sections.append({"key": key, **cat, "name": t(cat["name"], lang), "blurb": t(cat["blurb"], lang),
                         "count": len(tools), "groups": [g for g in groups if g["cards"]]})
    return sections


def overview(lang: str) -> list[dict]:
    """Top-level sections (Documents, Media, ...) each holding their categories."""
    cats = {c["key"]: c for c in catalog(lang)}
    out, used = [], set()
    for key, sec in SECTIONS.items():
        inner = [cats[k] for k in sec["categories"] if k in cats]
        used.update(sec["categories"])
        if inner:
            out.append({"key": key, "id": f"s-{key}", "name": t(sec["name"], lang), "icon": sec["icon"], "color": sec["color"],
                        "categories": inner, "count": sum(c["count"] for c in inner)})
    rest = [c for k, c in cats.items() if k not in used]  # a category nobody placed still shows up
    if rest:
        out.append({"key": "other", "id": "s-other", "name": t("Other", lang), "icon": "grid", "color": "#9a9c94",
                    "categories": rest, "count": sum(c["count"] for c in rest)})
    return out


# ---------------------------------------------------------------------------
# Optional login (settings.yaml -> auth). Off by default: then every tool is open.
# ---------------------------------------------------------------------------
# Helper endpoints and the tools that use them. A user may call a helper if they may use one of its tools.
UTIL_TOOLS = {"yaml": ["yaml-json", "openapi-viewer", "json-schema"], "sql-format": ["sql-formatter"], "svg-pdf": ["diagram-editor"], "dns": ["dns-lookup"], "sql": ["sql-on-csv"],
              "barcode": ["barcode-generator", "label-printer"], "code-format": ["code-formatter", "xml-formatter"], "compose": ["compose-converter"],
              "ports": ["port-checker"], "wol": ["wake-on-lan"], "crypt": ["text-encryption"], "public-ip": ["my-ip"]}
HELPER_TOOLS = {"/api/hash": ["hash-generator", "checksum-verify"], "/api/qr": ["qr-code-generator", "wireguard-config", "vcard-editor", "file-drop", "pastebin", "guest-wifi", "countdown", "secret-santa", "label-printer", "totp", "clipboard-sync", "qr-hunt", "cert-calendar"], "/api/whoami": ["my-ip"],
                "/api/speed/": ["speed-test"], "/api/rates": ["currency-converter"], "/api/table": ["csv-viewer", "csv-to-chart", "excel-compare"],
                "/api/ai/ocr": ["image-to-text"], "/api/ai/transcribe": ["transcribe-audio"], "/api/ai/job/": ["transcribe-audio"]}
OPEN_PATHS = ("/login", "/logout", "/favicon.ico")
# Share links (Drop Folder, Pastebin, countdown pages, Secret Santa, QR hunt stations, certificate calendar feed) and the mock API / webhook URLs
# work without signing in: they are secret links, or other programs call them.
OPEN_PREFIXES = ("/d/", "/p/", "/c/", "/s/", "/h/", "/cal/", "/mock/", "/hook/")
FOLDER_TOOLS = ["disk-usage", "batch-renamer", "duplicate-finder", "backup-scheduler", "backup-status", "folder-compare", "large-file-finder", "iso-library", "batch-video-compressor", "cert-calendar"]


def _deny(status: int = 403):
    if request.path.startswith("/api/"):
        msg = "Please sign in." if status == 401 else "You don't have access to this tool."
        return jsonify(error=translate(msg, get_lang())), status
    if status == 401:
        return redirect(url_for("login", next=request.full_path.rstrip("?")))
    return render_template("auth/forbidden.html"), 403


def _path_allowed(path: str, allowed: set[str]) -> bool:
    parts = path.strip("/").split("/")
    if parts[0] == "tool" and len(parts) > 1:
        return parts[1] in allowed or parts[1] not in TOOLS  # unknown tools fall through to 404
    if path.startswith("/api/run/"):
        return parts[-1] in allowed
    if path.startswith("/api/util/"):
        return any(x in allowed for x in UTIL_TOOLS.get(parts[-1], []))
    if path.startswith("/api/x/") and len(parts) > 2:
        if parts[2] == "folders":
            return any(x in allowed for x in FOLDER_TOOLS)
        return parts[2] in allowed
    for prefix, slugs in HELPER_TOOLS.items():
        if path.startswith(prefix):
            return any(x in allowed for x in slugs)
    return True  # homepage, tool list (filtered), previews and other shared helpers


def _host_gate(path: str, cfg: dict):
    """Server tools: only when switched on in settings.yaml, and only for admins when the login is on."""
    parts = path.strip("/").split("/")
    if len(parts) < 3 or parts[:2] != ["api", "x"]:
        return None
    slugs = FOLDER_TOOLS if parts[2] == "folders" else [parts[2]] if parts[2] in HOST_TOOLS else []
    if not slugs:
        return None
    if all(host_tool_off(s) for s in slugs):
        return jsonify(error=translate("Server tools are switched off. Turn them on in settings.yaml (host_tools).", get_lang())), 403
    if cfg["enabled"] and not g.get("is_admin"):
        return _deny(403)
    return None


@app.before_request
def login_gate():
    background.start()
    cfg = auth.settings()
    path = request.path
    if not cfg["enabled"]:
        g.allowed = None
        return _host_gate(path, cfg)
    if path.startswith("/static/") or path in OPEN_PATHS or path.startswith(OPEN_PREFIXES):
        return None
    info = session.get("auth")
    if not info or time.time() - info.get("t", 0) > cfg["session_hours"] * 3600:
        session.pop("auth", None)
        return _deny(401)
    if info.get("source") == "local" and not cfg["local_admin"]["enabled"]:
        session.pop("auth", None)
        return _deny(401)
    g.user = info
    if info.get("must_change") and path != "/account/password":
        return redirect(url_for("change_password"))
    g.is_admin = auth.is_admin(info, cfg)
    g.allowed = auth.allowed_tools(info, cfg)
    if path.startswith("/admin") and not g.is_admin:
        return _deny(403)
    if not _path_allowed(path, g.allowed):
        return _deny(403)
    if path.startswith("/tool/") and path.split("/")[2:3] and path.split("/")[2] in HOST_TOOLS and not g.is_admin:
        return _deny(403)
    return _host_gate(path, cfg)


def _safe_next(target: str | None) -> str:
    ok = target and target.startswith("/") and not target.startswith("//") and "\\" not in target
    return target if ok else url_for("index")


@app.route("/login", methods=["GET", "POST"])
def login():
    cfg = auth.settings()
    if not cfg["enabled"]:
        return redirect(url_for("index"))
    error, username = None, ""
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        keys = (f"u:{username.lower()}", f"ip:{request.remote_addr}")
        wait = auth.throttled(*keys)
        if wait:
            error = t("Too many failed attempts. Try again in {n} seconds.", get_lang(), n=wait)
        else:
            try:
                info = auth.check_local(username, password)
                if info is None:
                    if not cfg["ldap"]["enabled"]:
                        raise auth.AuthError("Wrong user name or password.")
                    info = auth.ldap_login(username, password, cfg["ldap"])
                if info["source"] == "ldap":
                    # Keep only the groups that rules mention, so the session cookie stays small.
                    wanted = {x.lower() for r in cfg["access"]["rules"] for x in r["groups"]}
                    info["groups"] = [gr for gr in info["groups"] if gr.lower() in wanted or auth._cn(gr).lower() in wanted]
                auth.clear_fails(*keys)
                session.clear()
                session["auth"] = {**info, "t": time.time()}
                session.permanent = True
                app.permanent_session_lifetime = int(cfg["session_hours"] * 3600)
                log.info("Login: %s (%s) from %s", info["user"], info["source"], request.remote_addr)
                if info.get("must_change"):
                    return redirect(url_for("change_password"))
                return redirect(_safe_next(request.args.get("next")))
            except auth.AuthError as exc:
                auth.record_fail(*keys)
                log.info("Failed login for %r from %s", username, request.remote_addr)
                error = translate(str(exc), get_lang())
    return render_template("auth/login.html", error=error, username=username, ldap=cfg["ldap"]["enabled"])


@app.route("/logout", methods=["GET", "POST"])
def logout():
    session.pop("auth", None)
    return redirect(url_for("login") if auth.settings()["enabled"] else url_for("index"))


@app.route("/account/password", methods=["GET", "POST"])
def change_password():
    info = g.get("user")
    if not info or info.get("source") != "local":
        return redirect(url_for("index"))
    error = None
    if request.method == "POST":
        new, again = request.form.get("new") or "", request.form.get("again") or ""
        try:
            if new != again:
                raise auth.AuthError("The new passwords don't match.")
            auth.change_local_password(info["user"], request.form.get("old") or "", new)
            session["auth"] = {**info, "must_change": False}
            log.info("Password changed for %s", info["user"])
            return redirect(url_for("index"))
        except auth.AuthError as exc:
            error = translate(str(exc), get_lang())
    return render_template("auth/password.html", error=error, forced=info.get("must_change"), min_len=auth.MIN_PASSWORD)


@app.get("/admin")
def admin_page():
    cfg = auth.settings()
    from tools.registry import SECTIONS as SECS
    rules = []
    for r in cfg["access"]["rules"]:
        probe = {"user": (r["users"] or ["\0"])[0], "groups": r["groups"], "source": "ldap"}
        rules.append({**r, "count": len(auth.allowed_tools(probe, {**cfg, "access": {**cfg["access"], "rules": [r]}}))})
    return render_template("auth/admin.html", cfg=cfg, rules=rules, warnings=auth.settings_warnings(), path=str(auth.SETTINGS_PATH),
                           total=len(TOOLS), sections=SECS)


@app.post("/admin/ldap-test")
def admin_ldap_test():
    cfg = auth.settings()
    try:
        info = auth.ldap_login(request.form.get("username", ""), request.form.get("password", ""), cfg["ldap"])
    except auth.AuthError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception as exc:  # noqa: BLE001 - show setup problems to the admin
        return jsonify(error=str(exc)), 400
    allowed = auth.allowed_tools(info, cfg)
    return jsonify(user=info["user"], name=info["name"], groups=info["groups"], admin=auth.is_admin(info, cfg),
                   rules=[i + 1 for i, r in enumerate(cfg["access"]["rules"]) if auth.rule_matches(r, info)],
                   count=len(allowed), total=len(TOOLS))


@app.get("/")
def index():
    return render_template("index.html", sections=overview(get_lang()), popular=[p for p in POPULAR if p in TOOLS and visible(TOOLS[p])])


@app.get("/tool/<slug>")
def tool_page(slug: str):
    tool = TOOLS.get(slug) or abort(404)
    same = [x for x in TOOLS.values() if x.category == tool.category and x.slug != slug and visible(x)]
    same.sort(key=lambda x: x.group != tool.group)  # same group first
    related = [card(x, get_lang()) for x in same][:8]
    from tools.pdf_tools import requirement_available

    requires_ok = requirement_available(tool.requires) if tool.requires else True
    host_off = host_tool_off(slug) if slug in HOST_TOOLS else ""
    return render_template("tool.html", tool=tool, related=related, requires_ok=requires_ok, host_off=host_off,
                           settings_path=str(auth.SETTINGS_PATH))


@app.get("/api/tools")
def api_tools():
    return jsonify([card(x, get_lang()) for x in TOOLS.values() if visible(x)])


@app.post("/api/run/<slug>")
def run_tool(slug: str):
    tool = TOOLS.get(slug)
    if not tool or tool.handler is None:
        return jsonify(error=translate("Unknown tool.", get_lang())), 404
    uploads = [f for f in request.files.getlist("files") if f and f.filename]
    if tool.needs_files and not uploads:
        return jsonify(error=translate("Please choose at least one file.", get_lang())), 400
    if not tool.multiple and len(uploads) > 1:
        return jsonify(error=translate("This tool takes one file at a time.", get_lang())), 400

    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    keep = False
    try:
        indir, outdir = work / "in", work / "out"
        indir.mkdir()
        outdir.mkdir()
        inputs = [save_upload(up, indir / str(i), tool.accept) for i, up in enumerate(uploads)]
        extra: dict[str, Path] = {}
        for opt in tool.options:
            up = request.files.get(opt.name) if opt.type == "file" else None
            if up and up.filename:
                extra[opt.name] = save_upload(up, work / "opt" / opt.name, opt.accept)

        options = tool.parse_options(request.form, extra)
        outputs = tool.handler(inputs, options, outdir)
        if not outputs:
            raise ToolError("The tool produced no output.")

        if len(outputs) == 1:
            path, name = outputs[0], outputs[0].name
        else:
            base = inputs[0].stem if len(inputs) == 1 else tool.slug
            name = f"{base}.zip"
            path = work / "result.zip"
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
                for out in outputs:
                    # media files are already compressed: store them as they are
                    kind = zipfile.ZIP_STORED if out.suffix.lower() in (".mp4", ".mov", ".mkv", ".webm", ".mp3", ".jpg", ".png", ".zip") else zipfile.ZIP_DEFLATED
                    zf.write(out, out.name, compress_type=kind)
        # Stream from disk (videos can be big); the work folder is removed once the response is sent.
        resp = send_file(path, as_attachment=True, download_name=name, conditional=False)
        resp.headers["X-File-Count"] = str(len(outputs))
        resp.call_on_close(lambda: shutil.rmtree(work, ignore_errors=True))
        keep = True
        return resp
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception:  # unexpected bug: log it, keep the message friendly
        log.exception("Tool %s failed", slug)
        return jsonify(error=translate("Something went wrong while processing the file. Check the server console.", get_lang())), 500
    finally:
        if not keep:
            shutil.rmtree(work, ignore_errors=True)


def save_upload(up, folder: Path, accept: list[str]) -> Path:
    """Save an uploaded file under its original name inside its own folder."""
    original = Path(up.filename.replace("\\", "/")).name
    ext = Path(original).suffix.lower()
    if accept and ext not in accept:
        raise ToolError(f"{original}: unsupported file type. Allowed: {', '.join(accept)}")
    stem = Path(original).stem.strip() or secure_filename(original) or "file"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{stem}{ext}"
    up.save(path)
    return path


@app.post("/api/preview")
def preview():
    """Render page images of an uploaded PDF for the page grid and editor."""
    import pymupdf

    up = request.files.get("file")
    if not up:
        return jsonify(error="No file."), 400
    scale = min(max(float(request.form.get("scale", 0.3)), 0.1), 2.0)
    try:
        doc = pymupdf.open(stream=up.read(), filetype="pdf")
    except Exception:
        return jsonify(error=translate("Could not read the PDF.", get_lang())), 400
    if doc.needs_pass and not doc.authenticate(request.form.get("password", "")):
        return jsonify(error=translate("This PDF is password protected. Use Unlock PDF first.", get_lang())), 400
    limit = int(request.form.get("limit", 400))
    pages = []
    for page in list(doc)[:limit]:
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        img = base64.b64encode(pix.tobytes("jpeg", jpg_quality=75)).decode()
        pages.append({"w": page.rect.width, "h": page.rect.height, "rot": page.rotation,
                      "src": f"data:image/jpeg;base64,{img}"})
    return jsonify(pages=pages, count=doc.page_count)


@app.post("/api/image-info")
def image_info_api():
    """Metadata of one image for the View Metadata tool (keys are translated in the browser)."""
    from tools.image_tools import image_info

    up = request.files.get("file")
    if not up or not up.filename:
        return jsonify(error=translate("Please choose at least one file.", get_lang())), 400
    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    try:
        path = save_upload(up, work, [])
        return jsonify(info=image_info(path))
    except Exception:
        log.exception("image-info failed")
        return jsonify(error=translate("Could not read that image.", get_lang())), 400
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.post("/api/image-to-png")
def image_to_png():
    """Decode formats the browser can't show (HEIC, TIFF, PSD, EPS…) so the image apps can edit them."""
    from tools.image_tools import load, to_rgba

    up = request.files.get("file")
    if not up or not up.filename:
        return jsonify(error=translate("Please choose at least one file.", get_lang())), 400
    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    try:
        path = save_upload(up, work, [])
        im = to_rgba(load(path).first)
        buf = io.BytesIO()
        im.save(buf, "PNG")
        return send_file(io.BytesIO(buf.getvalue()), mimetype="image/png")
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception:
        log.exception("image-to-png failed")
        return jsonify(error=translate("Could not read that image.", get_lang())), 400
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.post("/api/table")
def table_api():
    """Rows of a CSV or Excel file for the viewer and chart tools."""
    from tools.data_tools import TABLE_FILES, read_table

    up = request.files.get("file")
    if not up or not up.filename:
        return jsonify(error=translate("Please choose at least one file.", get_lang())), 400
    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    try:
        return jsonify(sheets=read_table(save_upload(up, work, TABLE_FILES)))
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception:
        log.exception("table failed")
        return jsonify(error=translate("Something went wrong while processing the file. Check the server console.", get_lang())), 500
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.post("/api/qr")
def qr_api():
    from tools.data_tools import make_qr

    f = request.form
    try:
        data, mime = make_qr(f.get("data", ""), f.get("kind", "png"), f.get("ecc", "m"), max(1, min(int(f.get("scale", 10)), 60)),
                             f.get("dark", "#000000"), f.get("light", "#ffffff"), max(0, min(int(f.get("border", 4)), 20)))
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    return send_file(io.BytesIO(data), mimetype=mime)


@app.post("/api/hash")
def hash_api():
    """MD5/SHA hashes of a text or an uploaded file (streamed, so big files are fine)."""
    import hashlib

    algos = ["md5", "sha1", "sha256", "sha384", "sha512", "sha3_256"]
    hs = {a: hashlib.new(a) for a in algos}
    up = request.files.get("file")
    size = 0
    if up and up.filename:
        while chunk := up.stream.read(1024 * 1024):
            size += len(chunk)
            for h in hs.values():
                h.update(chunk)
    else:
        data = request.form.get("text", "").encode("utf-8")
        size = len(data)
        for h in hs.values():
            h.update(data)
    return jsonify(size=size, hashes={a: h.hexdigest() for a, h in hs.items()})


@app.get("/api/whoami")
def whoami_api():
    """What the server sees of this visitor (for the My IP tool)."""
    from tools.extra_tools import server_addresses

    hidden = {"cookie", "authorization"}
    fwd = request.headers.get("X-Forwarded-For", "")
    return jsonify(ip=(fwd.split(",")[0].strip() or request.remote_addr), remote_addr=request.remote_addr, forwarded_for=fwd,
                   headers=[[k, v] for k, v in request.headers.items() if k.lower() not in hidden],
                   server={"hostname": socket.gethostname(), "addresses": server_addresses(), "port": request.host.split(":")[-1] if ":" in request.host else ""})


SPEED_BLOCK = os.urandom(1024 * 1024)


@app.get("/api/speed/down")
def speed_down():
    """Random bytes for the download test (not compressible)."""
    mb = max(1, min(int(request.args.get("mb", 25) or 25), 500))

    def gen():
        for _ in range(mb):
            yield SPEED_BLOCK
    return Response(gen(), mimetype="application/octet-stream", headers={"Cache-Control": "no-store", "Content-Length": str(mb * len(SPEED_BLOCK))})


@app.post("/api/speed/up")
def speed_up():
    n = 0
    while chunk := request.stream.read(1024 * 1024):
        n += len(chunk)
    return jsonify(bytes=n)


@app.get("/api/speed/ping")
def speed_ping():
    return Response("", headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------------------
# AI helpers: OCR for the Image to Text app, transcription jobs with progress
# ---------------------------------------------------------------------------
OCR_ACCEPT = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".avif", ".pdf"]


def _owner() -> str:
    info = g.get("user")
    return info["user"] if info else ""


@app.post("/api/ai/ocr")
def ai_ocr():
    from tools import ai_tools

    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    try:
        ups = [x for x in request.files.getlist("files") if x and x.filename]
        if not ups:
            raise ToolError("Please choose at least one file.")
        paths = [save_upload(x, work / str(i), OCR_ACCEPT) for i, x in enumerate(ups[:50])]
        return jsonify(results=ai_tools.ocr_files(paths, request.form.get("language", "eng")))
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception:
        log.exception("OCR failed")
        return jsonify(error=translate("Something went wrong while processing the file. Check the server console.", get_lang())), 500
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.get("/api/ai/ocr-languages")
def ai_ocr_languages():
    from tools import ai_tools

    return jsonify([{"value": v, "label": t(lbl, get_lang())} for v, lbl in ai_tools.ocr_lang_choices()])


@app.post("/api/ai/transcribe")
def ai_transcribe():
    from tools import ai_tools
    from tools.video_tools import ALL_AUDIO, ALL_VIDEO

    work = Path(tempfile.mkdtemp(prefix="localwow-"))
    try:
        up = request.files.get("file")
        if not up or not up.filename:
            raise ToolError("Please choose at least one file.")
        path = save_upload(up, work / "0", ALL_AUDIO + ALL_VIDEO)
        jid = ai_tools.start_transcription(path, work, request.form, owner=_owner())
        return jsonify(job=jid)
    except ToolError as exc:
        shutil.rmtree(work, ignore_errors=True)
        return jsonify(error=translate(str(exc), get_lang())), 400


@app.get("/api/ai/job/<jid>")
def ai_job(jid: str):
    from tools import ai_tools

    try:
        st = ai_tools.job_state(jid, int(request.args.get("since", 0) or 0), owner=_owner())
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 404
    if st["error"]:
        st["error"] = translate(st["error"], get_lang())
    return jsonify(st)


@app.post("/api/ai/job/<jid>/cancel")
def ai_job_cancel(jid: str):
    from tools import ai_tools

    ai_tools.cancel_job(jid, owner=_owner())
    return jsonify(ok=True)


@app.post("/api/util/<name>")
def util_api(name: str):
    """Small server helpers for the browser apps (YAML, SQL, DNS)."""
    from tools import util_tools as u

    f = request.form
    work = None
    try:
        if name == "yaml":
            return jsonify(result=u.yaml_json(f.get("text", ""), f.get("direction", "yaml2json"), int(f.get("indent", 2) or 2)))
        if name == "sql-format":
            return jsonify(result=u.sql_format(f.get("text", ""), f.get("case", "upper"), int(f.get("indent", 2) or 2), f.get("compact") == "1"))
        if name == "svg-pdf":
            from flask import Response
            pdf = u.svg_to_pdf(f.get("svg", ""))
            return Response(pdf, mimetype="application/pdf", headers={"Content-Disposition": 'attachment; filename="diagram.pdf"'})
        if name == "dns":
            return jsonify(u.dns_lookup(f.get("name", ""), f.get("types", "A,AAAA").split(","), f.get("server", "")))
        if name == "sql":
            ups = [x for x in request.files.getlist("files") if x and x.filename]
            if not ups:
                raise ToolError("Please choose at least one file.")
            work = Path(tempfile.mkdtemp(prefix="localwow-"))
            paths = [save_upload(x, work / str(i), u.TABLES) for i, x in enumerate(ups)]
            return jsonify(u.run_sql(paths, f.get("query", "")))
        from tools import extra_tools as x
        if name == "barcode":
            data, full = x.make_barcode(f.get("kind", "code128"), f.get("data", ""), f.get("format", "svg"), f.get("text", "1") == "1",
                                        float(f.get("height", 15) or 15), f.get("color", "#000000"), f.get("bg", "#ffffff"))
            return jsonify(full=full, mime="image/png" if f.get("format") == "png" else "image/svg+xml", data=base64.b64encode(data).decode())
        if name == "code-format":
            return jsonify(result=x.code_format(f.get("lang", "html"), f.get("mode", "pretty"), f.get("text", ""), int(f.get("indent", 2) or 0)))
        if name == "compose":
            text = f.get("text", "")
            return jsonify(result=x.compose_to_run(text) if f.get("direction", "compose2run") == "compose2run" else x.run_to_compose(text))
        if name == "ports":
            return jsonify(x.check_ports(f.get("host", ""), f.get("ports", "")))
        if name == "wol":
            return jsonify(mac=x.wake_on_lan(f.get("mac", ""), f.get("broadcast") or "255.255.255.255", int(f.get("port") or 9)))
        if name == "crypt":
            fn = x.encrypt_text if f.get("mode", "encrypt") == "encrypt" else x.decrypt_text
            return jsonify(result=fn(f.get("text", ""), f.get("password", "")))
        if name == "public-ip":
            import urllib.request
            try:
                with urllib.request.urlopen("https://api.ipify.org?format=json", timeout=5) as r:
                    return jsonify(json.loads(r.read().decode()))
            except Exception:  # noqa: BLE001
                raise ToolError("The public IP could not be looked up. Is this server online?")
        return jsonify(error="Unknown tool."), 404
    except ToolError as exc:
        return jsonify(error=translate(str(exc), get_lang())), 400
    except Exception:
        log.exception("util %s failed", name)
        return jsonify(error=translate("Something went wrong while processing the file. Check the server console.", get_lang())), 500
    finally:
        if work:
            shutil.rmtree(work, ignore_errors=True)


@app.get("/api/rates")
def rates_api():
    from tools.data_tools import get_rates

    return jsonify(get_rates(refresh=request.args.get("refresh") == "1"))


@app.errorhandler(413)
def too_large(_):
    mb = app.config["MAX_CONTENT_LENGTH"] // (1024 * 1024)
    return jsonify(error=translate(f"Upload too large. The limit is {mb} MB (set MAX_UPLOAD_MB to change it).", get_lang())), 413


if __name__ == "__main__":
    import sys

    if "--download-models" in sys.argv:
        from tools import ai_tools

        from tools import office_tools

        print("Downloading the AI models so they also work offline …")
        ai_tools.download_models()
        office_tools.download_voices()
        media_more.download_upscaler()
        sys.exit(0)
    if "--reset-admin-password" in sys.argv:
        before = auth._load_users()
        cfg = auth.settings()  # with the login on, this already creates a missing admin
        if not cfg["local_admin"]["enabled"]:
            print("The local admin is switched off in settings.yaml (auth.local_admin.enabled).")
        elif cfg["local_admin"]["username"] in before or not cfg["enabled"]:
            auth.ensure_admin(cfg, reset=True)
        sys.exit(0)
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    print(f"\n  {SITE_NAME} running at http://{'localhost' if host in ('127.0.0.1', '0.0.0.0') else host}:{port}")
    if host == "0.0.0.0":
        try:
            import socket
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(("10.255.255.255", 1))
                print(f"  In your network: http://{s.getsockname()[0]}:{port}")
        except OSError:
            pass
    print(f"  Settings: {auth.SETTINGS_PATH} (login {'ON' if auth.settings()['enabled'] else 'off'})")
    print()
    try:
        from waitress import serve  # production-grade server if installed

        serve(app, host=host, port=port, threads=8, max_request_body_size=app.config["MAX_CONTENT_LENGTH"])
    except ImportError:
        app.run(host=host, port=port, debug=False)
