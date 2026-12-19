"""Batch 7 productivity and fun tools that keep data on the server: clipboard sync between devices,
a shared whiteboard and a QR code treasure hunt (public /h/ pages). Browser-only apps of this batch
(screenshot annotator, wheel of fortune, bingo cards) are registered at the end."""
from __future__ import annotations

import json
import re
import secrets
import shutil
import threading
import time
import unicodedata
import uuid
from pathlib import Path

from flask import Blueprint, abort, jsonify, make_response, redirect, render_template, request, send_file

from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, load_json, owner, save_json

bp = Blueprint("collab_tools", __name__)
_lock = threading.Lock()


# ---------------------------------------------------------------------------
# Clipboard sync: rooms of text snippets and files; devices poll every couple of seconds
# ---------------------------------------------------------------------------
CLIP_DIR = DATA_DIR / "clipboard"
CLIP_KEEP = 100
CLIP_DAYS = 7
CLIP_MAX_FILE = 100 * 1024 * 1024
ROOM_RX = re.compile(r"[A-Za-z0-9_-]{6,40}")


def _room(room: str) -> Path:
    """'me' is the signed-in user's own room (only with the login on); other rooms are secret codes."""
    if room == "me":
        me = owner()
        if not me:
            raise ToolError("Your own clipboard needs the login. Use a room code instead.")
        room = "u-" + re.sub(r"[^A-Za-z0-9_-]", "_", me)[:36]
    elif not ROOM_RX.fullmatch(room):
        raise ToolError("Room codes have 6 to 40 letters, digits, - or _.")
    return CLIP_DIR / room


def _clip_load(d: Path) -> dict:
    data = load_json(d / "index.json", {"items": []})
    cutoff = time.time() - CLIP_DAYS * 86400
    old = [i for i in data["items"] if i["t"] < cutoff]
    if old:
        for i in old:
            if i.get("file"):
                (d / i["file"]).unlink(missing_ok=True)
        data["items"] = [i for i in data["items"] if i["t"] >= cutoff]
        save_json(d / "index.json", data)
    return data


def _clip_public(i: dict) -> dict:
    return {k: v for k, v in i.items() if k != "file"} | {"has_file": bool(i.get("file"))}


@bp.get("/api/x/clipboard-sync/whoami")
@api
def clip_whoami():
    return jsonify(login=bool(owner()))


@bp.get("/api/x/clipboard-sync/<room>")
@api
def clip_get(room):
    d = _room(room)
    since = float(request.args.get("since") or 0)
    data = _clip_load(d)
    items = [_clip_public(i) for i in data["items"]]
    return jsonify(items=items if not since else [i for i in items if i["t"] > since], ids=[i["id"] for i in data["items"]],
                   now=time.time(), days=CLIP_DAYS)


@bp.post("/api/x/clipboard-sync/<room>/add")
@api
def clip_add(room):
    d = _room(room)
    dev = (request.form.get("device") or "")[:40]
    new = []
    text = request.form.get("text", "")
    if text.strip():
        if len(text) > 1_000_000:
            raise ToolError("The text is too long (max. 1 MB).")
        new.append({"id": uuid.uuid4().hex[:12], "kind": "text", "text": text, "t": time.time(), "device": dev})
    for f in request.files.getlist("files"):
        if not f or not f.filename:
            continue
        d.mkdir(parents=True, exist_ok=True)
        fid = uuid.uuid4().hex[:12]
        name = Path(f.filename.replace("\\", "/")).name[:120] or "file"
        dest = d / f"{fid}.bin"
        f.save(dest)
        size = dest.stat().st_size
        if size > CLIP_MAX_FILE:
            dest.unlink(missing_ok=True)
            raise ToolError("Files can have up to 100 MB here. Use the Drop Folder for bigger files.")
        new.append({"id": fid, "kind": "image" if (f.mimetype or "").startswith("image/") else "file", "name": name, "size": size,
                    "mime": f.mimetype or "application/octet-stream", "file": dest.name, "t": time.time(), "device": dev})
    if not new:
        raise ToolError("Nothing to add. Type or paste some text or choose a file.")
    with _lock:
        data = _clip_load(d)
        data["items"].extend(new)
        for i in data["items"][:-CLIP_KEEP]:
            if i.get("file"):
                (d / i["file"]).unlink(missing_ok=True)
        data["items"] = data["items"][-CLIP_KEEP:]
        d.mkdir(parents=True, exist_ok=True)
        save_json(d / "index.json", data)
    return jsonify(items=[_clip_public(i) for i in new])


@bp.post("/api/x/clipboard-sync/<room>/delete")
@api
def clip_delete(room):
    d = _room(room)
    ids = set(request.form.getlist("id"))
    clear = request.form.get("all") == "1"
    with _lock:
        data = _clip_load(d)
        keep = []
        for i in data["items"]:
            if clear or i["id"] in ids:
                if i.get("file"):
                    (d / i["file"]).unlink(missing_ok=True)
            else:
                keep.append(i)
        data["items"] = keep
        if d.exists():
            save_json(d / "index.json", data)
    return jsonify(ok=True)


@bp.get("/api/x/clipboard-sync/<room>/file/<fid>")
def clip_file(room, fid):
    try:
        d = _room(room)
    except ToolError:
        abort(404)
    item = next((i for i in _clip_load(d)["items"] if i["id"] == fid and i.get("file")), None)
    if not item:
        abort(404)
    inline = request.args.get("view") == "1" and item["kind"] == "image"
    return send_file(d / item["file"], mimetype=item["mime"], as_attachment=not inline, download_name=item["name"])


@bp.post("/api/x/clipboard-sync/new-room")
@api
def clip_new_room():
    return jsonify(room=secrets.token_urlsafe(9).replace("-", "x").replace("_", "y"))


# ---------------------------------------------------------------------------
# Whiteboard: elements plus a short log of operations so other open browsers can catch up
# ---------------------------------------------------------------------------
WB_DIR = DATA_DIR / "whiteboards"
WB_LOG = 3000
WB_KINDS = {"pen", "hl", "line", "arrow", "rect", "ellipse", "text", "note", "image"}


def _wb_path(bid: str) -> Path:
    if not re.fullmatch(r"[a-f0-9]{10}", bid or ""):
        abort(404)
    return WB_DIR / f"{bid}.json"


def _wb_load(bid: str) -> dict:
    p = _wb_path(bid)
    b = load_json(p, None)
    if b is None:
        abort(404)
    return b


def _clean_el(el: dict) -> dict | None:
    if not isinstance(el, dict) or el.get("kind") not in WB_KINDS or not re.fullmatch(r"[\w-]{4,40}", str(el.get("id", ""))):
        return None
    s = json.dumps(el)
    if len(s) > (3_000_000 if el["kind"] == "image" else 200_000):
        return None
    return el


def apply_ops(b: dict, ops: list) -> list:
    done = []
    for op in ops[:500]:
        t = op.get("type") if isinstance(op, dict) else None
        if t in ("add", "update"):
            el = _clean_el(op.get("el"))
            if not el:
                continue
            b["elements"][el["id"]] = el
            op = {"type": t, "el": el}
        elif t == "del":
            ids = [i for i in op.get("ids", []) if isinstance(i, str)][:2000]
            for i in ids:
                b["elements"].pop(i, None)
            op = {"type": "del", "ids": ids}
        elif t == "clear":
            b["elements"] = {}
            op = {"type": "clear"}
        else:
            continue
        b["seq"] += 1
        op["seq"] = b["seq"]
        b["log"].append(op)
        done.append(op)
    del b["log"][:-WB_LOG]
    return done


@bp.get("/api/x/whiteboard/list")
@api
def wb_list():
    out = []
    for p in sorted(WB_DIR.glob("*.json")) if WB_DIR.is_dir() else []:
        b = load_json(p, None)
        if b:
            out.append({"id": b["id"], "title": b["title"], "updated": b["updated"], "count": len(b["elements"]), "owner": b.get("owner", "")})
    out.sort(key=lambda x: -x["updated"])
    return jsonify(boards=out)


@bp.post("/api/x/whiteboard/create")
@api
def wb_create():
    bid = uuid.uuid4().hex[:10]
    b = {"id": bid, "title": (request.form.get("title") or "Whiteboard")[:80], "owner": owner(), "created": time.time(),
         "updated": time.time(), "seq": 0, "elements": {}, "log": []}
    save_json(_wb_path(bid), b)
    return jsonify(id=bid)


@bp.post("/api/x/whiteboard/<bid>/rename")
@api
def wb_rename(bid):
    with _lock:
        b = _wb_load(bid)
        b["title"] = (request.form.get("title") or b["title"])[:80]
        save_json(_wb_path(bid), b)
    return jsonify(ok=True)


@bp.post("/api/x/whiteboard/<bid>/delete")
@api
def wb_delete(bid):
    _wb_path(bid).unlink(missing_ok=True)
    return jsonify(ok=True)


@bp.get("/api/x/whiteboard/<bid>")
@api
def wb_get(bid):
    b = _wb_load(bid)
    since = request.args.get("since")
    if since is not None and since.isdigit():
        s = int(since)
        if s == b["seq"]:
            return jsonify(seq=s, ops=[])
        if b["log"] and b["log"][0]["seq"] <= s + 1:
            return jsonify(seq=b["seq"], ops=[o for o in b["log"] if o["seq"] > s])
    return jsonify(seq=b["seq"], title=b["title"], elements=list(b["elements"].values()), full=True)


@bp.post("/api/x/whiteboard/<bid>/ops")
@api
def wb_ops(bid):
    try:
        ops = json.loads(request.form.get("ops", "[]"))
    except ValueError as exc:
        raise ToolError("Bad data.") from exc
    with _lock:
        b = _wb_load(bid)
        done = apply_ops(b, ops if isinstance(ops, list) else [])
        b["updated"] = time.time()
        save_json(_wb_path(bid), b)
    return jsonify(seq=b["seq"], applied=[o["seq"] for o in done])


# ---------------------------------------------------------------------------
# QR treasure hunt: printable QR cards that open /h/<hunt>/<station> on the phones of the players
# ---------------------------------------------------------------------------
HUNT_PATH = DATA_DIR / "qr-hunts.json"


def _hunts() -> dict:
    return load_json(HUNT_PATH, {"hunts": []})


def norm_answer(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", s)


def _clean_hunt(j: dict, old: dict | None = None) -> dict:
    stations = []
    old_tokens = {s["id"]: s["token"] for s in (old or {}).get("stations", [])}
    for s in (j.get("stations") or [])[:60]:
        sid = str(s.get("id") or uuid.uuid4().hex[:8])[:12]
        stations.append({"id": sid, "token": old_tokens.get(sid) or secrets.token_urlsafe(6),
                         "name": str(s.get("name") or "")[:80], "hint": str(s.get("hint") or "")[:600],
                         "question": str(s.get("question") or "")[:300], "answer": str(s.get("answer") or "")[:120],
                         "message": str(s.get("message") or "")[:600]})
    if len(stations) < 1:
        raise ToolError("Add at least one station.")
    return {"title": str(j.get("title") or "Treasure hunt")[:100], "intro": str(j.get("intro") or "")[:1000],
            "finish": str(j.get("finish") or "")[:1000], "order": "free" if j.get("order") == "free" else "fixed", "stations": stations}


@bp.get("/api/x/qr-hunt/list")
@api
def hunt_list():
    me = owner()
    return jsonify(hunts=[h for h in _hunts()["hunts"] if h.get("owner", "") == me])


@bp.post("/api/x/qr-hunt/save")
@api
def hunt_save():
    j = json.loads(request.form.get("hunt", "{}"))
    me = owner()
    with _lock:
        data = _hunts()
        old = next((h for h in data["hunts"] if h["id"] == j.get("id") and h.get("owner", "") == me), None)
        clean = _clean_hunt(j, old)
        if old:
            old.update(clean)
            h = old
        else:
            h = {"id": secrets.token_urlsafe(6).replace("-", "x").replace("_", "y"), "owner": me, "created": time.time(), "teams": {}, **clean}
            data["hunts"].append(h)
        save_json(HUNT_PATH, data)
    return jsonify(hunt=h)


@bp.post("/api/x/qr-hunt/delete")
@api
def hunt_delete():
    me = owner()
    with _lock:
        data = _hunts()
        data["hunts"] = [h for h in data["hunts"] if not (h["id"] == request.form.get("id") and h.get("owner", "") == me)]
        save_json(HUNT_PATH, data)
    return jsonify(ok=True)


@bp.post("/api/x/qr-hunt/reset")
@api
def hunt_reset():
    me = owner()
    with _lock:
        data = _hunts()
        for h in data["hunts"]:
            if h["id"] == request.form.get("id") and h.get("owner", "") == me:
                h["teams"] = {}
        save_json(HUNT_PATH, data)
    return jsonify(ok=True)


def hunt_progress(h: dict, team: dict) -> dict:
    found = [f["station"] for f in team.get("found", [])]
    ids = [s["id"] for s in h["stations"]]
    nxt = next((s for s in h["stations"] if s["id"] not in found), None)
    return {"found": found, "count": len(found), "total": len(ids), "done": nxt is None, "next": nxt}


def visit(h: dict, team: dict, station: dict | None, answer: str | None = None) -> dict:
    """What a team sees after scanning a station (station None = start page). Mutates team."""
    prog = hunt_progress(h, team)
    res = {"state": "start", "station": station}
    if station is None:
        res["state"] = "done" if prog["done"] else "start"
    elif station["id"] in prog["found"]:
        res["state"] = "again"
    elif h["order"] == "fixed" and prog["next"] and prog["next"]["id"] != station["id"]:
        res["state"] = "wrong_order"
    elif station["question"] and station["answer"] and (answer is None or norm_answer(answer) != norm_answer(station["answer"])):
        res["state"] = "question" if answer is None else "wrong_answer"
    else:
        team.setdefault("found", []).append({"station": station["id"], "t": time.time()})
        res["state"] = "found"
        prog = hunt_progress(h, team)
        if prog["done"]:
            team["finished"] = time.time()
            res["state"] = "finished"
    res["progress"] = prog
    return res


def _hunt_by_id(data: dict, hid: str) -> dict | None:
    return next((h for h in data["hunts"] if h["id"] == hid), None)


@bp.route("/h/<hid>", methods=["GET", "POST"])
@bp.route("/h/<hid>/<token>", methods=["GET", "POST"])
def hunt_page(hid: str, token: str | None = None):
    with _lock:
        data = _hunts()
        h = _hunt_by_id(data, hid)
        if not h:
            return render_template("share/gone.html"), 404
        station = None
        if token:
            station = next((s for s in h["stations"] if secrets.compare_digest(s["token"], token)), None)
            if not station:
                return render_template("share/gone.html"), 404
        cookie = f"hunt_{hid}"
        tid = request.cookies.get(cookie, "")
        team = h["teams"].get(tid)
        if not team and request.method == "POST" and request.form.get("team"):
            name = re.sub(r"\s+", " ", request.form["team"]).strip()[:40]
            if name:
                tid = secrets.token_urlsafe(8)
                team = h["teams"][tid] = {"name": name, "started": time.time(), "found": []}
                save_json(HUNT_PATH, data)
                resp = make_response(redirect(request.path))
                resp.set_cookie(cookie, tid, max_age=30 * 86400, samesite="Lax")
                return resp
        if not team:
            return render_template("share/hunt.html", h=h, state="join", station=station)
        answer = request.form.get("answer") if request.method == "POST" else None
        res = visit(h, team, station, answer)
        if res["state"] in ("found", "finished"):
            save_json(HUNT_PATH, data)
    return render_template("share/hunt.html", h=h, team=team, **res)


def leaderboard(h: dict) -> list[dict]:
    rows = []
    for t in h["teams"].values():
        last = max((f["t"] for f in t.get("found", [])), default=t["started"])
        rows.append({"name": t["name"], "count": len(t.get("found", [])), "started": t["started"], "finished": t.get("finished"),
                     "time": (t.get("finished") or last) - t["started"]})
    rows.sort(key=lambda r: (-r["count"], r["time"]))
    return rows


@bp.get("/api/x/qr-hunt/<hid>/board")
@api
def hunt_board(hid):
    h = _hunt_by_id(_hunts(), hid)
    if not h or h.get("owner", "") != owner():
        raise ToolError("This hunt was not found.")
    return jsonify(teams=leaderboard(h), total=len(h["stations"]))


def _cleanup_clipboard_rooms() -> None:
    """Remove rooms nobody used for longer than the keep time."""
    if not CLIP_DIR.is_dir():
        return
    cutoff = time.time() - (CLIP_DAYS + 1) * 86400
    for d in CLIP_DIR.iterdir():
        try:
            if d.is_dir() and d.stat().st_mtime < cutoff and (not (d / "index.json").exists() or (d / "index.json").stat().st_mtime < cutoff):
                shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass


from . import background  # noqa: E402

background.every(6 * 3600, "clipboard-cleanup")(_cleanup_clipboard_rooms)


# ---------------------------------------------------------------------------
for slug, name, cat, group, icon, desc, long in [
    ("clipboard-sync", "Clipboard Sync", "productivity", "Organize", "link", "Send text, links, pictures and files between your devices",
     "Open it on the PC and the phone with the same room code (scan the QR code) and anything you paste appears on the other device within "
     "seconds. With the login on you also get your own private room. Items are kept for 7 days."),
    ("screenshot-annotator", "Screenshot Annotator", "image", "Edit", "edit", "Paste a screenshot and add arrows, boxes, text and blur",
     "Ctrl+V a screenshot, then draw arrows, boxes, circles, numbered steps, text and highlights, blur private parts and crop. Copy the result "
     "straight back to the clipboard. Runs in your browser."),
    ("whiteboard", "Whiteboard", "productivity", "Visual", "edit", "A shared whiteboard for sketches and ideas, live on every device",
     "Pen, highlighter, shapes, arrows, text and sticky notes on an endless canvas. Everyone who opens the same board sees changes within a second. "
     "Export as PNG or SVG."),
    ("qr-hunt", "QR Treasure Hunt", "everyday", "Fun", "qr", "Plan a scavenger hunt with QR codes for kids, parties or team events",
     "Write the stations and hints, print the QR cards and hide them. Teams scan the codes with their phones, answer optional questions and get "
     "the next hint. A live leaderboard shows who is ahead."),
    ("wheel-of-fortune", "Wheel of Fortune", "everyday", "Fun", "circle", "Spin a wheel to pick a name, a prize or what's for dinner",
     "Add entries with weights and colors, spin with sound and confetti, remove the winner for the next round, and save your wheels."),
    ("bingo-cards", "Bingo Card Generator", "everyday", "Fun", "grid", "Print bingo cards with numbers or your own words, and call them",
     "Classic 75 or 90 numbers or your own word list, 3×3 to 5×5 with a free field. Every card is unique and numbered, ready to print. "
     "The caller screen draws the numbers and checks a winning card."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False, multiple=False,
                  long_description=long))
