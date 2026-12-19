"""Smoke tests: run every tool once through the HTTP API.  Run: python -m pytest"""
import io
import json
import sys
import zipfile
from pathlib import Path

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402


@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    d = tmp_path_factory.mktemp("samples")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sales"
    ws.append(["Name", "Qty"])
    for i in range(25):
        ws.append([f"Item {i}", i])
    wb.create_sheet("Staff").append(["id", "name"])
    wb.save(d / "book.xlsx")
    (d / "data.csv").write_text("id;name\n1;Anna\n2;\"Bob; Jr\"\n3;Cy\n", encoding="utf-8")
    (d / "data.xml").write_text('<r><b id="1"><t>A</t></b><b id="2"><t>B</t></b></r>')
    (d / "data.json").write_text(json.dumps([{"id": 1, "tags": ["x", "y"]}, {"id": 2}]))
    return d


def run(samples, slug, name, **opts):
    data = {**opts, "files": [(open(samples / name, "rb"), name)]}
    r = app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    return r


CASES = [
    ("excel-to-pdf", "book.xlsx", {"engine": "simple", "sheets": "all"}, b"%PDF"),
    ("csv-to-excel", "data.csv", {}, b"PK"),
    ("split-excel", "book.xlsx", {"mode": "rows", "rows": "10", "header": "on"}, b"PK"),
    ("xml-to-excel", "data.xml", {}, b"PK"),
    ("split-csv", "data.csv", {"mode": "rows", "count": "2", "header": "on"}, b"PK"),
    ("json-to-xml", "data.json", {}, b"<?xml"),
    ("excel-to-csv", "book.xlsx", {"sheets": "first"}, b"\xef\xbb\xbfName"),
    ("xml-to-csv", "data.xml", {}, b"\xef\xbb\xbfid"),
    ("csv-to-json", "data.csv", {"shape": "records", "types": "on"}, b"["),
    ("excel-to-xml", "book.xlsx", {"sheets": "first", "header": "on"}, b"<?xml"),
    ("xml-to-json", "data.xml", {"shape": "tree"}, b"{"),
    ("csv-to-xml", "data.csv", {"header": "on"}, b"<?xml"),
]


@pytest.mark.parametrize("slug,name,opts,magic", CASES)
def test_tool(samples, slug, name, opts, magic):
    assert run(samples, slug, name, **opts).data.startswith(magic)


def test_split_csv_parts(samples):
    r = run(samples, "split-csv", "data.csv", mode="rows", count="2", header="on")
    names = zipfile.ZipFile(io.BytesIO(r.data)).namelist()
    assert names == ["data_part1.csv", "data_part2.csv"]


def test_csv_to_json_types(samples):
    r = run(samples, "csv-to-json", "data.csv", shape="records", types="on")
    assert json.loads(r.data)[1] == {"id": 2, "name": "Bob; Jr"}


def test_wrong_extension_rejected(samples):
    data = {"files": [(open(samples / "data.json", "rb"), "data.json")]}
    r = app.test_client().post("/api/run/csv-to-xml", data=data, content_type="multipart/form-data")
    assert r.status_code == 400
