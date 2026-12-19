"""AI tools that run well on a CPU: background removal (rembg), text recognition (Tesseract)
and transcription (faster-whisper).

The models are small, specialized networks. They are downloaded once on first use (or with
``python app.py --download-models``) into ``<data>/models`` and then work offline.
"""
from __future__ import annotations

import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

from .registry import CATEGORIES, Option, Tool, ToolError, register

DATA_DIR = Path(os.environ.get("LOCALWOW_DATA", Path(__file__).resolve().parent.parent / "data"))
MODELS_DIR = Path(os.environ.get("LOCALWOW_MODELS", DATA_DIR / "models"))
os.environ.setdefault("U2NET_HOME", str(MODELS_DIR / "rembg"))  # rembg reads this on import

AI = "ai"
OFFLINE_HINT = ("The AI model could not be downloaded. It is downloaded once on first use and then works offline, "
                "so the server needs internet the first time.")


def _has_module(name: str) -> bool:
    import importlib.util

    return importlib.util.find_spec(name) is not None


# ---------------------------------------------------------------------------
# Background removal (rembg, ONNX on CPU)
# ---------------------------------------------------------------------------
BG_MODELS = [
    ("isnet-general-use", "Best for most photos"),
    ("u2net_human_seg", "People and portraits"),
    ("isnet-anime", "Illustrations and anime"),
    ("u2netp", "Fast (small model)"),
    ("birefnet-general-lite", "Finest edges (slow)"),
]
_bg_sessions: dict[str, Any] = {}
_bg_lock = threading.Lock()


def bg_session(model: str):
    if model not in dict(BG_MODELS):
        raise ToolError("Unknown model.")
    with _bg_lock:
        if model not in _bg_sessions:
            from rembg import new_session

            try:
                _bg_sessions.clear()  # keep only one model in memory
                _bg_sessions[model] = new_session(model)
            except Exception as exc:  # noqa: BLE001 - download or load failure
                raise ToolError(OFFLINE_HINT) from exc
        return _bg_sessions[model]


def remove_background(files: list[Path], opts: dict, outdir: Path) -> list[Path]:
    from PIL import Image, ImageFilter, ImageOps
    from rembg import remove

    from .converters import out_path

    session = bg_session(opts.get("model") or "isnet-general-use")
    bg = opts.get("background", "transparent")
    if bg == "transparent" and opts.get("format") == "JPG":
        bg = "white"  # JPG has no transparency
    outputs = []
    for f in files:
        try:
            im = ImageOps.exif_transpose(Image.open(f))
            im.load()
        except Exception as exc:  # noqa: BLE001
            raise ToolError(f"{f.name} could not be read as an image.") from exc
        im = im.convert("RGB")
        cut = remove(im, session=session, post_process_mask=True).convert("RGBA")
        base = im
        if opts.get("crop"):
            alpha = cut.getchannel("A").point(lambda a: 255 if a > 16 else 0)
            box = alpha.getbbox()
            if box:
                pad = int(max(cut.size) * 0.03)
                box = (max(0, box[0] - pad), max(0, box[1] - pad), min(cut.width, box[2] + pad), min(cut.height, box[3] + pad))
                cut, base = cut.crop(box), im.crop(box)
        if bg == "transparent":
            result, fmt = cut, "WEBP" if opts.get("format") == "WEBP" else "PNG"
        else:
            if bg == "blur":
                canvas = base.filter(ImageFilter.GaussianBlur(max(6, max(base.size) // 60))).convert("RGBA")
            else:
                color = opts.get("color") or "#ffffff" if bg == "color" else "#ffffff"
                canvas = Image.new("RGBA", cut.size, color)
            canvas.alpha_composite(cut)
            result, fmt = canvas.convert("RGB"), "JPEG" if opts.get("format") == "JPG" else ("WEBP" if opts.get("format") == "WEBP" else "PNG")
        ext = {"PNG": ".png", "WEBP": ".webp", "JPEG": ".jpg"}[fmt]
        dest = out_path(outdir, f"{f.stem} (no background)", ext)
        result.save(dest, fmt, **({"quality": 92} if fmt in ("JPEG", "WEBP") else {"optimize": False}))
        outputs.append(dest)
    return outputs


# ---------------------------------------------------------------------------
# OCR (Tesseract)
# ---------------------------------------------------------------------------
LANG_NAMES = {"eng": "English", "deu": "German", "fra": "French", "spa": "Spanish", "ita": "Italian", "nld": "Dutch",
              "por": "Portuguese", "pol": "Polish", "ces": "Czech", "dan": "Danish", "swe": "Swedish", "nor": "Norwegian",
              "fin": "Finnish", "tur": "Turkish", "rus": "Russian", "ukr": "Ukrainian", "ell": "Greek", "hun": "Hungarian",
              "ron": "Romanian", "hrv": "Croatian", "deu_frak": "German (Fraktur)", "chi_sim": "Chinese (simplified)",
              "jpn": "Japanese", "kor": "Korean", "ara": "Arabic"}


def tesseract_cmd() -> str | None:
    found = os.environ.get("TESSERACT") or shutil.which("tesseract")
    if found:
        return found
    for p in (r"C:\Program Files\Tesseract-OCR\tesseract.exe", r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"):
        if Path(p).exists():
            return p
    return None


_langs_cache: list[str] | None = None


def ocr_languages() -> list[str]:
    global _langs_cache
    if _langs_cache is None:
        cmd = tesseract_cmd()
        langs: list[str] = []
        if cmd:
            try:
                out = subprocess.run([cmd, "--list-langs"], capture_output=True, text=True, timeout=20).stdout
                langs = [x.strip() for x in out.splitlines()[1:] if x.strip() and x.strip() not in ("osd", "equ")]
            except (OSError, subprocess.SubprocessError):
                langs = []
        order = list(LANG_NAMES)
        _langs_cache = sorted(langs, key=lambda x: (order.index(x) if x in order else 99, x))
    return _langs_cache


def ocr_lang_choices() -> list[tuple[str, str]]:
    langs = ocr_languages() or ["eng", "deu"]
    out = []
    if "eng" in langs and "deu" in langs:
        out.append(("deu+eng", "German + English"))
    out += [(x, LANG_NAMES.get(x, x)) for x in langs]
    return out


def check_lang(lang: str) -> str:
    lang = (lang or "").strip() or "eng"
    parts = lang.split("+")
    have = set(ocr_languages())
    if not all(re.fullmatch(r"[a-z_]{3,12}", p) for p in parts) or (have and not all(p in have for p in parts)):
        raise ToolError("This OCR language is not installed.")
    return lang


def tessdata_dir() -> str | None:
    env = os.environ.get("TESSDATA_PREFIX")
    if env and Path(env).exists():
        return env
    for p in ("/usr/share/tesseract-ocr/5/tessdata", "/usr/share/tesseract-ocr/4.00/tessdata", "/usr/share/tessdata",
              "/usr/local/share/tessdata", "/opt/homebrew/share/tessdata", r"C:\Program Files\Tesseract-OCR\tessdata"):
        if Path(p).exists():
            return p
    return None


def ocr_image(path: Path, lang: str, psm: int = 3) -> str:
    """Text of one image. The image is converted to a clean PNG first (HEIC, WEBP, CMYK...)."""
    from PIL import Image, ImageOps

    cmd = tesseract_cmd()
    if not cmd:
        raise ToolError("Tesseract OCR is not installed on this server.")
    lang = check_lang(lang)
    with tempfile.TemporaryDirectory(prefix="localwow-ocr-") as tmp:
        png = Path(tmp) / "page.png"
        try:
            im = ImageOps.exif_transpose(Image.open(path))
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
                white = Image.new("RGBA", im.size, "white")
                white.alpha_composite(im)
                im = white
            im = im.convert("L")
            if max(im.size) < 1400:  # small screenshots read much better when enlarged
                k = 1400 / max(im.size)
                im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
            im.save(png)
        except Exception as exc:  # noqa: BLE001
            raise ToolError(f"{path.name} could not be read as an image.") from exc
        try:
            res = subprocess.run([cmd, str(png), "stdout", "-l", lang, "--psm", str(psm)], capture_output=True, timeout=600)
        except subprocess.TimeoutExpired as exc:
            raise ToolError("Text recognition took too long.") from exc
        if res.returncode != 0:
            raise ToolError(f"Tesseract failed: {res.stderr.decode('utf-8', 'replace').strip()[:300]}")
        return res.stdout.decode("utf-8", "replace").replace("\f", "").strip()


def ocr_pdf_text(path: Path, lang: str, max_pages: int = 300) -> str:
    """Text of a PDF: the text layer where there is one, OCR for scanned pages."""
    import fitz

    lang = check_lang(lang)
    doc = fitz.open(path)
    if doc.needs_pass:
        raise ToolError(f"{path.name} is password protected.")
    parts = []
    with tempfile.TemporaryDirectory(prefix="localwow-ocr-") as tmp:
        for i, page in enumerate(doc):
            if i >= max_pages:
                parts.append(f"[… only the first {max_pages} pages]")
                break
            text = page.get_text().strip()
            if len(text) < 20:
                png = Path(tmp) / f"p{i}.png"
                page.get_pixmap(dpi=300, colorspace=fitz.csGRAY).save(png)
                text = ocr_image(png, lang)
            parts.append(text)
    return "\n\n".join(parts).strip()


def ocr_files(paths: list[Path], lang: str) -> list[dict]:
    out = []
    for p in paths:
        text = ocr_pdf_text(p, lang) if p.suffix.lower() == ".pdf" else ocr_image(p, lang)
        out.append({"name": p.name, "text": text, "words": len(text.split())})
    return out


def ocr_pdf(files: list[Path], opts: dict, outdir: Path) -> list[Path]:
    """Searchable PDF: keeps the pages as they are and adds an invisible text layer."""
    import fitz

    from .converters import out_path

    lang = check_lang(opts.get("language") or "deu+eng")
    tessdata = tessdata_dir()
    if not tesseract_cmd() or not tessdata:
        raise ToolError("Tesseract OCR is not installed on this server.")
    dpi = 300
    outputs = []
    for f in files:
        doc = fitz.open(f)
        if doc.needs_pass:
            raise ToolError(f"{f.name} is password protected.")
        done = 0
        texts = []
        for page in doc:
            if opts.get("pages", "scanned") == "scanned" and len(page.get_text().strip()) >= 20:
                texts.append(page.get_text())
                continue
            tp = page.get_textpage_ocr(language=lang, dpi=dpi, full=True, tessdata=tessdata)
            words = page.get_text("words", textpage=tp)
            texts.append(page.get_text(textpage=tp))
            rot = page.rotation
            if rot:
                page.remove_rotation()  # words come in unrotated coordinates
            for x0, y0, x1, y1, word, *_ in words:
                h = y1 - y0
                if h <= 0 or not word.strip():
                    continue
                fs = h * 0.85
                width = fitz.get_text_length(word, "helv", fs) or 1
                base = fitz.Point(x0, y1 - h * 0.2)
                try:
                    page.insert_text(base, word + " ", fontsize=fs, fontname="helv", render_mode=3,
                                     morph=(base, fitz.Matrix((x1 - x0) / width, 1)))
                except Exception:  # noqa: BLE001 - characters the base font lacks
                    continue
            if rot:
                page.set_rotation(rot)
            done += 1
        dest = out_path(outdir, f"{f.stem} (searchable)", ".pdf")
        doc.save(dest, garbage=3, deflate=True)
        outputs.append(dest)
        if opts.get("txt"):
            txt = out_path(outdir, f"{f.stem} (text)", ".txt")
            txt.write_text("\n\n".join(t.strip() for t in texts), encoding="utf-8")
            outputs.append(txt)
    return outputs


# ---------------------------------------------------------------------------
# Transcription (faster-whisper, runs as a background job with progress)
# ---------------------------------------------------------------------------
WHISPER_MODELS = [
    ("small", "Balanced (small, recommended)"),
    ("base", "Fast (base)"),
    ("tiny", "Fastest (tiny, rough)"),
    ("medium", "Accurate (medium, slow)"),
    ("large-v3-turbo", "Most accurate (large turbo, very slow on CPU)"),
]
WHISPER_LANGS = ["de", "en", "fr", "es", "it", "nl", "pt", "pl", "tr", "ru", "uk", "cs", "sv", "da", "no", "fi", "el", "hu", "ro", "ja", "zh", "ko", "ar"]
_whisper: dict[str, Any] = {}
_whisper_lock = threading.Lock()
_run_slot = threading.Semaphore(1)  # one transcription at a time; the CPU is busy enough
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def whisper_model(size: str):
    if size not in dict(WHISPER_MODELS):
        raise ToolError("Unknown model.")
    with _whisper_lock:
        if size not in _whisper:
            from faster_whisper import WhisperModel

            try:
                _whisper.clear()
                _whisper[size] = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4,
                                              download_root=str(MODELS_DIR / "whisper"))
            except Exception as exc:  # noqa: BLE001
                raise ToolError(OFFLINE_HINT) from exc
        return _whisper[size]


def load_audio(path: Path):
    """16 kHz mono samples via FFmpeg (handles every audio and video format FFmpeg knows)."""
    import numpy as np

    from .video_tools import find_ffmpeg

    exe = find_ffmpeg()
    if not exe:
        raise ToolError("FFmpeg is not installed on this server.")
    res = subprocess.run([exe, "-nostdin", "-v", "error", "-i", str(path), "-vn", "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True)
    if res.returncode != 0 or not res.stdout:
        raise ToolError("This file has no audio track that could be read.")
    return np.frombuffer(res.stdout, np.int16).astype(np.float32) / 32768.0


def _cleanup_jobs() -> None:
    cutoff = time.time() - 6 * 3600
    with _jobs_lock:
        for jid in [j for j, v in _jobs.items() if v["created"] < cutoff and v["status"] in ("done", "error", "cancelled")]:
            _jobs.pop(jid, None)


def start_transcription(path: Path, workdir: Path, opts: dict, owner: str = "") -> str:
    _cleanup_jobs()
    size = opts.get("model") or "small"
    if size not in dict(WHISPER_MODELS):
        raise ToolError("Unknown model.")
    lang = opts.get("language") or "auto"
    if lang != "auto" and lang not in WHISPER_LANGS:
        raise ToolError("Unknown language.")
    jid = secrets.token_urlsafe(12)
    job = {"id": jid, "owner": owner, "name": path.name, "status": "queued", "progress": 0.0, "segments": [], "language": None,
           "duration": None, "error": None, "created": time.time(), "started": None, "cancel": False, "model": size}
    with _jobs_lock:
        _jobs[jid] = job
    threading.Thread(target=_run_job, args=(job, path, workdir, size, lang, opts.get("task") == "translate"), daemon=True).start()
    return jid


def _run_job(job: dict, path: Path, workdir: Path, size: str, lang: str, translate: bool) -> None:
    try:
        with _run_slot:
            if job["cancel"]:
                job["status"] = "cancelled"
                return
            job["status"] = "loading"
            audio = load_audio(path)
            model = whisper_model(size)
            job["status"] = "running"
            job["started"] = time.time()
            segments, info = model.transcribe(audio, language=None if lang == "auto" else lang,
                                              task="translate" if translate else "transcribe", vad_filter=True, beam_size=5)
            job["language"], job["duration"] = info.language, info.duration
            for s in segments:
                if job["cancel"]:
                    job["status"] = "cancelled"
                    return
                job["segments"].append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
                if info.duration:
                    job["progress"] = min(0.999, s.end / info.duration)
            job["progress"] = 1.0
            job["status"] = "done"
    except ToolError as exc:
        job["status"], job["error"] = "error", str(exc)
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        job["status"] = "error"
        job["error"] = "This file has no audio track that could be read." if "audio" in msg.lower() or "invalid data" in msg.lower() else f"Transcription failed: {msg[:200]}"
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def job_state(jid: str, since: int = 0, owner: str = "") -> dict:
    job = _jobs.get(jid)
    if not job or (job["owner"] and job["owner"] != owner):
        raise ToolError("This transcription was not found. It may have expired.")
    queue = 0
    if job["status"] == "queued":
        queue = sum(1 for j in list(_jobs.values()) if j["status"] in ("queued", "loading", "running") and j["created"] < job["created"])
    eta = None
    if job["status"] == "running" and job["started"] and job["progress"] > 0.02:
        el = time.time() - job["started"]
        eta = int(el / job["progress"] - el)
    return {"status": job["status"], "progress": round(job["progress"], 4), "language": job["language"], "duration": job["duration"],
            "error": job["error"], "segments": job["segments"][since:], "total": len(job["segments"]), "queue": queue, "eta": eta, "name": job["name"]}


def cancel_job(jid: str, owner: str = "") -> None:
    job = _jobs.get(jid)
    if job and (not job["owner"] or job["owner"] == owner):
        job["cancel"] = True
        if job["status"] == "queued":
            job["status"] = "cancelled"


# ---------------------------------------------------------------------------
# Model download for offline use
# ---------------------------------------------------------------------------
def download_models(bg: list[str] | None = None, whisper: list[str] | None = None) -> None:
    for m in bg or ["isnet-general-use"]:
        print(f"  Background removal model: {m} …", flush=True)
        bg_session(m)
    for m in whisper or ["small"]:
        print(f"  Whisper model: {m} …", flush=True)
        whisper_model(m)
    print(f"  Models saved in {MODELS_DIR}", flush=True)


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
CATEGORIES[AI] = {"name": "AI Tools", "color": "#e879f9", "icon": "sparkle",
                  "blurb": "Background removal, text recognition and transcription. Runs on your server's CPU, nothing goes to the cloud.",
                  "groups": ["Image", "Text", "Audio"]}

from .image_tools import RASTER  # noqa: E402

register(Tool("remove-background", "Remove Background", AI, "Cut out the subject of a photo automatically",
              [e for e in RASTER if e not in (".gif",)], remove_background, group="Image", icon="sparkle", requires="rembg",
              options=[Option("model", "Model", default="isnet-general-use", choices=BG_MODELS),
                       Option("background", "New background", default="transparent",
                              choices=[("transparent", "Transparent"), ("white", "White"), ("color", "A color"), ("blur", "Blurred original")]),
                       Option("color", "Color", type="color", default="#ffffff", show_if=("background", "color")),
                       Option("crop", "Crop to the subject", type="checkbox", default=False),
                       Option("format", "Save as", default="PNG", choices=[("PNG", "PNG"), ("WEBP", "WEBP"), ("JPG", "JPG (no transparency)")])],
              long_description="An AI model finds the person, animal or object and removes everything else. "
                               "The model is downloaded once on first use (about 170 MB), then it works offline."))

register(Tool("image-to-text", "Image to Text (OCR)", AI, "Read the text in photos, scans and screenshots", [], None,
              group="Text", icon="text", requires="Tesseract OCR", page="app", needs_files=False, multiple=True,
              long_description="Recognizes printed text in images and PDFs with Tesseract. Copy it or download it as a .txt file."))

register(Tool("ocr-pdf", "OCR PDF", AI, "Make scanned PDFs searchable and copyable", [".pdf"], ocr_pdf, group="Text", icon="pdf",
              requires="Tesseract OCR",
              options=[Option("language", "Language of the text", default="deu+eng", choices=ocr_lang_choices()),
                       Option("pages", "Pages", default="scanned", choices=[("scanned", "Only pages without text"), ("all", "All pages")]),
                       Option("txt", "Also save the text as .txt", type="checkbox", default=False)],
              long_description="Adds an invisible text layer to scanned pages, so you can search, select and copy the text. "
                               "The pages look exactly as before."))

register(Tool("transcribe-audio", "Audio & Video to Text", AI, "Transcribe recordings, meetings and podcasts", [], None,
              group="Audio", icon="music", requires="faster-whisper", page="app", needs_files=False, multiple=False,
              long_description="Speech recognition with Whisper on your server. Download the text, or subtitles as SRT or VTT. "
                               "On a CPU, an hour of audio takes roughly 15 to 40 minutes with the recommended model."))
