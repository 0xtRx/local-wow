"""Second tool batch: favicons, barcodes, formatters, Compose, ports, Wake-on-LAN, encryption, JSON to CSV and the homepage overview."""
import io
import json
import socket
import sys
import zipfile
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, extra_tools as x  # noqa: E402
from tools.registry import SECTIONS  # noqa: E402


def util(endpoint, **form):
    return app.test_client().post(f"/api/util/{endpoint}", data=form, content_type="multipart/form-data")


def run(slug, files, **opts):
    data = {**{k: str(v) for k, v in opts.items()}, "files": [(open(f, "rb"), f.name) for f in files]}
    return app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")


def test_all_new_apps_render():
    c = app.test_client()
    for slug, *_ in x.APPS:
        assert TOOLS[slug].page == "app"
        html = c.get(f"/tool/{slug}").get_data(as_text=True)
        assert f'class="app-{slug}"' in html
        js = "code-formatter" if slug == "xml-formatter" else slug
        assert f"apps/{js}.js" in html
        assert (Path(app.static_folder) / "apps" / f"{js}.js").exists()


def test_homepage_sections_and_german():
    c = app.test_client()
    html = c.get("/").get_data(as_text=True)
    for key in SECTIONS:
        assert f'data-sec="s-{key}"' in html or f'data-sec="{key}"' in html
    assert 'id="shelf-popular"' in html and "palette.js" in html
    c.set_cookie("lang", "de")
    html = c.get("/").get_data(as_text=True)
    assert "Entwickler" in html and "Kanban-Board" in html


def test_barcode_ean13_check_digit():
    j = util("barcode", kind="ean13", data="400638133393", format="svg").get_json()
    assert j["full"] == "4006381333931" and j["mime"] == "image/svg+xml"
    bad = util("barcode", kind="ean13", data="abc")
    assert bad.status_code == 400


def test_code_format_and_xml():
    j = util("code-format", lang="js", mode="minify", text="function a ( b ) {\n  return b + 1 ;\n}\n").get_json()
    assert j["result"].startswith("function a(b){return b+1")
    j = util("code-format", lang="xml", mode="pretty", text="<a><b>1</b></a>").get_json()
    assert "\n  <b>1</b>" in j["result"]
    r = util("code-format", lang="xml", mode="pretty", text="<a><b></a>")
    assert r.status_code == 400 and "line 1" in r.get_json()["error"]
    # XXE: external entities are never resolved
    evil = '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'
    out = util("code-format", lang="xml", mode="pretty", text=evil).get_json()
    assert "root:" not in json.dumps(out)


def test_compose_round_trip():
    compose = "services:\n  web:\n    image: nginx:alpine\n    ports: ['8080:80']\n    environment:\n      TZ: Europe/Berlin\n"
    run_cmd = util("compose", text=compose, direction="compose2run").get_json()["result"]
    assert "-p 8080:80" in run_cmd and "nginx:alpine" in run_cmd
    back = util("compose", text=run_cmd, direction="run2compose").get_json()["result"]
    assert "nginx:alpine" in back and "8080:80" in back and "TZ: Europe/Berlin" in back


def test_port_check_open_and_closed():
    srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)
    port = srv.getsockname()[1]
    try:
        res = x.check_ports("127.0.0.1", f"{port},1")
        states = {r["port"]: r["state"] for r in res["results"]}
        assert states[port] == "open" and states[1] in ("closed", "filtered")
    finally:
        srv.close()
    assert util("ports", host="127.0.0.1", ports="70000").status_code == 400


def test_wake_on_lan_validation():
    assert util("wol", mac="nope").status_code == 400
    assert util("wol", mac="00:11:22:33:44:55", broadcast="not-an-ip").status_code == 400


def test_text_encryption_round_trip():
    enc = util("crypt", mode="encrypt", text="Grüße 🔒", password="pw").get_json()["result"]
    assert enc.startswith("LWENC1:")
    assert util("crypt", mode="decrypt", text=enc, password="pw").get_json()["result"] == "Grüße 🔒"
    assert util("crypt", mode="decrypt", text=enc, password="wrong").status_code == 400


def test_whoami_and_speed_endpoints():
    c = app.test_client()
    j = c.get("/api/whoami").get_json()
    assert j["ip"] and "server" in j
    assert not any(k.lower() in ("cookie", "authorization") for k, _ in (j["headers"].items() if isinstance(j["headers"], dict) else j["headers"]))
    assert len(c.get("/api/speed/down?mb=2").get_data()) == 2 * 1024 * 1024
    assert c.post("/api/speed/up", data=b"x" * 5000).get_json()["bytes"] == 5000


def test_json_to_csv_flattens(tmp_path):
    src = tmp_path / "people.json"
    src.write_text(json.dumps({"data": [{"name": "Anna", "address": {"city": "Berlin"}}, {"name": "Ben", "address": {"city": "Köln"}}]}), encoding="utf-8")
    r = run("json-to-csv", [src], flatten="on")
    assert r.status_code == 200
    text = r.data.decode("utf-8-sig")
    assert "address.city" in text and "Köln" in text


def test_favicon_pack(tmp_path):
    src = tmp_path / "logo.png"
    Image.new("RGB", (300, 200), "#9bc139").save(src)
    r = run("favicon-generator", [src])
    assert r.status_code == 200
    z = zipfile.ZipFile(io.BytesIO(r.data))
    names = z.namelist()
    assert "favicon.ico" in names and any(n.endswith("180x180.png") or "apple" in n for n in names)
    assert any(n.endswith(".webmanifest") or n.endswith("manifest.json") for n in names)
