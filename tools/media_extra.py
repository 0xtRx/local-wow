"""Batch 5 media and document tools: GIF maker from images, audio waveform video (for podcasts)
and PDF compare with highlighted differences."""
from __future__ import annotations

import difflib
import io
import json
import re
import secrets
import shutil
import tempfile
import time
import zipfile
from pathlib import Path

from flask import Blueprint, abort, jsonify, request, send_file
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

from .converters import out_path
from .image_tools import RASTER, load
from .media_tools import font, hex_rgb
from .registry import Option, Tool, ToolError, register
from .video_tools import ALL_AUDIO, Media, ffmpeg
from .webutil import api, owner, save_upload, uploads

bp = Blueprint("media_extra", __name__)


# ---------------------------------------------------------------------------
# GIF maker
# ---------------------------------------------------------------------------
def gif_maker(files, opts, outdir):
    imgs = [f for f in files if f.suffix.lower() in RASTER]
    if len(imgs) < 2:
        raise ToolError("Add at least two pictures.")
    if opts.get("order") == "name":
        imgs.sort(key=lambda p: [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", p.name)])
    frames = [ImageOps.exif_transpose(load(f).first).convert("RGBA") for f in imgs[:500]]
    w = int(opts.get("width") or 0)
    W, H = frames[0].size
    if w and W > w:
        W, H = w, round(H * w / W)
    fit = opts.get("fit", "contain")
    bg = hex_rgb(opts.get("bg"), (255, 255, 255)) + (255,)
    out = []
    for im in frames:
        if im.size != (W, H):
            if fit == "cover":
                im = ImageOps.fit(im, (W, H), Image.LANCZOS)
            else:
                small = ImageOps.contain(im, (W, H), Image.LANCZOS)
                canvas = Image.new("RGBA", (W, H), bg)
                canvas.alpha_composite(small, ((W - small.width) // 2, (H - small.height) // 2))
                im = canvas
        out.append(im)
    if opts.get("boomerang"):
        out = out + out[-2:0:-1]
    delay = max(20, min(int(opts.get("delay") or 500), 20000))
    loop = {"forever": 0, "once": 1, "3": 3}.get(opts.get("loop", "forever"), 0)
    fmt = opts.get("format", "gif")
    if fmt == "mp4":
        tmp = Path(tempfile.mkdtemp(prefix="localwow-gif-"))
        try:
            for i, im in enumerate(out):
                flat = Image.new("RGB", im.size, bg[:3])
                flat.paste(im, mask=im.split()[3])
                flat.save(tmp / f"{i:05d}.png")
            dest = out_path(outdir, "animation", ".mp4")
            ffmpeg("-framerate", f"{1000 / delay:.4f}", "-i", tmp / "%05d.png", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
                   "-r", "30", "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", dest)
            return [dest]
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    if fmt == "gif":
        # one shared palette keeps colors steady between frames
        flat = []
        for im in out:
            f = Image.new("RGB", im.size, bg[:3])
            f.paste(im, mask=im.split()[3])
            flat.append(f)
        sample = Image.new("RGB", (W, H * min(len(flat), 8)))
        for i, f in enumerate(flat[:8]):
            sample.paste(f, (0, H * i))
        pal = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
        q = [f.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG) for f in flat]
        dest = out_path(outdir, "animation", ".gif")
        q[0].save(dest, save_all=True, append_images=q[1:], duration=delay, loop=loop, optimize=False, disposal=1)
    elif fmt == "webp":
        dest = out_path(outdir, "animation", ".webp")
        out[0].save(dest, save_all=True, append_images=out[1:], duration=delay, loop=loop, quality=85)
    else:
        dest = out_path(outdir, "animation", ".png")
        out[0].save(dest, save_all=True, append_images=out[1:], duration=delay, loop=loop, format="PNG")
    return [dest]


# ---------------------------------------------------------------------------
# Audio waveform video
# ---------------------------------------------------------------------------
SIZES = {"square": (1080, 1080), "landscape": (1920, 1080), "vertical": (1080, 1920), "small": (1280, 720)}


def waveform_video(files, opts, outdir):
    audio = next((f for f in files if f.suffix.lower() in ALL_AUDIO or f.suffix.lower() in (".mp4", ".mkv", ".mov", ".webm")), None)
    if not audio:
        raise ToolError("Please add an audio file.")
    m = Media(audio)
    if not m.acodec:
        raise ToolError(f"{audio.name} has no audio.")
    W, H = SIZES.get(opts.get("size"), SIZES["square"])
    color = opts.get("color") or "#9bc139"
    bgc = hex_rgb(opts.get("bg"), (32, 32, 32))
    tmp = Path(tempfile.mkdtemp(prefix="localwow-wave-"))
    try:
        if opts.get("image"):
            src = ImageOps.exif_transpose(Image.open(opts["image"])).convert("RGB")
            bg = ImageOps.fit(src, (W, H), Image.LANCZOS)
            if opts.get("blur", True):
                bg = bg.filter(ImageFilter.GaussianBlur(max(W, H) // 40))
                bg = Image.blend(bg, Image.new("RGB", (W, H), (0, 0, 0)), 0.35)
                cover = ImageOps.fit(src, (int(min(W, H) * 0.42),) * 2, Image.LANCZOS)
                bg.paste(cover, ((W - cover.width) // 2, int(H * 0.12)))
        else:
            bg = Image.new("RGB", (W, H), bgc)
        d = ImageDraw.Draw(bg)
        title, sub = (opts.get("title") or "").strip(), (opts.get("subtitle") or "").strip()
        has_cover = bool(opts.get("image")) and opts.get("blur", True)
        ty = int(H * 0.12) + int(min(W, H) * 0.42) + int(H * 0.04) if has_cover else int(H * 0.2)
        for text, size, alpha in ((title, int(min(W, H) * 0.06), 255), (sub, int(min(W, H) * 0.035), 210)):
            if not text:
                continue
            f = font(size, bold=alpha == 255)
            while d.textlength(text, font=f) > W * 0.88 and size > 14:
                size -= 2
                f = font(size, bold=alpha == 255)
            tw = d.textlength(text, font=f)
            d.text(((W - tw) / 2, ty), text, font=f, fill=(255, 255, 255) if sum(bgc) < 380 or opts.get("image") else (20, 20, 20))
            ty += int(size * 1.35)
        bg_path = tmp / "bg.png"
        bg.save(bg_path)
        wh = int(H * 0.22)
        wy = H - wh - int(H * 0.1) if has_cover or title else (H - wh) // 2
        style = opts.get("style", "wave")
        hexc = color.lstrip("#")
        if style == "bars":
            vis = f"showfreqs=s={int(W * 0.8)}x{wh}:mode=bar:ascale=sqrt:fscale=log:win_size=2048:colors=0x{hexc}"
        elif style == "line":
            vis = f"showwaves=s={int(W * 0.8)}x{wh}:mode=p2p:rate=25:scale=sqrt:colors=0x{hexc}:draw=full"
        else:
            vis = f"showwaves=s={int(W * 0.8)}x{wh}:mode=cline:rate=25:scale=sqrt:colors=0x{hexc}:draw=full"
        ph = max(6, H // 120)
        if opts.get("progress", True) and m.duration:
            fc = (f"color=c=0x{hexc}:s={W}x{ph}:r=25[pb];[0:v]format=rgb24[bg0];"
                  f"[bg0][pb]overlay=x='-w+w*t/{m.duration:.3f}':y={H - ph}[bgp];")
        else:
            fc = "[0:v]format=rgb24[bgp];"
        fc += f"[1:a]{vis},format=rgba[wv];[bgp][wv]overlay=x=(W-w)/2:y={wy}:shortest=1,format=yuv420p[v]"
        dest = out_path(outdir, audio.stem, ".mp4")
        ffmpeg("-loop", "1", "-framerate", "25", "-i", bg_path, "-i", audio, "-filter_complex", fc, "-map", "[v]", "-map", "1:a:0",
               "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "23", "-r", "25",
               "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", dest)
        return [dest]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------------------
# PDF compare
# ---------------------------------------------------------------------------
CMP_DIR = Path(tempfile.gettempdir()) / "localwow-pdfcompare"


def _words(doc) -> list[tuple[str, int, tuple]]:
    out = []
    for pno, page in enumerate(doc):
        w, h = page.rect.width, page.rect.height
        for x0, y0, x1, y1, text, *_ in page.get_text("words", sort=True):
            out.append((text, pno, (x0 / w, y0 / h, x1 / w, y1 / h)))
            if len(out) > 300_000:
                raise ToolError("These PDFs are too long to compare here (300,000 words at most).")
    return out


def compare_docs(a, b) -> dict:
    wa, wb = _words(a), _words(b)
    norm = lambda s: re.sub(r"[\u00ad\u200b]", "", s)  # noqa: E731
    sm = difflib.SequenceMatcher(None, [norm(w[0]) for w in wa], [norm(w[0]) for w in wb], autojunk=False)
    marks_a: dict[int, list] = {}
    marks_b: dict[int, list] = {}
    changes = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        for w in wa[i1:i2]:
            marks_a.setdefault(w[1], []).append({"r": w[2], "k": "del" if tag == "delete" else "chg"})
        for w in wb[j1:j2]:
            marks_b.setdefault(w[1], []).append({"r": w[2], "k": "add" if tag == "insert" else "chg"})
        changes.append({"type": {"replace": "changed", "delete": "removed", "insert": "added"}[tag],
                        "old": " ".join(w[0] for w in wa[i1:i2])[:400], "new": " ".join(w[0] for w in wb[j1:j2])[:400],
                        "page_a": wa[i1][1] + 1 if i2 > i1 else (wa[i1 - 1][1] + 1 if i1 else 1),
                        "page_b": wb[j1][1] + 1 if j2 > j1 else (wb[j1 - 1][1] + 1 if j1 else 1),
                        "ctx_before": " ".join(w[0] for w in wa[max(0, i1 - 6):i1])[-120:],
                        "ctx_after": " ".join(w[0] for w in wa[i2:i2 + 6])[:120]})
    # merge neighbouring word boxes on one line into one highlight
    def merge(marks):
        out = {}
        for p, lst in marks.items():
            lst.sort(key=lambda m: (round(m["r"][1], 3), m["r"][0]))
            merged = []
            for m in lst:
                if merged and merged[-1]["k"] == m["k"] and abs(merged[-1]["r"][1] - m["r"][1]) < 0.004 and m["r"][0] - merged[-1]["r"][2] < 0.03:
                    r = merged[-1]["r"]
                    merged[-1]["r"] = (r[0], min(r[1], m["r"][1]), max(r[2], m["r"][2]), max(r[3], m["r"][3]))
                else:
                    merged.append({"r": tuple(m["r"]), "k": m["k"]})
            out[p] = merged
        return out
    return {"pages_a": len(a), "pages_b": len(b), "words_a": len(wa), "words_b": len(wb), "changes": changes,
            "marks_a": merge(marks_a), "marks_b": merge(marks_b), "same": not changes, "text": bool(wa or wb)}


def _session(tok: str) -> Path:
    if not re.fullmatch(r"[\w-]{10,30}", tok):
        abort(404)
    d = CMP_DIR / tok
    if not (d / "a.pdf").exists() or (d / ".owner").read_text() != owner():
        abort(404)
    return d


@bp.post("/api/x/pdf-compare/open")
@api
def cmp_open():
    import pymupdf

    a, b = uploads("a"), uploads("b")
    if not a or not b:
        raise ToolError("Please choose both PDF files.")
    for old in CMP_DIR.glob("*") if CMP_DIR.is_dir() else []:
        if time.time() - old.stat().st_mtime > 3 * 3600:
            shutil.rmtree(old, ignore_errors=True)
    tok = secrets.token_urlsafe(12)
    d = CMP_DIR / tok
    d.mkdir(parents=True)
    (d / ".owner").write_text(owner())
    try:
        pa, pb = save_upload(a[0], d / "ua", [".pdf"]), save_upload(b[0], d / "ub", [".pdf"])
        shutil.move(str(pa), d / "a.pdf")
        shutil.move(str(pb), d / "b.pdf")
        try:
            da, db = pymupdf.open(d / "a.pdf"), pymupdf.open(d / "b.pdf")
        except Exception:  # noqa: BLE001
            raise ToolError("One of the files is not a readable PDF.")
        if da.needs_pass or db.needs_pass:
            raise ToolError("Password-protected PDFs can't be compared. Use Unlock PDF first.")
        res = compare_docs(da, db)
        res.update(token=tok, name_a=pa.name, name_b=pb.name,
                   sizes_a=[(p.rect.width, p.rect.height) for p in da], sizes_b=[(p.rect.width, p.rect.height) for p in db])
        (d / "result.json").write_text(json.dumps(res))
        return jsonify(res)
    except Exception:
        shutil.rmtree(d, ignore_errors=True)
        raise


@bp.get("/api/x/pdf-compare/<tok>/<side>/<int:n>.png")
def cmp_page(tok: str, side: str, n: int):
    import pymupdf

    d = _session(tok)
    if side not in ("a", "b", "diff"):
        abort(404)
    zoom = max(0.5, min(float(request.args.get("zoom", 1.4)), 3))

    def render(s):
        doc = pymupdf.open(d / f"{s}.pdf")
        if n >= len(doc):
            return None
        pix = doc[n].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        return Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    if side == "diff":
        ia, ib = render("a"), render("b")
        if ia is None and ib is None:
            abort(404)
        ia = ia or Image.new("RGB", ib.size, "white")
        ib = ib or Image.new("RGB", ia.size, "white")
        if ib.size != ia.size:
            ib = ib.resize(ia.size)
        diff = ImageChops.difference(ia, ib).convert("L").point(lambda v: 255 if v > 40 else 0)
        diff = diff.filter(ImageFilter.MaxFilter(5))
        base = Image.blend(ia.convert("L").convert("RGB"), Image.new("RGB", ia.size, "white"), 0.55)
        base.paste(Image.new("RGB", ia.size, (230, 40, 130)), mask=diff)
        im = base
    else:
        im = render(side)
        if im is None:
            abort(404)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    buf.seek(0)
    return send_file(buf, mimetype="image/png", max_age=600)


@bp.get("/api/x/pdf-compare/<tok>/marked.zip")
def cmp_marked(tok: str):
    import pymupdf

    d = _session(tok)
    res = json.loads((d / "result.json").read_text())
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for side, marks, name in (("a", res["marks_a"], res["name_a"]), ("b", res["marks_b"], res["name_b"])):
            doc = pymupdf.open(d / f"{side}.pdf")
            for p, lst in marks.items():
                page = doc[int(p)]
                W, H = page.rect.width, page.rect.height
                for m in lst:
                    r = m["r"]
                    annot = page.add_highlight_annot(pymupdf.Rect(r[0] * W, r[1] * H, r[2] * W, r[3] * H))
                    annot.set_colors(stroke={"del": (1, .45, .45), "add": (.45, .9, .5), "chg": (1, .85, .3)}[m["k"]])
                    annot.update()
            z.writestr(f"{Path(name).stem} (marked).pdf", doc.tobytes(garbage=3, deflate=True))
            doc.close()
    buf.seek(0)
    return send_file(buf, mimetype="application/zip", as_attachment=True, download_name="compared PDFs.zip")


# ---------------------------------------------------------------------------
register(Tool("gif-maker", "GIF Maker", "image", "Turn photos into an animated GIF", RASTER, gif_maker, group="Create", icon="image",
              formats=("Images", "GIF"), multiple=True,
              long_description="Drag the pictures into order, set the speed and size. Also as animated WebP, APNG or MP4. Boomerang plays forward and back.",
              options=[Option("delay", "Time per picture (milliseconds)", type="number", default=500, min=20),
                       Option("width", "Width", default="480", choices=[("0", "Original size"), ("1080", "1080 px"), ("800", "800 px"), ("480", "480 px"), ("320", "320 px")]),
                       Option("fit", "Pictures with another size", default="contain", choices=[("contain", "Fit with a background"), ("cover", "Crop to fill")]),
                       Option("bg", "Background", type="color", default="#ffffff", show_if=("fit", "contain")),
                       Option("loop", "Repeat", default="forever", choices=[("forever", "Forever"), ("3", "3 times"), ("once", "Once")]),
                       Option("order", "Order", default="upload", choices=[("upload", "As arranged"), ("name", "By file name")]),
                       Option("boomerang", "Boomerang (forward and back)", type="checkbox", default=False),
                       Option("format", "Format", default="gif", choices=[("gif", "GIF"), ("webp", "Animated WebP (smaller)"), ("apng", "APNG"), ("mp4", "MP4 video")])]))

register(Tool("waveform-video", "Audio Waveform Video", "audio", "Turn a podcast or song into a video with a moving waveform",
              ALL_AUDIO, waveform_video, group="Create", icon="video", formats=("MP3", "MP4"), multiple=False,
              long_description="For YouTube, Instagram or a website: cover picture, title and an animated waveform or bars, with a progress bar.",
              options=[Option("title", "Title", type="text", default=""), Option("subtitle", "Subtitle (e.g. episode)", type="text", default=""),
                       Option("style", "Style", default="wave", choices=[("wave", "Waveform"), ("line", "Thin line"), ("bars", "Frequency bars")]),
                       Option("size", "Size", default="square", choices=[("square", "Square 1080×1080"), ("landscape", "Full HD 1920×1080"),
                                                                         ("small", "HD 1280×720 (faster)"), ("vertical", "Vertical 1080×1920")]),
                       Option("color", "Wave color", type="color", default="#9bc139"),
                       Option("bg", "Background color", type="color", default="#202020"),
                       Option("image", "Cover picture (optional)", type="file", accept=[".jpg", ".jpeg", ".png", ".webp"]),
                       Option("blur", "Blurred cover in the background", type="checkbox", default=True),
                       Option("progress", "Progress bar", type="checkbox", default=True)]))

register(Tool("pdf-compare", "Compare PDF", "pdf", "Compare two PDFs and see what changed", [], handler=None, group="Optimize & extract",
              icon="pdf", page="app", needs_files=False, multiple=False,
              long_description="Changed, added and removed words are highlighted side by side, with a list of all changes. A pixel view finds changes in scans and pictures."))
