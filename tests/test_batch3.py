"""Batch 3/4: server tools (opt-in, admin-only), sharing, archives, media, office and learning tools."""
import io
import json
import shutil
import subprocess
import sys
import tarfile
import time
import zipfile
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, auth, host_tools, net_tools, share_tools  # noqa: E402
from tools.i18n import DE  # noqa: E402
from tools.video_tools import find_ffmpeg  # noqa: E402

NEW_APPS = ["docker-manager", "disk-usage", "log-viewer", "cron-editor", "batch-renamer", "duplicate-finder", "backup-scheduler",
            "network-scan", "ping-traceroute", "share-tester", "ssl-checker", "uptime-monitor", "wireguard-config",
            "extract-archive", "file-drop", "pastebin", "file-type-identifier", "audio-tag-editor", "pdf-form-filler",
            "photo-deduplicator", "exif-renamer", "subtitle-sync", "ebook-reader", "markdown-slides", "text-to-speech",
            "spell-checker", "readability-score", "meeting-planner", "ics-creator", "vcard-editor", "email-signature",
            "flashcards", "typing-test", "morse-binary", "compose-builder", "reverse-proxy-generator"]
NEW_UPLOAD = ["create-archive", "batch-watermark", "video-thumbnails", "slideshow-video", "audiobook-maker"]


@pytest.fixture
def env(tmp_path, monkeypatch):
    """Own settings file, own data folders and a demo folder the server tools may use."""
    settings = tmp_path / "settings.yaml"
    monkeypatch.setattr(auth, "SETTINGS_PATH", settings)
    monkeypatch.setattr(auth, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(auth, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(auth, "_announce", lambda u, p: None)
    for mod, name, val in [(share_tools, "DROP_DIR", tmp_path / "drop"), (share_tools, "DROP_META", tmp_path / "drop.json"),
                           (share_tools, "PASTE_DIR", tmp_path / "pastes"), (host_tools, "UNDO_PATH", tmp_path / "undo.json"),
                           (host_tools, "BACKUPS_PATH", tmp_path / "backups.json"), (host_tools, "DEVICES_PATH", tmp_path / "dev.json"),
                           (net_tools, "UPTIME_PATH", tmp_path / "up.json"), (net_tools, "HISTORY_PATH", tmp_path / "uph.json")]:
        monkeypatch.setattr(mod, name, val)
    demo = tmp_path / "demo"
    (demo / "sub").mkdir(parents=True)

    def write(host: str = "", auth_on: bool = False):
        text = f"auth:\n  enabled: {'true' if auth_on else 'false'}\n"
        if host:
            text += "host_tools:\n" + host
        settings.write_text(text, encoding="utf-8")
        auth._cache["data"] = None
    write()
    return {"write": write, "demo": demo, "tmp": tmp_path, "c": app.test_client()}


def on(env, extra=""):
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n" + extra)


# ---------------------------------------------------------------------------
# registry, pages, translations
# ---------------------------------------------------------------------------
def test_all_new_tools_registered_with_pages():
    for s in NEW_APPS:
        assert s in TOOLS and TOOLS[s].page == "app", s
        assert Path(f"templates/apps/{s}.html").exists() and Path(f"static/apps/{s}.js").exists(), s
    for s in NEW_UPLOAD:
        assert s in TOOLS
    assert len(TOOLS) >= 292


def test_new_pages_render(env):
    c = env["c"]
    for s in NEW_APPS + NEW_UPLOAD:
        r = c.get(f"/tool/{s}")
        assert r.status_code == 200, s
        if s in NEW_APPS and s not in host_tools.HOST_TOOLS:
            assert f'class="app-{s}"'.encode() in r.data, s
    # German names
    r = c.get("/tool/spell-checker", headers={"Accept-Language": "de-DE"})
    assert "Rechtschreibprüfung".encode() in r.data


def test_new_tools_have_german_names():
    for s in NEW_APPS + NEW_UPLOAD:
        assert TOOLS[s].name in DE, TOOLS[s].name
        assert TOOLS[s].description in DE, TOOLS[s].description
        assert not TOOLS[s].long_description or TOOLS[s].long_description in DE, TOOLS[s].long_description


# ---------------------------------------------------------------------------
# host tools: off by default, admin-only with login
# ---------------------------------------------------------------------------
def test_host_tools_off_by_default(env):
    c = env["c"]
    r = c.get("/api/x/folders")
    assert r.status_code == 403 and "switched off" in r.get_json()["error"]
    assert c.get("/api/x/disk-usage/mounts").status_code == 403
    page = c.get("/tool/disk-usage").data
    assert b"host-off" in page and b"apps/disk-usage.js" not in page
    # network tools that only reach out are not gated
    assert c.post("/api/x/wireguard-config/keys", data={"n": "1"}).status_code == 200


def test_host_tools_on_and_single_switch(env):
    on(env, "  disks: false\n")
    c = env["c"]
    assert c.get("/api/x/folders").get_json()["folders"] == [str(env["demo"].resolve())]
    assert c.get("/api/x/disk-usage/mounts").status_code == 403  # this one is off
    assert c.get("/api/x/log-viewer/files").status_code == 200


def test_host_tools_admin_only_with_login(env):
    on(env)
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n", auth_on=True)
    c = env["c"]
    r = c.get("/api/x/folders")
    assert r.status_code in (401, 403)
    with c.session_transaction() as s:  # a signed-in user without admin rights
        s["user"] = {"user": "bob", "source": "ldap", "groups": [], "admin": False}
    assert c.get("/api/x/folders").status_code in (401, 403)


def test_paths_outside_folders_refused(env, tmp_path):
    on(env)
    c = env["c"]
    r = c.get("/api/x/batch-renamer/list", query_string={"path": "/etc"})
    assert r.status_code == 400 and "allowed folders" in r.get_json()["error"]
    link = env["demo"] / "escape"
    link.symlink_to("/etc")
    r = c.get("/api/x/batch-renamer/list", query_string={"path": str(link)})
    assert r.status_code == 400


# ---------------------------------------------------------------------------
# renamer, duplicates, backups
# ---------------------------------------------------------------------------
def poll(c, url):
    for _ in range(200):
        j = c.get(url).get_json()
        if j.get("done"):
            assert not j.get("error"), j
            return j["result"]
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_renamer_swap_and_undo(env):
    on(env)
    d = env["demo"]
    (d / "a.txt").write_text("A")
    (d / "b.txt").write_text("B")
    c = env["c"]
    files = c.get("/api/x/batch-renamer/list", query_string={"path": str(d)}).get_json()["files"]
    assert {f["name"] for f in files} == {"a.txt", "b.txt"}
    pairs = [{"from": str(d / "a.txt"), "to": "b.txt"}, {"from": str(d / "b.txt"), "to": "a.txt"}]
    assert c.post("/api/x/batch-renamer/apply", data={"pairs": json.dumps(pairs)}).get_json()["renamed"] == 2
    assert (d / "a.txt").read_text() == "B"
    assert c.post("/api/x/batch-renamer/undo").status_code == 200
    assert (d / "a.txt").read_text() == "A"
    bad = [{"from": str(d / "a.txt"), "to": "../x.txt"}]
    assert c.post("/api/x/batch-renamer/apply", data={"pairs": json.dumps(bad)}).status_code == 400
    clash = [{"from": str(d / "a.txt"), "to": "c.txt"}, {"from": str(d / "b.txt"), "to": "c.txt"}]
    assert c.post("/api/x/batch-renamer/apply", data={"pairs": json.dumps(clash)}).status_code == 400


def test_look_only_mode(env):
    on(env, "  allow_changes: false\n")
    (env["demo"] / "a.txt").write_text("A")
    pairs = [{"from": str(env["demo"] / "a.txt"), "to": "z.txt"}]
    r = env["c"].post("/api/x/batch-renamer/apply", data={"pairs": json.dumps(pairs)})
    assert r.status_code == 400 and (env["demo"] / "a.txt").exists()


def test_duplicate_finder_and_trash(env):
    on(env)
    d = env["demo"]
    blob = b"x" * 5000
    (d / "one.bin").write_bytes(blob)
    (d / "sub" / "two.bin").write_bytes(blob)
    (d / "other.bin").write_bytes(b"y" * 5000)
    c = env["c"]
    jid = c.post("/api/x/duplicate-finder/scan", data={"path": str(d), "min_kb": "1"}).get_json()["job"]
    res = poll(c, f"/api/x/duplicate-finder/job/{jid}")
    assert len(res["groups"]) == 1 and len(res["groups"][0]["files"]) == 2
    # a path that was not in the scan is refused
    r = c.post("/api/x/duplicate-finder/remove", data={"job": jid, "paths": json.dumps([str(d / "other.bin")])})
    assert r.status_code == 400
    r = c.post("/api/x/duplicate-finder/remove", data={"job": jid, "paths": json.dumps([str(d / "sub" / "two.bin")]), "mode": "trash"})
    assert r.status_code == 200
    assert not (d / "sub" / "two.bin").exists() and (d / ".localwow-trash" / "sub" / "two.bin").exists()


def test_backup_runs_and_rotates(env):
    on(env)
    src, dest = env["demo"] / "sub", env["demo"] / "backups"
    (src / "file.txt").write_text("hello")
    c = env["c"]
    inside = {"source": str(src), "dest": str(src / "bk"), "time": "02:00"}
    assert c.post("/api/x/backup-scheduler/save", data={"job": json.dumps(inside)}).status_code == 400
    job = {"source": str(src), "dest": str(dest), "time": "02:00", "keep": 2, "format": "tar.gz"}
    bid = c.post("/api/x/backup-scheduler/save", data={"job": json.dumps(job)}).get_json()["id"]
    j = next(x for x in host_tools._backups()["jobs"] if x["id"] == bid)
    for _ in range(3):
        host_tools.run_backup(j)
        time.sleep(1.1)  # names carry the time in seconds
    archives = sorted(dest.glob("*.tar.gz"))
    assert len(archives) == 2
    with tarfile.open(archives[-1]) as t:
        assert any(n.endswith("file.txt") for n in t.getnames())


# ---------------------------------------------------------------------------
# archives
# ---------------------------------------------------------------------------
def test_create_and_open_archive(env, tmp_path):
    c = env["c"]
    a, b = tmp_path / "a.txt", tmp_path / "b.txt"
    a.write_text("alpha")
    b.write_text("beta")
    for fmt in ("zip", "7z", "tar.gz"):
        r = c.post("/api/run/create-archive", data={"format": fmt, "level": "normal", "name": "pack",
                                                     "files": [(open(a, "rb"), "a.txt"), (open(b, "rb"), "b.txt")]},
                   content_type="multipart/form-data")
        assert r.status_code == 200, (fmt, r.data[:200])
        r2 = c.post("/api/x/extract-archive/open", data={"file": (io.BytesIO(r.data), f"pack.{fmt}")}, content_type="multipart/form-data")
        j = r2.get_json()
        assert r2.status_code == 200 and j["count"] == 2, (fmt, j)
        f = c.get(f"/api/x/extract-archive/{j['token']}/file", query_string={"path": "a.txt"})
        assert f.data == b"alpha"
    # 7z with a password
    r = c.post("/api/run/create-archive", data={"format": "7z", "level": "normal", "password": "s3cret",
                                                 "files": [(open(a, "rb"), "a.txt")]}, content_type="multipart/form-data")
    bad = c.post("/api/x/extract-archive/open", data={"file": (io.BytesIO(r.data), "x.7z"), "password": "nope"}, content_type="multipart/form-data")
    assert bad.status_code == 400
    ok = c.post("/api/x/extract-archive/open", data={"file": (io.BytesIO(r.data), "x.7z"), "password": "s3cret"}, content_type="multipart/form-data")
    assert ok.status_code == 200


def test_zip_slip_refused(env):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("../../evil.txt", "boom")
    r = env["c"].post("/api/x/extract-archive/open", data={"file": (io.BytesIO(buf.getvalue()), "evil.zip")}, content_type="multipart/form-data")
    assert r.status_code == 400 and "unsafe" in r.get_json()["error"]


# ---------------------------------------------------------------------------
# sharing
# ---------------------------------------------------------------------------
def test_drop_folder_with_password_and_limit(env):
    c = env["c"]
    r = c.post("/api/x/file-drop/upload", data={"files": (io.BytesIO(b"secret data"), "note.txt"), "password": "pw",
                                                "max_downloads": "1", "expires": "1h"}, content_type="multipart/form-data")
    item = r.get_json()["files"][0]
    pub = app.test_client()  # someone else, not signed in
    page = pub.get(item["url"])
    assert page.status_code == 200 and b'type="password"' in page.data
    assert pub.get(item["url"] + "/file").status_code == 403
    page = pub.post(item["url"], data={"password": "pw"})
    tok = page.data.decode().split("/file?t=")[1].split('"')[0]
    assert pub.get(f"{item['url']}/file?t={tok}").data == b"secret data"
    assert pub.get(item["url"]).status_code == 404  # download limit reached
    other = c.post("/api/x/file-drop/upload", data={"files": (io.BytesIO(b"x"), "x.txt")}, content_type="multipart/form-data").get_json()["files"][0]
    assert c.post("/api/x/file-drop/delete", data={"id": other["id"]}).status_code == 200
    assert pub.get(other["url"]).status_code == 404


def test_pastebin_highlight_and_burn(env):
    c = env["c"]
    j = c.post("/api/x/pastebin/create", data={"text": "def hi():\n    return 1\n", "lang": "python"}).get_json()
    pub = app.test_client()
    r = pub.get(j["url"])
    assert r.status_code == 200 and b'class="hl' in r.data and b"hi" in r.data
    assert pub.get(j["url"] + "/raw").data.startswith(b"def hi")
    b = c.post("/api/x/pastebin/create", data={"text": "burn me", "burn": "on"}).get_json()
    first = pub.get(b["url"])
    assert b"burn me" not in first.data  # a link preview must not destroy it
    shown = pub.post(b["url"], data={"reveal": "1"})
    assert b"burn me" in shown.data
    assert pub.get(b["url"]).status_code == 404


# ---------------------------------------------------------------------------
# network and office helpers
# ---------------------------------------------------------------------------
def test_wireguard_keys(env):
    c = env["c"]
    keys = c.post("/api/x/wireguard-config/keys", data={"n": "2"}).get_json()["keys"]
    assert len(keys) == 2 and all(len(k["private"]) == 44 and len(k["public"]) == 44 for k in keys)
    pub = c.post("/api/x/wireguard-config/keys", data={"private": keys[0]["private"]}).get_json()["public"]
    assert pub == keys[0]["public"]
    assert c.post("/api/x/wireguard-config/keys", data={"private": "nope"}).status_code == 400


def test_ssl_checker_reads_pasted_pem(env):
    from datetime import datetime, timedelta, timezone

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "nas.local")])
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(42).not_valid_before(now).not_valid_after(now + timedelta(days=30))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName("nas.local")]), False).sign(key, hashes.SHA256()))
    pem = cert.public_bytes(serialization.Encoding.PEM).decode()
    j = env["c"].post("/api/x/ssl-checker/check", data={"pem": pem}).get_json()
    info = json.dumps(j)
    assert "nas.local" in info and j["chain"][0]
    assert env["c"].post("/api/x/ssl-checker/check", data={"pem": "garbage"}).status_code == 400


def test_spell_checker(env):
    pytest.importorskip("spellchecker")
    j = env["c"].post("/api/x/spell-checker/check", data={"text": "This is a smal exampel.", "lang": "en"}).get_json()
    words = {e["word"] for e in j["errors"]}
    assert {"smal", "exampel"} <= words
    j = env["c"].post("/api/x/spell-checker/check", data={"text": "Das ist ein Fehlr.", "lang": "de", "ignore": "fehlr"}).get_json()
    assert j["errors"] == []


def test_uptime_monitor_save_and_validate(env):
    c = env["c"]
    bad = {"name": "x", "type": "http", "target": "example.com"}
    assert c.post("/api/x/uptime-monitor/save", data={"monitor": json.dumps(bad)}).status_code == 400
    good = {"name": "Local", "type": "tcp", "target": "127.0.0.1:9", "interval": 60}
    assert c.post("/api/x/uptime-monitor/save", data={"monitor": json.dumps(good)}).status_code == 200
    st = c.get("/api/x/uptime-monitor/status").get_json()
    assert len(st["monitors"]) == 1


# ---------------------------------------------------------------------------
# media
# ---------------------------------------------------------------------------
def img(tmp_path, name, color, size=(400, 300)):
    p = tmp_path / name
    Image.new("RGB", size, color).save(p)
    return p


def test_batch_watermark(env, tmp_path):
    files = [img(tmp_path, "a.jpg", "red"), img(tmp_path, "b.png", "blue")]
    r = env["c"].post("/api/run/batch-watermark", data={"kind": "text", "text": "© tRx", "position": "tile", "size": "20", "opacity": "60",
                                                        "files": [(open(f, "rb"), f.name) for f in files]}, content_type="multipart/form-data")
    assert r.status_code == 200
    z = zipfile.ZipFile(io.BytesIO(r.data))
    assert len(z.namelist()) == 2
    out = Image.open(io.BytesIO(z.read(next(n for n in z.namelist() if n.startswith("a")))))
    assert out.size == (400, 300) and len(out.convert("RGB").getcolors(100000) or [0, 0]) > 1  # something was drawn


ffmpeg_only = pytest.mark.skipif(not find_ffmpeg(), reason="FFmpeg not available")


def ff(*args):
    subprocess.run([find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


@ffmpeg_only
def test_video_thumbnails(env, tmp_path):
    clip = tmp_path / "clip.mp4"
    ff("-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=4", "-pix_fmt", "yuv420p", clip)
    r = env["c"].post("/api/run/video-thumbnails", data={"cols": "2", "rows": "2", "width": "800", "format": "jpg",
                                                         "files": [(open(clip, "rb"), "clip.mp4")]}, content_type="multipart/form-data")
    assert r.status_code == 200, r.data[:300]
    assert Image.open(io.BytesIO(r.data)).width == 800


@ffmpeg_only
def test_slideshow_and_audiobook(env, tmp_path):
    files = [img(tmp_path, f"{i}.jpg", c, (640, 360)) for i, c in enumerate(["red", "green", "blue"])]
    r = env["c"].post("/api/run/slideshow-video", data={"seconds": "1", "transition": "fade", "resolution": "720p", "fit": "blur",
                                                        "files": [(open(f, "rb"), f.name) for f in files]}, content_type="multipart/form-data")
    assert r.status_code == 200, r.data[:300]
    out = tmp_path / "show.mp4"
    out.write_bytes(r.data)
    dur = float(subprocess.run([find_ffmpeg().replace("ffmpeg", "ffprobe") if shutil.which("ffprobe") else "ffprobe", "-v", "error",
                                "-show_entries", "format=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout or 0)
    assert dur == 0 or 2 <= dur <= 5
    tones = []
    for i in (1, 2):
        p = tmp_path / f"{i:02d} - Part {i}.mp3"
        ff("-f", "lavfi", "-i", f"sine=frequency={300 * i}:duration=1", p)
        tones.append(p)
    r = env["c"].post("/api/run/audiobook-maker", data={"title": "Book", "author": "Me", "chapters": "names", "sort": "on", "bitrate": "64k",
                                                        "files": [(open(f, "rb"), f.name) for f in tones]}, content_type="multipart/form-data")
    assert r.status_code == 200, r.data[:300]
    m4b = tmp_path / "book.m4b"
    m4b.write_bytes(r.data)
    from mutagen.mp4 import MP4

    assert MP4(m4b).tags["\xa9nam"] == ["Book"]
    chapters = subprocess.run([find_ffmpeg(), "-i", m4b, "-f", "ffmetadata", "-"], capture_output=True, text=True).stdout
    assert "Part 2" in chapters


@ffmpeg_only
def test_audio_tags_roundtrip(env, tmp_path):
    p = tmp_path / "song.mp3"
    ff("-f", "lavfi", "-i", "sine=frequency=440:duration=1", p)
    c = env["c"]
    j = c.post("/api/x/audio-tag-editor/open", data={"files": (open(p, "rb"), "song.mp3")}, content_type="multipart/form-data").get_json()
    edits = [{"name": "song.mp3", "tags": {"title": "Intro", "artist": "tRx", "tracknumber": "1"}, "rename": "01 - Intro.mp3"}]
    r = c.post(f"/api/x/audio-tag-editor/{j['token']}/save", data={"files": json.dumps(edits)})
    assert r.status_code == 200
    out = tmp_path / "out.mp3"
    out.write_bytes(r.data)
    from mutagen.easyid3 import EasyID3

    assert EasyID3(out)["title"] == ["Intro"] and "01 - Intro.mp3" in r.headers["Content-Disposition"]


def test_pdf_form_filler(env, tmp_path):
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    w = pymupdf.Widget()
    w.field_name, w.field_type, w.rect = "name", pymupdf.PDF_WIDGET_TYPE_TEXT, pymupdf.Rect(50, 50, 250, 80)
    page.add_widget(w)
    cb = pymupdf.Widget()
    cb.field_name, cb.field_type, cb.rect = "agree", pymupdf.PDF_WIDGET_TYPE_CHECKBOX, pymupdf.Rect(50, 100, 70, 120)
    page.add_widget(cb)
    src = tmp_path / "form.pdf"
    doc.save(src)
    c = env["c"]
    j = c.post("/api/x/pdf-form-filler/open", data={"file": (open(src, "rb"), "form.pdf")}, content_type="multipart/form-data").get_json()
    fields = {f["name"]: f for f in j["fields"]}
    assert set(fields) == {"name", "agree"}
    assert c.get(f"/api/x/pdf-form-filler/{j['token']}/page/0.png").status_code == 200
    vals = {str(fields["name"]["xref"]): "Alex", str(fields["agree"]["xref"]): True}
    r = c.post(f"/api/x/pdf-form-filler/{j['token']}/fill", data={"values": json.dumps(vals)})
    out = pymupdf.open(stream=r.data, filetype="pdf")
    got = {w.field_name: w.field_value for w in out[0].widgets()}
    assert got["name"] == "Alex" and got["agree"] not in (False, "Off", "")
