"""Batch 7: image filters, privacy blur, panorama, stickers, speed ramp, Docker updates, cert calendar, clipboard, whiteboard, QR hunt."""
import io
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, auth, collab_tools, ops_tools, photo_tools  # noqa: E402
from tools.i18n import DE  # noqa: E402

APPS = ["image-filters", "privacy-blur", "tilt-shift", "color-splash", "photo-frames", "speed-ramp", "docker-updates", "cert-calendar",
        "clipboard-sync", "screenshot-annotator", "whiteboard", "qr-hunt", "wheel-of-fortune", "bingo-cards"]
UPLOAD = ["panorama-stitcher", "video-sticker", "video-stabilizer"]


@pytest.fixture
def c(tmp_path, monkeypatch):
    settings = tmp_path / "settings.yaml"
    settings.write_text("auth:\n  enabled: false\n", encoding="utf-8")
    monkeypatch.setattr(auth, "SETTINGS_PATH", settings)
    monkeypatch.setattr(auth, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(auth, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(collab_tools, "CLIP_DIR", tmp_path / "clip")
    return app.test_client()


def test_registered_and_german():
    assert len(TOOLS) >= 361
    for s in APPS:
        t = TOOLS[s]
        assert t.page == "app", s
        assert Path(f"templates/apps/{s}.html").exists() and Path(f"static/apps/{s}.js").exists(), s
    for s in APPS + UPLOAD:
        t = TOOLS[s]
        assert t.name in DE and t.description in DE, s
        assert app.test_client().get(f"/tool/{s}").status_code == 200, s


def test_speed_ramp_math():
    pts = photo_tools.ramp_points([[2, 0.5], [4, 2]], 6)
    assert pts[0] == (0.0, 0.5) and pts[-1] == (6.0, 2.0)
    const = photo_tools.ramp_points([[0, 2]], 4)
    assert photo_tools.ramp_out_time(const, 4) == pytest.approx(2.0)
    # linear 1x -> 2x over 2 s: integral of 1/(1+t/2) = 2*ln(2)
    lin = [(0.0, 1.0), (2.0, 2.0)]
    assert photo_tools.ramp_out_time(lin, 2) == pytest.approx(2 * 0.693147, rel=1e-4)
    expr = photo_tools.ramp_expr(pts)
    assert expr.startswith("if(lt(T,") and "log(" in expr and expr.count("(") == expr.count(")")


def test_parse_ref():
    assert photo_tools  # keep import
    r = ops_tools.parse_ref("nginx")
    assert r == {"registry": "docker.io", "api": "registry-1.docker.io", "repo": "library/nginx", "tag": "latest"}
    r = ops_tools.parse_ref("ghcr.io/home-assistant/home-assistant:stable")
    assert r["api"] == "ghcr.io" and r["repo"] == "home-assistant/home-assistant" and r["tag"] == "stable"
    r = ops_tools.parse_ref("localhost:5000/app:1.2")
    assert r["registry"] == "localhost:5000" and r["tag"] == "1.2"
    assert ops_tools.parse_ref("nginx@sha256:" + "a" * 64) is None
    assert ops_tools.parse_ref("0123456789ab") is None


def _cert_pem(days: int) -> bytes:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test.lan")])
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(7)
            .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=days)).sign(key, hashes.SHA256()))
    return cert.public_bytes(serialization.Encoding.PEM)


def test_certs_and_ics():
    pem = _cert_pem(12) + b"\n" + _cert_pem(300)
    certs = ops_tools.parse_certs(pem)
    assert len(certs) == 2
    assert ops_tools.parse_certs(b"garbage") == []
    exp = datetime.now(timezone.utc) + timedelta(days=12)
    ics = ops_tools.build_ics([{"id": "x1", "not_after": exp.timestamp(), "label": "a, b; c", "cn": "test.lan", "names": ["test.lan"]},
                               {"id": "x2", "not_after": None}])
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")
    assert ics.count("BEGIN:VEVENT") == 1 and "TRIGGER:-P14D" in ics and "a\\, b\\; c" in ics
    assert f"DTSTART;VALUE=DATE:{exp.strftime('%Y%m%d')}" in ics


def test_whiteboard_ops():
    b = {"elements": {}, "seq": 0, "log": []}
    done = collab_tools.apply_ops(b, [
        {"type": "add", "el": {"id": "aaaa1", "kind": "rect", "x": 1}},
        {"type": "add", "el": {"id": "bad id!", "kind": "rect"}},
        {"type": "add", "el": {"id": "bbbb2", "kind": "nope"}},
        {"type": "update", "el": {"id": "aaaa1", "kind": "rect", "x": 5}},
        {"type": "add", "el": {"id": "cccc3", "kind": next(iter(collab_tools.WB_KINDS))}},
        {"type": "del", "ids": ["cccc3"]},
        "junk",
    ])
    assert [o["seq"] for o in done] == [1, 2, 3, 4] and b["seq"] == 4
    assert list(b["elements"]) == ["aaaa1"] and b["elements"]["aaaa1"]["x"] == 5
    collab_tools.apply_ops(b, [{"type": "clear"}])
    assert b["elements"] == {} and b["seq"] == 5


def test_hunt_visit():
    assert collab_tools.norm_answer("  Kühl-Schrank! ") == "kuhlschrank"
    h = collab_tools._clean_hunt({"title": "T", "stations": [{"id": "a", "name": "A"}, {"id": "b", "name": "B", "question": "Q?", "answer": "Blau"},
                                                              {"id": "c", "name": "C"}]})
    a, b, cc = h["stations"]
    team = {"name": "x", "started": 0, "found": []}
    assert collab_tools.visit(h, team, None)["state"] == "start"
    assert collab_tools.visit(h, team, b)["state"] == "wrong_order"
    assert collab_tools.visit(h, team, a)["state"] == "found"
    assert collab_tools.visit(h, team, a)["state"] == "again"
    assert collab_tools.visit(h, team, b)["state"] == "question"
    assert collab_tools.visit(h, team, b, "rot")["state"] == "wrong_answer"
    assert collab_tools.visit(h, team, b, " BLAU ")["state"] == "found"
    assert collab_tools.visit(h, team, cc)["state"] == "finished"
    assert collab_tools.visit(h, team, None)["state"] == "done"
    h["order"] = "free"
    t2 = {"name": "y", "started": 0, "found": []}
    assert collab_tools.visit(h, t2, cc)["state"] == "found"
    h["teams"] = {"1": team, "2": t2}
    board = collab_tools.leaderboard(h)
    assert board[0]["name"] == "x" and board[0]["count"] == 3


def test_clipboard_room(c):
    room = c.post("/api/x/clipboard-sync/new-room").get_json()["room"]
    assert c.get("/api/x/clipboard-sync/bad").status_code == 400
    r = c.post(f"/api/x/clipboard-sync/{room}/add", data={"text": "hello", "device": "pc"})
    assert r.status_code == 200
    r = c.post(f"/api/x/clipboard-sync/{room}/add", data={"files": (io.BytesIO(b"abc"), "a.txt")}, content_type="multipart/form-data")
    fid = r.get_json()["items"][0]["id"]
    items = c.get(f"/api/x/clipboard-sync/{room}").get_json()["items"]
    assert [i["kind"] for i in items] == ["text", "file"] and items[1]["has_file"] and "file" not in items[1]
    assert c.get(f"/api/x/clipboard-sync/{room}/file/{fid}").data == b"abc"
    c.post(f"/api/x/clipboard-sync/{room}/delete", data={"id": fid})
    assert len(c.get(f"/api/x/clipboard-sync/{room}").get_json()["items"]) == 1
    assert c.get(f"/api/x/clipboard-sync/{room}/file/{fid}").status_code == 404
    assert c.get("/api/x/clipboard-sync/me").status_code == 400  # own room needs the login


def test_detect_faces():
    skimage = pytest.importorskip("skimage.data")
    im = Image.fromarray(skimage.astronaut())
    regions = photo_tools.detect_regions(im, faces=True, plates=False)
    assert regions and all({"x", "y", "w", "h"} <= set(r) for r in regions)
    r = max(regions, key=lambda r: r["w"] * r["h"])
    assert 120 < r["x"] + r["w"] / 2 < 300 and r["y"] < 200


def test_hunt_public_page(c, tmp_path, monkeypatch):
    monkeypatch.setattr(collab_tools, "HUNT_PATH", tmp_path / "hunts.json")
    h = c.post("/api/x/qr-hunt/save", data={"hunt": '{"title":"Pirates","stations":[{"name":"A"}]}'}).get_json()["hunt"]
    assert c.get(f"/h/{h['id']}").status_code == 200
    r = c.post(f"/h/{h['id']}", data={"team": "Crew"})
    assert r.status_code == 302
    page = c.get(f"/h/{h['id']}/{h['stations'][0]['token']}").get_data(as_text=True)
    assert "Pirates" in page
    assert c.get(f"/h/{h['id']}/wrongtoken").status_code == 404
