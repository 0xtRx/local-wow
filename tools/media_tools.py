"""Media and document additions: batch watermark, video thumbnail grid, slideshow to video,
audiobook maker with chapters, audio tag editor and PDF form filler."""
from __future__ import annotations

import base64
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from flask import Blueprint, abort, jsonify, request, send_file
from PIL import Image, ImageDraw, ImageFont, ImageOps

from .converters import out_path
from .image_tools import EXT, RASTER, Frames, load, map_frames, out_fmt, save, to_rgba
from .registry import Option, Tool, ToolError, register
from .video_tools import ALL_AUDIO, ALL_VIDEO, Media, ffmpeg, find_ffmpeg
from .webutil import api, owner, save_upload, uploads

bp = Blueprint("media_tools", __name__)

FONT_CANDIDATES = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
                   "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "C:/Windows/Fonts/arialbd.ttf",
                   "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial Bold.ttf"]


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    for p in FONT_CANDIDATES:
        if not bold:
            p = p.replace("-Bold", "").replace("bd.ttf", ".ttf").replace(" Bold", "")
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def hex_rgb(h: str, default=(255, 255, 255)) -> tuple[int, int, int]:
    h = (h or "").lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{6}", h):
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return default


# ---------------------------------------------------------------------------
# Batch watermark
# ---------------------------------------------------------------------------
POSITIONS = [("br", "Bottom right"), ("bl", "Bottom left"), ("tr", "Top right"), ("tl", "Top left"), ("c", "Center"),
             ("b", "Bottom center"), ("t", "Top center"), ("tile", "Tiled across the image")]


def _mark_image(opts: dict, base_w: int) -> Image.Image:
    size_pct = max(2, min(int(opts.get("size") or 20), 90))
    target_w = max(16, int(base_w * size_pct / 100))
    logo = opts.get("logo")
    if opts.get("kind") == "logo":
        if not logo:
            raise ToolError("Please choose a logo image.")
        mark = to_rgba(load(logo).first)
        h = max(1, int(mark.height * target_w / mark.width))
        mark = mark.resize((target_w, h), Image.LANCZOS)
    else:
        text = (opts.get("text") or "").strip() or "© LocalWOW"
        fs = 200
        f = font(fs)
        bbox = ImageDraw.Draw(Image.new("L", (1, 1))).textbbox((0, 0), text, font=f)
        fs = max(8, int(fs * target_w / max(1, bbox[2] - bbox[0])))
        f = font(fs)
        bbox = ImageDraw.Draw(Image.new("L", (1, 1))).textbbox((0, 0), text, font=f, stroke_width=max(1, fs // 25))
        pad = max(2, fs // 10)
        mark = Image.new("RGBA", (bbox[2] - bbox[0] + 2 * pad, bbox[3] - bbox[1] + 2 * pad), (0, 0, 0, 0))
        col = hex_rgb(opts.get("color"))
        shadow = (0, 0, 0) if sum(col) > 380 else (255, 255, 255)
        ImageDraw.Draw(mark).text((pad - bbox[0], pad - bbox[1]), text, font=f, fill=col + (255,),
                                  stroke_width=max(1, fs // 25), stroke_fill=shadow + (110,))
    rot = int(opts.get("rotate") or 0)
    if rot:
        mark = mark.rotate(rot, expand=True, resample=Image.BICUBIC)
    alpha = max(5, min(int(opts.get("opacity") or 60), 100)) / 100
    a = mark.getchannel("A").point(lambda v: int(v * alpha))
    mark.putalpha(a)
    return mark


def watermark(im: Image.Image, opts: dict) -> Image.Image:
    base = to_rgba(im)
    mark = _mark_image(opts, base.width)
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    pos = opts.get("position", "br")
    margin = int(min(base.size) * max(0, min(int(opts.get("margin") or 3), 30)) / 100)
    W, H, w, h = base.width, base.height, mark.width, mark.height
    if pos == "tile":
        gap_x, gap_y = int(w * 0.6) + 10, int(h * 1.6) + 10
        for row, y in enumerate(range(-h, H + h, h + gap_y)):
            off = (w + gap_x) // 2 if row % 2 else 0
            for x in range(-w + off, W + w, w + gap_x):
                layer.paste(mark, (x, y), mark)
    else:
        x = {"l": margin, "r": W - w - margin, "c": (W - w) // 2}["l" if pos in ("tl", "bl") else "r" if pos in ("tr", "br") else "c"]
        y = {"t": margin, "b": H - h - margin, "c": (H - h) // 2}["t" if pos in ("tl", "tr", "t") else "b" if pos in ("bl", "br", "b") else "c"]
        layer.paste(mark, (x, y), mark)
    out = Image.alpha_composite(base, layer)
    return out if im.mode in ("RGBA", "LA", "P") else out.convert("RGB")


def batch_watermark(files, opts, outdir):
    outputs = []
    for f in files:
        fr = load(f)
        res = map_frames(fr, lambda im: watermark(ImageOps.exif_transpose(im) if len(fr.frames) == 1 else im, opts))
        fmt = out_fmt(f, fr, "same")
        if fmt in ("JPG", "BMP") and res.first.mode == "RGBA":
            res = Frames([x.convert("RGB") for x in res.frames], res.durations, res.info)
        outputs.append(save(res, fmt, out_path(outdir, f.stem, EXT[fmt]), int(opts.get("quality") or 92)))
    return outputs


# ---------------------------------------------------------------------------
# Video thumbnail grid (contact sheet)
# ---------------------------------------------------------------------------
def fmt_time(s: float) -> str:
    s = int(s)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def thumbnail_grid(files, opts, outdir):
    cols = max(1, min(int(opts.get("cols") or 4), 10))
    rows = max(1, min(int(opts.get("rows") or 4), 20))
    width = max(640, min(int(opts.get("width") or 1600), 4000))
    gap, head_h = 6, 0 if not opts.get("header") else 92
    outputs = []
    for f in files:
        m = Media(f)
        if not m.has_video:
            raise ToolError(f"{f.name} has no video.")
        n = cols * rows
        dur = m.duration or 1
        tw = (width - gap * (cols + 1)) // cols
        th = int(tw * (m.height / m.width if m.width else 9 / 16))
        sheet = Image.new("RGB", (width, head_h + rows * (th + gap) + gap), hex_rgb(opts.get("bg"), (32, 32, 32)))
        tmp = Path(tempfile.mkdtemp(prefix="localwow-th-"))
        try:
            for i in range(n):
                t = dur * (i + 0.5) / n
                frame = tmp / f"{i:03d}.jpg"
                try:
                    ffmpeg("-ss", f"{t:.2f}", "-i", f, "-frames:v", "1", "-vf", f"scale={tw}:{th}", "-q:v", "3", frame)
                except ToolError:
                    continue
                if not frame.exists():
                    continue
                im = Image.open(frame).convert("RGB")
                x, y = gap + (i % cols) * (tw + gap), head_h + gap + (i // cols) * (th + gap)
                sheet.paste(im, (x, y))
                if opts.get("timestamps"):
                    d = ImageDraw.Draw(sheet)
                    ft = font(max(11, th // 11))
                    label = fmt_time(t)
                    bb = d.textbbox((0, 0), label, font=ft)
                    bx, by = x + tw - (bb[2] - bb[0]) - 10, y + th - (bb[3] - bb[1]) - 10
                    d.rounded_rectangle((bx - 5, by - 3, bx + bb[2] - bb[0] + 5, by + bb[3] - bb[1] + 6), 4, fill=(0, 0, 0))
                    d.text((bx - bb[0], by - bb[1]), label, font=ft, fill=(255, 255, 255))
            if head_h:
                d = ImageDraw.Draw(sheet)
                fg = (230, 230, 230) if sum(hex_rgb(opts.get("bg"), (32, 32, 32))) < 380 else (30, 30, 30)
                d.text((gap + 8, 14), f.name, font=font(26), fill=fg)
                size = f.stat().st_size / 1024 / 1024
                info = f"{fmt_time(dur)}  ·  {m.width}×{m.height}  ·  {m.vcodec}{' / ' + m.acodec if m.acodec else ''}  ·  {m.fps:g} fps  ·  {size:.1f} MB"
                d.text((gap + 8, 52), info, font=font(19, bold=False), fill=fg)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        ext = ".png" if opts.get("format") == "png" else ".jpg"
        dest = out_path(outdir, f"{f.stem} (thumbnails)", ext)
        sheet.save(dest, "PNG" if ext == ".png" else "JPEG", quality=90)
        outputs.append(dest)
    return outputs


# ---------------------------------------------------------------------------
# Slideshow to video
# ---------------------------------------------------------------------------
RES = {"1080p": (1920, 1080), "720p": (1280, 720), "4k": (3840, 2160), "square": (1080, 1080), "vertical": (1080, 1920)}


def slideshow(files, opts, outdir):
    imgs = [f for f in files if f.suffix.lower() in RASTER]
    if not imgs:
        raise ToolError("Please add some pictures.")
    W, H = RES.get(opts.get("resolution"), RES["1080p"])
    per = max(0.5, min(float(opts.get("seconds") or 3), 60))
    fade = 0.0 if opts.get("transition") == "none" else min(1.0, per / 3)
    fit = opts.get("fit", "fit")
    bg = hex_rgb(opts.get("bg"), (0, 0, 0))
    tmp = Path(tempfile.mkdtemp(prefix="localwow-ss-"))
    try:
        frames = []
        for i, f in enumerate(imgs):
            im = ImageOps.exif_transpose(load(f).first).convert("RGB")
            if fit == "fill":
                im = ImageOps.fit(im, (W, H), Image.LANCZOS)
            else:
                im = ImageOps.contain(im, (W, H), Image.LANCZOS)
                canvas = Image.new("RGB", (W, H), bg)
                if fit == "blur":
                    from PIL import ImageFilter

                    canvas = ImageOps.fit(im, (W, H)).filter(ImageFilter.GaussianBlur(40))
                canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
                im = canvas
            p = tmp / f"{i:04d}.png"
            im.save(p)
            frames.append(p)
        audio = opts.get("audio")
        dest = out_path(outdir, "slideshow", ".mp4")
        args: list = []
        for p in frames:
            args += ["-loop", "1", "-t", f"{per + fade:.2f}", "-i", p]
        if audio:
            args += ["-i", audio]
        n = len(frames)
        if fade and n > 1:
            # each xfade output is the running video; offsets count from its start
            chain = []
            last = "[0:v]"
            total = per + fade
            for i in range(1, n):
                off = total - fade
                out = f"[v{i}]"
                chain.append(f"{last}[{i}:v]xfade=transition={opts.get('transition', 'fade')}:duration={fade:.2f}:offset={off:.2f}{out}")
                total = off + per + fade
                last = out
            fc = ";".join(chain) + f";{last}format=yuv420p[vout]"
        else:
            fc = "".join(f"[{i}:v]" for i in range(n)) + f"concat=n={n}:v=1:a=0,format=yuv420p[vout]"
        length = n * per + fade
        args += ["-filter_complex", fc, "-map", "[vout]"]
        if audio:
            args += ["-map", f"{n}:a:0", "-c:a", "aac", "-b:a", "192k", "-af", f"afade=t=out:st={max(0, length - 2):.2f}:d=2"]
        args += ["-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-t", f"{length:.2f}", "-movflags", "+faststart", dest]
        ffmpeg(*args)
        return [dest]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------------------
# Audiobook maker: merge MP3/M4A files into one M4B with chapters
# ---------------------------------------------------------------------------
def _chapter_title(f: Path, i: int, mode: str) -> str:
    if mode == "number":
        return f"Chapter {i + 1}"
    try:
        import mutagen

        tags = mutagen.File(f, easy=True)
        if mode == "tags" and tags and tags.get("title"):
            return str(tags["title"][0])
    except Exception:  # noqa: BLE001
        pass
    name = re.sub(r"^[\d\s._-]+", "", f.stem).replace("_", " ").strip()
    return name or f"Chapter {i + 1}"


def audiobook(files, opts, outdir):
    auds = sorted([f for f in files if f.suffix.lower() in ALL_AUDIO + ALL_VIDEO], key=lambda p: [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", p.name)]) \
        if opts.get("sort") else [f for f in files if f.suffix.lower() in ALL_AUDIO + ALL_VIDEO]
    if not auds:
        raise ToolError("Please add the audio files.")
    tmp = Path(tempfile.mkdtemp(prefix="localwow-ab-"))
    try:
        listing, meta, start = [], [";FFMETADATA1"], 0
        title = (opts.get("title") or "").strip() or auds[0].parent.name or "Audiobook"
        meta += [f"title={title}", f"album={title}", f"artist={opts.get('author') or ''}", "genre=Audiobook"]
        for i, f in enumerate(auds):
            m = Media(f)
            if not m.has_audio:
                raise ToolError(f"{f.name} has no audio.")
            ms = int(m.duration * 1000)
            meta += ["[CHAPTER]", "TIMEBASE=1/1000", f"START={start}", f"END={start + ms}",
                     "title=" + _chapter_title(f, i, opts.get("chapters", "names")).replace("=", "\\=").replace(";", "\\;")]
            start += ms
            listing.append(f"file '{str(f).replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'")
        (tmp / "list.txt").write_text("\n".join(listing), encoding="utf-8")
        (tmp / "meta.txt").write_text("\n".join(meta) + "\n", encoding="utf-8")
        dest = out_path(outdir, title, ".m4b")
        args = ["-f", "concat", "-safe", "0", "-i", tmp / "list.txt", "-i", tmp / "meta.txt"]
        cover = opts.get("cover")
        if cover:
            args += ["-i", cover, "-map", "0:a", "-map", "2:v", "-c:v", "mjpeg", "-disposition:v:0", "attached_pic"]
        else:
            args += ["-map", "0:a"]
        args += ["-map_metadata", "1", "-map_chapters", "1", "-c:a", "aac", "-b:a", opts.get("bitrate", "96k"), "-ac", "2" if opts.get("stereo") else "1",
                 "-movflags", "+faststart", "-f", "mp4", dest]
        ffmpeg(*args)
        return [dest]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------------------
# Audio tag editor (MP3, FLAC, M4A, OGG, OPUS ...) with mutagen
# ---------------------------------------------------------------------------
TAG_EXT = [".mp3", ".flac", ".m4a", ".m4b", ".mp4", ".aac", ".ogg", ".opus", ".wma", ".wav", ".aiff", ".aif"]
TAG_FIELDS = ["title", "artist", "album", "albumartist", "date", "tracknumber", "discnumber", "genre", "composer", "comment"]
TAG_DIR = Path(tempfile.gettempdir()) / "localwow-tags"


def read_tags(path: Path) -> dict:
    import mutagen

    try:
        f = mutagen.File(path, easy=True)
    except Exception:  # noqa: BLE001
        f = None
    if f is None:
        raise ToolError(f"{path.name} could not be read as an audio file.")
    tags = {}
    for k in TAG_FIELDS:
        try:
            v = f.get(k) if f.tags is not None else None
        except Exception:  # noqa: BLE001
            v = None
        tags[k] = str(v[0]) if v else ""
    if not tags["comment"]:
        tags["comment"] = _raw_comment(path)
    info = f.info
    cover = _read_cover(path)
    return {"name": path.name, "tags": tags, "length": round(getattr(info, "length", 0) or 0, 1),
            "bitrate": int(getattr(info, "bitrate", 0) or 0) // 1000, "sample_rate": getattr(info, "sample_rate", 0),
            "cover": cover, "format": type(f).__name__.replace("Easy", "")}


def _raw_comment(path: Path) -> str:
    import mutagen

    try:
        f = mutagen.File(path)
        if f is None or f.tags is None:
            return ""
        if hasattr(f.tags, "getall"):
            c = f.tags.getall("COMM")
            return str(c[0].text[0]) if c and c[0].text else ""
        for k in ("\xa9cmt", "comment", "COMMENT", "description"):
            if k in f.tags:
                v = f.tags[k]
                return str(v[0] if isinstance(v, list) else v)
    except Exception:  # noqa: BLE001
        pass
    return ""


def _read_cover(path: Path) -> str:
    import mutagen

    try:
        f = mutagen.File(path)
        data = None
        if f is None:
            return ""
        if getattr(f, "pictures", None):
            data = f.pictures[0].data
        elif f.tags is not None and hasattr(f.tags, "getall") and f.tags.getall("APIC"):
            data = f.tags.getall("APIC")[0].data
        elif f.tags is not None and "covr" in f.tags:
            data = bytes(f.tags["covr"][0])
        elif f.tags is not None and "metadata_block_picture" in f.tags:
            from mutagen.flac import Picture

            data = Picture(base64.b64decode(f.tags["metadata_block_picture"][0])).data
        if data:
            im = Image.open(__import__("io").BytesIO(data)).convert("RGB")
            im.thumbnail((300, 300))
            buf = __import__("io").BytesIO()
            im.save(buf, "JPEG", quality=85)
            return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:  # noqa: BLE001
        pass
    return ""


def write_tags(path: Path, tags: dict, cover: bytes | None, remove_cover: bool) -> None:
    import mutagen

    f = mutagen.File(path, easy=True)
    if f is None:
        raise ToolError(f"{path.name} could not be read as an audio file.")
    if f.tags is None:
        try:
            f.add_tags()
        except Exception:  # noqa: BLE001
            pass
    for k in TAG_FIELDS:
        if k not in tags or k == "comment":
            continue
        v = str(tags[k]).strip()
        try:
            if v:
                f[k] = v
            elif k in f:
                del f[k]
        except (KeyError, ValueError, mutagen.MutagenError):
            continue
    f.save()
    raw = mutagen.File(path)
    comment = str(tags.get("comment", "")).strip()
    mime = "image/png" if cover and cover[:4] == b"\x89PNG" else "image/jpeg"
    if hasattr(raw.tags, "getall"):  # ID3 (MP3, AIFF, WAV)
        from mutagen.id3 import APIC, COMM

        raw.tags.delall("COMM")
        if comment:
            raw.tags.add(COMM(encoding=3, lang="eng", desc="", text=comment))
        if cover or remove_cover:
            raw.tags.delall("APIC")
        if cover:
            raw.tags.add(APIC(encoding=3, mime=mime, type=3, desc="Cover", data=cover))
    elif raw.__class__.__name__ in ("MP4",):
        from mutagen.mp4 import MP4Cover

        if comment:
            raw.tags["\xa9cmt"] = [comment]
        else:
            raw.tags.pop("\xa9cmt", None)
        if cover or remove_cover:
            raw.tags.pop("covr", None)
        if cover:
            raw.tags["covr"] = [MP4Cover(cover, MP4Cover.FORMAT_PNG if mime == "image/png" else MP4Cover.FORMAT_JPEG)]
    elif raw.__class__.__name__ == "FLAC":
        from mutagen.flac import Picture

        if comment:
            raw["comment"] = comment
        elif "comment" in raw:
            del raw["comment"]
        if cover or remove_cover:
            raw.clear_pictures()
        if cover:
            pic = Picture()
            pic.type, pic.mime, pic.data = 3, mime, cover
            raw.add_picture(pic)
    elif raw.tags is not None and hasattr(raw.tags, "keys"):  # Vorbis comments (OGG, OPUS)
        from mutagen.flac import Picture

        if comment:
            raw.tags["comment"] = [comment]
        elif "comment" in raw.tags:
            del raw.tags["comment"]
        if cover or remove_cover:
            raw.tags.pop("metadata_block_picture", None)
        if cover:
            pic = Picture()
            pic.type, pic.mime, pic.data = 3, mime, cover
            raw.tags["metadata_block_picture"] = [base64.b64encode(pic.write()).decode()]
    raw.save()


def _tag_session(tok: str) -> Path:
    if not re.fullmatch(r"[\w-]{10,30}", tok):
        abort(404)
    d = TAG_DIR / tok
    if not d.is_dir() or (d / ".owner").read_text() != owner():
        raise ToolError("This session expired. Please add the files again.")
    return d


@bp.post("/api/x/audio-tag-editor/open")
@api
def tags_open():
    ups = uploads()
    if not ups:
        raise ToolError("Please choose at least one file.")
    for d in TAG_DIR.glob("*") if TAG_DIR.is_dir() else []:
        if time.time() - d.stat().st_mtime > 3 * 3600:
            shutil.rmtree(d, ignore_errors=True)
    tok = secrets.token_urlsafe(12)
    d = TAG_DIR / tok
    d.mkdir(parents=True)
    (d / ".owner").write_text(owner())
    out = []
    try:
        used = set()
        for up in ups[:300]:
            name = Path(up.filename.replace("\\", "/")).name
            base, n = name, 2
            while name.lower() in used:
                name = f"{Path(base).stem} ({n}){Path(base).suffix}"
                n += 1
            used.add(name.lower())
            up.filename = name
            p = save_upload(up, d / "f", TAG_EXT)
            out.append(read_tags(p))
    except Exception:
        shutil.rmtree(d, ignore_errors=True)
        raise
    return jsonify(token=tok, files=out)


@bp.post("/api/x/audio-tag-editor/<tok>/save")
@api
def tags_save(tok: str):
    d = _tag_session(tok)
    edits = json.loads(request.form.get("files", "[]"))
    covers = {}
    for up in uploads("cover"):
        covers[up.filename] = up.read()
    for e in edits:
        p = d / "f" / Path(str(e.get("name", ""))).name
        if not p.is_file():
            continue
        cover = covers.get(e.get("cover_key", "")) if e.get("cover_key") else None
        write_tags(p, e.get("tags", {}), cover, bool(e.get("remove_cover")))
        newname = re.sub(r'[\\/:*?"<>|]+', "_", str(e.get("rename") or "").strip())
        if newname and newname != p.name:
            if not newname.lower().endswith(p.suffix.lower()):
                newname += p.suffix
            target = p.with_name(newname)
            if not target.exists():
                p.rename(target)
    files = sorted((d / "f").iterdir())
    if len(files) == 1:
        return send_file(files[0], as_attachment=True, download_name=files[0].name)
    import zipfile

    z = d / "tagged.zip"
    with zipfile.ZipFile(z, "w", zipfile.ZIP_STORED) as zf:
        for f in files:
            zf.write(f, f.name)
    return send_file(z, as_attachment=True, download_name="tagged.zip")


# ---------------------------------------------------------------------------
# PDF form filler
# ---------------------------------------------------------------------------
FORM_DIR = Path(tempfile.gettempdir()) / "localwow-forms"


def _form_session(tok: str) -> Path:
    if not re.fullmatch(r"[\w-]{10,30}", tok):
        abort(404)
    d = FORM_DIR / tok
    if not (d / "in.pdf").is_file() or (d / ".owner").read_text() != owner():
        raise ToolError("This session expired. Please add the files again.")
    return d


@bp.post("/api/x/pdf-form-filler/open")
@api
def form_open():
    import pymupdf

    ups = uploads("file")
    if not ups:
        raise ToolError("Please choose at least one file.")
    for old in FORM_DIR.glob("*") if FORM_DIR.is_dir() else []:
        if time.time() - old.stat().st_mtime > 3 * 3600:
            shutil.rmtree(old, ignore_errors=True)
    tok = secrets.token_urlsafe(12)
    d = FORM_DIR / tok
    d.mkdir(parents=True)
    (d / ".owner").write_text(owner())
    p = save_upload(ups[0], d / "up", [".pdf"])
    try:
        doc = pymupdf.open(p)
    except Exception:  # noqa: BLE001
        shutil.rmtree(d, ignore_errors=True)
        raise ToolError(f"{p.name} could not be read as a PDF.")
    if doc.needs_pass and not doc.authenticate(request.form.get("password", "")):
        shutil.rmtree(d, ignore_errors=True)
        raise ToolError(f"{p.name} is password protected.")
    pages, fields = [], []
    for page in doc:
        pages.append({"w": page.rect.width, "h": page.rect.height})
        for w in page.widgets() or []:
            r = w.rect
            fields.append({"page": page.number, "name": w.field_name, "label": w.field_label or "", "type": w.field_type_string,
                           "value": w.field_value if not isinstance(w.field_value, bool) else ("on" if w.field_value else ""),
                           "on": w.on_state() if w.field_type in (pymupdf.PDF_WIDGET_TYPE_CHECKBOX, pymupdf.PDF_WIDGET_TYPE_RADIOBUTTON) else None,
                           "choices": [c if isinstance(c, str) else c[1] for c in (w.choice_values or [])],
                           "rect": [r.x0, r.y0, r.x1, r.y1], "readonly": bool(w.field_flags & 1), "xref": w.xref,
                           "multiline": bool(w.field_flags & 4096), "maxlen": w.text_maxlen or 0, "font_size": w.text_fontsize or 0})
    doc.save(d / "in.pdf")
    doc.close()
    (d / "name").write_text(p.stem)
    return jsonify(token=tok, name=p.name, pages=pages, fields=fields)


@bp.get("/api/x/pdf-form-filler/<tok>/page/<int:n>.png")
def form_page(tok: str, n: int):
    import pymupdf

    try:
        d = _form_session(tok)
    except ToolError:
        abort(404)
    with pymupdf.open(d / "in.pdf") as doc:
        if not 0 <= n < doc.page_count:
            abort(404)
        page = doc[n]
        # draw the page without the form widgets; the browser puts real inputs on top
        pix = page.get_pixmap(dpi=110, annots=False)
    return pix.tobytes("png"), 200, {"Content-Type": "image/png", "Cache-Control": "private, max-age=3600"}


@bp.post("/api/x/pdf-form-filler/<tok>/fill")
@api
def form_fill(tok: str):
    import pymupdf

    d = _form_session(tok)
    values = json.loads(request.form.get("values", "{}"))
    flatten = request.form.get("flatten") == "on"
    doc = pymupdf.open(d / "in.pdf")
    for page in doc:
        for w in page.widgets() or []:
            key = str(w.xref)
            if key not in values or w.field_flags & 1:
                continue
            v = values[key]
            if w.field_type in (pymupdf.PDF_WIDGET_TYPE_CHECKBOX, pymupdf.PDF_WIDGET_TYPE_RADIOBUTTON):
                w.field_value = w.on_state() if v in (True, "on", "true", w.on_state()) else False
            else:
                w.field_value = str(v)
            w.update()
    if flatten:
        try:
            doc.bake(annots=False, widgets=True)
        except AttributeError:
            pass
    name = (d / "name").read_text()
    out = d / "filled.pdf"
    doc.save(out, garbage=3, deflate=True)
    doc.close()
    return send_file(out, as_attachment=True, download_name=f"{name} (filled).pdf")


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
register(Tool("batch-watermark", "Batch Watermark", "image", "Add a text or logo watermark to many photos at once",
              RASTER, batch_watermark, group="Edit", icon="stamp",
              long_description="Text or your logo, in a corner, centered or tiled across the image, with opacity and rotation.",
              options=[Option("kind", "Watermark", default="text", choices=[("text", "Text"), ("logo", "Logo image")]),
                       Option("text", "Text", type="text", default="© My Name", show_if=("kind", "text")),
                       Option("color", "Text color", type="color", default="#ffffff", show_if=("kind", "text")),
                       Option("logo", "Logo (PNG with transparency works best)", type="file", accept=[".png", ".webp", ".svg", ".jpg", ".jpeg"], show_if=("kind", "logo")),
                       Option("position", "Position", default="br", choices=POSITIONS),
                       Option("size", "Size in % of the image width", type="number", default=20, min=2),
                       Option("opacity", "Opacity in %", type="number", default=60, min=5),
                       Option("rotate", "Rotation", default="0", choices=[("0", "None"), ("30", "30°"), ("45", "45°"), ("-30", "-30°"), ("-45", "-45°"), ("90", "90°")]),
                       Option("margin", "Distance from the edge in %", type="number", default=3, min=0)]))

register(Tool("video-thumbnails", "Video Thumbnail Grid", "video", "Make a contact sheet of stills from a video",
              ALL_VIDEO, thumbnail_grid, group="Edit", icon="grid", formats=("Video", "JPG"),
              long_description="Evenly spaced frames in a grid with timestamps and a header with length, resolution and codecs.",
              options=[Option("cols", "Columns", type="number", default=4, min=1), Option("rows", "Rows", type="number", default=4, min=1),
                       Option("width", "Width in pixels", type="number", default=1600, min=640),
                       Option("timestamps", "Show timestamps", type="checkbox", default=True),
                       Option("header", "Header with file details", type="checkbox", default=True),
                       Option("bg", "Background", type="color", default="#202020"),
                       Option("format", "Save as", default="jpg", choices=[("jpg", "JPG"), ("png", "PNG")])]))

register(Tool("slideshow-video", "Slideshow to Video", "video", "Turn photos into an MP4 slideshow with music",
              RASTER, slideshow, group="Create", icon="video", formats=("Images", "MP4"),
              long_description="Pick the time per photo, a transition and optional background music. Drag the photos into order.",
              options=[Option("seconds", "Seconds per photo", type="number", default=3, min=1),
                       Option("transition", "Transition", default="fade", choices=[("fade", "Fade"), ("fadeblack", "Fade through black"), ("slideleft", "Slide"),
                                                                                   ("circleopen", "Circle"), ("dissolve", "Dissolve"), ("none", "None")]),
                       Option("resolution", "Size", default="1080p", choices=[("1080p", "Full HD 1920×1080"), ("720p", "HD 1280×720"), ("4k", "4K 3840×2160"),
                                                                             ("square", "Square 1080×1080"), ("vertical", "Vertical 1080×1920")]),
                       Option("fit", "Photos that don't fit", default="blur", choices=[("blur", "Blurred background"), ("fit", "Bars in a color"), ("fill", "Crop to fill")]),
                       Option("bg", "Bar color", type="color", default="#000000", show_if=("fit", "fit")),
                       Option("audio", "Background music (optional)", type="file", accept=ALL_AUDIO)]))

register(Tool("audiobook-maker", "Audiobook Maker", "audio", "Merge audio files into one M4B audiobook with chapters",
              ALL_AUDIO, audiobook, group="Create", icon="book", formats=("MP3", "M4B"),
              long_description="Each file becomes a chapter. Add a title, author and cover; audiobook apps show the chapters.",
              options=[Option("title", "Title", type="text", default=""), Option("author", "Author", type="text", default=""),
                       Option("chapters", "Chapter names", default="names", choices=[("names", "From the file names"), ("tags", "From the title tags"), ("number", "Chapter 1, 2, 3 …")]),
                       Option("sort", "Sort files by name (1, 2, 10)", type="checkbox", default=True),
                       Option("bitrate", "Quality", default="96k", choices=[("64k", "64 kbit/s (speech, small)"), ("96k", "96 kbit/s"), ("128k", "128 kbit/s"), ("192k", "192 kbit/s (music)")]),
                       Option("stereo", "Stereo", type="checkbox", default=False),
                       Option("cover", "Cover image (optional)", type="file", accept=[".jpg", ".jpeg", ".png"])]))

for slug, name, cat, group, icon, desc, long in [
    ("audio-tag-editor", "Audio Tag Editor (ID3)", "audio", "Edit", "music", "Edit title, artist, album, track numbers and cover art",
     "MP3, FLAC, M4A, OGG and more. Edit many files at once, fill tags from file names and rename files from tags."),
    ("pdf-form-filler", "PDF Form Filler", "pdf", "Edit & sign", "edit", "Fill in PDF forms right on the page",
     "Text fields, checkboxes, radio buttons and lists. Optionally flatten the form so it can't be changed."),
    ("photo-deduplicator", "Photo Deduplicator", "image", "Organize", "layers", "Find duplicate and near-identical photos",
     "Compares what the photos look like, so resized or re-saved copies are found too. Runs in your browser; download the keepers as a ZIP."),
    ("exif-renamer", "EXIF Photo Renamer", "image", "Organize", "calendar", "Rename photos by the date they were taken",
     "e.g. 2026-12-18_14-05-33.jpg from the camera's EXIF date. Runs in your browser; download as a ZIP."),
    ("subtitle-sync", "Subtitle Sync & Shift", "video", "Edit", "clock", "Shift or stretch SRT and VTT subtitles to match the video",
     "Move all subtitles earlier or later, fix drift with two sync points, or convert between frame rates and SRT ⇄ VTT."),
    ("ebook-reader", "E-Book Reader", "text", "Read", "book", "Read EPUB e-books in the browser",
     "Table of contents, font size, light, sepia and dark themes. Remembers where you stopped. Nothing is uploaded."),
    ("markdown-slides", "Markdown to Slides", "text", "Write", "slides", "Write slides in Markdown and present them",
     "Separate slides with ---. Themes, presenter mode with the arrow keys, export as a single HTML file or PDF."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
