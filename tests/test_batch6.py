"""Batch 6: server, network, files, media, dev, docs and security tools, plus favorites and WizTree-style disk usage."""
import base64
import io
import json
import shutil
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pymupdf
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, auth, dev_more, docs_more, files_more, host_tools, media_more, net_more, sec_more, server_more  # noqa: E402
from tools.i18n import DE, translate  # noqa: E402
from tools.video_tools import find_ffmpeg  # noqa: E402

APPS = ["cert-manager", "resource-graphs", "auth-log", "storage-status", "dns-blocklist-test", "header-checker", "ipv6-vlan-calc",
        "file-vault", "folder-compare", "large-file-finder", "iso-library", "batch-video-compressor", "recording-trimmer", "lut-preview",
        "curl-to-code", "json-schema", "regex-library", "graphql-tester", "dockerfile-linter", "openapi-viewer", "label-printer",
        "password-audit", "totp", "ssh-keygen", "gpg"]
UPLOAD = ["image-upscaler", "pdf-stamp", "markdown-to-pdf"]
HOST = ["cert-manager", "resource-graphs", "auth-log", "storage-status", "folder-compare", "large-file-finder", "iso-library", "batch-video-compressor"]


@pytest.fixture
def env(tmp_path, monkeypatch):
    settings = tmp_path / "settings.yaml"
    monkeypatch.setattr(auth, "SETTINGS_PATH", settings)
    monkeypatch.setattr(auth, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(auth, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(auth, "_announce", lambda u, p: None)
    monkeypatch.setattr(server_more, "CA_DIR", tmp_path / "ca")
    monkeypatch.setattr(net_more, "SCANS_PATH", tmp_path / "scans.json")
    monkeypatch.setattr(files_more, "VAULT_DIR", tmp_path / "vault")
    monkeypatch.setattr(files_more, "HASH_CACHE", tmp_path / "iso.json")
    demo = tmp_path / "demo"
    demo.mkdir()

    def write(host: str = ""):
        settings.write_text("auth:\n  enabled: false\n" + ("host_tools:\n" + host if host else ""), encoding="utf-8")
        auth._cache["data"] = None
    write()
    return {"write": write, "demo": demo, "c": app.test_client(), "tmp": tmp_path}


def on(env, extra=""):
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n  allow_changes: true\n{extra}")


# ---------------------------------------------------------------------------
def test_registered_pages_and_german():
    assert len(TOOLS) >= 344
    for s in APPS:
        t = TOOLS[s]
        assert t.page == "app" and not t.multiple and not t.needs_files, s
        assert Path(f"templates/apps/{s}.html").exists() and Path(f"static/apps/{s}.js").exists(), s
    for s in APPS + UPLOAD + ["disk-usage", "network-scan", "normalize-audio"]:
        t = TOOLS[s]
        assert t.name in DE and t.description in DE and (not t.long_description or t.long_description in DE), s
    for s in APPS + UPLOAD:
        assert env_free_get(f"/tool/{s}").status_code == 200, s


def env_free_get(url):
    return app.test_client().get(url)


def test_host_tools_are_gated(env):
    c = env["c"]
    for s in HOST:
        r = c.get(f"/tool/{s}")
        assert r.status_code == 200
    assert c.get("/api/x/cert-manager/list").status_code == 403
    assert c.post("/api/x/large-file-finder/search", data={"path": str(env["demo"])}).status_code == 403
    on(env)
    assert c.get("/api/x/cert-manager/list").status_code == 200


def test_favorites_api_needs_login(env):
    r = env["c"].post("/api/prefs", data={"favs": json.dumps(["merge-pdf"])})
    assert r.status_code == 401


# ---------------------------------------------------------------------------
# Server
def test_cert_manager_issue_and_pfx(env):
    on(env)
    c = env["c"]
    ca = c.post("/api/x/cert-manager/create-ca", data={"name": "Home CA", "country": "DE"}).get_json()["ca"]
    cert = c.post("/api/x/cert-manager/issue", data={"ca": ca["id"], "cn": "nas.home", "sans": "nas 192.168.1.5"}).get_json()
    assert "error" not in cert, cert
    cert = cert["cert"]
    lst = c.get("/api/x/cert-manager/list").get_json()["cas"]
    assert lst[0]["certs"][0]["id"] == cert["id"]
    from cryptography import x509
    pem = c.get(f"/api/x/cert-manager/{ca['id']}/{cert['id']}.crt").data
    x = x509.load_pem_x509_certificate(pem)
    sans = x.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert "nas.home" in sans.get_values_for_type(x509.DNSName) and any(str(i) == "192.168.1.5" for i in sans.get_values_for_type(x509.IPAddress))
    pfx = c.post(f"/api/x/cert-manager/{ca['id']}/{cert['id']}.pfx", data={"password": "pw"})
    assert pfx.status_code == 200 and len(pfx.data) > 500
    from cryptography.hazmat.primitives.serialization import pkcs12
    key, crt, extra = pkcs12.load_key_and_certificates(pfx.data, b"pw")
    assert key is not None and crt.subject == x.subject
    assert (server_more.CA_DIR / ca["id"] / "ca.key").stat().st_mode & 0o077 == 0
    env["write"](f"  enabled: true\n  folders: [\"{env['demo']}\"]\n  allow_changes: false\n")
    r = c.post("/api/x/cert-manager/issue", data={"ca": ca["id"], "cn": "x"}).get_json()
    assert "allow_changes" in r["error"]


def test_parse_auth_and_storage():
    lines = ["Dec 18 10:00:01 nas sshd[1]: Failed password for invalid user admin from 203.0.113.9 port 5000 ssh2",
             "Dec 18 10:00:05 nas sshd[1]: Failed password for root from 203.0.113.9 port 5001 ssh2",
             "Dec 18 10:01:00 nas sshd[2]: Accepted publickey for tom from 192.168.1.20 port 5100 ssh2",
             "Dec 18 10:02:00 nas sudo:      tom : TTY=pts/0 ; PWD=/home/tom ; USER=root ; COMMAND=/usr/bin/apt update"]
    ev = server_more.parse_auth(lines, year=time.localtime().tm_year)
    kinds = [e["kind"] for e in ev]
    assert kinds.count("fail") + kinds.count("invalid") == 2 and "ok" in kinds and "sudo" in kinds
    md = server_more.parse_mdstat("Personalities : [raid1]\nmd0 : active raid1 sdb1[1] sda1[0](F)\n      976630464 blocks super 1.2 [2/1] [_U]\n\nunused devices: <none>\n")
    assert md[0]["name"] == "md0" and md[0]["degraded"]
    zp = server_more.parse_zpool_status("""  pool: tank
 state: DEGRADED
  scan: scrub repaired 0B in 01:02:03 with 0 errors on Sun Dec 14 01:26:04 2026
config:

	NAME        STATE     READ WRITE CKSUM
	tank        DEGRADED     0     0     0
	  mirror-0  DEGRADED     0     0     0
	    sda     ONLINE       0     0     0
	    sdb     FAULTED      3     1     0

errors: No known data errors
""")
    assert zp[0]["name"] == "tank" and zp[0]["state"] == "DEGRADED"


def test_parse_targets_and_scan_history(env):
    assert host_tools.parse_targets("192.168.1.10-12") == ["192.168.1.10", "192.168.1.11", "192.168.1.12"]
    assert len(host_tools.parse_targets("10.0.0.0/30")) == 2
    assert host_tools.parse_targets("10.0.0.1-10.0.0.3") == ["10.0.0.1", "10.0.0.2", "10.0.0.3"]
    with pytest.raises(Exception):
        host_tools.parse_targets("10.0.0.0/8")
    r1 = {"time": 1, "network": "lan", "devices": [{"key": "aa", "ip": "10.0.0.1"}, {"key": "bb", "ip": "10.0.0.2"}]}
    r2 = {"time": 2, "network": "lan", "devices": [{"key": "aa", "ip": "10.0.0.1"}, {"key": "cc", "ip": "10.0.0.3"}]}
    net_more.record_scan(r1)
    net_more.record_scan(r2)
    assert r2["history_entry"]["new"] == ["cc"] and r2["history_entry"]["gone"] == ["bb"]


def test_dns_test_with_fake_resolver(monkeypatch):
    import dns.message
    import dns.query
    import dns.rrset

    def fake(q, where, timeout=3, **kw):
        name = str(q.question[0].name).rstrip(".")
        resp = dns.message.make_response(q)
        ip = "0.0.0.0" if "doubleclick" in name else "93.184.216.34"
        resp.answer.append(dns.rrset.from_text(name + ".", 60, "IN", "A", ip))
        return resp
    monkeypatch.setattr(dns.query, "udp", fake)
    res = net_more.dns_test("192.168.1.2", ["doubleclick.net", "example.com"])
    by = {r["domain"]: r for r in res}
    assert by["doubleclick.net"]["result"] == "blocked" and by["example.com"]["result"] == "allowed"


class _H(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path == "/old":
            self.send_response(301)
            self.send_header("Location", "/new")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Server", "nginx/1.18.0")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Set-Cookie", "sid=1; Path=/")
        self.end_headers()
        self.wfile.write(b"ok")

    do_HEAD = do_GET

    def log_message(self, *a):
        pass


def test_header_checker_follows_redirects():
    srv = HTTPServer(("127.0.0.1", 0), _H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        r = net_more.check_url(f"http://127.0.0.1:{srv.server_port}/old")
    finally:
        srv.shutdown()
    assert [h["status"] for h in r["hops"]] == [301, 200]
    assert any("nginx" in str(x) for x in r["leaks"])


# ---------------------------------------------------------------------------
# Files
def test_vault_roundtrip(env):
    c = env["c"]
    salt, check = base64.b64encode(b"s" * 16).decode(), base64.b64encode(b"c" * 32).decode()
    assert c.post("/api/x/file-vault/init", data={"salt": salt, "check": check}).get_json() == {"ok": True}
    up = c.post("/api/x/file-vault/upload", data={"meta": base64.b64encode(b"m" * 20).decode(), "blob": (io.BytesIO(b"cipher"), "b.bin")}).get_json()
    idx = c.get("/api/x/file-vault/index").get_json()
    assert idx["salt"] == salt and idx["items"][0]["id"] == up["id"]
    assert c.get(f"/api/x/file-vault/blob/{up['id']}").data == b"cipher"
    c.post("/api/x/file-vault/delete", data={"id": up["id"]})
    assert c.get("/api/x/file-vault/index").get_json()["items"] == []
    assert "error" in c.post("/api/x/file-vault/init", data={"salt": "x", "check": "y"}).get_json()


def test_folder_compare_and_sync(env):
    on(env)
    a, b = env["demo"] / "a", env["demo"] / "b"
    (a / "sub").mkdir(parents=True)
    b.mkdir()
    (a / "only-a.txt").write_text("1")
    (a / "sub" / "same.txt").write_text("same")
    (b / "sub").mkdir()
    (b / "sub" / "same.txt").write_text("same")
    (b / "only-b.txt").write_text("2")
    (a / "diff.txt").write_text("aaaa")
    (b / "diff.txt").write_text("bb")
    r = files_more.compare_folders(a, b)
    assert [x["path"] for x in r["only_a"]] == ["only-a.txt"] and [x["path"] for x in r["only_b"]] == ["only-b.txt"]
    assert [x["path"] for x in r["differ"]] == ["diff.txt"] and r["same"] == 1
    c = env["c"]
    j = c.post("/api/x/folder-compare/start", data={"a": str(a), "b": str(b)}).get_json()["job"]
    for _ in range(50):
        s = c.get(f"/api/x/folder-compare/job/{j}").get_json()
        if s["done"]:
            break
        time.sleep(0.05)
    done = c.post("/api/x/folder-compare/sync", data={"job": j, "items": json.dumps([{"path": "only-a.txt", "dir": "a2b"}, {"path": "only-b.txt", "dir": "del_b"}])}).get_json()
    assert done["done"] == 2 and (b / "only-a.txt").exists() and not (b / "only-b.txt").exists()
    assert (env["demo"] / ".localwow-trash" / "b" / "only-b.txt").exists()


def test_large_files_and_iso_sums(env):
    on(env)
    big = env["demo"] / "big.iso"
    big.write_bytes(b"x" * (3 * 1024 * 1024))
    (env["demo"] / "small.txt").write_text("x")
    r = files_more.find_large(env["demo"], 1024 * 1024)
    assert [f["path"] for f in r["files"]] == ["big.iso"]
    import hashlib
    h = hashlib.sha256(big.read_bytes()).hexdigest()
    assert files_more.parse_sums(f"{h}  big.iso\n") == {"big.iso": h}
    assert files_more.parse_sums(f"SHA256 (big.iso) = {h}") == {"big.iso": h}
    assert files_more.parse_sums(h, "big.iso") == {"big.iso": h}
    (env["demo"] / "SHA256SUMS").write_text(f"{h} *big.iso\n")
    lst = env["c"].post("/api/x/iso-library/list", data={"path": str(env["demo"])}).get_json()
    item = next(i for i in lst["items"] if i["rel"] == "big.iso")
    assert item["expected"] == h


def test_disk_scan_tree_and_remove(env):
    on(env)
    (env["demo"] / "x").mkdir()
    (env["demo"] / "x" / "a.mkv").write_bytes(b"0" * 5000)
    (env["demo"] / "b.txt").write_bytes(b"0" * 10)
    tree = host_tools.scan_tree(env["demo"])
    assert tree["size"] >= 5010 and tree["top"][0]["path"].endswith("a.mkv")
    assert any(e[0] == ".mkv" for e in tree["exts"])
    n, freed = host_tools.remove_paths([str(env["demo"] / "x" / "a.mkv")], "trash")
    assert n == 1 and freed == 5000 and (env["demo"] / ".localwow-trash" / "x" / "a.mkv").exists()
    with pytest.raises(Exception):
        host_tools.remove_paths([str(env["demo"])], "delete")


# ---------------------------------------------------------------------------
# Media
@pytest.mark.skipif(not find_ffmpeg(), reason="FFmpeg missing")
def test_recording_trimmer_filter_and_lut(tmp_path):
    import subprocess
    src = tmp_path / "rec.mp4"
    subprocess.run([find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10:duration=4",
                    "-f", "lavfi", "-i", "sine=duration=4", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(src)], check=True)
    graph, v, a = media_more.build_filter([{"start": 0, "end": 1, "speed": 1}, {"start": 1, "end": 3, "speed": 4}, {"start": 3, "end": 4, "speed": 1}],
                                          {"x": 0, "y": 0, "w": 160, "h": 90}, 0, "mp4", 12, True)
    out = tmp_path / "o.mp4"
    subprocess.run([find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", str(src), "-filter_complex", graph, "-map", v, "-map", a, str(out)], check=True)
    from tools.video_tools import Media
    m = Media(out)
    assert abs(m.duration - 2.5) < 0.3 and m.width == 160
    cube = tmp_path / "t.cube"
    cube.write_text("LUT_3D_SIZE 2\n" + "\n".join(f"{r} {g} {b}" for b in (0, 1) for g in (0, 1) for r in (0, 1)))
    assert media_more.check_cube(cube.read_text()) == 2
    res = media_more.lut_video([src], {"lut": str(cube), "strength": "50"}, tmp_path)
    assert res[0].exists()
    with pytest.raises(Exception):
        media_more.check_cube("LUT_3D_SIZE 4\n0 0 0\n")


def test_upscaler_graph_from_weights(tmp_path):
    pytest.importorskip("onnx")
    pytest.importorskip("onnxruntime")
    import numpy as np
    rng = np.random.default_rng(1)
    w = {"body.0.weight": rng.standard_normal((4, 3, 3, 3)).astype("float32") * .1, "body.0.bias": np.zeros(4, "float32"),
         "body.1.weight": np.full(4, .2, "float32"), "body.2.weight": rng.standard_normal((48, 4, 3, 3)).astype("float32") * .1,
         "body.2.bias": np.zeros(48, "float32")}
    dest = tmp_path / "m.onnx"
    media_more._build_onnx(w, dest)
    import onnxruntime as ort
    out = ort.InferenceSession(str(dest), providers=["CPUExecutionProvider"]).run(None, {"input": np.zeros((1, 3, 8, 10), "float32")})[0]
    assert out.shape == (1, 3, 32, 40)


def test_normalizer_options():
    t = TOOLS["normalize-audio"]
    names = [o.name for o in t.options]
    assert "lufs" in names and "peak" in names


# ---------------------------------------------------------------------------
# Dev
def test_dockerfile_linter_rules():
    r = dev_more.lint_dockerfile("FROM ubuntu\nRUN apt-get update && apt-get install curl\nENV DB_PASSWORD=x\nCMD python app.py\n")
    rules = {i["rule"] for i in r["issues"]}
    assert {"DL3006", "DL3014", "SEC3", "DL3025", "DL3002", "HC1"} <= rules
    good = dev_more.lint_dockerfile('FROM python:3.12-slim\nWORKDIR /app\nCOPY req.txt /app/\nRUN pip install --no-cache-dir -r req.txt\nUSER app\n'
                                    'HEALTHCHECK CMD ["true"]\nCMD ["python", "app.py"]\n')
    assert good["counts"]["error"] == 0 and good["counts"]["warning"] == 0


def test_dockerfile_linter_german(env):
    c = env["c"]
    r = c.post("/api/x/dockerfile-linter/lint", data={"text": "FROM node:latest\n"}, headers={"Accept-Language": "de", "Cookie": "lang=de"}).get_json()
    assert any("Der Tag latest" in i["msg"] and "node:1.2" in i["msg"] for i in r["issues"])


def test_json_schema_generate_and_validate():
    s = dev_more.generate_schema('[{"id": 1, "mail": "a@b.de"}, {"id": 2, "mail": "c@d.com", "x": true}]', {"each": True, "required": True, "formats": True})
    assert s["properties"]["mail"]["format"] == "email" and s["required"] == ["id", "mail"]
    ok = dev_more.validate_schema(json.dumps(s), '{"id": 3, "mail": "x@y.org"}')
    assert ok["valid"]
    bad = dev_more.validate_schema(json.dumps(s), '{"id": "3"}')
    assert not bad["valid"] and {e["keyword"] for e in bad["errors"]} >= {"type", "required"}
    assert not dev_more.validate_schema('{"type": 5}', "{}")["schema_ok"]


def test_graphql_and_openapi_send_through_server(env, monkeypatch):
    seen = {}

    def fake(j):
        seen.update(j)
        return {"status": 200, "text": '{"data": {"ok": true}}', "ms": 1, "size": 22, "headers": [], "reason": "OK", "url": j["url"],
                "content_type": "application/json", "truncated": False, "base64": None}
    monkeypatch.setattr(dev_more, "send_request", fake)
    r = env["c"].post("/api/x/graphql-tester/send", data={"req": json.dumps({"url": "http://x/graphql", "query": "{ ok }", "variables": '{"a": 1}'})}).get_json()
    assert r["status"] == 200 and json.loads(seen["body"]) == {"query": "{ ok }", "variables": {"a": 1}} and seen["method"] == "POST"
    bad = env["c"].post("/api/x/graphql-tester/send", data={"req": json.dumps({"url": "http://x", "query": "{}", "variables": "{nope"})}).get_json()
    assert "variables" in bad["error"]


# ---------------------------------------------------------------------------
# Docs
def test_pdf_stamp(tmp_path):
    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "Invoice")
    src = tmp_path / "in.pdf"
    doc.save(src)
    sig = tmp_path / "sig.png"
    Image.new("RGBA", (200, 80), (0, 0, 120, 255)).save(sig)
    out = docs_more.pdf_stamp([src], {"preset": "paid", "sub": "date_name", "name": "Tom", "signature": str(sig), "position": "top-right",
                                      "size": 30, "angle": -10, "style": "rubber", "opacity": 90, "pages": ""}, tmp_path)
    d = pymupdf.open(out[0])
    assert len(d[0].get_images()) == 1
    with pytest.raises(Exception):
        docs_more.pdf_stamp([src], {"preset": "custom", "text": ""}, tmp_path)


def test_markdown_to_pdf(tmp_path):
    md = tmp_path / "notes.md"
    md.write_text("# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```python\nprint(1)\n```\n\n\\pagebreak\n\nPage two\n", encoding="utf-8")
    html = docs_more.render_markdown(md.read_text(), {"theme": "localwow", "toc": True, "numbers": True}, "Title")
    assert "<table>" in html and 'class="hl"' in html and "pagebreak" in html and "counter(page)" in html
    out = docs_more.markdown_to_pdf([md], {"theme": "github", "paper": "a4", "margin": 18, "font_size": "11", "toc": False, "numbers": True, "html": True}, tmp_path)
    pdf = next(p for p in out if p.suffix == ".pdf")
    assert pymupdf.open(pdf).page_count >= 1 and any(p.suffix == ".html" for p in out)


# ---------------------------------------------------------------------------
# Security
def test_ssh_keys(env):
    c = env["c"]
    for t, bits in (("ed25519", 0), ("ecdsa", 256), ("rsa", 2048)):
        r = c.post("/api/x/ssh-keygen/generate", data={"type": t, "bits": bits, "comment": "me@pc", "passphrase": "pw" if t == "rsa" else ""}).get_json()
        assert r["public"].endswith(" me@pc") and r["sha256"].startswith("SHA256:"), t
        assert "OPENSSH PRIVATE KEY" in r["private"]
    ins = c.post("/api/x/ssh-keygen/inspect", data={"text": r["public"] + "\nnot a key\n"}).get_json()["keys"]
    assert ins[0]["sha256"] == r["sha256"] and ins[0]["bits"] == 2048 and "error" in ins[1]
    assert "error" in c.post("/api/x/ssh-keygen/generate", data={"type": "ed25519", "passphrase": "a", "passphrase2": "b"}).get_json()


@pytest.mark.skipif(not sec_more.find_gpg(), reason="gpg missing")
def test_gpg_roundtrip(env):
    c = env["c"]
    g = c.post("/api/x/gpg/generate", data={"name": "Tom", "email": "tom@example.com", "algo": "ed25519", "expire": "1", "passphrase": "s3cret"}).get_json()
    assert "PUBLIC KEY" in g["public"] and "PRIVATE KEY" in g["secret"]
    e = c.post("/api/x/gpg/run", data={"action": "encrypt", "mode": "keys", "text": "hi", "public_keys": g["public"], "secret_key": g["secret"],
                                       "passphrase": "s3cret", "sign": "1"}).get_json()
    d = c.post("/api/x/gpg/run", data={"action": "decrypt", "text": e["text"], "secret_key": g["secret"], "passphrase": "s3cret", "public_keys": g["public"]}).get_json()
    assert d["text"] == "hi" and d["signature"]["status"] == "good"
    wrong = c.post("/api/x/gpg/run", data={"action": "decrypt", "text": e["text"], "secret_key": g["secret"], "passphrase": "nope"}).get_json()
    assert "passphrase" in wrong["error"].lower()
    s = c.post("/api/x/gpg/run", data={"action": "clearsign", "text": "signed", "secret_key": g["secret"], "passphrase": "s3cret"}).get_json()
    assert c.post("/api/x/gpg/run", data={"action": "verify", "text": s["text"], "public_keys": g["public"]}).get_json()["signature"]["status"] == "good"
    tampered = s["text"].replace("\nsigned\n", "\nsigneD\n")
    assert c.post("/api/x/gpg/run", data={"action": "verify", "text": tampered, "public_keys": g["public"]}).get_json()["signature"]["status"] == "bad"
    sym = c.post("/api/x/gpg/run", data={"action": "encrypt", "mode": "password", "sym_password": "pw", "text": "x"}).get_json()
    assert c.post("/api/x/gpg/run", data={"action": "decrypt", "text": sym["text"], "sym_password": "pw"}).get_json()["text"] == "x"
    assert not list(Path("/tmp").glob("localwow-gpg-*"))


def test_totp_qr_reader(env):
    import segno
    buf = io.BytesIO()
    segno.make("otpauth://totp/Test:tom?secret=JBSWY3DPEHPK3PXP&issuer=Test").save(buf, kind="png", scale=6)
    r = env["c"].post("/api/x/totp/qr", data={"file": (io.BytesIO(buf.getvalue()), "qr.png")}).get_json()
    assert r["texts"] == ["otpauth://totp/Test:tom?secret=JBSWY3DPEHPK3PXP&issuer=Test"]
    blank = io.BytesIO()
    Image.new("RGB", (50, 50), "white").save(blank, "PNG")
    assert "error" in env["c"].post("/api/x/totp/qr", data={"file": (io.BytesIO(blank.getvalue()), "b.png")}).get_json()


def test_server_errors_translate():
    assert translate("x.jpg is too big for upscaling (5000×4000). Use pictures up to 4 megapixels.", "de").startswith("x.jpg ist zu groß")
    assert translate("The schema is not valid JSON (line 1, column 2).", "de") == "Das Schema ist kein gültiges JSON (Zeile 1, Spalte 2)."
    assert translate("Wrong passphrase for the private key.", "de") == "Falsche Passphrase für den privaten Schlüssel."
