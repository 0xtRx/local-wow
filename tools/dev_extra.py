"""Batch 5 network and developer tools: MAC vendor lookup, WHOIS & SSL expiry watcher,
API tester (requests sent by the server, so CORS does not matter), mock JSON API,
webhook catcher and a config file validator.

Mock endpoints (/mock/<id>/...) and webhook URLs (/hook/<id>) answer without a login, because
other programs call them. Everything else sits under /api/x/<slug>/ like the other tools.
"""
from __future__ import annotations

import base64
import configparser
import http.client
import json
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone

try:
    import tomllib
except ImportError:  # Python 3.10
    tomllib = None

from flask import Blueprint, Response, jsonify, request

from . import background, webutil
from .i18n import translate
from .host_tools import mac_vendor
from .net_tools import _notify, check_ssl
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, clean_host, load_json, owner, save_json

bp = Blueprint("dev_extra", __name__)
_lock = threading.Lock()


# ---------------------------------------------------------------------------
# MAC vendor lookup
# ---------------------------------------------------------------------------
MAC_RX = re.compile(r"\b([0-9A-Fa-f]{2}(?:[:\-. ]?[0-9A-Fa-f]{2}){2,5})\b")


@bp.post("/api/x/mac-vendor/lookup")
@api
def mac_lookup():
    text = request.form.get("text", "")[:200_000]
    rows, seen = [], set()
    for m in MAC_RX.finditer(text):
        hexs = re.sub(r"[^0-9A-Fa-f]", "", m.group(1)).upper()
        if len(hexs) not in (6, 12) or hexs in seen:
            continue
        seen.add(hexs)
        first = int(hexs[:2], 16)
        mac = ":".join(hexs[i:i + 2] for i in range(0, len(hexs), 2))
        vendor = mac_vendor(hexs)
        rows.append({"mac": mac, "prefix": mac[:8], "vendor": "" if vendor == "(private address)" else vendor,
                     "private": bool(first & 2), "multicast": bool(first & 1), "broadcast": hexs == "F" * 12})
    if not rows and text.strip():
        # search by maker name
        q = text.strip().lower()
        mac_vendor("000000")  # load the list
        from . import host_tools

        for prefix, name in (host_tools._oui or {}).items():
            if q in name.lower():
                rows.append({"mac": "", "prefix": ":".join(prefix[i:i + 2] for i in range(0, 6, 2)), "vendor": name, "private": False,
                             "multicast": False, "broadcast": False})
                if len(rows) >= 300:
                    break
    from . import host_tools

    return jsonify(rows=rows, database=bool(host_tools._oui), count=len(host_tools._oui or {}))


# ---------------------------------------------------------------------------
# WHOIS and SSL expiry watcher
# ---------------------------------------------------------------------------
WATCH_PATH = DATA_DIR / "domain-watch.json"
DATE_KEYS = {"expires": ("registry expiry date", "registrar registration expiration date", "expiry date", "expiration date",
                         "paid-till", "expires", "expire", "renewal date"),
             "created": ("creation date", "created", "registered", "registration time"),
             "updated": ("updated date", "changed", "last updated", "last-update")}


def _whois_query(server: str, query: str) -> str:
    with socket.create_connection((server, 43), timeout=10) as s:
        q = f"-T dn,ace {query}" if server == "whois.denic.de" else query
        s.sendall(q.encode("idna") + b"\r\n")
        chunks = []
        while True:
            b = s.recv(8192)
            if not b:
                break
            chunks.append(b)
            if sum(map(len, chunks)) > 400_000:
                break
    return b"".join(chunks).decode("utf-8", "replace")


def _parse_date(v: str) -> str:
    v = v.strip()
    m = re.search(r"(\d{4}-\d{2}-\d{2})", v)
    if m:
        return m.group(1)
    for cand in {v, v.split(" (")[0], v.split()[0] if v.split() else v}:
        for fmt in ("%d-%b-%Y", "%d.%m.%Y", "%Y.%m.%d", "%d/%m/%Y", "%Y/%m/%d", "%Y%m%d", "%d-%b-%Y %H:%M:%S"):
            try:
                return datetime.strptime(cand.strip(), fmt).date().isoformat()
            except ValueError:
                continue
    return ""


def _rdap(domain: str) -> dict:
    req = urllib.request.Request(f"https://rdap.org/domain/{urllib.parse.quote(domain)}", headers={"Accept": "application/rdap+json"})
    with urllib.request.urlopen(req, timeout=15) as r:
        j = json.loads(r.read())
    out = {"source": "RDAP", "raw": json.dumps(j, indent=2)[:60000], "nameservers": [n.get("ldhName", "").lower() for n in j.get("nameservers", [])],
           "status": j.get("status", [])}
    for e in j.get("events", []):
        k = {"expiration": "expires", "registration": "created", "last changed": "updated"}.get(e.get("eventAction"))
        if k:
            out[k] = e.get("eventDate", "")[:10]
    for ent in j.get("entities", []):
        if "registrar" in ent.get("roles", []):
            vc = ent.get("vcardArray", [None, []])[1]
            out["registrar"] = next((x[3] for x in vc if x[0] == "fn"), "")
    return out


def whois(domain: str) -> dict:
    domain = domain.strip().lower().rstrip(".")
    domain = re.sub(r"^[a-z]+://", "", domain).split("/")[0].split(":")[0]
    if domain.startswith("www."):
        domain = domain[4:]
    if not re.fullmatch(r"[a-z0-9äöüß.-]+\.[a-z0-9-]{2,}", domain):
        raise ToolError("Enter a domain like example.com.")
    raw, err = "", ""
    try:
        tld = domain.rsplit(".", 1)[1]
        iana = _whois_query("whois.iana.org", tld)
        m = re.search(r"^whois:\s*(\S+)", iana, re.M)
        server = m.group(1) if m else ""
        if server:
            raw = _whois_query(server, domain)
            ref = re.search(r"Registrar WHOIS Server:\s*(\S+)", raw, re.I)
            if ref and ref.group(1).lower() != server.lower():
                try:
                    raw = raw + "\n\n" + _whois_query(ref.group(1).replace("whois://", ""), domain)
                except OSError:
                    pass
    except OSError as exc:
        err = str(exc)
    out = {"domain": domain, "source": "WHOIS", "raw": raw[:60000], "nameservers": [], "status": []}
    for line in raw.splitlines():
        k, _, v = line.partition(":")
        k, v = k.strip().lower(), v.strip()
        if not v:
            continue
        for key, names in DATE_KEYS.items():
            if k in names and key not in out:
                out[key] = _parse_date(v)
        if k in ("registrar", "sponsoring registrar") and "registrar" not in out:
            out["registrar"] = v
        if k in ("name server", "nserver", "nameserver") and v.split()[0].lower() not in out["nameservers"]:
            out["nameservers"].append(v.split()[0].lower())
        if k in ("domain status", "status"):
            out["status"].append(v.split()[0])
    if "expires" not in out or not raw:
        try:
            r = _rdap(domain)
            for k, v in r.items():
                if v and (k not in out or not out[k]):
                    out[k] = v
            if not raw:
                out["source"] = "RDAP"
        except Exception as exc:  # noqa: BLE001
            if not raw:
                raise ToolError(f"No WHOIS answer for {domain}: {err or exc}")
    if out.get("expires"):
        out["days_left"] = (datetime.fromisoformat(out["expires"]).date() - datetime.now().date()).days
    if re.search(r"no match|not found|no entries found|status:\s*free", raw, re.I) and not out.get("created"):
        out["available"] = True
    return out


@bp.post("/api/x/domain-watch/whois")
@api
def whois_api():
    return jsonify(whois(request.form.get("domain", "")))


def _watch() -> dict:
    return load_json(WATCH_PATH, {"items": []})


def _check_item(it: dict) -> dict:
    res = {"checked": int(time.time())}
    if it.get("ssl", True):
        try:
            r = check_ssl(clean_host(it["domain"]), int(it.get("port") or 443), "")
            c = r["chain"][0]
            res.update(ssl_expires=c["not_after"][:10], ssl_days=c["days_left"], ssl_issuer=c["issuer"], ssl_trusted=r["trusted"],
                       ssl_error=r.get("error") or "")
        except Exception as exc:  # noqa: BLE001
            res.update(ssl_error=str(exc)[:200], ssl_days=None)
    if it.get("whois", True):
        try:
            w = whois(it["domain"])
            res.update(domain_expires=w.get("expires", ""), domain_days=w.get("days_left"), registrar=w.get("registrar", ""), whois_error="")
        except Exception as exc:  # noqa: BLE001
            res.update(whois_error=str(exc)[:200], domain_days=None)
    return res


def _maybe_notify(it: dict, res: dict) -> None:
    warn = int(it.get("warn_days", 21))
    msgs = []
    if res.get("ssl_days") is not None and res["ssl_days"] <= warn:
        msgs.append(f"SSL certificate expires in {res['ssl_days']} days")
    if res.get("domain_days") is not None and res["domain_days"] <= warn:
        msgs.append(f"domain expires in {res['domain_days']} days")
    today = datetime.now().date().isoformat()
    if msgs and it.get("notify") and it.get("notified") != today:
        _notify({"id": it["id"], "name": it["domain"], "target": it["domain"], "notify": it["notify"],
                 "notify_format": it.get("notify_format", "ntfy")}, False, "; ".join(msgs))
        it["notified"] = today


@background.every(3600, "domain-watch")
def watch_tick() -> None:
    data = _watch()
    changed = False
    for it in data["items"]:
        if time.time() - (it.get("result") or {}).get("checked", 0) > 12 * 3600:
            it["result"] = _check_item(it)
            _maybe_notify(it, it["result"])
            changed = True
    if changed:
        with _lock:
            fresh = _watch()
            byid = {i["id"]: i for i in data["items"]}
            for it in fresh["items"]:
                if it["id"] in byid:
                    it.update({k: byid[it["id"]][k] for k in ("result", "notified") if k in byid[it["id"]]})
            save_json(WATCH_PATH, fresh)


@bp.get("/api/x/domain-watch/list")
@api
def watch_list():
    return jsonify(items=_watch()["items"])


@bp.post("/api/x/domain-watch/save")
@api
def watch_save():
    j = json.loads(request.form.get("item", "{}"))
    dom = str(j.get("domain", "")).strip().lower()
    dom = re.sub(r"^[a-z]+://", "", dom).split("/")[0]
    host = clean_host(dom.split(":")[0])
    port = int(dom.split(":")[1]) if ":" in dom and dom.split(":")[1].isdigit() else int(j.get("port") or 443)
    notify = str(j.get("notify", "")).strip()
    if notify and not re.match(r"https?://", notify):
        raise ToolError("The notification address must start with http:// or https://.")
    it = {"id": j.get("id") or uuid.uuid4().hex[:8], "domain": host, "port": port, "ssl": j.get("ssl", True) is not False,
          "whois": j.get("whois", True) is not False and not re.fullmatch(r"[\d.:]+", host), "warn_days": max(1, min(int(j.get("warn_days", 21) or 21), 365)),
          "notify": notify, "notify_format": j.get("notify_format") if j.get("notify_format") in ("ntfy", "discord", "slack", "json") else "ntfy"}
    it["result"] = _check_item(it)
    with _lock:
        data = _watch()
        data["items"] = [it if x["id"] == it["id"] else x for x in data["items"]] if any(x["id"] == it["id"] for x in data["items"]) else data["items"] + [it]
        save_json(WATCH_PATH, data)
    return jsonify(item=it)


@bp.post("/api/x/domain-watch/delete")
@api
def watch_delete():
    with _lock:
        data = _watch()
        data["items"] = [x for x in data["items"] if x["id"] != request.form.get("id")]
        save_json(WATCH_PATH, data)
    return jsonify(ok=True)


@bp.post("/api/x/domain-watch/check")
@api
def watch_check():
    with _lock:
        data = _watch()
        for it in data["items"]:
            if it["id"] == request.form.get("id"):
                it["result"] = _check_item(it)
                save_json(WATCH_PATH, data)
                return jsonify(item=it)
    raise ToolError("Unknown entry.")


# ---------------------------------------------------------------------------
# API tester (the server sends the request)
# ---------------------------------------------------------------------------
@bp.post("/api/x/api-tester/send")
@api
def api_send():
    return jsonify(send_request(json.loads(request.form.get("req", "{}"))))


def send_request(j: dict) -> dict:
    """Send an HTTP request described by the API tester's JSON (also used by the GraphQL tester and OpenAPI viewer)."""
    url = str(j.get("url", "")).strip()
    if not re.match(r"https?://[^\s/]+", url):
        raise ToolError("Enter an address starting with http:// or https://.")
    method = str(j.get("method", "GET")).upper()
    if method not in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"):
        raise ToolError("Unknown method.")
    params = [(p["k"], p.get("v", "")) for p in j.get("params", []) if p.get("k") and p.get("on", True)]
    if params:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    headers = {h["k"]: h.get("v", "") for h in j.get("headers", []) if h.get("k") and h.get("on", True)}
    auth = j.get("auth") or {}
    if auth.get("type") == "bearer" and auth.get("token"):
        headers["Authorization"] = f"Bearer {auth['token']}"
    elif auth.get("type") == "basic" and auth.get("user"):
        headers["Authorization"] = "Basic " + base64.b64encode(f"{auth['user']}:{auth.get('password', '')}".encode()).decode()
    elif auth.get("type") == "apikey" and auth.get("name"):
        headers[auth["name"]] = auth.get("value", "")
    body = None
    bt = j.get("body_type", "none")
    if method not in ("GET", "HEAD") and bt != "none":
        if bt == "json":
            body = str(j.get("body", "")).encode()
            headers.setdefault("Content-Type", "application/json")
        elif bt == "form":
            body = urllib.parse.urlencode([(p["k"], p.get("v", "")) for p in j.get("form", []) if p.get("k")]).encode()
            headers.setdefault("Content-Type", "application/x-www-form-urlencoded")
        else:
            body = str(j.get("body", "")).encode()
            headers.setdefault("Content-Type", "text/plain; charset=utf-8")
    headers.setdefault("User-Agent", "LocalWOW API Tester")
    ctx = ssl.create_default_context()
    if j.get("insecure"):
        ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    handlers = [urllib.request.HTTPSHandler(context=ctx)] + ([] if j.get("follow", True) else [NoRedirect()])
    opener = urllib.request.build_opener(*handlers)
    t0 = time.perf_counter()
    try:
        r = opener.open(urllib.request.Request(url, data=body, headers=headers, method=method), timeout=float(j.get("timeout") or 30))
        status, reason, rh, data = r.status, r.reason, list(r.headers.items()), r.read(20 * 1024 * 1024 + 1)
        final = r.geturl()
    except urllib.error.HTTPError as exc:
        status, reason, rh, data, final = exc.code, exc.reason, list(exc.headers.items()), exc.read(20 * 1024 * 1024 + 1), url
    except (urllib.error.URLError, OSError, http.client.HTTPException, ValueError) as exc:
        raise ToolError(f"The request failed: {getattr(exc, 'reason', exc)}")
    ms = round((time.perf_counter() - t0) * 1000)
    ctype = next((v for k, v in rh if k.lower() == "content-type"), "")
    truncated = len(data) > 20 * 1024 * 1024
    data = data[:20 * 1024 * 1024]
    text = None
    if re.search(r"json|text|xml|html|javascript|csv|yaml|x-www-form", ctype) or not ctype:
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = None
    return dict(status=status, reason=reason, headers=rh, ms=ms, size=len(data), url=final, content_type=ctype, truncated=truncated,
                text=text, base64=None if text is not None else base64.b64encode(data[:5 * 1024 * 1024]).decode())


# ---------------------------------------------------------------------------
# Mock JSON API
# ---------------------------------------------------------------------------
MOCK_PATH = DATA_DIR / "mock-api.json"


def _mocks() -> dict:
    return load_json(MOCK_PATH, {"apis": []})


@bp.get("/api/x/mock-api/list")
@api
def mock_list():
    me = owner()
    return jsonify(apis=[a for a in _mocks()["apis"] if a.get("owner", "") == me])


@bp.post("/api/x/mock-api/save")
@api
def mock_save():
    j = json.loads(request.form.get("api", "{}"))
    routes = []
    for r in j.get("routes", [])[:200]:
        path = "/" + str(r.get("path", "")).strip().strip("/")
        if not re.fullmatch(r"/[\w\-./:{}]*", path):
            raise ToolError(f"Invalid path: {path}")
        body = str(r.get("body", ""))
        if r.get("type", "json") == "json" and body.strip():
            try:
                json.loads(body)
            except ValueError as exc:
                raise ToolError(f"{path}: the JSON is not valid ({exc}).")
        routes.append({"method": str(r.get("method", "GET")).upper()[:7], "path": path, "status": max(100, min(int(r.get("status", 200) or 200), 599)),
                       "type": r.get("type", "json") if r.get("type") in ("json", "text", "html") else "json", "body": body[:1_000_000],
                       "delay": max(0, min(int(r.get("delay", 0) or 0), 30000)), "headers": str(r.get("headers", ""))[:2000]})
    with _lock:
        data = _mocks()
        mid = j.get("id") or uuid.uuid4().hex[:8]
        old = next((a for a in data["apis"] if a["id"] == mid), None)
        if old and old.get("owner", "") != owner():
            raise ToolError("Only the person who created it can change it.")
        item = {"id": mid, "name": str(j.get("name", ""))[:80] or "Mock API", "routes": routes, "cors": j.get("cors", True) is not False,
                "owner": owner(), "hits": (old or {}).get("hits", [])}
        data["apis"] = [item if a["id"] == mid else a for a in data["apis"]] if old else data["apis"] + [item]
        save_json(MOCK_PATH, data)
    return jsonify(api=item)


@bp.post("/api/x/mock-api/delete")
@api
def mock_delete():
    with _lock:
        data = _mocks()
        data["apis"] = [a for a in data["apis"] if not (a["id"] == request.form.get("id") and a.get("owner", "") == owner())]
        save_json(MOCK_PATH, data)
    return jsonify(ok=True)


def _match(pattern: str, path: str) -> dict | None:
    rx = "^" + re.sub(r"\\\{(\w+)\\\}", r"(?P<\1>[^/]+)", re.escape(pattern.rstrip("/") or "/")) + "/?$"
    m = re.match(rx, path.rstrip("/") or "/")
    return m.groupdict() if m else None


@bp.route("/mock/<mid>/", defaults={"rest": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])
@bp.route("/mock/<mid>/<path:rest>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])
def mock_serve(mid: str, rest: str):
    a = next((x for x in _mocks()["apis"] if x["id"] == mid), None)
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"} if a and a.get("cors") else {}
    if not a:
        return jsonify(error="Unknown mock API"), 404
    if request.method == "OPTIONS" and cors:
        return "", 204, cors
    path = "/" + rest
    for r in a["routes"]:
        params = _match(r["path"], path)
        if params is not None and r["method"] in (request.method, "ANY"):
            if r["delay"]:
                time.sleep(r["delay"] / 1000)
            body = r["body"]
            for k, v in {**params, **request.args.to_dict()}.items():
                body = body.replace("{{" + k + "}}", v.replace('"', '\\"') if r["type"] == "json" else v)
            hdrs = dict(cors)
            for line in r["headers"].splitlines():
                k, _, v = line.partition(":")
                if k.strip() and v.strip():
                    hdrs[k.strip()] = v.strip()
            ctype = {"json": "application/json", "text": "text/plain; charset=utf-8", "html": "text/html; charset=utf-8"}[r["type"]]
            return Response(body, status=r["status"], headers=hdrs, content_type=ctype)
    return Response(json.dumps({"error": "No route for " + request.method + " " + path}), status=404, headers=cors, content_type="application/json")


# ---------------------------------------------------------------------------
# Webhook catcher
# ---------------------------------------------------------------------------
HOOK_PATH = DATA_DIR / "webhooks.json"
_hooks_mem: dict[str, list] = {}


def _hooks() -> dict:
    return load_json(HOOK_PATH, {"bins": []})


@bp.get("/api/x/webhook-catcher/list")
@api
def hook_list():
    me = owner()
    bins = [b for b in _hooks()["bins"] if b.get("owner", "") == me]
    return jsonify(bins=[{**b, "count": len(_load_reqs(b["id"]))} for b in bins])


@bp.post("/api/x/webhook-catcher/create")
@api
def hook_create():
    with _lock:
        data = _hooks()
        b = {"id": uuid.uuid4().hex[:12], "name": request.form.get("name", "")[:60] or "Webhook", "owner": owner(), "created": int(time.time()),
             "status": max(100, min(int(request.form.get("status", 200) or 200), 599)), "reply": request.form.get("reply", "")[:5000]}
        data["bins"].append(b)
        save_json(HOOK_PATH, data)
    return jsonify(bin=b)


@bp.post("/api/x/webhook-catcher/delete")
@api
def hook_delete():
    hid = request.form.get("id", "")
    with _lock:
        data = _hooks()
        data["bins"] = [b for b in data["bins"] if not (b["id"] == hid and b.get("owner", "") == owner())]
        save_json(HOOK_PATH, data)
        (DATA_DIR / "webhooks" / f"{hid}.json").unlink(missing_ok=True)
    return jsonify(ok=True)


def _load_reqs(hid: str) -> list:
    if not re.fullmatch(r"[0-9a-f]{12}", hid):
        return []
    return load_json(DATA_DIR / "webhooks" / f"{hid}.json", [])


@bp.get("/api/x/webhook-catcher/<hid>/requests")
@api
def hook_requests(hid: str):
    b = next((x for x in _hooks()["bins"] if x["id"] == hid and x.get("owner", "") == owner()), None)
    if not b:
        raise ToolError("Unknown webhook.")
    if request.args.get("clear"):
        save_json(DATA_DIR / "webhooks" / f"{hid}.json", [])
    reqs = _load_reqs(hid)
    since = request.args.get("since", "")
    if since:
        reqs = [r for r in reqs if r["time"] > float(since)]
    return jsonify(requests=reqs[:200])


@bp.route("/hook/<hid>", defaults={"rest": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
@bp.route("/hook/<hid>/<path:rest>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
def hook_catch(hid: str, rest: str):
    b = next((x for x in _hooks()["bins"] if x["id"] == hid), None)
    if not b:
        return jsonify(error="Unknown webhook"), 404
    raw = request.get_data(cache=False)[:1024 * 1024]
    try:
        body, binary = raw.decode("utf-8"), False
    except UnicodeDecodeError:
        body, binary = base64.b64encode(raw).decode(), True
    entry = {"id": uuid.uuid4().hex[:10], "time": time.time(), "method": request.method, "path": "/" + rest,
             "query": request.query_string.decode("utf-8", "replace"), "headers": [[k, v] for k, v in request.headers.items()],
             "body": body, "binary": binary, "size": request.content_length or len(raw),
             "ip": request.headers.get("X-Forwarded-For", request.remote_addr or "")}
    with _lock:
        p = DATA_DIR / "webhooks" / f"{hid}.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        reqs = load_json(p, [])
        reqs.insert(0, entry)
        save_json(p, reqs[:200])
    return Response(b.get("reply") or json.dumps({"ok": True}), status=b.get("status", 200),
                    content_type="application/json" if (b.get("reply") or "{").lstrip().startswith(("{", "[")) else "text/plain; charset=utf-8",
                    headers={"Access-Control-Allow-Origin": "*"})


# ---------------------------------------------------------------------------
# Config validator
# ---------------------------------------------------------------------------
def _line_of(exc: Exception, default: int = 0) -> int:
    for attr in ("lineno",):
        if getattr(exc, attr, None):
            return int(getattr(exc, attr))
    mark = getattr(exc, "problem_mark", None)
    if mark is not None:
        return mark.line + 1
    m = re.search(r"line (\d+)", str(exc))
    return int(m.group(1)) if m else default


def validate_config(text: str, kind: str, example: str = "") -> dict:
    issues: list[dict] = []
    keys: list[str] = []
    add = lambda line, level, msg: issues.append({"line": line, "level": level, "msg": msg})  # noqa: E731
    if kind == "auto":
        s = text.lstrip()
        kind = "json" if s.startswith(("{", "[")) else "ini" if re.match(r"\[[^\]]+\]\s*$", s.splitlines()[0] if s else "") and "=" in text \
            else "toml" if re.search(r'^\s*\w[\w.-]*\s*=\s*["\[{\d tf]', text, re.M) and not re.search(r"^\s*\w+=\S", text, re.M) \
            else "env" if re.search(r"^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*=", text, re.M) else "yaml"
    if kind == "env":
        seen: dict[str, int] = {}
        for i, raw in enumerate(text.splitlines(), 1):
            line = raw.rstrip("\r")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            m = re.match(r"^\s*(export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*(=)?(.*)$", line)
            if not m or not m.group(3):
                add(i, "error", "Not a KEY=value line.")
                continue
            k, v = m.group(2), m.group(4)
            keys.append(k)
            if re.search(r"\s=|=\s", line.split("#")[0][: line.find("=") + 2]):
                add(i, "warn", "Spaces around = are not allowed by many tools (Docker, shell).")
            if not re.fullmatch(r"[A-Z_][A-Z0-9_]*", k):
                add(i, "info", f"{k}: variable names are usually UPPER_CASE.")
            if k in seen:
                add(i, "warn", f"{k} is set twice (also on line {seen[k]}). The last one wins.")
            seen[k] = i
            vs = v.strip()
            if vs[:1] in ("'", '"') and not (len(vs) > 1 and vs.endswith(vs[0])) and "#" not in vs:
                add(i, "error", "The quote is not closed.")
            elif vs and vs[0] not in "'\"" and re.search(r"\s", vs.split(" #")[0]):
                add(i, "warn", "The value has spaces but no quotes.")
            if not vs:
                add(i, "info", f"{k} is empty.")
            if re.search(r"(password|secret|token|key)", k, re.I) and vs.lower() in ("changeme", "password", "secret", "123456", "admin"):
                add(i, "warn", f"{k} still has a placeholder value.")
    elif kind == "json":
        try:
            obj = json.loads(text)
            keys = list(obj) if isinstance(obj, dict) else []
        except json.JSONDecodeError as exc:
            add(exc.lineno, "error", f"{exc.msg} (column {exc.colno})")
    elif kind == "yaml":
        import yaml

        for i, line in enumerate(text.splitlines(), 1):
            if "\t" in line[: len(line) - len(line.lstrip())]:
                add(i, "error", "Tabs can't be used for indentation in YAML.")
        try:
            docs = list(yaml.safe_load_all(text))
            obj = docs[0] if docs else None
            keys = list(obj) if isinstance(obj, dict) else []

            class Dupes(yaml.SafeLoader):
                pass

            def construct(loader, node, deep=False):
                seen = {}
                for kn, _ in node.value:
                    k = loader.construct_object(kn, deep=deep)
                    if k in seen:
                        add(kn.start_mark.line + 1, "warn", f"{k} is set twice (also on line {seen[k]}).")
                    seen[k] = kn.start_mark.line + 1
                return yaml.SafeLoader.construct_mapping(loader, node, deep)
            Dupes.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, construct)
            list(yaml.load_all(text, Loader=Dupes))
            for i, line in enumerate(text.splitlines(), 1):
                m = re.match(r"^\s*[\w.-]+:\s*(yes|no|on|off|Yes|No|ON|OFF)\s*$", line)
                if m:
                    add(i, "info", f"“{m.group(1)}” is read as true/false in YAML 1.1. Quote it if you mean the text.")
                if re.match(r"^\s*(?:-\s*|[\w.-]+:\s+)\d+:[0-5]?\d\s*$", line):
                    add(i, "info", "A value like 22:22 can be read as a number (base 60). Quote port mappings.")
        except yaml.YAMLError as exc:
            add(_line_of(exc, 1), "error", str(getattr(exc, "problem", None) or exc).strip())
    elif kind == "toml":
        if tomllib is None:
            raise ToolError("Checking TOML needs Python 3.11 or newer.")
        try:
            keys = list(tomllib.loads(text))
        except tomllib.TOMLDecodeError as exc:
            add(_line_of(exc, 1), "error", str(exc))
    elif kind == "ini":
        cp = configparser.ConfigParser(strict=True, interpolation=None)
        try:
            cp.read_string(text)
            keys = [f"{s}.{k}" for s in cp.sections() for k in cp[s]]
        except configparser.Error as exc:
            add(_line_of(exc, 1), "error", str(exc).split("\n")[0])
    else:
        raise ToolError("Unknown format.")
    keys = list(dict.fromkeys(keys))
    missing, extra = [], []
    if example.strip():
        ex = validate_config(example, kind)
        missing = [k for k in ex["keys"] if k not in keys]
        extra = [k for k in keys if k not in ex["keys"]]
    issues.sort(key=lambda x: (x["line"] or 0))
    return {"kind": kind, "issues": issues, "keys": keys, "missing": missing, "extra": extra,
            "ok": not any(i["level"] == "error" for i in issues)}


@bp.post("/api/x/config-validator/check")
@api
def config_check():
    text = request.form.get("text", "")
    if len(text) > 2_000_000:
        raise ToolError("The text is too long.")
    out = validate_config(text, request.form.get("kind", "auto"), request.form.get("example", ""))
    for i in out["issues"]:
        i["msg"] = translate(i["msg"], webutil.get_lang())
    return jsonify(out)


# ---------------------------------------------------------------------------
for slug, name, cat, group, icon, desc, long in [
    ("mac-vendor", "MAC Address Lookup", "network", "Lookup", "search", "Find the maker of a network device by its MAC address",
     "Paste one MAC or a whole list (e.g. from your router). Shows randomized private addresses too. Works offline."),
    ("domain-watch", "WHOIS & Expiry Watcher", "network", "Lookup", "calendar", "WHOIS lookup and reminders before domains and certificates expire",
     "Registrar, dates and name servers of any domain. Watch your domains and SSL certificates and get a notification weeks before they expire."),
    ("api-tester", "API Tester", "dev", "API", "bolt", "Send HTTP requests and inspect the answer, like a mini Postman",
     "Methods, query parameters, headers, JSON or form bodies, bearer and basic auth. Sent by the server, so CORS does not get in the way. History and collections in your browser."),
    ("mock-api", "Mock JSON API", "dev", "API", "code", "Fake REST endpoints with your own JSON for testing",
     "Define paths, status codes, delays and responses with {{placeholders}}. Every endpoint gets a real URL in your network."),
    ("webhook-catcher", "Webhook Catcher", "dev", "API", "download", "Get a URL that records every request sent to it",
     "See headers, query and body of webhooks from GitHub, Home Assistant, payment providers or your own scripts, live."),
    ("config-validator", ".env & Config Validator", "dev", "Test", "shield", "Check .env, YAML, JSON, TOML and INI files for mistakes",
     "Finds syntax errors with the line number, duplicate keys, unquoted spaces and YAML traps, and compares against a .env.example."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False, multiple=False,
                  long_description=long))
