"""Text, office, learning and home-lab apps: spell check, Piper text-to-speech and the
browser-only apps (meeting planner, signatures, ICS, vCard, flashcards, typing test, Morse,
readability, Compose builder, reverse proxy configs)."""
from __future__ import annotations

import io
import re
import shutil
import tempfile
import threading
import time
import urllib.request
import wave
from pathlib import Path

from flask import Blueprint, abort, jsonify, request, send_file

from .ai_tools import MODELS_DIR, OFFLINE_HINT
from .registry import Tool, ToolError, register
from .webutil import _jobs, api, job_json, start_job

bp = Blueprint("office_tools", __name__)


# ---------------------------------------------------------------------------
# Spell check (pyspellchecker, offline dictionaries for German and English)
# ---------------------------------------------------------------------------
_spell: dict[str, object] = {}
_spell_lock = threading.Lock()
WORD = re.compile(r"[A-Za-zÄÖÜäöüßÀ-ÿ]+(?:[-'’][A-Za-zÄÖÜäöüßÀ-ÿ]+)*")
SKIP = re.compile(r"https?://\S+|www\.\S+|\S+@\S+\.\w+|`[^`]*`")


def checker(lang: str):
    with _spell_lock:
        if lang not in _spell:
            try:
                from spellchecker import SpellChecker
            except ImportError:
                raise ToolError("The spell checker needs the Python package pyspellchecker.")
            _spell[lang] = SpellChecker(language=lang, distance=2)
        return _spell[lang]


def _match_case(word: str, sug: str) -> str:
    if word.isupper():
        return sug.upper()
    if word[:1].isupper():
        return sug[:1].upper() + sug[1:]
    return sug


def spell_check(text: str, lang: str, ignore: set[str]) -> list[dict]:
    sc = checker(lang)
    masked = SKIP.sub(lambda m: " " * len(m.group()), text)
    found, cache = [], {}
    for m in WORD.finditer(masked):
        w = m.group()
        if len(w) < 2 or w.isupper() or w.lower() in ignore:
            continue
        parts = re.split(r"[-'’]", w)
        bad = [p for p in parts if len(p) > 1 and p.lower() not in sc]
        if not bad:
            continue
        key = w.lower()
        if key not in cache:
            if len(cache) > 400:
                sugs = []
            else:
                sc.distance = 1 if len(w) > 12 else 2
                cands = sc.candidates(key) or set()
                cands = sorted(cands - {key}, key=lambda c: -sc.word_usage_frequency(c))[:5]
                sugs = [_match_case(w, c) for c in cands]
            cache[key] = sugs
        found.append({"start": m.start(), "end": m.end(), "word": w, "suggestions": cache[key]})
    return found[:2000]


@bp.post("/api/x/spell-checker/check")
@api
def spell_api():
    text = request.form.get("text", "")
    if len(text) > 200_000:
        raise ToolError("The text is too long (200,000 characters at most).")
    lang = request.form.get("lang", "de")
    if lang not in ("de", "en", "fr", "es", "it", "nl", "pt"):
        raise ToolError("Unknown language.")
    ignore = {w.strip().lower() for w in request.form.get("ignore", "").split("\n") if w.strip()}
    return jsonify(errors=spell_check(text, lang, ignore))


# ---------------------------------------------------------------------------
# Text to speech with Piper (CPU, voices downloaded once into data/models/piper)
# ---------------------------------------------------------------------------
VOICES = [
    ("de_DE-thorsten-medium", "German · Thorsten (male)"),
    ("de_DE-kerstin-low", "German · Kerstin (female)"),
    ("de_DE-ramona-low", "German · Ramona (female)"),
    ("de_DE-thorsten-high", "German · Thorsten, best quality (male, slower)"),
    ("en_US-lessac-medium", "English (US) · Lessac (female)"),
    ("en_US-ryan-medium", "English (US) · Ryan (male)"),
    ("en_GB-alan-medium", "English (UK) · Alan (male)"),
    ("en_GB-jenny_dioco-medium", "English (UK) · Jenny (female)"),
]
VOICE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/{fam}/{code}/{name}/{q}/{voice}{ext}?download=true"
PIPER_DIR = MODELS_DIR / "piper"
_voices: dict[str, object] = {}
_tts_lock = threading.Lock()
_tts_files: dict[str, Path] = {}


def voice_path(voice: str) -> Path:
    if voice not in dict(VOICES):
        raise ToolError("Unknown voice.")
    path = PIPER_DIR / f"{voice}.onnx"
    if path.exists() and (PIPER_DIR / f"{voice}.onnx.json").exists():
        return path
    code, name, q = voice.split("-")
    PIPER_DIR.mkdir(parents=True, exist_ok=True)
    for ext in (".onnx.json", ".onnx"):
        url = VOICE_URL.format(fam=code.split("_")[0], code=code, name=name, q=q, voice=voice, ext=ext)
        part = PIPER_DIR / f"{voice}{ext}.part"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "LocalWOW"}), timeout=60) as r, open(part, "wb") as fh:
                shutil.copyfileobj(r, fh, 1024 * 1024)
            part.replace(PIPER_DIR / f"{voice}{ext}")
        except OSError as exc:
            part.unlink(missing_ok=True)
            raise ToolError(OFFLINE_HINT) from exc
    return path


def load_voice(voice: str):
    with _tts_lock:
        if voice not in _voices:
            try:
                from piper_tts import PiperVoice
            except ImportError:
                try:
                    from piper import PiperVoice
                except ImportError:
                    raise ToolError("Text to speech needs the Python package piper-tts.")
            if len(_voices) >= 2:
                _voices.pop(next(iter(_voices)))
            _voices[voice] = PiperVoice.load(voice_path(voice))
        return _voices[voice]


def synthesize(text: str, voice: str, speed: float, job: dict | None = None) -> Path:
    v = load_voice(voice)
    try:
        from piper_tts import SynthesisConfig
    except ImportError:
        from piper import SynthesisConfig
    cfg = SynthesisConfig(length_scale=1 / max(0.5, min(speed, 2.0)))
    paras = [p.strip() for p in re.split(r"\n\s*\n|\n", text) if p.strip()]
    out = Path(tempfile.mkstemp(prefix="localwow-tts-", suffix=".wav")[1])
    total = sum(len(p) for p in paras) or 1
    done = 0
    rate = getattr(getattr(v, "config", None), "sample_rate", 22050)
    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        silence = b"\0\0" * int(rate * 0.35)
        for p in paras:
            if job and job["cancel"]:
                raise ToolError("Cancelled.")
            for chunk in v.synthesize(p, syn_config=cfg):
                wf.writeframes(chunk.audio_int16_bytes)
            wf.writeframes(silence)
            done += len(p)
            if job:
                job["progress"] = done / total
    return out


@bp.get("/api/x/text-to-speech/voices")
def tts_voices():
    return jsonify(voices=[{"id": v, "label": label, "ready": (PIPER_DIR / f"{v}.onnx").exists()} for v, label in VOICES])


@bp.post("/api/x/text-to-speech/speak")
@api
def tts_speak():
    text = request.form.get("text", "").strip()
    if not text:
        raise ToolError("Please enter some text.")
    if len(text) > 100_000:
        raise ToolError("The text is too long (100,000 characters at most).")
    voice = request.form.get("voice", VOICES[0][0])
    if voice not in dict(VOICES):
        raise ToolError("Unknown voice.")
    speed = float(request.form.get("speed", 1) or 1)
    fmt = "mp3" if request.form.get("format") == "mp3" else "wav"

    def work(job):
        job["note"] = "Loading the voice (the first time it is downloaded)…"
        load_voice(voice)
        job["note"] = ""
        wav = synthesize(text, voice, speed, job)
        path = wav
        if fmt == "mp3":
            from .video_tools import ffmpeg

            path = wav.with_suffix(".mp3")
            ffmpeg("-i", wav, "-c:a", "libmp3lame", "-q:a", "4", path)
            wav.unlink(missing_ok=True)
        _tts_files[job["id"]] = path
        for k, p in list(_tts_files.items()):  # forget old files
            if time.time() - p.stat().st_mtime > 3600 if p.exists() else True:
                p.unlink(missing_ok=True)
                _tts_files.pop(k, None)
        return {"url": f"/api/x/text-to-speech/file/{job['id']}.{fmt}", "format": fmt}

    return jsonify(job=start_job("text-to-speech", work))


@bp.get("/api/x/text-to-speech/job/<jid>")
def tts_job(jid):
    return job_json(jid, "text-to-speech")


@bp.get("/api/x/text-to-speech/file/<jid>.<ext>")
def tts_file(jid: str, ext: str):
    from .webutil import owner

    job = _jobs.get(jid)
    path = _tts_files.get(jid)
    if not job or job["owner"] != owner() or not path or not path.exists():
        abort(404)
    return send_file(path, mimetype="audio/mpeg" if ext == "mp3" else "audio/wav", download_name=f"speech.{ext}",
                     as_attachment=request.args.get("dl") == "1")


def download_voices(voices: list[str] | None = None) -> None:
    for v in voices or ["de_DE-thorsten-medium", "en_US-lessac-medium"]:
        print(f"  Text-to-speech voice: {v} …", flush=True)
        voice_path(v)


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
for slug, name, cat, group, icon, desc, long in [
    ("text-to-speech", "Text to Speech", "ai", "Audio", "music", "Turn text into natural speech, German and English",
     "Piper voices run on the server's CPU. Listen right away or download as MP3 or WAV. Each voice downloads once (20–110 MB)."),
    ("spell-checker", "Spell Checker", "text", "Write", "text", "Check spelling in German, English and more",
     "Mistakes are underlined with suggestions to click. Add words to your own dictionary. Works offline."),
    ("readability-score", "Readability Score", "text", "Text", "chart", "How easy is your text to read?",
     "Flesch reading ease (English and German), Wiener Sachtextformel, sentence length and the hardest sentences."),
    ("meeting-planner", "Meeting Time Planner", "office", "Plan", "clock", "Find a meeting time across time zones",
     "Shows the working hours of every place side by side, so a time that suits everyone is easy to spot."),
    ("ics-creator", "Calendar Event Creator (ICS)", "office", "Plan", "calendar", "Create .ics calendar invites for Outlook, Google and Apple",
     "Date, time zone, place, reminder and repeats. Several events in one file."),
    ("vcard-editor", "vCard Editor", "office", "Contacts", "user", "Create or edit .vcf contact cards, with a QR code",
     "Open an existing .vcf with one or many contacts, edit, and save. The QR code adds the contact on a phone."),
    ("email-signature", "Email Signature Generator", "office", "Email", "mail", "Design an HTML email signature for Outlook and others",
     "Name, title, logo, colors and links in a few layouts. Copy it straight into Outlook, Thunderbird or Gmail."),
    ("flashcards", "Flashcards", "everyday", "Learn", "layers", "Learn with flashcards and spaced repetition",
     "Decks with front and back, a Leitner box that repeats what you don't know yet, and CSV import. Saved in your browser."),
    ("typing-test", "Typing Speed Test", "everyday", "Learn", "edit", "Measure your typing speed and accuracy",
     "Words per minute and errors with German or English text. Your best results are kept."),
    ("morse-binary", "Morse & Binary Translator", "everyday", "Learn", "code", "Translate text to Morse code, binary, hex and back",
     "Listen to Morse code as sound, with adjustable speed."),
    ("compose-builder", "Docker Compose Builder", "server", "Config", "layers", "Build a docker-compose.yml from ready-made services",
     "Pick services like Nginx, Postgres, Nextcloud or Home Assistant, set ports, volumes and passwords, and download the file."),
    ("reverse-proxy-generator", "Reverse Proxy Generator", "server", "Config", "link", "Reverse proxy configs for Nginx, Caddy and Traefik",
     "One list of domains and services, three formats: HTTPS with Let's Encrypt, WebSockets, headers and upload limits."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
