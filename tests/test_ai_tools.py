"""CPU AI tools: OCR (Tesseract), searchable PDFs, background removal (rembg) and transcription jobs."""
import io
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, ai_tools  # noqa: E402

needs_tesseract = pytest.mark.skipif(not ai_tools.tesseract_cmd() or "eng" not in ai_tools.ocr_languages(), reason="Tesseract not installed")


def text_image(path: Path, lines=("LocalWOW reads this text.", "Invoice 4711 total 99 EUR")) -> Path:
    from PIL import ImageFont

    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 34)
    except OSError:
        font = ImageFont.load_default(size=34)
    im = Image.new("RGB", (1100, 60 + 80 * len(lines)), "white")
    d = ImageDraw.Draw(im)
    for i, line in enumerate(lines):
        d.text((40, 30 + 80 * i), line, fill="black", font=font)
    im.save(path)
    return path


def test_ai_section_and_pages():
    c = app.test_client()
    for slug in ("remove-background", "image-to-text", "ocr-pdf", "transcribe-audio"):
        assert TOOLS[slug].category == "ai"
        assert c.get(f"/tool/{slug}").status_code == 200
    assert 'data-sec="s-ai"' in c.get("/").get_data(as_text=True)


@needs_tesseract
def test_ocr_image_and_pdf(tmp_path):
    import fitz

    img = text_image(tmp_path / "t.png")
    r = app.test_client().post("/api/ai/ocr", data={"language": "eng", "files": [(open(img, "rb"), "t.png")]}, content_type="multipart/form-data")
    text = r.get_json()["results"][0]["text"]
    assert "LocalWOW" in text and "4711" in text
    bad = app.test_client().post("/api/ai/ocr", data={"language": "eng;ls", "files": [(open(img, "rb"), "t.png")]}, content_type="multipart/form-data")
    assert bad.status_code == 400

    scan = tmp_path / "scan.pdf"
    doc = fitz.open()
    doc.new_page().insert_image(fitz.Rect(30, 30, 565, 220), filename=str(img))
    doc.save(scan)
    out = ai_tools.ocr_pdf([scan], {"language": "eng", "pages": "scanned", "txt": True}, tmp_path)
    page = fitz.open(out[0])[0]
    assert page.search_for("4711") and len(page.get_images()) == 1
    assert "LocalWOW" in out[1].read_text()


def test_remove_background_pipeline(tmp_path, monkeypatch):
    class FakeSession:  # a round "subject" in the middle, so no model download is needed
        def predict(self, img, *a, **k):
            m = Image.new("L", img.size, 0)
            ImageDraw.Draw(m).ellipse((img.width * .3, img.height * .3, img.width * .7, img.height * .7), fill=255)
            return [m]
    monkeypatch.setattr(ai_tools, "bg_session", lambda model: FakeSession())
    src = tmp_path / "p.jpg"
    Image.new("RGB", (400, 300), "#3366cc").save(src)
    out = ai_tools.remove_background([src], {"model": "u2netp", "background": "transparent", "format": "PNG", "crop": True}, tmp_path)
    im = Image.open(out[0])
    assert im.mode == "RGBA" and im.size[0] < 400 and im.getpixel((0, 0))[3] == 0
    out = ai_tools.remove_background([src], {"background": "color", "color": "#ff0000", "format": "JPG"}, tmp_path)
    assert out[0].suffix == ".jpg" and Image.open(out[0]).convert("RGB").getpixel((2, 2))[0] > 200


def test_transcription_job(tmp_path, monkeypatch):
    from tools.video_tools import find_ffmpeg

    if not find_ffmpeg():
        pytest.skip("FFmpeg not available")
    import subprocess
    wav = tmp_path / "talk.wav"
    subprocess.run([find_ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", str(wav)], check=True)

    class FakeModel:
        def transcribe(self, audio, language=None, task="transcribe", **kw):
            assert len(audio) == 3 * 16000 and task == "translate"
            segs = [SimpleNamespace(start=0.0, end=1.5, text=" Hallo und willkommen."), SimpleNamespace(start=1.5, end=3.0, text=" Bei LocalWOW.")]
            return iter(segs), SimpleNamespace(language="de", duration=3.0)
    monkeypatch.setattr(ai_tools, "whisper_model", lambda size: FakeModel())
    c = app.test_client()
    r = c.post("/api/ai/transcribe", data={"file": (open(wav, "rb"), "talk.wav"), "model": "small", "language": "auto", "task": "translate"},
               content_type="multipart/form-data")
    jid = r.get_json()["job"]
    for _ in range(100):
        st = c.get(f"/api/ai/job/{jid}").get_json()
        if st["status"] in ("done", "error"):
            break
        time.sleep(0.05)
    assert st["status"] == "done", st
    assert [s["text"] for s in st["segments"]] == ["Hallo und willkommen.", "Bei LocalWOW."] and st["language"] == "de"
    assert c.get(f"/api/ai/job/{jid}?since=1").get_json()["segments"][0]["text"] == "Bei LocalWOW."
    assert c.get("/api/ai/job/does-not-exist").status_code == 404
    bad = c.post("/api/ai/transcribe", data={"file": (io.BytesIO(b"x"), "a.exe")}, content_type="multipart/form-data")
    assert bad.status_code == 400
