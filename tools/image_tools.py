"""Image tools: format conversion and server-side edits (Pillow).

Interactive tools (crop, add text, collage, profile photo, chart) run in the
browser; they are registered at the bottom with page="app".
"""
from __future__ import annotations

import io
import json
import math
from pathlib import Path
from typing import Any

from PIL import ExifTags, Image, ImageChops, ImageDraw, ImageFilter, ImageOps, ImageSequence

from .converters import out_path
from .pdf_tools import find_libreoffice, libreoffice_convert
from .registry import Option, Tool, ToolError, register

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:  # HEIC input then simply fails with a clear message
    pass

Image.MAX_IMAGE_PIXELS = 300_000_000  # allow big photos, still guard against bombs

I = "image"

FORMATS: dict[str, list[str]] = {
    "JPG": [".jpg", ".jpeg", ".jfif"],
    "PNG": [".png"],
    "WEBP": [".webp"],
    "GIF": [".gif"],
    "TIFF": [".tif", ".tiff"],
    "HEIC": [".heic", ".heif"],
    "AVIF": [".avif"],
    "BMP": [".bmp"],
    "PSD": [".psd"],
    "EPS": [".eps", ".ps"],
    "SVG": [".svg"],
}
ALL_IMAGES = sorted({e for k, v in FORMATS.items() for e in v})
RASTER = [e for k, v in FORMATS.items() if k not in ("EPS", "SVG", "PSD") for e in v]

# --------------------------------------------------------------------------
# Loading & saving
# --------------------------------------------------------------------------


class Frames:
    """One or more frames (animated GIF/WEBP/APNG, multi-page TIFF)."""

    def __init__(self, frames: list[Image.Image], durations: list[int] | None = None, info: dict | None = None):
        self.frames = frames
        self.durations = durations or [100] * len(frames)
        self.info = info or {}

    @property
    def first(self) -> Image.Image:
        return self.frames[0]


def load(path: Path, svg_scale: float = 2.0) -> Frames:
    ext = path.suffix.lower()
    try:
        if ext == ".svg":
            import pymupdf

            doc = pymupdf.open(path)
            pix = doc[0].get_pixmap(matrix=pymupdf.Matrix(svg_scale, svg_scale), alpha=True)
            return Frames([Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)])
        if ext == ".psd":
            from psd_tools import PSDImage

            return Frames([PSDImage.open(path).composite()])
        im = Image.open(path)
        if ext in (".eps", ".ps"):
            im.load(scale=2)
        frames, durations = [], []
        for fr in ImageSequence.Iterator(im):
            frames.append(fr.copy())
            durations.append(fr.info.get("duration", im.info.get("duration", 100)) or 100)
        info = {"exif": im.info.get("exif"), "icc_profile": im.info.get("icc_profile"), "dpi": im.info.get("dpi"),
                "loop": im.info.get("loop", 0)}
        frames = [ImageOps.exif_transpose(f) if len(frames) == 1 else f for f in frames]
        return Frames(frames, durations, info)
    except OSError as exc:
        if ext in (".eps", ".ps"):
            raise ToolError("EPS images need Ghostscript (free, ghostscript.com). Install it and try again.") from exc
        raise ToolError(f"Could not read {path.name} as an image.") from exc
    except Exception as exc:
        raise ToolError(f"Could not read {path.name} as an image.") from exc


def flatten(im: Image.Image, bg=(255, 255, 255)) -> Image.Image:
    """RGB image with transparency composited onto a background color."""
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        base = Image.new("RGB", im.size, bg)
        base.paste(im, mask=im.getchannel("A"))
        return base
    return im.convert("RGB")


def to_rgba(im: Image.Image) -> Image.Image:
    return im if im.mode == "RGBA" else im.convert("RGBA")


EXT = {"JPG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif", "TIFF": ".tiff", "AVIF": ".avif",
       "EPS": ".eps", "SVG": ".svg", "APNG": ".png", "BMP": ".bmp", "ICO": ".ico"}


def save(fr: Frames, fmt: str, dest: Path, quality: int = 90, keep_meta: bool = True) -> Path:
    animated = len(fr.frames) > 1
    im = fr.first
    meta = {}
    if keep_meta and fr.info.get("icc_profile"):
        meta["icc_profile"] = fr.info["icc_profile"]
    if fmt == "JPG":
        if keep_meta and fr.info.get("exif"):
            meta["exif"] = fr.info["exif"]
        flatten(im).save(dest, "JPEG", quality=quality, optimize=True, progressive=True, **meta)
    elif fmt == "PNG":
        (im if im.mode in ("RGBA", "RGB", "L", "LA", "P") else im.convert("RGBA")).save(dest, "PNG", optimize=True, **meta)
    elif fmt == "APNG":
        frames = [to_rgba(f) for f in fr.frames]
        frames[0].save(dest, "PNG", save_all=True, append_images=frames[1:], duration=fr.durations,
                       loop=fr.info.get("loop", 0), disposal=1)
    elif fmt == "WEBP":
        if animated:
            frames = [to_rgba(f) for f in fr.frames]
            frames[0].save(dest, "WEBP", save_all=True, append_images=frames[1:], duration=fr.durations,
                           loop=fr.info.get("loop", 0), quality=quality)
        else:
            to_rgba(im).save(dest, "WEBP", quality=quality, method=5, **meta)
    elif fmt == "GIF":
        if animated:
            frames = [f.convert("RGBA") for f in fr.frames]
            frames[0].save(dest, "GIF", save_all=True, append_images=frames[1:], duration=fr.durations,
                           loop=fr.info.get("loop", 0), disposal=2, optimize=True)
        else:
            im2 = to_rgba(im)
            alpha = im2.getchannel("A")
            p = im2.convert("RGB").quantize(255, method=Image.Quantize.MEDIANCUT)
            if alpha.getextrema()[0] < 128:
                mask = alpha.point(lambda a: 255 if a < 128 else 0)
                p.paste(255, mask=mask)
                p.save(dest, "GIF", transparency=255, optimize=True)
            else:
                p.save(dest, "GIF", optimize=True)
    elif fmt == "TIFF":
        frames = [f if f.mode in ("RGB", "RGBA", "L", "CMYK") else f.convert("RGBA") for f in fr.frames]
        frames[0].save(dest, "TIFF", save_all=len(frames) > 1, append_images=frames[1:], compression="tiff_deflate", **meta)
    elif fmt == "AVIF":
        to_rgba(im).save(dest, "AVIF", quality=quality, **meta) if im.mode in ("RGBA", "LA", "P") else \
            im.convert("RGB").save(dest, "AVIF", quality=quality, **meta)
    elif fmt == "BMP":
        flatten(im).save(dest, "BMP")
    elif fmt == "EPS":
        flatten(im).save(dest, "EPS")
    elif fmt == "SVG":
        trace_svg(im, dest)
    else:
        raise ToolError(f"Unknown output format {fmt}.")
    return dest


def trace_svg(im: Image.Image, dest: Path, mode: str = "color") -> None:
    """Vectorize a raster image (vtracer)."""
    try:
        import vtracer
    except ImportError as exc:
        raise ToolError("SVG output needs the 'vtracer' package (pip install vtracer).") from exc
    im = to_rgba(im)
    # Very large images make huge SVGs; trace at most ~1600px on the long side.
    k = min(1.0, 1600 / max(im.size))
    if k < 1:
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    if hasattr(vtracer, "Config"):  # vtracer 1.x
        cfg = vtracer.Config.bw() if mode == "bw" else vtracer.Config()
        svg = vtracer.convert_pixels(im.tobytes(), im.width, im.height, cfg)
    else:  # vtracer 0.6.x
        svg = vtracer.convert_pixels_to_svg(list(im.getdata()), size=im.size, colormode="binary" if mode == "bw" else "color",
                                            filter_speckle=4, color_precision=6, layer_difference=16, mode="spline")
    dest.write_text(svg, encoding="utf-8")


# --------------------------------------------------------------------------
# Format conversion
# --------------------------------------------------------------------------


def converter(target: str):
    def handler(files, opts, outdir):
        outputs = []
        q = int(opts.get("quality") or 90)
        for f in files:
            fr = load(f)
            fmt = opts.get("format", target) or target
            if fmt in ("JPG", "PNG", "AVIF", "BMP", "EPS", "SVG") and len(fr.frames) > 1:
                if opts.get("frames") == "all":
                    for k, frame in enumerate(fr.frames):
                        outputs.append(save(Frames([frame], info=fr.info), fmt, out_path(outdir, f"{f.stem}_frame{k + 1:03d}", EXT[fmt]), q))
                    continue
                fr = Frames([fr.first], info=fr.info)
            if fmt == "APNG" and len(fr.frames) == 1:
                fmt = "PNG"
            if fmt == "SVG" and opts.get("trace") == "bw":
                dest = out_path(outdir, f.stem, ".svg")
                trace_svg(fr.first, dest, "bw")
                outputs.append(dest)
                continue
            outputs.append(save(fr, fmt, out_path(outdir, f.stem, EXT[fmt]), q, keep_meta=not opts.get("strip")))
        return outputs
    return handler


def quality_opt(default=90):
    return Option("quality", "Quality", type="number", default=default, min=1)


# --------------------------------------------------------------------------
# Edits
# --------------------------------------------------------------------------


def out_fmt(f: Path, fr: Frames, want: str = "same") -> str:
    if want != "same":
        return want
    return {".jpg": "JPG", ".jpeg": "JPG", ".jfif": "JPG", ".png": "PNG", ".webp": "WEBP", ".gif": "GIF",
            ".tif": "TIFF", ".tiff": "TIFF", ".avif": "AVIF", ".bmp": "BMP"}.get(f.suffix.lower(), "PNG")


def map_frames(fr: Frames, fn) -> Frames:
    return Frames([fn(f) for f in fr.frames], fr.durations, fr.info)


def edit_tool(fn, suffix: str, force_png: bool = False):
    """Wrap a per-image function (Image, opts) -> Image into a tool handler."""
    def handler(files, opts, outdir):
        outputs = []
        for f in files:
            fr = load(f)
            res = map_frames(fr, lambda im: fn(im, opts))
            fmt = "PNG" if force_png else out_fmt(f, fr, opts.get("format", "same"))
            if fmt in ("JPG", "BMP") and res.first.mode in ("RGBA", "LA"):
                fmt = "PNG"  # keep transparency
            outputs.append(save(res, fmt, out_path(outdir, f"{f.stem}{suffix}", EXT[fmt]), int(opts.get("quality") or 90)))
        return outputs
    return handler


def compress_image(files, opts, outdir):
    level = opts["level"]
    q = {"low": 85, "medium": 72, "high": 55}[level]
    outputs = []
    for f in files:
        fr = load(f)
        max_side = opts.get("max_side") or 0
        if max_side:
            fr = map_frames(fr, lambda im: shrink(im, max_side))
        fmt = out_fmt(f, fr, opts.get("format", "same"))
        dest = out_path(outdir, f"{f.stem} (compressed)", EXT[fmt])
        if fmt == "PNG" and level != "low":
            im = fr.first
            colors = 256 if level == "medium" else 96
            if im.mode == "RGBA":
                im = im.quantize(colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
            else:
                im = im.convert("RGB").quantize(colors, method=Image.Quantize.MEDIANCUT)
            im.save(dest, "PNG", optimize=True)
        else:
            save(fr, fmt, dest, q, keep_meta=not opts["strip"])
        if dest.stat().st_size >= f.stat().st_size and fmt == out_fmt(f, fr):
            dest.write_bytes(f.read_bytes())  # never return a bigger file
        outputs.append(dest)
    return outputs


def shrink(im: Image.Image, max_side: int) -> Image.Image:
    if max(im.size) <= max_side:
        return im
    k = max_side / max(im.size)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def resize(im, o):
    w0, h0 = im.size
    if o["mode"] == "percent":
        k = o["percent"] / 100
        w, h = w0 * k, h0 * k
    elif o["mode"] == "max":
        k = o["width"] / max(w0, h0)
        w, h = w0 * k, h0 * k
    else:
        w, h = o.get("width") or 0, o.get("height") or 0
        if not w and not h:
            raise ToolError("Enter a width or a height.")
        if o["keep"]:
            if w and h:
                k = min(w / w0, h / h0)
                w, h = w0 * k, h0 * k
            elif w:
                h = h0 * w / w0
            else:
                w = w0 * h / h0
        else:
            w, h = w or w0, h or h0
    w, h = max(1, round(w)), max(1, round(h))
    if w * h > 200_000_000:
        raise ToolError("That size is too big.")
    return im.resize((w, h), Image.LANCZOS)


def flip_rotate(im, o):
    if o["flip"] in ("h", "both"):
        im = ImageOps.mirror(im)
    if o["flip"] in ("v", "both"):
        im = ImageOps.flip(im)
    rot = int(o["rotate"])
    if rot:
        im = im.rotate(-rot, expand=True)
    return im


def black_white(im, o):
    alpha = im.getchannel("A") if im.mode in ("RGBA", "LA") else None
    g = ImageOps.grayscale(im)
    if o["style"] == "bw":
        g = g.point(lambda v: 255 if v >= o["threshold"] else 0)
    elif o["style"] == "sepia":
        g = ImageOps.colorize(g, "#2b1d0e", "#f5e6c8", mid="#a0785a")
    elif o["style"] == "contrast":
        g = ImageOps.autocontrast(g, cutoff=1)
    if alpha is not None:
        g = g.convert("RGBA")
        g.putalpha(alpha)
    return g


def pixelate(im, o):
    block = max(2, o["size"])
    small = im.resize((max(1, im.width // block), max(1, im.height // block)), Image.BILINEAR)
    return small.resize(im.size, Image.NEAREST)


def add_border(im, o):
    w = o["width"]
    color = o["color"] or "#ffffff"
    radius = o["radius"]
    opaque = im.mode not in ("RGBA", "LA", "P") and not radius
    im = to_rgba(im)
    out = Image.new("RGBA", (im.width + 2 * w, im.height + 2 * w), color)
    out.paste(im, (w, w), im)
    if radius:
        mask = Image.new("L", out.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, out.width - 1, out.height - 1], radius=radius, fill=255)
        out.putalpha(ImageChops.multiply(out.getchannel("A"), mask))
    return out.convert("RGB") if opaque else out


def make_round(im, o):
    im = to_rgba(im)
    side = min(im.size)
    left, top = (im.width - side) // 2, (im.height - side) // 2
    im = im.crop((left, top, left + side, top + side))
    if o["shape"] == "rounded":
        r = side * o["radius"] // 100
        scale = 4
        mask = Image.new("L", (side * scale, side * scale), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, side * scale - 1, side * scale - 1], radius=r * scale, fill=255)
    else:
        scale = 4
        mask = Image.new("L", (side * scale, side * scale), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, side * scale - 1, side * scale - 1], fill=255)
    mask = mask.resize((side, side), Image.LANCZOS)
    out = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    out.paste(im, (0, 0), ImageChops.multiply(mask, im.getchannel("A")))
    ring = o.get("ring") or 0
    if ring:
        d = ImageDraw.Draw(out)
        if o["shape"] == "rounded":
            d.rounded_rectangle([ring // 2, ring // 2, side - ring // 2 - 1, side - ring // 2 - 1], radius=side * o["radius"] // 100,
                                outline=o["ring_color"] or "#9bc139", width=ring)
        else:
            d.ellipse([ring // 2, ring // 2, side - ring // 2 - 1, side - ring // 2 - 1], outline=o["ring_color"] or "#9bc139", width=ring)
    return out


def transparent_bg(im, o):
    im = to_rgba(im)
    if o["color_mode"] == "auto":
        corners = [im.getpixel((0, 0)), im.getpixel((im.width - 1, 0)), im.getpixel((0, im.height - 1)),
                   im.getpixel((im.width - 1, im.height - 1))]
        key = max(set(c[:3] for c in corners), key=lambda c: sum(1 for x in corners if x[:3] == c))
    else:
        h = (o.get("color") or "#ffffff").lstrip("#")
        key = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    tol = o["tolerance"] * 2.55  # percent -> 0..255 average channel difference
    diff = ImageChops.difference(im.convert("RGB"), Image.new("RGB", im.size, key))
    dist = diff.convert("L", (1 / 3, 1 / 3, 1 / 3, 0))
    soft = 12
    alpha = dist.point(lambda d: 0 if d <= tol else 255 if d >= tol + soft else int((d - tol) / soft * 255))
    if o["edges_only"]:
        # Only clear background connected to the border, so same-colored areas inside the subject stay.
        # Flood fill runs on a small copy of the mask (fast), then the result is scaled back up.
        k = min(1.0, 500 / max(im.size))
        small = alpha.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.BILINEAR)
        mask = small.point(lambda a: 255 if a < 128 else 0)
        seed = Image.new("L", (mask.width + 2, mask.height + 2), 255)
        seed.paste(mask, (1, 1))
        ImageDraw.floodfill(seed, (0, 0), 128, thresh=0)
        outside = seed.crop((1, 1, mask.width + 1, mask.height + 1)).point(lambda v: 255 if v == 128 else 0)
        outside = outside.resize(im.size, Image.BILINEAR).filter(ImageFilter.MaxFilter(3))
        alpha = ImageChops.lighter(alpha, ImageChops.invert(outside))
    if o["feather"]:
        alpha = alpha.filter(ImageFilter.GaussianBlur(0.8))
    out = im.copy()
    out.putalpha(ImageChops.multiply(alpha, im.getchannel("A")))
    return out


def split_image(files, opts, outdir):
    outputs = []
    rows, cols = opts["rows"], opts["cols"]
    for f in files:
        im = load(f).first
        fmt = out_fmt(f, Frames([im]), opts.get("format", "same"))
        tw, th = im.width / cols, im.height / rows
        for r in range(rows):
            for c in range(cols):
                tile = im.crop((round(c * tw), round(r * th), round((c + 1) * tw), round((r + 1) * th)))
                outputs.append(save(Frames([tile]), fmt, out_path(outdir, f"{f.stem}_r{r + 1}_c{c + 1}", EXT[fmt])))
    return outputs


def combine_images(files, opts, outdir):
    if len(files) < 2:
        raise ToolError("Add at least two images to combine.")
    ims = [to_rgba(load(f).first) for f in files]
    gap = opts["spacing"]
    bg = opts["background"] or "#ffffff"
    transparent = opts["transparent"]
    if opts["direction"] == "horizontal":
        h = max(i.height for i in ims) if not opts["same_size"] else min(i.height for i in ims)
        if opts["same_size"]:
            ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
        size = (sum(i.width for i in ims) + gap * (len(ims) + 1), h + 2 * gap)
        pos, x = [], gap
        for i in ims:
            pos.append((x, gap + (h - i.height) // 2))
            x += i.width + gap
    elif opts["direction"] == "vertical":
        w = max(i.width for i in ims) if not opts["same_size"] else min(i.width for i in ims)
        if opts["same_size"]:
            ims = [i.resize((w, round(i.height * w / i.width)), Image.LANCZOS) for i in ims]
        size = (w + 2 * gap, sum(i.height for i in ims) + gap * (len(ims) + 1))
        pos, y = [], gap
        for i in ims:
            pos.append((gap + (w - i.width) // 2, y))
            y += i.height + gap
    else:  # grid
        cols = opts["cols"] or math.ceil(math.sqrt(len(ims)))
        cw = min(i.width for i in ims)
        ims = [ImageOps.fit(i, (cw, cw), Image.LANCZOS) for i in ims]
        rows = math.ceil(len(ims) / cols)
        size = (cols * cw + gap * (cols + 1), rows * cw + gap * (rows + 1))
        pos = [(gap + (k % cols) * (cw + gap), gap + (k // cols) * (cw + gap)) for k in range(len(ims))]
    canvas = Image.new("RGBA", size, (0, 0, 0, 0) if transparent else bg)
    for i, p in zip(ims, pos):
        canvas.paste(i, p, i)
    fmt = opts.get("format", "PNG")
    return [save(Frames([canvas]), fmt, out_path(outdir, "combined", EXT[fmt]), 92)]


def strip_metadata(files, opts, outdir):
    outputs = []
    for f in files:
        fr = load(f)
        fmt = out_fmt(f, fr)
        clean = map_frames(fr, lambda im: im.copy())
        clean.info = {"loop": fr.info.get("loop", 0)}
        outputs.append(save(clean, fmt, out_path(outdir, f"{f.stem} (clean)", EXT[fmt]), 95, keep_meta=False))
    return outputs


def image_info(path: Path) -> dict[str, Any]:
    """Metadata for the View Metadata tool (JSON for the browser)."""
    im = Image.open(path)
    info: dict[str, Any] = {
        "File": {"Name": path.name, "Size": f"{path.stat().st_size / 1024:.1f} KB", "Format": im.format or path.suffix[1:].upper(),
                 "Dimensions": f"{im.width} × {im.height} px", "Megapixels": f"{im.width * im.height / 1e6:.2f}",
                 "Color mode": im.mode, "Frames": getattr(im, "n_frames", 1)},
    }
    if im.info.get("dpi"):
        info["File"]["DPI"] = " × ".join(str(round(float(d))) for d in im.info["dpi"])
    if im.info.get("icc_profile"):
        info["File"]["Color profile"] = "ICC embedded"
    exif = im.getexif()
    if exif:
        main = {}
        for k, v in exif.items():
            name = ExifTags.TAGS.get(k, str(k))
            main[name] = clean_val(v)
        for ifd_id, label in ((ExifTags.IFD.Exif, "Camera"), (ExifTags.IFD.GPSInfo, "GPS")):
            try:
                sub = exif.get_ifd(ifd_id)
            except Exception:
                sub = {}
            if sub:
                tags = ExifTags.GPSTAGS if label == "GPS" else ExifTags.TAGS
                info[label] = {tags.get(k, str(k)): clean_val(v) for k, v in sub.items()}
        main = {k: v for k, v in main.items() if k not in ("ExifOffset", "GPSInfo")}
        if main:
            info["EXIF"] = main
        gps = info.get("GPS")
        if gps and "GPSLatitude" in gps and "GPSLongitude" in gps:
            try:
                def deg(v):
                    d, m, s = [float(x) for x in v]
                    return d + m / 60 + s / 3600
                raw = exif.get_ifd(ExifTags.IFD.GPSInfo)
                lat = deg(raw[2]) * (-1 if raw.get(1) == "S" else 1)
                lon = deg(raw[4]) * (-1 if raw.get(3) == "W" else 1)
                gps["Position"] = f"{lat:.6f}, {lon:.6f}"
            except Exception:
                pass
    text = {k: clean_val(v) for k, v in im.info.items() if isinstance(v, str) and k not in ("exif", "icc_profile")}
    if text:
        info["Text"] = text
    return info


def clean_val(v: Any) -> str:
    if isinstance(v, bytes):
        try:
            s = v.decode("utf-8", errors="strict").strip("\x00 ")
            return s if s.isprintable() else f"({len(v)} bytes)"
        except UnicodeDecodeError:
            return f"({len(v)} bytes)"
    if isinstance(v, tuple):
        return ", ".join(clean_val(x) for x in v)
    try:
        if hasattr(v, "numerator") and hasattr(v, "denominator"):
            f = float(v)
            return str(int(f)) if f.is_integer() else f"{f:.4g}"
    except Exception:
        pass
    return str(v)[:300]


def visio_convert(target: str):
    def handler(files, opts, outdir):
        outputs = []
        for f in files:
            pdf = out_path(outdir, f.stem, ".pdf")
            libreoffice_convert(f, pdf, "pdf")
            if target == "pdf":
                outputs.append(pdf)
                continue
            import pymupdf

            doc = pymupdf.open(pdf)
            if target == "jpg":
                for p in doc:
                    dest = out_path(outdir, f.stem if doc.page_count == 1 else f"{f.stem} - page {p.number + 1}", ".jpg")
                    dest.write_bytes(p.get_pixmap(dpi=150, alpha=False).tobytes("jpeg", jpg_quality=90))
                    outputs.append(dest)
            elif target == "docx":
                import docx
                from docx.shared import Emu

                d = docx.Document()
                sec = d.sections[0]
                usable = sec.page_width - sec.left_margin - sec.right_margin
                for p in doc:
                    d.add_picture(io.BytesIO(p.get_pixmap(dpi=150, alpha=False).tobytes("png")), width=Emu(usable))
                dest = out_path(outdir, f.stem, ".docx")
                d.save(dest)
                outputs.append(dest)
            elif target == "pptx":
                from pptx import Presentation
                from pptx.util import Emu

                prs = Presentation()
                r = doc[0].rect
                prs.slide_width, prs.slide_height = Emu(int(r.width * 12700)), Emu(int(r.height * 12700))
                for p in doc:
                    s = prs.slides.add_slide(prs.slide_layouts[6])
                    s.shapes.add_picture(io.BytesIO(p.get_pixmap(dpi=150, alpha=False).tobytes("png")), 0, 0,
                                         prs.slide_width, prs.slide_height)
                dest = out_path(outdir, f.stem, ".pptx")
                prs.save(dest)
                outputs.append(dest)
            pdf.unlink(missing_ok=True)
        return outputs
    return handler


# --------------------------------------------------------------------------
# Registration
# --------------------------------------------------------------------------

def reg(slug, name, group, icon, desc, accept, handler, formats=None, options=None, **kw):
    register(Tool(slug, name, I, desc, accept, handler, group=group, icon=icon, formats=formats,
                  options=options or [], **kw))


O_OUT = Option("format", "Save as", default="same",
               choices=[("same", "Same as original"), ("JPG", "JPG"), ("PNG", "PNG"), ("WEBP", "WEBP"), ("AVIF", "AVIF")])
O_QUALITY = quality_opt(90)

# ---- Edit (server) ----
reg("compress-image", "Compress Image", "Edit", "compress", "Compress your image", RASTER + [".psd"], compress_image, None,
    [Option("level", "Compression", default="medium", choices=[("low", "Light (best quality)"), ("medium", "Recommended"),
                                                               ("high", "Strong (smallest file)")]),
     Option("max_side", "Max. width/height in pixels (0 = keep)", type="number", default=0, min=0),
     O_OUT, Option("strip", "Remove metadata (EXIF, GPS)", type="checkbox", default=True)])
reg("resize-image", "Resize Image", "Edit", "resize", "Resize your image", RASTER + [".psd", ".svg"], edit_tool(resize, " (resized)"),
    None,
    [Option("mode", "Resize by", default="size", choices=[("size", "Width and height"), ("percent", "Percentage"),
                                                         ("max", "Longest side")]),
     Option("width", "Width (px)", type="number", default=1200, min=1, show_if=("mode", "size|max")),
     Option("height", "Height (px)", type="number", default=0, min=0, show_if=("mode", "size")),
     Option("percent", "Percent", type="number", default=50, min=1, show_if=("mode", "percent")),
     Option("keep", "Keep aspect ratio", type="checkbox", default=True, show_if=("mode", "size")), O_OUT, O_QUALITY])
reg("flip-image", "Flip & Rotate Image", "Edit", "rotate", "Flip or rotate your image", RASTER, edit_tool(flip_rotate, ""), None,
    [Option("flip", "Flip", default="h", choices=[("none", "Don't flip"), ("h", "Horizontal (mirror)"), ("v", "Vertical"),
                                                  ("both", "Both")]),
     Option("rotate", "Rotate", default="0", choices=[("0", "Don't rotate"), ("90", "90° right"), ("180", "180°"),
                                                     ("270", "90° left")])])
reg("black-white-image", "Black & White", "Edit", "contrast", "Make your photo black & white", RASTER,
    edit_tool(black_white, " (bw)"), None,
    [Option("style", "Style", default="gray", choices=[("gray", "Grayscale"), ("contrast", "Grayscale, high contrast"),
                                                      ("bw", "Pure black & white"), ("sepia", "Sepia")]),
     Option("threshold", "Threshold (0-255)", type="number", default=128, min=0, show_if=("style", "bw"))])
reg("pixelate-image", "Pixelate Image", "Edit", "grid", "Pixelate your photo", RASTER, edit_tool(pixelate, " (pixelated)"), None,
    [Option("size", "Pixel size", type="number", default=16, min=2)])
reg("add-border-image", "Add Border to Image", "Edit", "frame", "Add a border to your image", RASTER,
    edit_tool(add_border, " (border)"), None,
    [Option("width", "Border width (px)", type="number", default=24, min=0),
     Option("color", "Color", type="color", default="#ffffff"),
     Option("radius", "Corner radius (px)", type="number", default=0, min=0)])
reg("round-image", "Make Round Image", "Edit", "circle", "Make round image", RASTER, edit_tool(make_round, " (round)", True), None,
    [Option("shape", "Shape", default="circle", choices=[("circle", "Circle"), ("rounded", "Rounded square")]),
     Option("radius", "Corner radius (%)", type="number", default=20, min=1, show_if=("shape", "rounded")),
     Option("ring", "Ring width (px, 0 = none)", type="number", default=0, min=0),
     Option("ring_color", "Ring color", type="color", default="#9bc139")])
reg("transparent-background", "Make Background Transparent", "Edit", "eraser", "Make background transparent",
    RASTER, edit_tool(transparent_bg, " (transparent)", True), ("IMG", "PNG"),
    [Option("color_mode", "Background color", default="auto", choices=[("auto", "Detect from corners"), ("pick", "Choose a color")]),
     Option("color", "Color", type="color", default="#ffffff", show_if=("color_mode", "pick")),
     Option("tolerance", "Tolerance (%)", type="number", default=12, min=0),
     Option("edges_only", "Only remove background touching the edges", type="checkbox", default=True),
     Option("feather", "Smooth edges", type="checkbox", default=True)],
    long_description="Removes a solid background color (e.g. white). Photos with busy backgrounds need the AI tool (coming in phase 2).")
reg("image-splitter", "Image Splitter", "Edit", "split", "Cut image into pieces", RASTER, split_image, None,
    [Option("rows", "Rows", type="number", default=1, min=1), Option("cols", "Columns", type="number", default=3, min=1), O_OUT],
    long_description="Great for Instagram carousels and grids.")
reg("combine-images", "Combine Images", "Create", "merge", "Combine images side by side, stacked or as a grid", RASTER + [".svg"],
    combine_images, None,
    [Option("direction", "Layout", default="horizontal", choices=[("horizontal", "Side by side"), ("vertical", "Stacked"),
                                                                  ("grid", "Grid")]),
     Option("cols", "Columns (0 = auto)", type="number", default=0, min=0, show_if=("direction", "grid")),
     Option("same_size", "Scale images to the same height/width", type="checkbox", default=True),
     Option("spacing", "Spacing (px)", type="number", default=0, min=0),
     Option("background", "Background", type="color", default="#ffffff"),
     Option("transparent", "Transparent background", type="checkbox", default=False),
     Option("format", "Save as", default="PNG", choices=[("PNG", "PNG"), ("JPG", "JPG"), ("WEBP", "WEBP")])],
    long_description="Drag the files into the order you want.")
reg("remove-metadata-image", "Remove Metadata", "Info", "shield", "Strip EXIF, GPS and camera data from photos", RASTER,
    strip_metadata, None, long_description="Removes location, camera and other hidden data before you share a photo.")

# ---- Browser apps ----
for slug, name, group, icon, desc, long in [
    ("crop-image", "Crop Image", "Edit", "crop", "Crop your image", "Drag to crop, pick an aspect ratio, rotate and flip."),
    ("add-text-image", "Add Text to Image", "Create", "text", "Easily add text to an image",
     "Add captions, titles or watermarks with outline and shadow."),
    ("add-images-image", "Add Images to Image", "Create", "layers", "Add images (logos, stickers) to an image",
     "Place logos or other pictures on top of your image."),
    ("collage-maker", "Collage Maker", "Create", "grid", "Create photo collages",
     "Pick a layout, drop in your photos and download the collage."),
    ("profile-photo", "Profile Photo Maker", "Create", "user", "Create a round profile photo from an image",
     "Zoom and position your photo, add a background and a ring."),
    ("chart-maker", "Chart Maker", "Create", "chart", "Download a chart as image",
     "Type or paste your numbers and download a bar, line or pie chart."),
    ("view-metadata", "View Metadata", "Info", "info", "View metadata for your image",
     "See camera, date, GPS location and other hidden data in your photo."),
]:
    register(Tool(slug, name, I, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))

# ---- Format conversion ----
CONVERSIONS = [
    # (from, to)
    ("HEIC", "JPG"), ("HEIC", "PNG"), ("PNG", "JPG"), ("JPG", "PNG"), ("WEBP", "JPG"), ("WEBP", "PNG"), ("PNG", "WEBP"),
    ("JPG", "WEBP"), ("SVG", "PNG"), ("PNG", "SVG"), ("JPG", "SVG"), ("JPG", "GIF"), ("PNG", "GIF"), ("WEBP", "GIF"),
    ("GIF", "JPG"), ("GIF", "PNG"), ("GIF", "APNG"), ("TIFF", "JPG"), ("TIFF", "PNG"), ("JPG", "TIFF"), ("PNG", "TIFF"),
    ("JPG", "AVIF"), ("PNG", "AVIF"), ("WEBP", "AVIF"), ("HEIC", "AVIF"), ("GIF", "AVIF"), ("PSD", "JPG"), ("PSD", "PNG"),
    ("PSD", "SVG"), ("TIFF", "SVG"), ("EPS", "PNG"), ("EPS", "JPG"), ("EPS", "SVG"), ("PNG", "EPS"),
]
_VERB = {"APNG": "an animated PNG (APNG)", "SVG": "SVG (vector)", "AVIF": "AVIF"}

reg("image-converter", "Image Converter", "Convert", "convert", "Convert any image to JPG, PNG, WEBP, AVIF, GIF, TIFF, SVG…",
    ALL_IMAGES, converter("PNG"), ("IMG", "ANY"),
    [Option("format", "Convert to", default="PNG", choices=[(k, k) for k in ("JPG", "PNG", "WEBP", "AVIF", "GIF", "APNG", "TIFF",
                                                                          "BMP", "SVG", "EPS")]),
     O_QUALITY, Option("strip", "Remove metadata (EXIF, GPS)", type="checkbox", default=False)])

for src, dst in CONVERSIONS:
    opts: list[Option] = []
    if dst in ("JPG", "WEBP", "AVIF"):
        opts.append(quality_opt(90))
    if src in ("GIF", "WEBP") and dst in ("JPG", "PNG"):
        opts.append(Option("frames", "Animated images", default="first",
                           choices=[("first", "Only the first frame"), ("all", "Every frame (ZIP)")]))
    if dst == "SVG":
        opts.append(Option("trace", "Vector style", default="color", choices=[("color", "Color"), ("bw", "Black & white")]))
    reg(f"{src.lower()}-to-{dst.lower()}", f"{src} to {dst}", "Convert", "image",
        f"Convert {src} images to {_VERB.get(dst, dst)}", FORMATS[src], converter(dst), (src, dst), opts,
        requires="Ghostscript" if src == "EPS" else "")

# ---- Visio ----
VISIO = [".vsd", ".vsdx"]
for target, label in (("pdf", "PDF"), ("jpg", "JPG"), ("docx", "Word"), ("pptx", "PowerPoint")):
    reg(f"visio-to-{target}", f"Visio to {label}", "Visio", "doc", f"Convert VSD / VSDX diagrams to {label}", VISIO,
        visio_convert(target), ("VSDX", target.upper()), requires="LibreOffice")
