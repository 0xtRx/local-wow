"""Data, developer and finance helpers (server side)."""
import hashlib
import json
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import data_tools  # noqa: E402

ECB = b"""<?xml version="1.0"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<Cube><Cube time="2026-12-17">""" + b"".join(b'<Cube currency="%s" rate="%s"/>' % (c, r) for c, r in [
    (b"USD", b"1.05"), (b"JPY", b"160.2"), (b"GBP", b"0.83"), (b"CHF", b"0.94"), (b"PLN", b"4.27"), (b"SEK", b"11.4"),
    (b"CZK", b"25.1"), (b"TRY", b"36.5"), (b"CNY", b"7.6"), (b"NOK", b"11.7")]) + b"</Cube></Cube></gesmes:Envelope>"


def test_table_csv_and_excel(tmp_path):
    (tmp_path / "a.csv").write_text("name;qty\nA;1\nB;2,5\n", encoding="utf-8")
    wb = openpyxl.Workbook()
    wb.active.append(["x", "y"]); wb.active.append([1, 2]); wb.create_sheet("Two").append(["z"])
    wb.save(tmp_path / "b.xlsx")
    c = app.test_client()
    d = c.post("/api/table", data={"file": (open(tmp_path / "a.csv", "rb"), "a.csv")}).get_json()
    assert d["sheets"][0]["rows"][0] == ["name", "qty"] and len(d["sheets"][0]["rows"]) == 3
    d = c.post("/api/table", data={"file": (open(tmp_path / "b.xlsx", "rb"), "b.xlsx")}).get_json()
    assert [s["name"] for s in d["sheets"]] == ["Sheet", "Two"] and d["sheets"][0]["rows"][1] == [1, 2]
    r = c.post("/api/table", data={"file": (open(tmp_path / "a.csv", "rb"), "a.pdf")})
    assert r.status_code == 400


def test_qr():
    c = app.test_client()
    r = c.post("/api/qr", data={"data": "https://example.com", "kind": "png"})
    assert r.data.startswith(b"\x89PNG")
    r = c.post("/api/qr", data={"data": "hi", "kind": "svg", "light": "transparent"})
    assert b"<svg" in r.data
    assert c.post("/api/qr", data={"data": ""}).status_code == 400


def test_hash(tmp_path):
    c = app.test_client()
    h = c.post("/api/hash", data={"text": "abc"}).get_json()["hashes"]
    assert h["sha256"] == hashlib.sha256(b"abc").hexdigest() and h["md5"] == "900150983cd24fb0d6963f7d28e17f72"
    (tmp_path / "f.bin").write_bytes(b"\x00" * 3_000_000)
    d = c.post("/api/hash", data={"file": (open(tmp_path / "f.bin", "rb"), "f.bin")}).get_json()
    assert d["size"] == 3_000_000 and d["hashes"]["sha1"] == hashlib.sha1(b"\x00" * 3_000_000).hexdigest()


def test_rates_cache_and_offline(tmp_path, monkeypatch):
    data = data_tools.parse_ecb(ECB)
    assert data["date"] == "2026-12-17" and data["rates"]["USD"] == 1.05 and data["rates"]["EUR"] == 1.0
    monkeypatch.setattr(data_tools, "RATES_FILE", tmp_path / "rates.json")

    def offline(*a, **k):
        raise OSError("no network")
    monkeypatch.setattr(data_tools.urllib.request, "urlopen", offline)
    assert data_tools.get_rates()["rates"] == {}  # nothing saved yet
    (tmp_path / "rates.json").write_text(json.dumps({**data, "fetched": 0}))
    got = app.test_client().get("/api/rates").get_json()
    assert got["offline"] is True and got["rates"]["JPY"] == 160.2
