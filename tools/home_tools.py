"""Batch 5 home and fun tools that keep data on the server: RSS reader, bookmark manager,
countdown pages (/c/<id>, public) and Secret Santa draws (/s/<token>, public).

Data is stored per person (the signed-in user, or one shared space when the login is off).
"""
from __future__ import annotations

import hashlib
import html
import json
import random
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
from html.parser import HTMLParser

from flask import Blueprint, Response, jsonify, render_template, request

from . import background
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, load_json, owner, save_json, start_job, job_json

bp = Blueprint("home_tools", __name__)
_lock = threading.Lock()
UA = "Mozilla/5.0 (LocalWOW feed reader)"


def _fetch(url: str, limit: int = 5 * 1024 * 1024, timeout: int = 20) -> tuple[bytes, str, str]:
    if not re.match(r"https?://", url):
        raise ToolError("Enter an address starting with http:// or https://.")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(limit), r.headers.get("Content-Type", ""), r.geturl()
    except urllib.error.HTTPError as exc:
        raise ToolError(f"The site answered with HTTP {exc.code}.")
    except (urllib.error.URLError, OSError, ValueError) as exc:
        raise ToolError(f"The site is not reachable: {getattr(exc, 'reason', exc)}")


class _Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title, self.in_title, self.meta, self.links = "", False, {}, []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): v or "" for k, v in attrs}
        if tag == "title":
            self.in_title = True
        elif tag == "meta":
            k = (a.get("property") or a.get("name") or "").lower()
            if k:
                self.meta.setdefault(k, a.get("content", ""))
        elif tag == "link":
            self.links.append(a)

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title and len(self.title) < 300:
            self.title += data


def page_meta(url: str) -> dict:
    data, ctype, final = _fetch(url, 1024 * 1024, 12)
    p = _Head()
    try:
        p.feed(data.decode("utf-8", "replace"))
    except Exception:  # noqa: BLE001
        pass
    icon = next((l.get("href") for l in p.links if "icon" in l.get("rel", "").lower().split()), "") or "/favicon.ico"
    feeds = [urllib.parse.urljoin(final, l["href"]) for l in p.links
             if l.get("rel", "").lower() == "alternate" and re.search(r"(rss|atom)\+xml", l.get("type", "")) and l.get("href")]
    return {"url": final, "title": html.unescape((p.meta.get("og:title") or p.title or "").strip())[:200],
            "description": html.unescape((p.meta.get("description") or p.meta.get("og:description") or "").strip())[:400],
            "icon": urllib.parse.urljoin(final, icon), "image": urllib.parse.urljoin(final, p.meta.get("og:image", "")) if p.meta.get("og:image") else "",
            "feeds": feeds, "ctype": ctype}


# ---------------------------------------------------------------------------
# RSS reader
# ---------------------------------------------------------------------------
RSS_PATH = DATA_DIR / "rss.json"
ITEMS_DIR = DATA_DIR / "rss-items"


def _rss() -> dict:
    return load_json(RSS_PATH, {"users": {}})


def _me(data: dict) -> dict:
    return data["users"].setdefault(owner() or "_", {"feeds": [], "read": [], "starred": []})


def parse_feed(raw: bytes, url: str) -> dict:
    import feedparser

    f = feedparser.parse(raw)
    if not f.entries and not f.feed.get("title"):
        raise ToolError("This is not an RSS or Atom feed.")
    items = []
    for e in f.entries[:200]:
        link = e.get("link", "")
        key = e.get("id") or link or e.get("title", "")
        t = e.get("published_parsed") or e.get("updated_parsed")
        content = (e.get("content") or [{}])[0].get("value") or e.get("summary", "")
        img = ""
        for m in e.get("media_thumbnail", []) + e.get("media_content", []):
            if m.get("url"):
                img = m["url"]
                break
        if not img:
            m = re.search(r'<img[^>]+src="([^"]+)"', content)
            img = m.group(1) if m else ""
        text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", content))).strip()
        items.append({"id": hashlib.sha1(key.encode()).hexdigest()[:16], "title": html.unescape(e.get("title", ""))[:300] or text[:80],
                      "link": urllib.parse.urljoin(url, link), "time": int(time.mktime(t)) if t else 0, "author": e.get("author", "")[:100],
                      "summary": text[:400], "content": content[:60000], "image": img})
    return {"title": f.feed.get("title", "")[:200], "site": f.feed.get("link", ""), "items": items}


def refresh_feed(feed: dict) -> None:
    raw, _, _ = _fetch(feed["url"])
    parsed = parse_feed(raw, feed["url"])
    path = ITEMS_DIR / f"{feed['id']}.json"
    old = {i["id"]: i for i in load_json(path, [])}
    now = int(time.time())
    for it in parsed["items"]:
        it["seen"] = old.get(it["id"], {}).get("seen", now)
        if not it["time"]:
            it["time"] = it["seen"]
    merged = {**old, **{i["id"]: i for i in parsed["items"]}}
    items = sorted(merged.values(), key=lambda i: -i["time"])[:300]
    ITEMS_DIR.mkdir(parents=True, exist_ok=True)
    save_json(path, items)
    feed.update(checked=now, error="", title=feed.get("title") or parsed["title"], site=parsed["site"] or feed.get("site", ""))


@background.every(1800, "rss")
def rss_tick() -> None:
    data = _rss()
    seen = set()
    for user in data["users"].values():
        for fd in user["feeds"]:
            if fd["id"] in seen:
                continue
            seen.add(fd["id"])
            try:
                refresh_feed(fd)
            except Exception as exc:  # noqa: BLE001
                fd["error"] = str(exc)[:200]
                fd["checked"] = int(time.time())
    with _lock:
        fresh = _rss()
        info = {fd["id"]: fd for u in data["users"].values() for fd in u["feeds"]}
        for u in fresh["users"].values():
            for fd in u["feeds"]:
                if fd["id"] in info:
                    fd.update({k: info[fd["id"]].get(k) for k in ("checked", "error", "title", "site")})
        save_json(RSS_PATH, fresh)


@bp.get("/api/x/rss-reader/feeds")
@api
def rss_feeds():
    data = _rss()
    me = _me(data)
    read = set(me["read"])
    out = []
    for fd in me["feeds"]:
        items = load_json(ITEMS_DIR / f"{fd['id']}.json", [])
        out.append({**fd, "unread": sum(1 for i in items if i["id"] not in read), "count": len(items)})
    return jsonify(feeds=out)


@bp.post("/api/x/rss-reader/add")
@api
def rss_add():
    url = request.form.get("url", "").strip()
    if url and not re.match(r"https?://", url):
        url = "https://" + url
    raw, ctype, final = _fetch(url)
    if b"<rss" not in raw[:3000] and b"<feed" not in raw[:3000] and b"<rdf" not in raw[:3000].lower():
        meta = page_meta(final)
        if not meta["feeds"]:
            raise ToolError("No feed found on this page. Enter the address of the RSS or Atom feed.")
        final = meta["feeds"][0]
        raw, _, final = _fetch(final)
    parsed = parse_feed(raw, final)
    fid = hashlib.sha1(final.encode()).hexdigest()[:12]
    feed = {"id": fid, "url": final, "title": request.form.get("title", "").strip() or parsed["title"] or final,
            "folder": request.form.get("folder", "").strip()[:40], "site": parsed["site"]}
    refresh_feed(feed)
    with _lock:
        data = _rss()
        me = _me(data)
        me["feeds"] = [f for f in me["feeds"] if f["id"] != fid] + [feed]
        save_json(RSS_PATH, data)
    return jsonify(feed=feed)


@bp.post("/api/x/rss-reader/edit")
@api
def rss_edit():
    with _lock:
        data = _rss()
        me = _me(data)
        fid = request.form.get("id", "")
        if request.form.get("remove"):
            me["feeds"] = [f for f in me["feeds"] if f["id"] != fid]
        else:
            for f in me["feeds"]:
                if f["id"] == fid:
                    f["title"] = request.form.get("title", f["title"])[:200]
                    f["folder"] = request.form.get("folder", f.get("folder", ""))[:40]
        save_json(RSS_PATH, data)
    return jsonify(ok=True)


@bp.get("/api/x/rss-reader/items")
@api
def rss_items():
    data = _rss()
    me = _me(data)
    read, starred = set(me["read"]), set(me["starred"])
    want = request.args.get("feed", "")
    folder = request.args.get("folder", "")
    feeds = {f["id"]: f for f in me["feeds"] if (not want or f["id"] == want) and (not folder or f.get("folder") == folder)}
    items = []
    for fid, fd in feeds.items():
        for it in load_json(ITEMS_DIR / f"{fid}.json", []):
            it.update(feed=fid, feed_title=fd["title"], read=it["id"] in read, starred=it["id"] in starred)
            items.append(it)
    mode = request.args.get("show", "all")
    if mode == "unread":
        items = [i for i in items if not i["read"]]
    elif mode == "starred":
        items = [i for i in items if i["starred"]]
        items += [i for i in me.get("starred_items", []) if i["id"] not in {x["id"] for x in items}]
    q = request.args.get("q", "").lower()
    if q:
        items = [i for i in items if q in i["title"].lower() or q in i["summary"].lower()]
    items.sort(key=lambda i: -i["time"])
    return jsonify(items=items[:500])


@bp.post("/api/x/rss-reader/mark")
@api
def rss_mark():
    ids = json.loads(request.form.get("ids", "[]"))
    what = request.form.get("what", "read")
    on = request.form.get("on", "1") == "1"
    with _lock:
        data = _rss()
        me = _me(data)
        key = "starred" if what == "star" else "read"
        cur = set(me[key])
        cur = cur | set(ids) if on else cur - set(ids)
        me[key] = list(cur)[-20000:]
        save_json(RSS_PATH, data)
    return jsonify(ok=True)


@bp.post("/api/x/rss-reader/refresh")
@api
def rss_refresh():
    def work(job):
        data = _rss()
        me = _me(data)
        errors = 0
        for n, fd in enumerate(me["feeds"]):
            job["progress"] = n / max(1, len(me["feeds"]))
            try:
                refresh_feed(fd)
            except Exception as exc:  # noqa: BLE001
                fd["error"] = str(exc)[:200]
                errors += 1
        with _lock:
            fresh = _rss()
            info = {f["id"]: f for f in me["feeds"]}
            for f in _me(fresh)["feeds"]:
                f.update({k: info.get(f["id"], {}).get(k, f.get(k)) for k in ("checked", "error", "title", "site")})
            save_json(RSS_PATH, fresh)
        return {"errors": errors}
    return jsonify(job=start_job("rss-reader", work))


@bp.get("/api/x/rss-reader/job/<jid>")
def rss_job(jid):
    return job_json(jid, "rss-reader")


@bp.post("/api/x/rss-reader/opml")
@api
def rss_opml_import():
    text = request.form.get("opml", "")
    urls = re.findall(r'xmlUrl="([^"]+)"', text)
    if not urls:
        raise ToolError("No feeds found in this OPML file.")
    with _lock:
        data = _rss()
        me = _me(data)
        have = {f["id"] for f in me["feeds"]}
        added = 0
        for m in re.finditer(r"<outline[^>]*>", text):
            tag = m.group(0)
            u = re.search(r'xmlUrl="([^"]+)"', tag)
            if not u:
                continue
            url = html.unescape(u.group(1))
            fid = hashlib.sha1(url.encode()).hexdigest()[:12]
            if fid in have:
                continue
            t = re.search(r'(?:title|text)="([^"]*)"', tag)
            me["feeds"].append({"id": fid, "url": url, "title": html.unescape(t.group(1)) if t else url, "folder": "", "site": ""})
            have.add(fid)
            added += 1
        save_json(RSS_PATH, data)
    return jsonify(added=added)


@bp.get("/api/x/rss-reader/opml")
def rss_opml_export():
    me = _me(_rss())
    body = "\n".join(f'    <outline type="rss" text="{html.escape(f["title"])}" title="{html.escape(f["title"])}" xmlUrl="{html.escape(f["url"])}" htmlUrl="{html.escape(f.get("site", ""))}"/>'
                     for f in me["feeds"])
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>LocalWOW feeds</title></head>\n  <body>\n{body}\n  </body>\n</opml>\n'
    return Response(xml, mimetype="text/x-opml", headers={"Content-Disposition": "attachment; filename=feeds.opml"})


# ---------------------------------------------------------------------------
# Bookmarks
# ---------------------------------------------------------------------------
BM_PATH = DATA_DIR / "bookmarks.json"


def _bm() -> dict:
    return load_json(BM_PATH, {"users": {}})


@bp.get("/api/x/bookmarks/list")
@api
def bm_list():
    return jsonify(items=_bm()["users"].get(owner() or "_", []))


@bp.post("/api/x/bookmarks/meta")
@api
def bm_meta():
    url = request.form.get("url", "").strip()
    if url and not re.match(r"https?://", url):
        url = "https://" + url
    try:
        return jsonify(page_meta(url))
    except ToolError as exc:
        return jsonify(url=url, title="", description="", icon="", error=str(exc))


@bp.post("/api/x/bookmarks/save")
@api
def bm_save():
    items = json.loads(request.form.get("items", "[]"))
    clean = []
    for b in items[:20000]:
        url = str(b.get("url", "")).strip()
        if not url:
            continue
        clean.append({"id": str(b.get("id") or uuid.uuid4().hex[:10]), "url": url[:2000], "title": str(b.get("title", ""))[:300],
                      "description": str(b.get("description", ""))[:1000], "tags": [str(t)[:40] for t in b.get("tags", [])][:20],
                      "folder": str(b.get("folder", ""))[:80], "icon": str(b.get("icon", ""))[:2000], "created": int(b.get("created") or time.time()),
                      "pinned": bool(b.get("pinned")), "visits": int(b.get("visits") or 0), "dead": b.get("dead")})
    with _lock:
        data = _bm()
        data["users"][owner() or "_"] = clean
        save_json(BM_PATH, data)
    return jsonify(ok=True, count=len(clean))


@bp.post("/api/x/bookmarks/check")
@api
def bm_check():
    urls = json.loads(request.form.get("urls", "[]"))[:2000]

    def work(job):
        import concurrent.futures as cf

        res = {}

        def one(u):
            try:
                req = urllib.request.Request(u, headers={"User-Agent": UA}, method="GET")
                with urllib.request.urlopen(req, timeout=12) as r:
                    return u, r.status
            except urllib.error.HTTPError as exc:
                return u, exc.code
            except Exception:  # noqa: BLE001
                return u, 0
        with cf.ThreadPoolExecutor(16) as ex:
            for n, (u, code) in enumerate(ex.map(one, urls)):
                res[u] = code
                job["progress"] = (n + 1) / max(1, len(urls))
        return {"status": res}
    return jsonify(job=start_job("bookmarks", work))


@bp.get("/api/x/bookmarks/job/<jid>")
def bm_job(jid):
    return job_json(jid, "bookmarks")


# ---------------------------------------------------------------------------
# Countdown pages
# ---------------------------------------------------------------------------
CD_PATH = DATA_DIR / "countdowns.json"


def _cds() -> dict:
    return load_json(CD_PATH, {"items": []})


@bp.get("/api/x/countdown/list")
@api
def cd_list():
    me = owner()
    return jsonify(items=[c for c in _cds()["items"] if c.get("owner", "") == me])


@bp.post("/api/x/countdown/save")
@api
def cd_save():
    j = json.loads(request.form.get("item", "{}"))
    try:
        when = datetime.fromisoformat(str(j.get("when", "")))
    except ValueError:
        raise ToolError("Please choose a date and time.")
    with _lock:
        data = _cds()
        cid = j.get("id") or secrets.token_urlsafe(6)
        old = next((c for c in data["items"] if c["id"] == cid), None)
        if old and old.get("owner", "") != owner():
            raise ToolError("Only the person who created it can change it.")
        item = {"id": cid, "title": str(j.get("title", ""))[:120] or "Countdown", "when": when.isoformat(), "tz": str(j.get("tz", ""))[:60],
                "subtitle": str(j.get("subtitle", ""))[:300], "done": str(j.get("done", ""))[:200], "emoji": str(j.get("emoji", ""))[:8],
                "theme": j.get("theme") if j.get("theme") in ("night", "party", "ocean", "forest", "sunset", "mono") else "night",
                "units": j.get("units") if j.get("units") in ("days", "weeks") else "days", "owner": owner(),
                "created": (old or {}).get("created", int(time.time()))}
        data["items"] = [item if c["id"] == cid else c for c in data["items"]] if old else data["items"] + [item]
        save_json(CD_PATH, data)
    return jsonify(item=item, url=f"/c/{cid}")


@bp.post("/api/x/countdown/delete")
@api
def cd_delete():
    with _lock:
        data = _cds()
        data["items"] = [c for c in data["items"] if not (c["id"] == request.form.get("id") and c.get("owner", "") == owner())]
        save_json(CD_PATH, data)
    return jsonify(ok=True)


@bp.get("/c/<cid>")
def cd_page(cid: str):
    c = next((x for x in _cds()["items"] if x["id"] == cid), None)
    if not c:
        return render_template("share/gone.html"), 404
    return render_template("share/countdown.html", c=c)


# ---------------------------------------------------------------------------
# Secret Santa
# ---------------------------------------------------------------------------
SANTA_PATH = DATA_DIR / "secret-santa.json"


def draw(names: list[str], exclude: list[tuple[str, str]], tries: int = 4000) -> dict[str, str]:
    """Everyone gives to someone else, nobody to an excluded partner (both directions)."""
    bad = {(a, b) for a, b in exclude} | {(b, a) for a, b in exclude}
    n = len(names)
    rng = random.SystemRandom()
    for _ in range(tries):
        order = names[:]
        rng.shuffle(order)
        # one big circle avoids small closed loops and makes the draw feel fair
        pairs = {order[i]: order[(i + 1) % n] for i in range(n)}
        if all((g, r) not in bad for g, r in pairs.items()):
            return pairs
    raise ToolError("With these exclusions no draw is possible. Remove some exclusions.")


def _santa() -> dict:
    return load_json(SANTA_PATH, {"draws": []})


def _public_draw(d: dict) -> dict:
    return {k: v for k, v in d.items() if k != "participants"} | {
        "participants": [{"name": p["name"], "token": p["token"], "seen": p.get("seen"), "wish": bool(p.get("wish"))} for p in d["participants"]]}


@bp.get("/api/x/secret-santa/list")
@api
def santa_list():
    me = owner()
    return jsonify(draws=[_public_draw(d) for d in _santa()["draws"] if d.get("owner", "") == me])


@bp.post("/api/x/secret-santa/create")
@api
def santa_create():
    j = json.loads(request.form.get("draw", "{}"))
    names = [re.sub(r"\s+", " ", str(n)).strip()[:60] for n in j.get("names", [])]
    names = [n for n in names if n]
    if len(names) < 3:
        raise ToolError("Add at least three people.")
    if len({n.lower() for n in names}) != len(names):
        raise ToolError("Every name must be different.")
    excl = [(str(a), str(b)) for a, b in j.get("exclude", []) if a in names and b in names and a != b]
    pairs = draw(names, excl)
    d = {"id": uuid.uuid4().hex[:10], "title": str(j.get("title", ""))[:100] or "Secret Santa", "budget": str(j.get("budget", ""))[:40],
         "date": str(j.get("date", ""))[:40], "note": str(j.get("note", ""))[:600], "owner": owner(), "created": int(time.time()),
         "participants": [{"name": n, "token": secrets.token_urlsafe(9), "gives_to": pairs[n], "seen": None, "wish": ""} for n in names],
         "exclude": excl}
    with _lock:
        data = _santa()
        data["draws"].append(d)
        save_json(SANTA_PATH, data)
    return jsonify(draw=_public_draw(d))


@bp.post("/api/x/secret-santa/delete")
@api
def santa_delete():
    with _lock:
        data = _santa()
        data["draws"] = [d for d in data["draws"] if not (d["id"] == request.form.get("id") and d.get("owner", "") == owner())]
        save_json(SANTA_PATH, data)
    return jsonify(ok=True)


def _by_token(token: str):
    data = _santa()
    for d in data["draws"]:
        for p in d["participants"]:
            if secrets.compare_digest(p["token"], token):
                return data, d, p
    return data, None, None


@bp.route("/s/<token>", methods=["GET", "POST"])
def santa_page(token: str):
    with _lock:
        data, d, p = _by_token(token)
        if not d:
            return render_template("share/gone.html"), 404
        reveal = request.method == "POST" and request.form.get("reveal") == "1"
        if request.method == "POST" and "wish" in request.form:
            p["wish"] = request.form.get("wish", "")[:600]
            reveal = True
        if reveal:
            p["seen"] = p.get("seen") or int(time.time())
        save_json(SANTA_PATH, data)
    to = next(x for x in d["participants"] if x["name"] == p["gives_to"])
    return render_template("share/santa.html", d=d, p=p, reveal=reveal, wish_of_receiver=to.get("wish", ""))


# ---------------------------------------------------------------------------
for slug, name, cat, group, icon, desc, long in [
    ("rss-reader", "RSS Reader", "productivity", "Read", "list", "Follow blogs, news and YouTube channels in one place",
     "Add a site or feed address, sort feeds into folders, mark as read or star. The server checks for new posts every 30 minutes. OPML import and export."),
    ("bookmarks", "Bookmark Manager", "productivity", "Read", "star", "Save links with tags and folders, on the server for every device",
     "Titles and icons are filled in for you. Search, tags, pinned links, a dead-link check and import/export of browser bookmark files."),
    ("countdown", "Countdown Pages", "everyday", "Time", "clock", "Make a countdown page for a birthday, holiday or launch",
     "Choose a date, a title and a look, then share the link. Opens without a login, e.g. on a TV or a phone."),
    ("secret-santa", "Secret Santa Draw", "everyday", "Fun", "star", "Draw names for a gift exchange, everyone gets a private link",
     "Nobody draws themselves, couples can be kept apart, and even the organizer doesn't see who drew whom. Each person can leave a wish."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False, multiple=False,
                  long_description=long))
