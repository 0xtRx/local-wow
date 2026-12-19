"""Smoke tests for the PDF tools.  Run: python -m pytest"""
import base64
import io
import json
import sys
import zipfile
from pathlib import Path

import pymupdf
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402


@pytest.fixture(scope="module")
def d(tmp_path_factory):
    d = tmp_path_factory.mktemp("pdf")
    doc = pymupdf.open()
    for i in range(4):
        page = doc.new_page()
        page.insert_text((72, 72), f"Page {i + 1} CONFIDENTIAL", fontsize=14)
    for r in range(3):
        for c in range(3):
            rect = pymupdf.Rect(72 + c * 100, 120 + r * 20, 172 + c * 100, 140 + r * 20)
            doc[0].draw_rect(rect, color=(0, 0, 0))
            doc[0].insert_text((rect.x0 + 4, rect.y1 - 6), f"c{r}{c}", fontsize=9)
    buf = io.BytesIO()
    Image.new("RGB", (200, 100), (155, 193, 57)).save(buf, "PNG")
    doc[0].insert_image(pymupdf.Rect(72, 300, 272, 400), stream=buf.getvalue())
    doc.save(d / "a.pdf")
    doc.save(d / "b.pdf")
    doc.save(d / "locked.pdf", encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="pw", owner_pw="o")
    Image.new("RGB", (300, 200), "teal").save(d / "img.png")
    Image.new("RGB", (300, 200), "teal").save(d / "img.jpg")
    (d / "mail.eml").write_text("From: a@x.com\nTo: b@y.com\nSubject: Hi\n\nBody text\n")
    return d


def run(d, slug, names, expect=200, **opts):
    data = dict(opts)
    if names:
        data["files"] = [(open(d / n, "rb"), n) for n in names]
    r = app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")
    assert r.status_code == expect, r.get_json()
    return r


def pdf(r):
    return pymupdf.open(stream=r.data, filetype="pdf")




def test_merge(d):
    assert pdf(run(d, "merge-pdf", ["a.pdf", "b.pdf"], bookmarks="on")).page_count == 8


def test_split_ranges(d):
    r = run(d, "split-pdf", ["a.pdf"], mode="ranges", ranges="1-2, 3-")
    assert len(zipfile.ZipFile(io.BytesIO(r.data)).namelist()) == 2


def test_page_plan(d):
    plan = json.dumps({"order": [{"src": 3, "rot": 90}, {"src": 0}]})
    out = pdf(run(d, "rearrange-pdf", ["a.pdf"], plan=plan))
    assert out.page_count == 2 and out[0].rotation == 90 and "Page 4" in out[0].get_text()


def test_crop(d):
    plan = json.dumps({"crop": {"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5}})
    out = pdf(run(d, "crop-pdf", ["a.pdf"], mode="manual", plan=plan))
    assert out[0].rect.width < 400


def test_protect_and_unlock(d):
    r = run(d, "protect-pdf", ["a.pdf"], password="abcd", confirm="abcd")
    assert pdf(r).needs_pass
    run(d, "unlock-pdf", ["locked.pdf"], expect=400, password="wrong")
    assert not pdf(run(d, "unlock-pdf", ["locked.pdf"], password="pw")).needs_pass


def test_editor(d):
    items = [{"type": "text", "x": 100, "y": 500, "text": "Signed", "size": 16, "color": "#ff0000", "font": "helv"},
             {"type": "rect", "x": 50, "y": 600, "w": 80, "h": 40, "color": "#000000", "width": 2},
             {"type": "path", "points": [[10, 10], [40, 30]], "color": "#0000ff", "width": 2}]
    out = pdf(run(d, "edit-pdf", ["a.pdf"], plan=json.dumps({"pages": [{"index": 0, "items": items}]})))
    assert "Signed" in out[0].get_text()


def test_create(d):
    plan = {"pages": [{"index": 0, "items": [{"type": "text", "x": 72, "y": 72, "text": "New", "size": 20}]}],
            "new": {"count": 2, "w": 595, "h": 842}}
    out = pdf(run(d, "create-pdf", [], plan=json.dumps(plan), title="Doc"))
    assert out.page_count == 2 and "New" in out[0].get_text()


@pytest.mark.parametrize("slug,opts", [
    ("compress-pdf", {"level": "high"}),
    ("add-page-numbers", {"position": "bottom-center", "format": "{n}", "start": "1", "size": "10"}),
    ("add-watermark-pdf", {"kind": "text", "text": "DRAFT", "size": "50", "position": "diagonal", "opacity": "30"}),
    ("remove-watermark-pdf", {"text": "CONFIDENTIAL"}),
])
def test_pdf_to_pdf(d, slug, opts):
    assert run(d, slug, ["a.pdf"], **opts).data.startswith(b"%PDF")


@pytest.mark.parametrize("slug,opts,magic", [
    ("pdf-to-jpg", {"dpi": "72", "quality": "80", "pages": "1"}, b"\xff\xd8"),
    ("pdf-to-png", {"dpi": "72", "pages": "1"}, b"\x89PNG"),
    ("pdf-to-tiff", {"dpi": "72"}, b"II"),
    ("pdf-to-text", {"markers": "on"}, b"--- Page 1"),
    ("extract-text-pdf", {"format": "txt"}, b""),
    ("pdf-to-word", {}, b"PK"),
    ("pdf-to-excel", {"layout": "sheets"}, b"PK"),
    ("pdf-to-csv", {}, b"\xef\xbb\xbf"),
    ("pdf-to-powerpoint", {"dpi": "72"}, b"PK"),
    ("pdf-to-epub", {}, b"PK"),
    ("extract-images-pdf", {"min_size": "10"}, b"\x89PNG"),
])
def test_from_pdf(d, slug, opts, magic):
    assert run(d, slug, ["a.pdf"], **opts).data.startswith(magic)


@pytest.mark.parametrize("slug,names", [("png-to-pdf", ["img.png"]), ("jpg-to-pdf", ["img.jpg"]),
                                        ("images-to-pdf", ["img.png", "img.jpg"]), ("outlook-to-pdf", ["mail.eml"])])
def test_to_pdf(d, slug, names):
    r = run(d, slug, names, size="a4", orientation="auto", margin="small", merge="on")
    assert r.data.startswith(b"%PDF")


def test_locked_input_is_reported(d):
    r = run(d, "merge-pdf", ["locked.pdf", "a.pdf"], expect=400)
    assert "password" in r.get_json()["error"]


def test_preview(d):
    r = app.test_client().post("/api/preview", data={"file": (open(d / "a.pdf", "rb"), "a.pdf"), "scale": "0.2"},
                               content_type="multipart/form-data")
    assert len(r.get_json()["pages"]) == 4
