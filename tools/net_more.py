"""Network tools, batch 6: scan history and scheduled scans for the network scanner, a DNS
blocklist tester (Pi-hole, AdGuard Home) and an HTTP header and redirect checker."""
from __future__ import annotations

import http.client
import json
import re
import socket
import ssl
import threading
import time
import urllib.parse
import urllib.request

from flask import Blueprint, jsonify, request

from . import background, host_tools
from .host_tools import cfg
from .registry import Tool, ToolError, register
from .webutil import DATA_DIR, api, load_json, save_json

bp = Blueprint("net_more", __name__)


def notify(url: str, fmt: str, title: str, text: str) -> str:
    """Send a short message to ntfy, Gotify-style, Discord, Slack or a JSON webhook. Returns '' or the error."""
    url = (url or "").strip()
    if not url:
        return ""
    if fmt == "discord":
        data, ctype = json.dumps({"content": f"**{title}**\n{text}"}).encode(), "application/json"
    elif fmt == "slack":
        data, ctype = json.dumps({"text": f"*{title}*\n{text}"}).encode(), "application/json"
    elif fmt == "json":
        data, ctype = json.dumps({"title": title, "text": text}).encode(), "application/json"
    else:
        data, ctype = text.encode(), "text/plain; charset=utf-8"
    try:
        urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"Content-Type": ctype, "Title": title.encode("ascii", "ignore").decode()}),
                               timeout=10).close()
        return ""
    except Exception as exc:  # noqa: BLE001
        return str(exc)[:200]


# ---------------------------------------------------------------------------
# Network scan history and scheduled scans
# ---------------------------------------------------------------------------
SCANS_PATH = DATA_DIR / "network-scans.json"
_scan_lock = threading.Lock()


def _scans() -> dict:
    return load_json(SCANS_PATH, {"history": [], "auto": {"network": "", "every_hours": 0, "notify": "", "notify_format": "ntfy", "last": 0}})


def record_scan(res: dict) -> None:
    with _scan_lock:
        data = _scans()
        prev = next((h for h in data["history"] if h["network"] == res["network"]), None)
        keys = {d["key"] for d in res["devices"]}
        before = {d["key"] for d in prev["devices"]} if prev else set()
        entry = {"time": res["time"], "network": res["network"], "count": len(keys),
                 "devices": [{"key": d["key"], "ip": d["ip"], "name": d.get("label") or d.get("hostname") or d.get("vendor") or ""} for d in res["devices"]],
                 "new": sorted(keys - before) if prev else [], "gone": sorted(before - keys) if prev else []}
        data["history"].insert(0, entry)
        del data["history"][300:]
        save_json(SCANS_PATH, data)
    res["history_entry"] = {k: entry[k] for k in ("time", "new", "gone")}


host_tools.SCAN_HOOKS.append(record_scan)


@bp.get("/api/x/network-scan/history")
@api
def scan_history():
    data = _scans()
    seen: dict[str, int] = {}
    for h in data["history"][:50]:
        for d in h["devices"]:
            seen[d["key"]] = seen.get(d["key"], 0) + 1
    return jsonify(history=[{k: v for k, v in h.items()} for h in data["history"][:100]], auto=data["auto"], presence=seen,
                   scans=min(50, len(data["history"])))


@bp.post("/api/x/network-scan/auto")
@api
def scan_auto():
    every = max(0, min(int(request.form.get("every_hours") or 0), 168))
    net = request.form.get("network", "").strip()
    if every:
        host_tools.parse_targets(net)  # validates
    with _scan_lock:
        data = _scans()
        data["auto"].update(network=net, every_hours=every, notify=request.form.get("notify", "").strip()[:500],
                            notify_format=request.form.get("notify_format", "ntfy"))
        save_json(SCANS_PATH, data)
    return jsonify(ok=True)


@background.every(300, "netscan-auto")
def scan_auto_tick() -> None:
    try:
        c = cfg()
    except Exception:  # noqa: BLE001
        return
    if not (c["enabled"] and c.get("network_scan", True)):
        return
    auto = _scans()["auto"]
    if not auto.get("every_hours") or time.time() - auto.get("last", 0) < auto["every_hours"] * 3600:
        return
    with _scan_lock:
        data = _scans()
        data["auto"]["last"] = int(time.time())
        save_json(SCANS_PATH, data)
    try:
        res = host_tools.scan_network(auto["network"])
    except Exception:  # noqa: BLE001
        return
    new = [d for d in res["devices"] if d.get("new")]
    if new and auto.get("notify"):
        lines = [f"{d['ip']}  {d.get('hostname') or ''} {d.get('vendor') or ''} {d.get('mac') or ''}".strip() for d in new]
        notify(auto["notify"], auto.get("notify_format", "ntfy"), "LocalWOW: new device in your network", "\n".join(lines))


# ---------------------------------------------------------------------------
# DNS blocklist tester
# ---------------------------------------------------------------------------
TEST_DOMAINS = {
    "ads": ["doubleclick.net", "googleadservices.com", "pagead2.googlesyndication.com", "ads.yahoo.com", "adservice.google.com",
            "static.ads-twitter.com", "ads.linkedin.com", "an.facebook.com", "adnxs.com", "advertising.amazon.com", "taboola.com", "outbrain.com"],
    "trackers": ["google-analytics.com", "ssl.google-analytics.com", "hotjar.com", "mouseflow.com", "bat.bing.com", "pixel.facebook.com",
                 "analytics.tiktok.com", "scorecardresearch.com", "quantserve.com", "mixpanel.com", "app-measurement.com", "sentry.io"],
    "telemetry": ["vortex.data.microsoft.com", "settings-win.data.microsoft.com", "telemetry.microsoft.com", "metrics.icloud.com",
                  "iadsdk.apple.com", "samsungads.com", "device-metrics-us.amazon.com", "logs.roku.com", "telemetry.malwarebytes.com"],
    "malware": ["malware.testing.google.test", "testsafebrowsing.appspot.com", "malware.wicar.org", "phishing.testcategory.com",
                "zeus.tracker.abuse.ch", "007guard.com"],
    "allowed": ["wikipedia.org", "github.com", "debian.org", "duckduckgo.com", "openstreetmap.org", "mozilla.org"],
}


def dns_test(server: str, domains: list[str], timeout: float = 3.0) -> list[dict]:
    import dns.exception
    import dns.flags
    import dns.message
    import dns.query
    import dns.rcode
    import dns.rdatatype

    try:
        socket.inet_pton(socket.AF_INET6 if ":" in server else socket.AF_INET, server)
    except OSError:
        raise ToolError("Enter the IP address of your DNS server (e.g. your Pi-hole).")
    out = []
    for d in domains[:300]:
        q = dns.message.make_query(d, dns.rdatatype.A)
        t0 = time.time()
        try:
            r = dns.query.udp(q, server, timeout=timeout)
            if r.flags & dns.flags.TC:
                r = dns.query.tcp(q, server, timeout=timeout)
        except dns.exception.Timeout:
            out.append({"domain": d, "result": "timeout", "answer": "", "ms": None})
            continue
        except OSError as exc:
            raise ToolError(f"The DNS server does not answer: {exc}")
        ms = round((time.time() - t0) * 1000, 1)
        rc = dns.rcode.to_text(r.rcode())
        ips = [str(x) for a in r.answer if a.rdtype == dns.rdatatype.A for x in a]
        cname = [str(x) for a in r.answer if a.rdtype == dns.rdatatype.CNAME for x in a]
        if rc == "NXDOMAIN":
            res = "blocked" if r.flags & dns.flags.RA and not r.authority else "nxdomain"
        elif rc == "REFUSED":
            res = "blocked"
        elif rc != "NOERROR":
            res = rc.lower()
        elif not ips:
            res = "blocked" if not cname else "no-address"
        elif all(ip in ("0.0.0.0", "127.0.0.1") or ip == server for ip in ips):
            res = "blocked"
        else:
            res = "allowed"
        out.append({"domain": d, "result": res, "answer": ", ".join(ips or cname) or rc, "ms": ms})
    return out


@bp.post("/api/x/dns-blocklist-test/run")
@api
def dns_run():
    server = request.form.get("server", "").strip()
    groups = [g for g in request.form.get("groups", "ads,trackers,telemetry,malware,allowed").split(",") if g in TEST_DOMAINS]
    own = [d.strip().lower().rstrip(".") for d in re.split(r"[\s,]+", request.form.get("domains", "")) if d.strip()]
    own = [re.sub(r"^[a-z]+://", "", d).split("/")[0] for d in own]
    rows = []
    for g in groups:
        rows += [{**r, "group": g} for r in dns_test(server, TEST_DOMAINS[g])]
    if own:
        rows += [{**r, "group": "own"} for r in dns_test(server, own)]
    return jsonify(rows=rows, groups=list(TEST_DOMAINS))


# ---------------------------------------------------------------------------
# HTTP header and redirect checker
# ---------------------------------------------------------------------------
AGENTS = {"desktop": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          "mobile": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
          "bot": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "curl": "curl/8.5.0"}
SECURITY = [
    ("strict-transport-security", "HSTS", "Tells browsers to use HTTPS only."),
    ("content-security-policy", "CSP", "Limits where scripts, styles and frames may come from."),
    ("x-content-type-options", "X-Content-Type-Options", "Should be nosniff."),
    ("x-frame-options", "X-Frame-Options", "Stops other sites from framing the page (or use CSP frame-ancestors)."),
    ("referrer-policy", "Referrer-Policy", "Controls how much of the address is sent to other sites."),
    ("permissions-policy", "Permissions-Policy", "Turns off camera, microphone and other features the site doesn't need."),
]


def check_url(url: str, agent: str = "desktop", method: str = "GET", max_hops: int = 15, insecure: bool = False) -> dict:
    url = url.strip()
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    hops, seen = [], set()
    for _ in range(max_hops):
        u = urllib.parse.urlsplit(url)
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ToolError("Enter an address like https://example.com.")
        key = url
        loop = key in seen
        seen.add(key)
        port = u.port or (443 if u.scheme == "https" else 80)
        ctx = ssl.create_default_context()
        if insecure:
            ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
        t0 = time.time()
        try:
            conn = (http.client.HTTPSConnection(u.hostname, port, timeout=15, context=ctx) if u.scheme == "https"
                    else http.client.HTTPConnection(u.hostname, port, timeout=15))
            path = (u.path or "/") + (f"?{u.query}" if u.query else "")
            conn.request(method, path, headers={"User-Agent": AGENTS.get(agent, AGENTS["desktop"]), "Accept": "*/*", "Accept-Encoding": "gzip, br"})
            r = conn.getresponse()
            body_start = r.read(2048) if method == "GET" else b""
            ip = conn.sock.getpeername()[0] if conn.sock else ""
            tls = conn.sock.version() if u.scheme == "https" and conn.sock else ""
            conn.close()
        except ssl.SSLCertVerificationError as exc:
            hops.append({"url": url, "error": f"Certificate problem: {exc.verify_message}"})
            break
        except (OSError, http.client.HTTPException) as exc:
            hops.append({"url": url, "error": str(exc)[:200]})
            break
        headers = [[k, v] for k, v in r.getheaders()]
        hop = {"url": url, "status": r.status, "reason": r.reason, "ms": round((time.time() - t0) * 1000), "ip": ip, "tls": tls,
               "headers": headers, "http": f"HTTP/{r.version / 10:.1f}", "size_hint": len(body_start)}
        hops.append(hop)
        loc = r.getheader("Location")
        if loop:
            hop["loop"] = True
            break
        if r.status in (301, 302, 303, 307, 308) and loc:
            url = urllib.parse.urljoin(url, loc)
            hop["to"] = url
            if r.status == 303:
                method = "GET"
            continue
        break
    final = next((h for h in reversed(hops) if "headers" in h), None)
    report = []
    if final:
        hd = {k.lower(): v for k, v in final["headers"]}
        https = final["url"].lower().startswith("https://")
        for key, label, why in SECURITY:
            v = hd.get(key)
            ok = bool(v) and (key != "x-content-type-options" or v.lower() == "nosniff")
            if key == "x-frame-options" and not v and "frame-ancestors" in hd.get("content-security-policy", ""):
                ok, v = True, "CSP frame-ancestors"
            if key == "strict-transport-security" and not https:
                ok = None
            report.append({"header": label, "value": v or "", "ok": ok, "why": why})
        cookies = [v for k, v in final["headers"] if k.lower() == "set-cookie"]
        report_cookies = [{"name": c.split("=", 1)[0], "secure": "secure" in c.lower(), "httponly": "httponly" in c.lower(),
                           "samesite": (re.search(r"samesite=(\w+)", c, re.I) or [None, ""])[1]} for c in cookies]
        leaks = [f"{k}: {v}" for k, v in final["headers"] if k.lower() in ("server", "x-powered-by", "x-aspnet-version") and re.search(r"\d", v)]
    else:
        report_cookies, leaks = [], []
    score = sum(1 for r_ in report if r_["ok"]) / max(1, sum(1 for r_ in report if r_["ok"] is not None))
    return {"hops": hops, "security": report, "cookies": report_cookies, "leaks": leaks,
            "grade": "A" if score >= .99 else "B" if score >= .8 else "C" if score >= .6 else "D" if score >= .4 else "F",
            "total_ms": sum(h.get("ms", 0) for h in hops)}


@bp.post("/api/x/header-checker/check")
@api
def header_check():
    f = request.form
    return jsonify(check_url(f.get("url", ""), f.get("agent", "desktop"), "HEAD" if f.get("method") == "HEAD" else "GET",
                             insecure=f.get("insecure") == "1"))


# ---------------------------------------------------------------------------
for slug, name, group, icon, desc, long in [
    ("dns-blocklist-test", "DNS Blocklist Tester", "Test", "shield", "Check what your Pi-hole or AdGuard Home blocks",
     "Asks your DNS server for known ad, tracker, telemetry and malware test domains plus your own list, and shows what gets blocked and what slips through."),
    ("header-checker", "HTTP Header & Redirect Checker", "Test", "link", "Follow redirects and check the headers of any web address",
     "Every hop with status code, time, IP and headers, redirect loops, security headers with a grade, cookie flags and version leaks. "
     "Runs from the server, so addresses in your network work too."),
    ("ipv6-vlan-calc", "IPv6 & VLAN Calculator", "IP", "grid", "IPv6 subnets, EUI-64, ULA prefixes and a VLAN plan",
     "Expand and shorten IPv6 addresses, split prefixes into subnets, build EUI-64 addresses from MACs, make a random ULA prefix, "
     "and plan VLANs with IPv4 subnets sized by the number of devices (VLSM)."),
]:
    register(Tool(slug, name, "network", desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long))
