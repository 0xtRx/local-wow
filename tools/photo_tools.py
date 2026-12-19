"""Batch 7 image and video tools: photo filters, privacy blur (faces and license plates), tilt-shift,
color splash, photo frames, panorama stitcher, video stickers, speed ramp and a video stabilizer."""
from __future__ import annotations

import json
import re
import secrets
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import numpy as np
from flask import Blueprint, abort, jsonify, request, send_file
from PIL import Image, ImageOps

from .converters import out_path
from .image_tools import RASTER, load
from .registry import Option, Tool, ToolError, register
from .video_tools import ALL_VIDEO, Media, ffmpeg, find_ffmpeg
from .webutil import api, cancel_job, job_json, owner, save_upload, start_job, uploads

bp = Blueprint("photo_tools", __name__)


def _cv2():
    try:
        import cv2  # noqa: PLC0415
    except ImportError as exc:  # pragma: no cover - listed in requirements.txt
        raise ToolError("OpenCV is not installed (pip install opencv-python-headless).") from exc
    return cv2


# ---------------------------------------------------------------------------
# Privacy blur: finds faces and license plates with OpenCV's Haar cascades; the browser lets you
# fix the boxes and does the blurring, so the photo itself never has to be kept on the server.
# ---------------------------------------------------------------------------
_cascades: dict[str, object] = {}


def _cascade(name: str):
    cv2 = _cv2()
    if name not in _cascades:
        base = getattr(getattr(cv2, "data", None), "haarcascades", "")
        path = Path(base) / name
        if not path.is_file():
            raise ToolError("The face detector is missing. Install opencv-python-headless version 4 (pip install \"opencv-python-headless<5\").")
        _cascades[name] = cv2.CascadeClassifier(str(path))
    return _cascades[name]


def _merge(boxes: list[list[int]]) -> list[list[int]]:
    """Drop boxes that mostly overlap a bigger one (the cascades often find a face twice)."""
    boxes = sorted(boxes, key=lambda b: -b[2] * b[3])
    out: list[list[int]] = []
    for b in boxes:
        x, y, w, h = b[:4]
        dup = False
        for o in out:
            ix = max(0, min(x + w, o[0] + o[2]) - max(x, o[0]))
            iy = max(0, min(y + h, o[1] + o[3]) - max(y, o[1]))
            if ix * iy > 0.4 * w * h:
                dup = True
                break
        if not dup:
            out.append(b)
    return out


def detect_regions(im: Image.Image, faces: bool = True, plates: bool = True, sensitivity: str = "normal") -> list[dict]:
    cv2 = _cv2()
    rgb = np.asarray(im.convert("RGB"))
    scale = min(1.0, 1600 / max(rgb.shape[:2]))
    small = cv2.resize(rgb, (int(rgb.shape[1] * scale), int(rgb.shape[0] * scale))) if scale < 1 else rgb
    gray = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY))
    neigh = {"high": 3, "normal": 5, "low": 8}.get(sensitivity, 5)
    minf = max(16, int(min(gray.shape) * 0.025))
    found: list[tuple[str, list[int]]] = []
    if faces:
        for name in ("haarcascade_frontalface_default.xml", "haarcascade_frontalface_alt2.xml"):
            for b in _cascade(name).detectMultiScale(gray, 1.1, neigh, minSize=(minf, minf)):
                found.append(("face", [int(v) for v in b]))
        prof = _cascade("haarcascade_profileface.xml")
        for b in prof.detectMultiScale(gray, 1.1, neigh + 1, minSize=(minf, minf)):
            found.append(("face", [int(v) for v in b]))
        flipped = cv2.flip(gray, 1)
        for x, y, w, h in prof.detectMultiScale(flipped, 1.1, neigh + 1, minSize=(minf, minf)):
            found.append(("face", [int(gray.shape[1] - x - w), int(y), int(w), int(h)]))
    if plates:
        for b in _cascade("haarcascade_russian_plate_number.xml").detectMultiScale(gray, 1.1, max(3, neigh - 1), minSize=(minf * 2, minf // 2 + 4)):
            found.append(("plate", [int(v) for v in b]))
    out = []
    for kind in ("face", "plate"):
        for x, y, w, h in _merge([b for k, b in found if k == kind]):
            pad = 0.18 if kind == "face" else 0.08
            x0, y0 = max(0, x - w * pad), max(0, y - h * pad * (1.4 if kind == "face" else 1))
            x1, y1 = min(gray.shape[1], x + w * (1 + pad)), min(gray.shape[0], y + h * (1 + pad))
            out.append({"kind": kind, "x": round(x0 / scale), "y": round(y0 / scale), "w": round((x1 - x0) / scale), "h": round((y1 - y0) / scale)})
    return out


@bp.post("/api/x/privacy-blur/detect")
@api
def privacy_detect():
    ups = uploads("file")
    if not ups:
        raise ToolError("Please add a picture.")
    try:
        im = ImageOps.exif_transpose(Image.open(ups[0].stream))
        im.load()
    except Exception as exc:  # noqa: BLE001
        raise ToolError("This picture could not be opened.") from exc
    regions = detect_regions(im, request.form.get("faces", "1") == "1", request.form.get("plates", "1") == "1",
                             request.form.get("sensitivity", "normal"))
    return jsonify(width=im.width, height=im.height, regions=regions)


# ---------------------------------------------------------------------------
# Panorama stitcher (OpenCV Stitcher)
# ---------------------------------------------------------------------------
def _crop_black(img: np.ndarray) -> np.ndarray:
    """Largest axis-aligned rectangle without the black border the warping leaves."""
    cv2 = _cv2()
    zero = (cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) <= 1).astype(np.uint8)
    # only black areas connected to the border are "outside"; black pixels inside the photo stay
    n, lab = cv2.connectedComponents(zero, connectivity=4)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    outside = np.isin(lab, list(edge)) if edge else np.zeros_like(zero, bool)
    mask = cv2.erode((~outside).astype(np.uint8), np.ones((5, 5), np.uint8))
    ys, xs = np.where(mask)
    if not len(xs):
        return img
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    # shrink until the rectangle holds no black pixels (fast enough on a downscaled mask)
    for _ in range(4000):
        sub = mask[y0:y1 + 1, x0:x1 + 1]
        if sub.size == 0 or sub.all():
            break
        rows, cols = sub.mean(axis=1), sub.mean(axis=0)
        cand = {"t": rows[0], "b": rows[-1], "l": cols[0], "r": cols[-1]}
        worst = min(cand, key=cand.get)
        if worst == "t":
            y0 += 1
        elif worst == "b":
            y1 -= 1
        elif worst == "l":
            x0 += 1
        else:
            x1 -= 1
        if x1 - x0 < 10 or y1 - y0 < 10:
            return img
    return img[y0:y1 + 1, x0:x1 + 1]


def stitch(paths: list[Path], mode: str = "panorama", crop: bool = True, max_side: int = 2000) -> np.ndarray:
    cv2 = _cv2()
    imgs = []
    for p in paths:
        im = ImageOps.exif_transpose(load(p).first).convert("RGB")
        s = min(1.0, max_side / max(im.size))
        if s < 1:
            im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
        imgs.append(cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR))
    st = cv2.Stitcher_create(cv2.Stitcher_SCANS if mode == "scans" else cv2.Stitcher_PANORAMA)
    st.setPanoConfidenceThresh(0.6)
    status, pano = st.stitch(imgs)
    if status != 0:
        msg = {1: "The photos don't overlap enough. Use photos that overlap by about a third and are in order.",
               2: "The photos could not be lined up. Try the 'flat documents / scans' mode or photos with more overlap.",
               3: "The camera positions could not be worked out. Take the photos while turning on the spot."}.get(status, "The photos could not be stitched.")
        raise ToolError(msg)
    if crop:
        pano = _crop_black(pano)
    return cv2.cvtColor(pano, cv2.COLOR_BGR2RGB)


def panorama(files, opts, outdir):
    if len(files) < 2:
        raise ToolError("Add at least two overlapping photos.")
    files = sorted(files, key=lambda f: f.name.lower()) if opts.get("order") == "name" else files
    arr = stitch(files, opts.get("mode", "panorama"), bool(opts.get("crop", True)), int(opts.get("max") or 2000))
    fmt = opts.get("format", "jpg")
    dest = out_path(outdir, "panorama", "." + fmt)
    im = Image.fromarray(arr)
    if fmt == "jpg":
        im.save(dest, quality=93, subsampling=0)
    else:
        im.save(dest)
    return [dest]


# ---------------------------------------------------------------------------
# Video stickers: WhatsApp (animated WebP), Telegram (WebM VP9) and GIF for Discord/Slack
# ---------------------------------------------------------------------------
STICKER_KINDS = {
    "whatsapp": {"ext": ".webp", "size": 512, "max": 500_000, "secs": 10.0},
    "telegram": {"ext": ".webm", "size": 512, "max": 256_000, "secs": 3.0},
    "discord": {"ext": ".gif", "size": 320, "max": 512_000, "secs": 6.0},
    "apng": {"ext": ".png", "size": 320, "max": 512_000, "secs": 6.0},
}


def _sticker_filter(size: int, fit: str, fps: int, speed: float) -> str:
    sp = f"setpts=PTS/{speed}," if speed != 1 else ""
    if fit == "crop":
        geo = f"scale={size}:{size}:force_original_aspect_ratio=increase,crop={size}:{size}"
    else:  # fit inside a transparent square
        geo = f"scale={size}:{size}:force_original_aspect_ratio=decrease,format=rgba,pad={size}:{size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000"
    return f"{sp}fps={fps},{geo}"


def make_sticker(src: Path, outdir: Path, kind: str, fit: str = "pad", start: float = 0.0, length: float = 0.0, speed: float = 1.0) -> Path:
    k = STICKER_KINDS.get(kind) or STICKER_KINDS["whatsapp"]
    info = Media(src)
    if not info.has_video:
        raise ToolError(f"{src.name} has no video.")
    dur = info.duration or 0
    length = min(length or k["secs"] * speed, k["secs"] * speed, max(0.1, dur - start) if dur else k["secs"] * speed)
    pre = ["-ss", f"{start:.2f}"] if start else []
    cut = ["-t", f"{length:.2f}"]
    dest = out_path(outdir, f"{src.stem} sticker", k["ext"])
    attempts = [(30, 0), (24, 1), (20, 2), (15, 3), (12, 4), (10, 5)]
    for fps, step in attempts:
        size = k["size"] if kind in ("whatsapp", "telegram") else max(160, k["size"] - step * 32)
        vf = _sticker_filter(size, fit, fps, speed)
        dest.unlink(missing_ok=True)
        if kind == "whatsapp":
            ffmpeg(*pre, "-i", src, *cut, "-vf", vf, "-an", "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", str(max(20, 75 - step * 12)),
                   "-loop", "0", "-preset", "picture", dest)
        elif kind == "telegram":
            ffmpeg(*pre, "-i", src, *cut, "-vf", vf + ",format=yuva420p", "-an", "-c:v", "libvpx-vp9", "-b:v", f"{max(60, 230 - step * 35)}k",
                   "-crf", str(30 + step * 4), "-deadline", "good", "-auto-alt-ref", "0", dest)
        elif kind == "apng":
            ffmpeg(*pre, "-i", src, *cut, "-vf", vf, "-an", "-plays", "0", "-f", "apng", dest)
        else:
            ffmpeg(*pre, "-i", src, *cut, "-filter_complex", f"[0:v]{vf},split[a][b];[a]palettegen=reserve_transparent=1:max_colors={256 - step * 32}[p];"
                   f"[b][p]paletteuse=dither=bayer:bayer_scale=3:alpha_threshold=128", "-an", "-loop", "0", dest)
        if dest.stat().st_size <= k["max"]:
            return dest
    raise ToolError(f"The sticker is still too big ({dest.stat().st_size // 1024} KB). Use a shorter part of the clip.")


def video_sticker(files, opts, outdir):
    out = []
    for f in files:
        out.append(make_sticker(f, outdir, opts.get("kind", "whatsapp"), opts.get("fit", "pad"),
                                float(opts.get("start") or 0), float(opts.get("length") or 0), float(opts.get("speed") or 1)))
    return out


# ---------------------------------------------------------------------------
# Video stabilizer: two-pass vid.stab when FFmpeg has it, otherwise the deshake filter
# ---------------------------------------------------------------------------
def has_filter(name: str) -> bool:
    try:
        r = subprocess.run([find_ffmpeg(), "-hide_banner", "-filters"], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return re.search(rf"\s{re.escape(name)}\s", r.stdout) is not None


def stabilize(files, opts, outdir):
    strength = {"light": 10, "normal": 20, "strong": 40}.get(opts.get("strength", "normal"), 20)
    zoom = opts.get("zoom", "auto")
    out = []
    for f in files:
        info = Media(f)
        if not info.has_video:
            raise ToolError(f"{f.name} has no video.")
        dest = out_path(outdir, f"{f.stem} (stabilized)", ".mp4")
        enc = ["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
        audio = ["-c:a", "aac", "-b:a", "160k"] if info.has_audio else ["-an"]
        if has_filter("vidstabdetect"):
            work = Path(tempfile.mkdtemp(prefix="localwow-stab-"))
            try:
                trf = work / "motion.trf"
                tripod = ":tripod=1" if opts.get("tripod") else ""
                ffmpeg("-i", f, "-vf", f"vidstabdetect=shakiness=8:accuracy=15:result=motion.trf{tripod}", "-f", "null", "-", cwd=work)
                zm = "optzoom=1" if zoom == "auto" else "optzoom=0:zoom=0" if zoom == "none" else "optzoom=0:zoom=5"
                vf = f"vidstabtransform=input=motion.trf:smoothing={strength}:{zm}:interpol=bicubic{tripod},unsharp=5:5:0.6:3:3:0.3,scale=trunc(iw/2)*2:trunc(ih/2)*2"
                ffmpeg("-i", f.resolve(), "-vf", vf, *enc, *audio, dest.resolve(), cwd=work)
                if not trf.exists():
                    raise ToolError("The motion could not be measured.")
            finally:
                shutil.rmtree(work, ignore_errors=True)
        else:
            rx = {10: 16, 20: 32, 40: 64}[strength]
            ffmpeg("-i", f, "-vf", f"deshake=rx={rx}:ry={rx}:edge=mirror,scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *audio, dest)
        out.append(dest)
    return out


# ---------------------------------------------------------------------------
# Speed ramp: a speed curve over time becomes one setpts expression (no cutting into pieces).
# Between two keyframes the speed changes linearly; the output time is the integral of 1/speed.
# ---------------------------------------------------------------------------
RAMP_DIR = Path(tempfile.gettempdir()) / "localwow-ramp"


def ramp_points(points: list, duration: float) -> list[tuple[float, float]]:
    pts = sorted((max(0.0, min(duration, float(p[0]))), max(0.1, min(8.0, float(p[1])))) for p in points)[:40]
    if not pts or pts[0][0] > 0:
        pts.insert(0, (0.0, pts[0][1] if pts else 1.0))
    if pts[-1][0] < duration:
        pts.append((duration, pts[-1][1]))
    # drop duplicate times
    out = [pts[0]]
    for t, s in pts[1:]:
        if t - out[-1][0] > 1e-3:
            out.append((t, s))
    return out


def ramp_out_time(pts: list[tuple[float, float]], t: float) -> float:
    """Output time of input time t (used for the progress bar and the tests)."""
    o = 0.0
    for (t0, s0), (t1, s1) in zip(pts, pts[1:]):
        if t <= t0:
            break
        e = min(t, t1)
        b = (s1 - s0) / (t1 - t0)
        o += (e - t0) / s0 if abs(b) < 1e-9 else np.log((s0 + b * (e - t0)) / s0) / b
    return float(o)


def ramp_expr(pts: list[tuple[float, float]]) -> str:
    parts, acc = [], 0.0
    for (t0, s0), (t1, s1) in zip(pts, pts[1:]):
        b = (s1 - s0) / (t1 - t0)
        seg = f"({acc:.6f}+(T-{t0:.6f})/{s0:.6f})" if abs(b) < 1e-9 else f"({acc:.6f}+log(({s0:.6f}+{b:.6f}*(T-{t0:.6f}))/{s0:.6f})/{b:.6f})"
        parts.append((t1, seg))
        acc = ramp_out_time(pts, t1)
    expr = parts[-1][1]
    for t1, seg in reversed(parts[:-1]):
        expr = f"if(lt(T,{t1:.6f}),{seg},{expr})"
    return expr


def _ramp(tok: str) -> Path:
    d = RAMP_DIR / re.sub(r"[^\w-]", "", tok)
    if not (d / "info.json").exists() or (d / ".owner").read_text() != owner():
        abort(404)
    return d


@bp.post("/api/x/speed-ramp/open")
@api
def ramp_open():
    ups = uploads("file")
    if not ups:
        raise ToolError("Please add a video.")
    for old in RAMP_DIR.glob("*") if RAMP_DIR.is_dir() else []:
        if time.time() - old.stat().st_mtime > 6 * 3600:
            shutil.rmtree(old, ignore_errors=True)
    tok = secrets.token_urlsafe(12)
    d = RAMP_DIR / tok
    d.mkdir(parents=True)
    (d / ".owner").write_text(owner())
    src = save_upload(ups[0], d / "up", ALL_VIDEO)
    info = Media(src)
    if not info.has_video:
        shutil.rmtree(d, ignore_errors=True)
        raise ToolError(f"{src.name} has no video.")
    play = src
    if src.suffix.lower() not in (".mp4", ".webm", ".m4v") or (info.vcodec or "") not in ("h264", "vp8", "vp9", "av1"):
        play = d / "preview.mp4"
        ffmpeg("-i", src, "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-an", play)
    meta = {"name": src.name, "src": str(src), "play": str(play), "duration": info.duration, "width": info.width, "height": info.height,
            "fps": info.fps, "audio": info.has_audio}
    (d / "info.json").write_text(json.dumps(meta))
    return jsonify(token=tok, **{k: meta[k] for k in ("name", "duration", "width", "height", "fps", "audio")})


@bp.get("/api/x/speed-ramp/<tok>/video")
def ramp_video(tok):
    d = _ramp(tok)
    return send_file(json.loads((d / "info.json").read_text())["play"], conditional=True)


@bp.post("/api/x/speed-ramp/<tok>/render")
@api
def ramp_render(tok):
    d = _ramp(tok)
    m = json.loads((d / "info.json").read_text())
    dur = float(m["duration"] or 0)
    if dur <= 0:
        raise ToolError("The length of this video is unknown.")
    pts = ramp_points(json.loads(request.form.get("points", "[]")), dur)
    fps = max(15, min(60, int(request.form.get("fps") or round(m.get("fps") or 30))))
    smooth = request.form.get("smooth") == "1"
    audio_mode = request.form.get("audio", "mute")
    total = ramp_out_time(pts, dur)

    def work(job):
        vf = f"setpts='({ramp_expr(pts)})/TB'," + (f"minterpolate=fps={fps}:mi_mode=blend" if smooth else f"fps={fps}") + ",scale=trunc(iw/2)*2:trunc(ih/2)*2"
        dest = d / f"{Path(m['name']).stem} (speed ramp).mp4"
        audio = []
        if m["audio"] and audio_mode == "keep":  # original sound, cut to the new length
            audio = ["-map", "0:a:0?", "-c:a", "aac", "-b:a", "160k", "-af", f"apad,atrim=0:{total:.3f}"]
        cmd = [find_ffmpeg(), "-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-progress", "pipe:1", "-i", m["src"],
               "-map", "0:v:0", "-vf", vf, *(audio or ["-an"]), "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
               "-movflags", "+faststart", "-t", f"{total:.3f}", str(dest)]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        for line in proc.stdout:
            if job["cancel"]:
                proc.kill()
                raise ToolError("Cancelled.")
            mm = re.match(r"out_time_us=(\d+)", line)
            if mm and total:
                job["progress"] = min(0.99, int(mm.group(1)) / 1e6 / total)
        proc.wait()
        if proc.returncode != 0:
            raise ToolError("FFmpeg could not make the video: " + (proc.stderr.read() or "").strip()[-300:])
        return {"file": dest.name, "size": dest.stat().st_size, "duration": round(total, 2)}
    return jsonify(job=start_job("speed-ramp", work), duration=round(total, 2))


@bp.get("/api/x/speed-ramp/job/<jid>")
def ramp_job(jid):
    return job_json(jid, "speed-ramp")


@bp.post("/api/x/speed-ramp/job/<jid>/cancel")
def ramp_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


@bp.get("/api/x/speed-ramp/<tok>/file/<name>")
def ramp_file(tok, name):
    d = _ramp(tok)
    p = d / Path(name).name
    if not p.is_file() or p.parent != d:
        abort(404)
    return send_file(p, as_attachment=True, download_name=p.name)


# ---------------------------------------------------------------------------
STICKER_IN = sorted(set(ALL_VIDEO) | {".gif", ".webp", ".apng", ".png"})
register(Tool("panorama-stitcher", "Panorama Stitcher", "image", "Stitch overlapping photos into one panorama", RASTER, panorama,
              group="Create", icon="merge", multiple=True,
              long_description="Add 2 to 20 photos taken while turning on the spot, with about a third overlap. OpenCV finds the matching points, "
                               "blends the seams and crops the black edges. For scans or flat whiteboards use the documents mode.",
              options=[Option("mode", "Kind of photos", default="panorama", choices=[("panorama", "Landscape or room (turning camera)"), ("scans", "Flat documents / scans")]),
                       Option("crop", "Crop the black edges", type="checkbox", default=True),
                       Option("order", "Order", default="upload", choices=[("upload", "As uploaded"), ("name", "By file name")]),
                       Option("max", "Work size per photo", default="2000", choices=[("1200", "1200 px (fast)"), ("2000", "2000 px"), ("3000", "3000 px (slow)")]),
                       Option("format", "Save as", default="jpg", choices=[("jpg", "JPG"), ("png", "PNG"), ("webp", "WebP")])]))
register(Tool("video-sticker", "GIF & Clip to Sticker", "video", "Turn a GIF or short clip into a WhatsApp, Telegram or Discord sticker", STICKER_IN, video_sticker,
              group="GIF & WebP", icon="star", multiple=True,
              long_description="Square 512×512 animated WebP for WhatsApp (under 500 KB), WebM VP9 for Telegram video stickers (3 s, under 256 KB) "
                               "or a GIF / APNG for Discord and Slack. Quality is lowered step by step until the size limit fits.",
              options=[Option("kind", "Sticker for", default="whatsapp", choices=[("whatsapp", "WhatsApp (animated WebP)"), ("telegram", "Telegram (WebM video sticker)"),
                                                                                  ("discord", "Discord / Slack (GIF)"), ("apng", "Animated PNG")]),
                       Option("fit", "Shape", default="pad", choices=[("pad", "Fit inside, transparent edges"), ("crop", "Fill the square (crop)")]),
                       Option("start", "Start at (seconds)", type="number", default=0, min=0),
                       Option("length", "Length in seconds (0 = as long as allowed)", type="number", default=0, min=0),
                       Option("speed", "Speed", default="1", choices=[("0.5", "0.5x"), ("1", "1x"), ("1.5", "1.5x"), ("2", "2x"), ("3", "3x")])]))
register(Tool("video-stabilizer", "Video Stabilizer", "video", "Smooth out shaky phone and action-cam videos", ALL_VIDEO, stabilize,
              group="Edit", icon="video", multiple=True,
              long_description="Measures the camera shake in a first pass and smooths it in a second (FFmpeg vid.stab). The edges are zoomed in "
                               "slightly so no black borders show. Takes about as long as the video plays, or longer for 4K.",
              options=[Option("strength", "Smoothing", default="normal", choices=[("light", "Light (keeps intended pans)"), ("normal", "Normal"), ("strong", "Strong (walking shots)")]),
                       Option("zoom", "Edges", default="auto", choices=[("auto", "Zoom in as needed"), ("fixed", "Zoom in 5 %"), ("none", "No zoom (black edges)")]),
                       Option("tripod", "Camera should stand still (tripod mode)", type="checkbox", default=False)]))
for slug, name, cat, group, icon, desc, long in [
    ("image-filters", "Photo Filters", "image", "Edit", "sparkle", "40+ photo filters with before/after, strength and batch export",
     "Vintage, film, black & white, cinematic, duotone and more. Fine-tune exposure, contrast, warmth, fade, vignette and grain, compare with "
     "a slider, import your own .cube LUTs and apply the look to many photos at once. Everything runs in your browser."),
    ("privacy-blur", "Blur Faces & License Plates", "image", "Edit", "eraser", "Find faces and number plates and blur or pixelate them",
     "The server finds faces and license plates; you can move, add or remove boxes before blurring, pixelating or covering them. "
     "Good for photos you post online. The finished photo is made in your browser."),
    ("tilt-shift", "Tilt-Shift", "image", "Edit", "contrast", "Make photos look like a miniature model",
     "Pick the sharp band and its angle; everything else gets a smooth lens blur. Extra saturation and contrast make the toy look stronger."),
    ("color-splash", "Color Splash", "image", "Edit", "droplet", "Keep one color and turn the rest black & white",
     "Click the colors to keep, set the tolerance and soften the edges. A brush adds or removes areas by hand."),
    ("photo-frames", "Photo Frames & Borders", "image", "Edit", "frame", "Polaroid, film strip, passe-partout and other frames",
     "Choose a frame, its color and width, add a caption and export. Several photos at once share the same frame."),
    ("speed-ramp", "Video Speed Ramp", "video", "Edit", "bolt", "Speed up and slow down parts of a video smoothly",
     "Draw a speed curve over the timeline (0.1x to 8x) and preview it in the player. Smooth transitions, optional frame blending for slow motion."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False, multiple=False,
                  long_description=long))
