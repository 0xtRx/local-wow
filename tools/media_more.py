"""Media tools, batch 6: CPU image upscaler (Real-ESRGAN general model), batch video compressor
for server folders, screen recording trimmer and LUT color grading."""
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from flask import Blueprint, abort, after_this_request, jsonify, request, send_file
from PIL import Image, ImageOps

from .ai_tools import AI, MODELS_DIR
from .converters import out_path
from .host_tools import HOST_TOOLS, cfg, need_changes, roots, safe_path
from .image_tools import RASTER, load
from .registry import Option, Tool, ToolError, register
from .video_tools import ALL_VIDEO, Media, ffmpeg, find_ffmpeg, parse_time
from .webutil import api, cancel_job, job_json, owner, save_upload, start_job, uploads

bp = Blueprint("media_more", __name__)
HOST_TOOLS.update({"batch-video-compressor": "files"})


# ---------------------------------------------------------------------------
# Image upscaler: Real-ESRGAN "general x4v3" (SRVGGNetCompact, BSD-3 licence) on the CPU.
# The weights are downloaded once from the Real-ESRGAN GitHub release and turned into an ONNX
# model. The weight file is read by parsing its index (pickletools), never by unpickling it.
# ---------------------------------------------------------------------------
SR_URL = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth"
SR_DIR = MODELS_DIR / "realesrgan"
_sr_lock = threading.Lock()
_sr_session = None


def _read_torch_weights(path: Path) -> dict[str, np.ndarray]:
    import pickletools

    z = zipfile.ZipFile(path)
    pre = z.namelist()[0].split("/")[0]
    ops = list(pickletools.genops(z.read(f"{pre}/data.pkl")))
    out, i = {}, 0
    while i < len(ops):
        op, arg, _ = ops[i]
        if op.name in ("BINUNICODE", "SHORT_BINUNICODE") and re.fullmatch(r"body\.\d+\.(weight|bias)", str(arg)):
            name, key, j = arg, None, i + 1
            while ops[j][0].name != "BINPERSID":
                if ops[j][0].name in ("BINUNICODE", "SHORT_BINUNICODE") and re.fullmatch(r"\d+", str(ops[j][1])):
                    key = ops[j][1]
                j += 1
            j += 1
            offset = ops[j][1]
            j += 1
            if ops[j][0].name == "MARK":
                j += 1
            shape = []
            while not ops[j][0].name.startswith("TUPLE"):
                shape.append(ops[j][1])
                j += 1
            raw = np.frombuffer(z.read(f"{pre}/data/{key}"), dtype="<f4")
            out[name] = raw[offset:offset + int(np.prod(shape))].reshape(shape)
            i = j
        i += 1
    if "body.0.weight" not in out:
        raise ToolError("The upscaler model file could not be read.")
    return out


def _build_onnx(weights: dict[str, np.ndarray], dest: Path) -> None:
    from onnx import TensorProto, checker, helper, numpy_helper, save

    nodes, inits, x = [], [], "input"
    for i in sorted({int(k.split(".")[1]) for k in weights}):
        w = weights[f"body.{i}.weight"]
        if w.ndim == 4:
            inits += [numpy_helper.from_array(w.astype(np.float32), f"w{i}"), numpy_helper.from_array(weights[f"body.{i}.bias"].astype(np.float32), f"b{i}")]
            nodes.append(helper.make_node("Conv", [x, f"w{i}", f"b{i}"], [f"c{i}"], pads=[1, 1, 1, 1], kernel_shape=[3, 3]))
            x = f"c{i}"
        else:  # PReLU
            inits.append(numpy_helper.from_array(w.astype(np.float32).reshape(-1, 1, 1), f"a{i}"))
            nodes.append(helper.make_node("PRelu", [x, f"a{i}"], [f"p{i}"]))
            x = f"p{i}"
    nodes.append(helper.make_node("DepthToSpace", [x], ["ds"], blocksize=4, mode="CRD"))
    inits.append(numpy_helper.from_array(np.array([1, 1, 4, 4], dtype=np.float32), "scales"))
    nodes.append(helper.make_node("Resize", ["input", "", "scales"], ["up"], mode="nearest"))
    nodes.append(helper.make_node("Add", ["ds", "up"], ["output"]))
    graph = helper.make_graph(nodes, "realesr-general-x4v3", [helper.make_tensor_value_info("input", TensorProto.FLOAT, [1, 3, None, None])],
                              [helper.make_tensor_value_info("output", TensorProto.FLOAT, [1, 3, None, None])], inits)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)])
    model.ir_version = 8
    checker.check_model(model)
    save(model, str(dest))


def sr_session():
    global _sr_session
    with _sr_lock:
        if _sr_session is not None:
            return _sr_session
        onnx_path = SR_DIR / "realesr-general-x4v3.onnx"
        if not onnx_path.exists():
            SR_DIR.mkdir(parents=True, exist_ok=True)
            pth = SR_DIR / "realesr-general-x4v3.pth"
            if not pth.exists():
                try:
                    tmp = pth.with_suffix(".part")
                    with urllib.request.urlopen(urllib.request.Request(SR_URL, headers={"User-Agent": "LocalWOW"}), timeout=120) as r, open(tmp, "wb") as f:
                        shutil.copyfileobj(r, f)
                    tmp.rename(pth)
                except Exception as exc:  # noqa: BLE001
                    raise ToolError(f"The upscaler model could not be downloaded ({exc}). Run python app.py --download-models with internet access.")
            try:
                _build_onnx(_read_torch_weights(pth), onnx_path)
            except ImportError:
                raise ToolError("The upscaler needs the onnx package. Run: pip install onnx")
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = max(1, (os.cpu_count() or 2) - 1)
        _sr_session = ort.InferenceSession(str(onnx_path), opts, providers=["CPUExecutionProvider"])
        return _sr_session


def upscale_array(rgb: np.ndarray, tile: int = 256, pad: int = 12, on_progress=None) -> np.ndarray:
    """rgb: HxWx3 uint8 -> 4x upscaled uint8, processed in overlapping tiles to keep memory low."""
    sess = sr_session()
    h, w, _ = rgb.shape
    out = np.zeros((h * 4, w * 4, 3), dtype=np.uint8)
    x = rgb.astype(np.float32) / 255.0
    tiles = [(ty, tx) for ty in range(0, h, tile) for tx in range(0, w, tile)]
    for n, (ty, tx) in enumerate(tiles):
        y0, x0 = max(0, ty - pad), max(0, tx - pad)
        y1, x1 = min(h, ty + tile + pad), min(w, tx + tile + pad)
        inp = x[y0:y1, x0:x1].transpose(2, 0, 1)[None]
        res = sess.run(None, {"input": np.ascontiguousarray(inp)})[0][0].transpose(1, 2, 0)
        ch, cw = min(tile, h - ty), min(tile, w - tx)
        oy, ox = (ty - y0) * 4, (tx - x0) * 4
        out[ty * 4:(ty + ch) * 4, tx * 4:(tx + cw) * 4] = (np.clip(res[oy:oy + ch * 4, ox:ox + cw * 4], 0, 1) * 255 + 0.5).astype(np.uint8)
        if on_progress:
            on_progress((n + 1) / len(tiles))
    return out


def upscale_image(files, opts, outdir):
    scale = int(opts.get("scale") or 4)
    fmt = opts.get("format", "same")
    out = []
    for f in files:
        im = ImageOps.exif_transpose(load(f).first)
        alpha = im.getchannel("A") if im.mode in ("RGBA", "LA") or "transparency" in im.info else None
        rgb = im.convert("RGB")
        if rgb.width * rgb.height > 4_000_000:
            raise ToolError(f"{f.name} is too big for upscaling ({rgb.width}×{rgb.height}). Use pictures up to 4 megapixels.")
        big = Image.fromarray(upscale_array(np.asarray(rgb)))
        if scale != 4:
            big = big.resize((rgb.width * scale, rgb.height * scale), Image.LANCZOS)
        if alpha is not None:
            big.putalpha(alpha.resize(big.size, Image.LANCZOS))
        ext = {"png": ".png", "jpg": ".jpg", "webp": ".webp"}.get(fmt) or (f.suffix.lower() if f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") else ".png")
        dest = out_path(outdir, f"{f.stem} ({scale}x)", ext)
        if ext in (".jpg", ".jpeg"):
            big.convert("RGB").save(dest, quality=95, subsampling=0)
        else:
            big.save(dest, **({"quality": 95} if ext == ".webp" else {}))
        out.append(dest)
    return out


def download_upscaler() -> None:
    print("  Image upscaler (Real-ESRGAN general) …", flush=True)
    sr_session()


# ---------------------------------------------------------------------------
# Batch video compressor for a folder on the server
# ---------------------------------------------------------------------------
VIDEO_EXT = {".mp4", ".mkv", ".mov", ".avi", ".m4v", ".wmv", ".flv", ".webm", ".ts", ".mts", ".m2ts", ".mpg", ".mpeg", ".3gp"}
CODECS = {"h264": (["-c:v", "libx264", "-preset", "medium"], {"light": 23, "medium": 26, "strong": 30}),
          "h265": (["-c:v", "libx265", "-preset", "medium", "-tag:v", "hvc1", "-x265-params", "log-level=error"], {"light": 25, "medium": 28, "strong": 32}),
          "av1": (["-c:v", "libsvtav1", "-preset", "8"], {"light": 30, "medium": 35, "strong": 42})}


def _encoders() -> set[str]:
    exe = find_ffmpeg()
    if not exe:
        return set()
    r = subprocess.run([exe, "-hide_banner", "-encoders"], capture_output=True, text=True)
    return {n for n in ("libx264", "libx265", "libsvtav1") if n in r.stdout}


@bp.get("/api/x/batch-video-compressor/encoders")
@api
def bvc_encoders():
    enc = _encoders()
    return jsonify(codecs=[c for c, n in (("h264", "libx264"), ("h265", "libx265"), ("av1", "libsvtav1")) if n in enc], can_change=cfg()["allow_changes"])


@bp.post("/api/x/batch-video-compressor/scan")
@api
def bvc_scan():
    folder = safe_path(request.form.get("path", ""))
    sub = request.form.get("recursive") == "1"
    min_mb = float(request.form.get("min_mb") or 0)
    files = []
    walker = os.walk(folder) if sub else [(str(folder), [], [e.name for e in os.scandir(folder) if e.is_file()])]
    for dp, dns, fns in walker:
        dns[:] = [d for d in dns if d not in (".localwow-trash", "compressed")]
        for fn in fns:
            p = Path(dp) / fn
            if p.suffix.lower() in VIDEO_EXT and "(compressed)" not in p.stem:
                st = p.stat()
                if st.st_size >= min_mb * 1024 * 1024:
                    files.append({"path": str(p), "rel": str(p.relative_to(folder)), "size": st.st_size})
    files.sort(key=lambda f: -f["size"])
    return jsonify(files=files[:2000])


@bp.post("/api/x/batch-video-compressor/start")
@api
def bvc_start():
    need_changes()
    paths = [safe_path(p) for p in json.loads(request.form.get("paths", "[]"))[:2000]]
    codec = request.form.get("codec", "h265")
    if codec not in CODECS:
        raise ToolError("Unknown format.")
    level = request.form.get("level", "medium")
    height = int(request.form.get("max_height") or 0)
    output = request.form.get("output", "next")  # next | folder | replace
    audio = request.form.get("audio", "aac")

    def work(job):
        args, crfs = CODECS[codec]
        results, total = [], sum(p.stat().st_size for p in paths) or 1
        done_bytes = 0
        for p in paths:
            if job["cancel"]:
                raise ToolError("Cancelled.")
            job["note"] = p.name
            info = Media(p)
            dest_dir = p.parent / "compressed" if output == "folder" else p.parent
            dest_dir.mkdir(exist_ok=True)
            dest = dest_dir / (f"{p.stem}.mp4" if output == "folder" else f"{p.stem} (compressed).mp4")
            tmp = dest.with_name(dest.stem + ".part.mp4")
            vf = [f"scale=-2:{height}"] if height and info.height > height else []
            vf.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")
            a = ["-c:a", "copy"] if audio == "copy" else ["-c:a", "aac", "-b:a", "128k"]
            cmd = [find_ffmpeg(), "-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-progress", "pipe:1", "-i", str(p),
                   "-map", "0:v:0", "-map", "0:a?", "-vf", ",".join(vf), *args, "-crf", str(crfs.get(level, crfs["medium"])),
                   "-pix_fmt", "yuv420p", *a, "-movflags", "+faststart", str(tmp)]
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            for line in proc.stdout:
                if job["cancel"]:
                    proc.kill()
                    tmp.unlink(missing_ok=True)
                    raise ToolError("Cancelled.")
                m = re.match(r"out_time_us=(\d+)", line)
                if m and info.duration:
                    part = min(1.0, int(m.group(1)) / 1e6 / info.duration)
                    job["progress"] = (done_bytes + part * p.stat().st_size) / total
            proc.wait()
            if proc.returncode != 0 or not tmp.exists():
                err = (proc.stderr.read() or "").strip().splitlines()[-1:] if proc.stderr else []
                tmp.unlink(missing_ok=True)
                results.append({"file": str(p), "error": (err[0] if err else "FFmpeg failed")[:200]})
            else:
                before, after = p.stat().st_size, tmp.stat().st_size
                if after >= before:
                    tmp.unlink()
                    results.append({"file": str(p), "before": before, "after": before, "skipped": True})
                elif output == "replace":
                    root = next(r for r in roots() if r in p.parents)
                    trash = root / ".localwow-trash" / p.relative_to(root)
                    trash.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(p), trash)
                    final = p.with_suffix(".mp4")
                    tmp.rename(final)
                    results.append({"file": str(final), "before": before, "after": after})
                else:
                    tmp.rename(dest)
                    results.append({"file": str(dest), "before": before, "after": after})
            done_bytes += p.stat().st_size if p.exists() else 0
        return {"results": results}
    return jsonify(job=start_job("batch-video-compressor", work))


@bp.get("/api/x/batch-video-compressor/job/<jid>")
def bvc_job(jid):
    return job_json(jid, "batch-video-compressor")


@bp.post("/api/x/batch-video-compressor/job/<jid>/cancel")
def bvc_cancel(jid):
    cancel_job(jid)
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Screen recording trimmer: cut out parts, speed up waiting, crop, MP4/WebM/GIF
# ---------------------------------------------------------------------------
REC_DIR = Path(tempfile.gettempdir()) / "localwow-recordings"


def _rec(tok: str) -> Path:
    d = REC_DIR / re.sub(r"[^\w-]", "", tok)
    if not (d / "info.json").exists() or (d / ".owner").read_text() != owner():
        abort(404)
    return d


@bp.post("/api/x/recording-trimmer/open")
@api
def rec_open():
    ups = uploads("file")
    if not ups:
        raise ToolError("Please add a video.")
    for old in REC_DIR.glob("*") if REC_DIR.is_dir() else []:
        if time.time() - old.stat().st_mtime > 6 * 3600:
            shutil.rmtree(old, ignore_errors=True)
    tok = secrets.token_urlsafe(12)
    d = REC_DIR / tok
    d.mkdir(parents=True)
    (d / ".owner").write_text(owner())
    src = save_upload(ups[0], d / "up", ALL_VIDEO)
    info = Media(src)
    if not info.has_video:
        shutil.rmtree(d, ignore_errors=True)
        raise ToolError(f"{src.name} has no video.")
    # Browsers can't play every format: make a light preview when needed.
    play = src
    if src.suffix.lower() not in (".mp4", ".webm", ".m4v") or (info.vcodec or "") not in ("h264", "vp8", "vp9", "av1"):
        play = d / "preview.mp4"
        ffmpeg("-i", src, "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "96k", play)
    meta = {"name": src.name, "src": str(src), "play": str(play), "duration": info.duration, "width": info.width, "height": info.height,
            "fps": info.fps, "audio": info.has_audio}
    (d / "info.json").write_text(json.dumps(meta))
    return jsonify(token=tok, **{k: meta[k] for k in ("name", "duration", "width", "height", "fps", "audio")})


@bp.get("/api/x/recording-trimmer/<tok>/video")
def rec_video(tok):
    d = _rec(tok)
    return send_file(json.loads((d / "info.json").read_text())["play"], conditional=True)


def find_idle(src: Path, duration: float, min_len: float = 2.0, noise: float = 0.003) -> list[list[float]]:
    """Parts where the picture hardly changes (freezedetect) - typical waiting time in recordings."""
    exe = find_ffmpeg()
    r = subprocess.run([exe, "-hide_banner", "-nostdin", "-i", str(src), "-vf", f"scale=640:-2,freezedetect=n={noise}:d={min_len}", "-map", "0:v:0",
                        "-f", "null", "-"], capture_output=True, text=True, errors="replace")
    starts = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"freeze_end: ([\d.]+)", r.stderr)]
    out = []
    for i, s in enumerate(starts):
        e = ends[i] if i < len(ends) else duration
        if e - s >= min_len:
            out.append([round(s + 0.3, 2), round(e - 0.3, 2)])
    return out


@bp.post("/api/x/recording-trimmer/<tok>/idle")
@api
def rec_idle(tok):
    d = _rec(tok)
    m = json.loads((d / "info.json").read_text())
    return jsonify(ranges=find_idle(Path(m["src"]), m["duration"], float(request.form.get("min") or 2)))


def build_filter(segs: list[dict], crop: dict | None, height: int, fmt: str, fps: int, audio: bool) -> tuple[str, str, str | None]:
    parts, labels = [], []
    for i, s in enumerate(segs):
        sp = max(0.25, min(16.0, float(s.get("speed") or 1)))
        v = f"[0:v]trim=start={s['start']:.3f}:end={s['end']:.3f},setpts=(PTS-STARTPTS)/{sp}"
        if crop:
            v += f",crop={int(crop['w'])}:{int(crop['h'])}:{int(crop['x'])}:{int(crop['y'])}"
        parts.append(v + f"[v{i}]")
        if audio:
            if sp == 1:
                parts.append(f"[0:a]atrim=start={s['start']:.3f}:end={s['end']:.3f},asetpts=PTS-STARTPTS[a{i}]")
            else:  # sped-up waiting time is muted
                dur = (s["end"] - s["start"]) / sp
                parts.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={dur:.3f}[a{i}]")
            labels.append(f"[v{i}][a{i}]")
        else:
            labels.append(f"[v{i}]")
    parts.append(f"{''.join(labels)}concat=n={len(segs)}:v=1:a={1 if audio else 0}[vc]" + ("[ac]" if audio else ""))
    post = []
    if height:
        post.append(f"scale=-2:{height}")
    if fmt == "gif":
        post += [f"fps={fps}", "split[g1][g2]", "[g1]palettegen=stats_mode=diff[p]", "[g2][p]paletteuse=dither=bayer:bayer_scale=4"]
        parts.append("[vc]" + ",".join(post[:-2]) + ";" + post[-2] + ";" + post[-1] + "[vo]")
    else:
        post.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")
        parts.append("[vc]" + ",".join(post) + "[vo]")
    return ";".join(parts), "[vo]", "[ac]" if audio and fmt != "gif" else None


@bp.post("/api/x/recording-trimmer/<tok>/render")
@api
def rec_render(tok):
    d = _rec(tok)
    m = json.loads((d / "info.json").read_text())
    segs = json.loads(request.form.get("segments", "[]"))
    segs = [s for s in segs if float(s["end"]) - float(s["start"]) > 0.05][:200]
    if not segs:
        raise ToolError("Nothing is left to export. Keep at least one part.")
    for s in segs:
        s["start"], s["end"] = max(0.0, float(s["start"])), min(m["duration"], float(s["end"]))
    crop = json.loads(request.form.get("crop") or "null")
    if crop and (crop["w"] < 16 or crop["h"] < 16):
        crop = None
    fmt = request.form.get("format", "mp4")
    height = int(request.form.get("height") or 0)
    fps = max(5, min(30, int(request.form.get("fps") or 12)))
    audio = m["audio"] and fmt != "gif"

    def work(job):
        graph, vout, aout = build_filter(segs, crop, height, fmt, fps, audio)
        stem = Path(m["name"]).stem + " (edited)"
        dest = d / f"{stem}.{ 'gif' if fmt == 'gif' else 'webm' if fmt == 'webm' else 'mp4'}"
        enc = (["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-row-mt", "1"] + (["-c:a", "libopus", "-b:a", "96k"] if aout else []) if fmt == "webm"
               else [] if fmt == "gif" else ["-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
               + (["-c:a", "aac", "-b:a", "128k"] if aout else []))
        total = sum((s["end"] - s["start"]) / max(0.25, float(s.get("speed") or 1)) for s in segs)
        cmd = [find_ffmpeg(), "-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-progress", "pipe:1", "-i", m["src"],
               "-filter_complex", graph, "-map", vout, *(["-map", aout] if aout else []), *enc, str(dest)]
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
        return {"file": dest.name, "size": dest.stat().st_size}
    return jsonify(job=start_job("recording-trimmer", work))


@bp.get("/api/x/recording-trimmer/job/<jid>")
def rec_job(jid):
    return job_json(jid, "recording-trimmer")


@bp.get("/api/x/recording-trimmer/<tok>/file/<name>")
def rec_file(tok, name):
    d = _rec(tok)
    p = d / Path(name).name
    if not p.is_file() or p.name in ("info.json", ".owner"):
        abort(404)
    return send_file(p, as_attachment=True, download_name=p.name)


# ---------------------------------------------------------------------------
# LUT preview: images are graded in the browser; videos with FFmpeg's lut3d here.
# ---------------------------------------------------------------------------
def check_cube(text: str) -> int:
    size = re.search(r"^\s*LUT_3D_SIZE\s+(\d+)", text, re.M)
    if not size:
        raise ToolError("This is not a 3D .cube LUT (LUT_3D_SIZE is missing).")
    n = int(size.group(1))
    rows = sum(1 for line in text.splitlines() if re.match(r"^\s*-?[\d.]+(e-?\d+)?\s+-?[\d.]+(e-?\d+)?\s+-?[\d.]+(e-?\d+)?\s*$", line, re.I))
    if n < 2 or n > 128 or rows != n ** 3:
        raise ToolError("The .cube file is incomplete.")
    return n


def lut_video(files, opts, outdir):
    cube = opts.get("lut")
    if not cube or not Path(cube).exists():
        raise ToolError("Please add a .cube LUT file.")
    check_cube(Path(cube).read_text(errors="replace"))
    strength = max(0, min(100, int(opts.get("strength") or 100))) / 100
    out = []
    for f in files:
        info = Media(f)
        if not info.has_video:
            raise ToolError(f"{f.name} has no video.")
        lut = f"lut3d=file='{str(cube).replace(chr(39), '')}':interp=tetrahedral"
        vf = lut if strength >= 0.999 else f"split[a][b];[b]{lut}[c];[a][c]blend=all_mode=normal:all_opacity={strength:.2f},format=yuv420p"
        dest = out_path(outdir, f"{f.stem} (graded)", ".mp4")
        ffmpeg("-i", f, "-filter_complex", f"[0:v]{vf}", "-map", "0:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
               "-c:a", "copy", "-movflags", "+faststart", dest)
        out.append(dest)
    return out


@bp.post("/api/x/lut-preview/video")
@api
def lut_video_api():
    ups, cube = uploads("file"), request.form.get("cube", "")
    if not ups:
        raise ToolError("Please add a video.")
    check_cube(cube)
    work = Path(tempfile.mkdtemp(prefix="localwow-lut-"))
    src = save_upload(ups[0], work / "in", ALL_VIDEO)
    (work / "look.cube").write_text(cube)
    res = lut_video([src], {"lut": str(work / "look.cube"), "strength": request.form.get("strength", "100")}, work)[0]

    @after_this_request
    def _clean(resp):
        threading.Timer(120, lambda: shutil.rmtree(work, ignore_errors=True)).start()
        return resp
    return send_file(res, as_attachment=True, download_name=res.name)


# ---------------------------------------------------------------------------
register(Tool("image-upscaler", "Image Upscaler (AI)", AI, "Enlarge photos 2x to 4x with sharp details, on the CPU", RASTER, upscale_image,
              group="Image", icon="resize", multiple=True,
              long_description="Uses the Real-ESRGAN general model, which adds detail instead of just blurring. Runs on the server's CPU "
                               "(about a second per 256×256 block). The model (5 MB) is downloaded once on first use.",
              options=[Option("scale", "Enlarge", default="4", choices=[("2", "2x"), ("3", "3x"), ("4", "4x")]),
                       Option("format", "Save as", default="same", choices=[("same", "Same as original"), ("png", "PNG"), ("jpg", "JPG"), ("webp", "WebP")])]))
for slug, cat, name, group, icon, desc, long in [
    ("batch-video-compressor", "server", "Batch Video Compressor", "Files", "compress", "Shrink all videos in a server folder with H.265, H.264 or AV1",
     "Pick a folder on the server, choose the videos and a quality, and let it run in the background. Keep the originals, save into a "
     "'compressed' folder, or replace them (the originals go to the trash folder). Files that would get bigger are skipped."),
    ("recording-trimmer", "video", "Screen Recording Trimmer", "Edit", "scissors", "Cut, speed up and crop screen recordings",
     "Mark the parts to remove or speed up on the timeline, let it find the waiting time where nothing moves, crop to a window and "
     "export as MP4, WebM or GIF."),
    ("lut-preview", "image", "LUT Color Grading", "Edit", "palette", "Try color LUTs (.cube) on photos and videos",
     "Load your own .cube LUTs or use the built-in looks, compare before and after with a slider, set the strength and export the photo. "
     "Videos are graded on the server with FFmpeg."),
]:
    register(Tool(slug, name, cat, desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long))
