"""Batch 5: server, network, dev, home, media and fun tools."""
import io
import json
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, auth, dev_extra, home_tools, host_tools, server_extra  # noqa: E402
from tools.i18n import DE, translate  # noqa: E402
from tools.video_tools import find_ffmpeg  # noqa: E402

APPS = ["disk-health", "systemd-services", "open-ports", "backup-status", "home-assistant", "mac-vendor", "domain-watch",
        "api-tester", "mock-api", "webhook-catcher", "config-validator", "rss-reader", "bookmarks", "countdown", "secret-santa",
        "pdf-compare", "guest-wifi", "photo-map", "sprite-sheet", "git-diff", "sudoku", "crossword"]
UPLOAD = ["gif-maker", "waveform-video"]
SERVER = ["disk-health", "systemd-services", "open-ports", "backup-status", "home-assistant"]


@pytest.fixture
def env(tmp_path, monkeypatch):
    settings = tmp_path / "settings.yaml"
    monkeypatch.setattr(auth, "SETTINGS_PATH", settings)
    monkeypatch.setattr(auth, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(auth, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(auth, "_announce", lambda u, p: None)
    for mod, names in [(dev_extra, ["WATCH_PATH", "MOCK_PATH", "HOOK_PATH"]),
                       (home_tools, ["RSS_PATH", "BM_PATH", "CD_PATH", "SANTA_PATH"]), (server_extra, ["WATCH_PATH"])]:
        for n in names:
            monkeypatch.setattr(mod, n, tmp_path / f"{mod.__name__}-{n}.json")
    monkeypatch.setattr(dev_extra, "DATA_DIR", tmp_path)
    monkeypatch.setattr(home_tools, "ITEMS_DIR", tmp_path / "rss-items")
    monkeypatch.setattr(host_tools, "BACKUPS_PATH", tmp_path / "backups.json")
    demo = tmp_path / "demo"
    demo.mkdir()

    def write(host: str = ""):
        settings.write_text("auth:\n  enabled: false\n" + ("host_tools:\n" + host if host else ""), encoding="utf-8")
        auth._cache["data"] = None
    write()
    return {"write": write, "demo": demo, "c": app.test_client()}


# ---------------------------------------------------------------------------
def test_registered_with_pages_and_german():
    assert len(TOOLS) >= 316
    for s in APPS:
        assert s in TOOLS and TOOLS[s].page == "app", s
        assert Path(f"templates/apps/{s}.html").exists() and Path(f"static/apps/{s}.js").exists(), s
    for s in APPS + UPLOAD:
        t = TOOLS[s]
        assert t.name in DE or t.name == "Sudoku", t.name
        assert t.description in DE and (not t.long_description or t.long_description in DE), s


def test_pages_render(env):
    c = env["c"]
    for s in APPS + UPLOAD:
        r = c.get(f"/tool/{s}")
        assert r.status_code == 200, s
        if s in APPS and s not in SERVER:
            assert f'class="app-{s}"'.encode() in r.data, s
    assert "Kreuzworträtsel".encode() in c.get("/tool/crossword", headers={"Accept-Language": "de"}).data


def test_server_tools_gated(env):
    c = env["c"]
    for url in ["/api/x/disk-health/", "/api/x/systemd-services/list", "/api/x/open-ports/", "/api/x/backup-status/",
                "/api/x/home-assistant/states"]:
        assert c.get(url).status_code == 403, url
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n  ports: false\n")
    assert c.get("/api/x/open-ports/").status_code == 403
    assert c.get("/api/x/backup-status/").status_code == 200
    r = c.get("/api/x/home-assistant/states")
    assert r.status_code == 400 and "home_assistant_url" in r.get_json()["error"]
    # systemd start/stop needs its own switch
    r = c.post("/api/x/systemd-services/action", data={"unit": "ssh.service", "action": "restart"})
    assert r.status_code in (400, 403)


def test_backup_status_watch(env):
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n")
    c = env["c"]
    (env["demo"] / "nas").mkdir()
    (env["demo"] / "nas" / "a.tar").write_bytes(b"x" * 10)
    assert c.post("/api/x/backup-status/watch", data={"path": str(env["demo"] / "nas"), "max_hours": "24"}).status_code == 200
    assert c.post("/api/x/backup-status/watch", data={"path": "/etc"}).status_code in (400, 403)
    items = c.get("/api/x/backup-status/").get_json()["items"]
    assert len(items) == 1 and items[0]["status"] == "ok"


def test_disk_warnings_translated():
    assert translate("3 reallocated sectors", "de") == "3 umgelagerte Sektoren"
    assert translate("smartctl is not installed on the server.", "de").startswith("smartctl ist")


# ---------------------------------------------------------------------------
def test_mac_lookup(env):
    c = env["c"]
    rows = c.post("/api/x/mac-vendor/lookup", data={"text": "b8:27:eb:12:34:56 DA-A1-19-00-00-01"}).get_json()["rows"]
    assert len(rows) == 2
    if host_tools.mac_vendor("B827EB"):
        assert "Raspberry" in rows[0]["vendor"]
    assert rows[1]["private"]


def test_config_validator(env):
    v = dev_extra.validate_config
    r = v("A=1\nA=2\nB = x\nC='open\n", "auto")
    assert r["kind"] == "env" and not r["ok"]
    msgs = " ".join(i["msg"] for i in r["issues"])
    assert "set twice" in msgs and "quote is not closed" in msgs
    r = v("a: 1\nports:\n  - 22:22\nflag: yes\n", "yaml")
    assert r["ok"] and any("base 60" in i["msg"] for i in r["issues"])
    assert not v('{"a": 1,}', "json")["ok"]
    r = v("A=1\nB=2\n", "env", example="A=\nC=\n")
    assert r["missing"] == ["C"] and r["extra"] == ["B"]
    # German through the API
    j = env["c"].post("/api/x/config-validator/check", data={"text": "A=1\nA=2"}, headers={"Accept-Language": "de"}).get_json()
    assert "doppelt" in j["issues"][0]["msg"]


def test_mock_api_and_webhook(env):
    c = env["c"]
    api = {"name": "t", "routes": [{"method": "GET", "path": "/users/{id}", "status": 201, "body": '{"id": "{{id}}"}'}]}
    mid = c.post("/api/x/mock-api/save", data={"api": json.dumps(api)}).get_json()["api"]["id"]
    r = c.get(f"/mock/{mid}/users/42")
    assert r.status_code == 201 and r.get_json() == {"id": "42"} and r.headers["Access-Control-Allow-Origin"] == "*"
    assert c.get(f"/mock/{mid}/nothing").status_code == 404
    hid = c.post("/api/x/webhook-catcher/create", data={"name": "x"}).get_json()["bin"]["id"]
    c.post(f"/hook/{hid}/gh?x=1", json={"a": 1})
    req = c.get(f"/api/x/webhook-catcher/{hid}/requests").get_json()["requests"][0]
    assert json.loads(req["body"]) == {"a": 1} and req["method"] == "POST"


def test_whois_parser(monkeypatch):
    answers = {"whois.iana.org": "refer: whois.example\nwhois:        whois.example\n",
               "whois.example": "Domain Name: test.example\nRegistrar: Good Registrar Inc.\nCreation Date: 2001-02-03T00:00:00Z\n"
                                "Registry Expiry Date: 2099-05-06T00:00:00Z\nName Server: NS1.TEST.EXAMPLE\nDomain Status: ok\n"}
    monkeypatch.setattr(dev_extra, "_whois_query", lambda server, q: answers[server])
    w = dev_extra.whois("https://www.test.example/path")
    assert w["domain"] == "test.example" and w["expires"] == "2099-05-06" and w["created"] == "2001-02-03"
    assert w["registrar"] == "Good Registrar Inc." and w["nameservers"] == ["ns1.test.example"] and w["days_left"] > 1000


# ---------------------------------------------------------------------------
def test_santa_draw_rules():
    names = ["Anna", "Ben", "Cara", "Dan", "Eve"]
    for _ in range(50):
        d = home_tools.draw(names, [("Anna", "Ben")])
        assert sorted(d) == sorted(names) and sorted(d.values()) == sorted(names)
        assert all(g != r for g, r in d.items()) and d["Anna"] != "Ben" and d["Ben"] != "Anna"
    with pytest.raises(Exception):
        home_tools.draw(["A", "B", "C"], [("A", "B"), ("B", "C"), ("A", "C")], tries=50)


def test_santa_and_countdown_pages(env):
    c = env["c"]
    d = c.post("/api/x/secret-santa/create", data={"draw": json.dumps({"names": ["Anna", "Ben", "Cara"], "exclude": []})}).get_json()["draw"]
    tok = d["participants"][0]["token"]
    assert c.get(f"/s/{tok}").status_code == 200
    assert c.post(f"/s/{tok}", data={"reveal": "1"}).status_code == 200
    assert c.get("/s/nope").status_code == 404
    r = c.post("/api/x/countdown/save", data={"item": json.dumps({"title": "Xmas", "when": "2026-12-24T18:00:00+00:00", "emoji": "🎄"})})
    page = c.get(r.get_json()["url"])
    assert page.status_code == 200 and b"Xmas" in page.data


def test_rss_parse_and_opml(env):
    x = (b'<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><link>http://a</link><item><title>Hi</title>'
         b'<link>http://a/1</link><description>&lt;p&gt;Hello &lt;img src="http://a/i.png"&gt;&lt;/p&gt;</description></item></channel></rss>')
    f = home_tools.parse_feed(x, "http://a")
    assert f["title"] == "T" and f["items"][0]["image"] == "http://a/i.png"
    c = env["c"]
    opml = '<opml><body><outline text="Blog" xmlUrl="https://blog.example/feed.xml"/></body></opml>'
    assert c.post("/api/x/rss-reader/opml", data={"opml": opml}).get_json()["added"] == 1
    assert b"blog.example/feed.xml" in c.get("/api/x/rss-reader/opml").data


# ---------------------------------------------------------------------------
def pic(tmp, name, color):
    p = tmp / name
    Image.new("RGB", (200, 150), color).save(p)
    return p


def test_gif_maker(env, tmp_path):
    files = [pic(tmp_path, f"{i}.png", c) for i, c in enumerate(["red", "green", "blue"])]
    r = env["c"].post("/api/run/gif-maker", data={"delay": "100", "width": "0", "loop": "forever", "boomerang": "true", "format": "gif",
                                                  "files": [(open(f, "rb"), f.name) for f in files]}, content_type="multipart/form-data")
    assert r.status_code == 200
    im = Image.open(io.BytesIO(r.data))
    assert im.format == "GIF" and im.n_frames == 4  # 3 + 1 back (boomerang without repeating the ends)


@pytest.mark.skipif(not find_ffmpeg(), reason="FFmpeg not available")
def test_waveform_video(env, tmp_path):
    wav = tmp_path / "a.wav"
    subprocess.run([find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", str(wav)], check=True)
    r = env["c"].post("/api/run/waveform-video", data={"title": "Test", "style": "bars", "size": "small",
                                                       "files": [(open(wav, "rb"), "a.wav")]}, content_type="multipart/form-data")
    assert r.status_code == 200 and r.data[4:8] == b"ftyp"


def test_pdf_compare(env, tmp_path):
    import pymupdf

    def make(name, text):
        doc = pymupdf.open()
        doc.new_page().insert_text((72, 72), text)
        doc.save(tmp_path / name)
        return tmp_path / name
    a, b = make("a.pdf", "The quick brown fox costs 100 euro"), make("b.pdf", "The quick red fox costs 120 euro")
    c = env["c"]
    r = c.post("/api/x/pdf-compare/open", data={"a": (open(a, "rb"), "a.pdf"), "b": (open(b, "rb"), "b.pdf")}, content_type="multipart/form-data")
    assert r.status_code == 200
    j = r.get_json()
    text = json.dumps(j["changes"])
    assert "brown" in text and "120" in text
    assert c.get(f"/api/x/pdf-compare/{j['token']}/diff/0.png").status_code == 200
    z = c.get(f"/api/x/pdf-compare/{j['token']}/marked.zip")
    assert z.status_code == 200 and len(zipfile.ZipFile(io.BytesIO(z.data)).namelist()) == 2
