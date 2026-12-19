"""PDF tools: organize, optimize, edit, secure and convert PDF files.

Most work is done with PyMuPDF (``pymupdf``). A few conversions call an
external program when one is installed: LibreOffice (Office files),
Calibre (MOBI/AZW3), Ghostscript (EPS) and Chrome/Edge (URL to PDF).
"""
from __future__ import annotations

import base64
import email
import email.policy
import html
import io
import json
import re
import shutil
import subprocess
import tempfile
import uuid
import zipfile
from pathlib import Path
from typing import Any

import pymupdf

from .converters import find_libreoffice, libreoffice_convert, out_path, write_csv, write_xlsx
from .registry import Option, Tool, ToolError, register

pymupdf.TOOLS.mupdf_display_errors(False)

PDF = [".pdf"]
P = "pdf"

# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------


def open_pdf(path: Path, password: str = "") -> pymupdf.Document:
    try:
        doc = pymupdf.open(path)
    except Exception as exc:
        raise ToolError(f"Could not open {path.name}. Is it a valid PDF?") from exc
    if not doc.is_pdf:
        raise ToolError(f"{path.name} is not a PDF file.")
    if doc.needs_pass:
        if not password or not doc.authenticate(password):
            raise ToolError(f"{path.name} is password protected. "
                            + ("The password is wrong." if password else "Use Unlock PDF first."))
    if doc.page_count == 0:
        raise ToolError(f"{path.name} has no pages.")
    return doc


def save_pdf(doc: pymupdf.Document, dest: Path, **kw) -> Path:
    doc.save(dest, garbage=3, deflate=True, **kw)
    return dest


def parse_pages(spec: str, count: int) -> list[int]:
    """'1-3, 5, 8-' -> zero-based page indexes. Empty -> all pages."""
    spec = (spec or "").strip().lower()
    if not spec or spec == "all":
        return list(range(count))
    pages: list[int] = []
    for part in re.split(r"[,;\s]+", spec):
        if not part:
            continue
        m = re.fullmatch(r"(\d*)\s*-\s*(\d*)|(\d+)", part)
        if not m:
            raise ToolError(f"Can't read the page range “{part}”. Use something like 1-3, 5, 8-")
        if m.group(3):
            a = b = int(m.group(3))
        else:
            a = int(m.group(1) or 1)
            b = int(m.group(2) or count)
        if a < 1 or b < a:
            raise ToolError(f"Invalid page range “{part}”.")
        for p in range(a, min(b, count) + 1):
            if p - 1 not in pages:
                pages.append(p - 1)
    if not pages:
        raise ToolError(f"None of those pages exist. The document has {count} pages.")
    return pages


def parse_ranges(spec: str, count: int) -> list[list[int]]:
    groups = [g for g in re.split(r"[;,]", spec or "") if g.strip()]
    if not groups:
        raise ToolError("Enter at least one page range, for example 1-3, 4-6.")
    return [parse_pages(g, count) for g in groups]


def hex_color(value: str, default=(0, 0, 0)) -> tuple[float, float, float]:
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", (value or "").strip())
    if not m:
        return default
    h = m.group(1)
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def data_url_bytes(url: str) -> bytes:
    m = re.match(r"data:[^;,]+(;base64)?,(.*)", url or "", re.S)
    if not m:
        raise ToolError("An image in your edits could not be read.")
    return base64.b64decode(m.group(2)) if m.group(1) else m.group(2).encode()


def load_plan(opts: dict) -> dict:
    try:
        return json.loads(opts.get("plan") or "{}")
    except json.JSONDecodeError as exc:
        raise ToolError("The page editor sent invalid data. Please try again.") from exc


def zip_dir(files: list[Path], dest: Path) -> Path:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in files:
            zf.write(f, f.name)
    return dest


FONT_MAP = {"helv": "helv", "helv-bold": "hebo", "times": "tiro", "times-bold": "tibo",
            "courier": "cour", "courier-bold": "cobo"}

# --------------------------------------------------------------------------
# Organize
# --------------------------------------------------------------------------


def merge_pdf(files, opts, outdir):
    if len(files) < 2:
        raise ToolError("Add at least two PDF files to merge.")
    out = pymupdf.open()
    for f in files:
        with open_pdf(f) as src:
            if opts["bookmarks"]:
                start = out.page_count
                out.insert_pdf(src)
                toc = out.get_toc(simple=True)
                toc.append([1, f.stem, start + 1])
                out.set_toc(toc)
            else:
                out.insert_pdf(src)
    return [save_pdf(out, out_path(outdir, "merged", ".pdf"))]


def split_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        doc = open_pdf(f)
        n = doc.page_count
        mode = opts["mode"]
        if mode == "each":
            groups = [[i] for i in range(n)]
        elif mode == "every":
            k = opts["every"]
            groups = [list(range(i, min(i + k, n))) for i in range(0, n, k)]
        elif mode == "ranges":
            groups = parse_ranges(opts["ranges"], n)
        else:  # extract selected pages into one file
            groups = [parse_pages(opts["ranges"], n)]
        for g in groups:
            part = pymupdf.open()
            for i in g:
                part.insert_pdf(doc, from_page=i, to_page=i)
            label = f"{g[0] + 1}" if len(g) == 1 else f"{g[0] + 1}-{g[-1] + 1}"
            name = f"{f.stem} (pages {label})" if mode != "extract" else f"{f.stem} (extracted)"
            outputs.append(save_pdf(part, out_path(outdir, name, ".pdf")))
    return outputs


def page_plan(files, opts, outdir):
    """Shared by Rearrange, Delete pages and Rotate: apply the page-grid plan."""
    plan = load_plan(opts)
    f = files[0]
    doc = open_pdf(f)
    order = plan.get("order")
    if order is None:
        order = [{"src": i, "rot": 0} for i in range(doc.page_count)]
    if not order:
        raise ToolError("You removed every page. Keep at least one.")
    out = pymupdf.open()
    for entry in order:
        src = int(entry["src"])
        if not 0 <= src < doc.page_count:
            raise ToolError("The page plan refers to a page that doesn't exist.")
        out.insert_pdf(doc, from_page=src, to_page=src)
        rot = int(entry.get("rot", 0)) % 360
        if rot:
            page = out[-1]
            page.set_rotation((page.rotation + rot) % 360)
    return [save_pdf(out, out_path(outdir, f.stem, ".pdf"))]


def rotate_pdf(files, opts, outdir):
    if opts.get("plan"):
        return page_plan(files, opts, outdir)
    outputs = []
    for f in files:
        doc = open_pdf(f)
        for i in parse_pages(opts.get("pages", ""), doc.page_count):
            doc[i].set_rotation((doc[i].rotation + int(opts.get("angle") or 90)) % 360)
        outputs.append(save_pdf(doc, out_path(outdir, f.stem, ".pdf")))
    return outputs


def crop_pdf(files, opts, outdir):
    plan = load_plan(opts)
    box = plan.get("crop")
    f = files[0]
    doc = open_pdf(f)
    pages = parse_pages(opts.get("pages", ""), doc.page_count)
    for i in pages:
        page = doc[i]
        if opts["mode"] == "auto":
            rect = content_bbox(page)
            if rect is None:
                continue
            rect = (rect + (-6, -6, 6, 6)) & page.rect
        else:
            if not box:
                raise ToolError("Draw the area you want to keep on the page preview.")
            r = page.rect
            rect = pymupdf.Rect(r.x0 + box["x"] * r.width, r.y0 + box["y"] * r.height,
                                r.x0 + (box["x"] + box["w"]) * r.width, r.y0 + (box["y"] + box["h"]) * r.height)
        # The crop box is in unrotated coordinates.
        rect = rect * page.derotation_matrix
        rect.normalize()
        rect = rect & page.mediabox
        if rect.is_empty or rect.width < 5 or rect.height < 5:
            continue
        page.set_cropbox(rect)
    return [save_pdf(doc, out_path(outdir, f.stem + " (cropped)", ".pdf"))]


def content_bbox(page: pymupdf.Page) -> pymupdf.Rect | None:
    rect = pymupdf.Rect()
    for b in page.get_text("blocks"):
        rect |= pymupdf.Rect(b[:4])
    for d in page.get_drawings():
        rect |= d["rect"]
    for img in page.get_image_info():
        rect |= pymupdf.Rect(img["bbox"])
    return None if rect.is_empty else rect & page.rect


# --------------------------------------------------------------------------
# Optimize & extract
# --------------------------------------------------------------------------

COMPRESS_LEVELS = {  # (dpi threshold, target dpi, jpeg quality)
    "low": (220, 200, 85),
    "medium": (170, 150, 72),
    "high": (110, 96, 55),
}


def compress_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        doc = open_pdf(f)
        before = f.stat().st_size
        thr, dpi, q = COMPRESS_LEVELS[opts["level"]]
        try:
            doc.rewrite_images(dpi_threshold=thr, dpi_target=dpi, quality=q, lossy=True, lossless=True, bitonal=True)
        except Exception:
            pass  # some exotic images cannot be rewritten; keep them
        if opts["strip"]:
            doc.set_metadata({})
            doc.del_xml_metadata()
        try:
            doc.subset_fonts()
        except Exception:
            pass
        dest = out_path(outdir, f.stem + " (compressed)", ".pdf")
        doc.save(dest, garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, clean=True, use_objstms=1)
        if dest.stat().st_size >= before:
            shutil.copyfile(f, dest)  # never hand back a bigger file
        outputs.append(dest)
    return outputs


def extract_images(files, opts, outdir):
    outputs = []
    min_px = opts["min_size"]
    for f in files:
        doc = open_pdf(f)
        seen: set[int] = set()
        n = 0
        for pno in range(doc.page_count):
            for img in doc.get_page_images(pno, full=True):
                xref = img[0]
                if xref in seen:
                    continue
                seen.add(xref)
                try:
                    info = doc.extract_image(xref)
                except Exception:
                    continue
                if not info or min(info["width"], info["height"]) < min_px:
                    continue
                data, ext = info["image"], info["ext"]
                if img[1] or ext not in ("png", "jpeg", "jpg"):
                    # Has a mask (transparency) or unusual format: render via Pixmap to PNG.
                    try:
                        pix = pymupdf.Pixmap(doc, xref)
                        if img[1]:
                            pix = pymupdf.Pixmap(pix, pymupdf.Pixmap(doc, img[1]))
                        if pix.n - pix.alpha >= 4:
                            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                        data, ext = pix.tobytes("png"), "png"
                    except Exception:
                        pass
                n += 1
                dest = out_path(outdir, f"{f.stem} - page {pno + 1} - image {n}", "." + ext)
                dest.write_bytes(data)
                outputs.append(dest)
    if not outputs:
        raise ToolError("No images found (or all were smaller than the minimum size).")
    return outputs


def pdf_to_text(files, opts, outdir):
    outputs = []
    for f in files:
        doc = open_pdf(f)
        parts = []
        for i in parse_pages(opts.get("pages", ""), doc.page_count):
            text = doc[i].get_text("text", sort=True)
            parts.append(f"--- Page {i + 1} ---\n{text}" if opts["markers"] else text)
        dest = out_path(outdir, f.stem, ".txt")
        dest.write_text("\n".join(parts), encoding="utf-8")
        if not "".join(parts).strip():
            raise ToolError(f"No text found in {f.name}. It may be a scanned document. Run OCR PDF first.")
        outputs.append(dest)
    return outputs


def extract_text(files, opts, outdir):
    """Structured text (Markdown: headings, lists, tables) for reuse elsewhere."""
    outputs = []
    for f in files:
        doc = open_pdf(f)
        pages = parse_pages(opts.get("pages", ""), doc.page_count)
        try:
            import pymupdf4llm

            md = pymupdf4llm.to_markdown(doc, pages=pages, show_progress=False)
        except Exception:
            md = "\n\n".join(doc[i].get_text("text", sort=True) for i in pages)
        if not md.strip():
            raise ToolError(f"No text found in {f.name}. It may be a scanned document.")
        dest = out_path(outdir, f.stem, ".md" if opts["format"] == "md" else ".txt")
        dest.write_text(md, encoding="utf-8")
        outputs.append(dest)
    return outputs


def remove_watermark(files, opts, outdir):
    outputs = []
    for f in files:
        doc = open_pdf(f)
        removed = 0
        # 1) Watermark / stamp annotations.
        for page in doc:
            for annot in list(page.annots() or []):
                if annot.type[1] in ("Watermark", "Stamp") or (opts["all_annots"] and annot.type[1] not in ("Link", "Widget")):
                    page.delete_annot(annot)
                    removed += 1
        # 2) Optional content layers named like a watermark: hide them.
        try:
            ocgs = doc.get_ocgs() or {}
            off = [x for x, v in ocgs.items() if re.search(r"water|draft|confidential|stamp", v.get("name", ""), re.I)]
            if off:
                doc.set_layer(-1, off=off)
                removed += len(off)
        except Exception:
            pass
        # 3) Marked content /Artifact /Watermark blocks in page streams.
        for page in doc:
            for xref in page.get_contents():
                stream = doc.xref_stream(xref)
                if not stream or b"Watermark" not in stream:
                    continue
                new, k = re.subn(rb"/Artifact\s*<<[^>]*?/Subtype\s*/Watermark.*?>>\s*BDC.*?EMC", b"", stream, flags=re.S)
                if k:
                    doc.update_stream(xref, new)
                    removed += k
        # 4) Text the user typed: redact it everywhere (keeps images and drawings).
        text = (opts.get("text") or "").strip()
        if text:
            for page in doc:
                hits = page.search_for(text)
                for r in hits:
                    page.add_redact_annot(r, fill=False)
                if hits:
                    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE,
                                          graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
                    removed += len(hits)
        if not removed:
            raise ToolError("No removable watermark found. If the watermark is text, type it in the box and try again. "
                            "Watermarks that are part of a scanned image can't be removed.")
        outputs.append(save_pdf(doc, out_path(outdir, f.stem + " (no watermark)", ".pdf")))
    return outputs


POSITIONS = {
    "bottom-center": ("center", "bottom"), "bottom-right": ("right", "bottom"), "bottom-left": ("left", "bottom"),
    "top-center": ("center", "top"), "top-right": ("right", "top"), "top-left": ("left", "top"),
}


def add_page_numbers(files, opts, outdir):
    outputs = []
    for f in files:
        doc = open_pdf(f)
        pages = parse_pages(opts.get("pages", ""), doc.page_count)
        total = len(pages)
        size = opts["size"]
        color = hex_color(opts.get("color"), (0.2, 0.2, 0.2))
        hpos, vpos = POSITIONS[opts["position"]]
        margin = 24
        for n, i in enumerate(pages):
            page = doc[i]
            page.remove_rotation()
            label = opts["format"].replace("{n}", str(n + opts["start"])).replace("{total}", str(total + opts["start"] - 1))
            w = pymupdf.get_text_length(label, fontname="helv", fontsize=size)
            r = page.rect
            x = {"left": margin, "center": (r.width - w) / 2, "right": r.width - margin - w}[hpos]
            y = margin + size if vpos == "top" else r.height - margin
            page.insert_text((x, y), label, fontsize=size, fontname="helv", color=color)
        outputs.append(save_pdf(doc, out_path(outdir, f.stem + " (numbered)", ".pdf")))
    return outputs


def add_watermark(files, opts, outdir):
    image_path = opts.get("image")
    text = (opts.get("text") or "").strip()
    if opts["kind"] == "image" and not image_path:
        raise ToolError("Choose an image to stamp on the PDF.")
    if opts["kind"] == "text" and not text:
        raise ToolError("Type the watermark text.")
    opacity = max(5, min(100, opts["opacity"])) / 100
    outputs = []
    for f in files:
        doc = open_pdf(f)
        for i in parse_pages(opts.get("pages", ""), doc.page_count):
            page = doc[i]
            page.remove_rotation()
            r = page.rect
            if opts["kind"] == "image":
                from PIL import Image

                with Image.open(image_path) as im:
                    im = im.convert("RGBA")
                    if opacity < 1:
                        alpha = im.getchannel("A").point(lambda a: int(a * opacity))
                        im.putalpha(alpha)
                    buf = io.BytesIO()
                    im.save(buf, "PNG")
                    iw, ih = im.size
                scale = opts["scale"] / 100
                w = r.width * scale
                h = w * ih / iw
                if h > r.height * scale:
                    h = r.height * scale
                    w = h * iw / ih
                box = place_box(r, w, h, opts["position"])
                page.insert_image(box, stream=buf.getvalue(), overlay=True)
            else:
                size = opts["size"]
                color = hex_color(opts.get("color"), (0.6, 0.6, 0.6))
                w = pymupdf.get_text_length(text, fontname="hebo", fontsize=size)
                if opts["position"] == "diagonal":
                    # Rising from bottom-left to top-right, centered on the page.
                    import math

                    a = math.atan2(r.height, r.width)
                    d = pymupdf.Point(math.cos(a), -math.sin(a))  # text direction (y points down)
                    n = pymupdf.Point(math.sin(a), math.cos(a))   # "down" relative to the text
                    center = pymupdf.Point(r.width / 2, r.height / 2)
                    start = center - d * (w / 2) + n * (size * 0.35)
                    page.insert_text(start, text, fontsize=size, fontname="hebo", color=color, fill_opacity=opacity,
                                     morph=(start, pymupdf.Matrix(math.degrees(a))))
                else:
                    box = place_box(r, w, size, opts["position"])
                    page.insert_text((box.x0, box.y1 - size * 0.2), text, fontsize=size, fontname="hebo",
                                     color=color, fill_opacity=opacity)
        outputs.append(save_pdf(doc, out_path(outdir, f.stem + " (watermarked)", ".pdf")))
    return outputs


def place_box(r: pymupdf.Rect, w: float, h: float, position: str) -> pymupdf.Rect:
    m = 24
    pos = {
        "center": ((r.width - w) / 2, (r.height - h) / 2), "diagonal": ((r.width - w) / 2, (r.height - h) / 2),
        "top-left": (m, m), "top-center": ((r.width - w) / 2, m), "top-right": (r.width - w - m, m),
        "bottom-left": (m, r.height - h - m), "bottom-center": ((r.width - w) / 2, r.height - h - m),
        "bottom-right": (r.width - w - m, r.height - h - m),
    }[position]
    return pymupdf.Rect(pos[0], pos[1], pos[0] + w, pos[1] + h)


# --------------------------------------------------------------------------
# Edit & sign (visual editor)
# --------------------------------------------------------------------------


def apply_edits(files, opts, outdir):
    """Apply the items placed in the browser editor (text, images, shapes...)."""
    plan = load_plan(opts)
    if files:
        f = files[0]
        doc = open_pdf(f)
        name = f.stem + " (edited)"
    else:  # Create PDF: start from blank pages
        spec = plan.get("new") or {}
        doc = pymupdf.open()
        w, h = float(spec.get("w", 595)), float(spec.get("h", 842))
        for _ in range(max(1, min(int(spec.get("count", 1)), 500))):
            doc.new_page(width=w, height=h)
        name = (opts.get("title") or "New document").strip() or "New document"
    pages = plan.get("pages") or []
    if not any(p.get("items") for p in pages) and files:
        raise ToolError("Add something to the page first (text, a signature, a shape…).")
    for p in pages:
        idx = int(p.get("index", -1))
        if not 0 <= idx < doc.page_count:
            continue
        page = doc[idx]
        if page.rotation:
            page.remove_rotation()
        for item in p.get("items", []):
            draw_item(page, item)
    if not files and opts.get("title"):
        doc.set_metadata({"title": opts["title"]})
    return [save_pdf(doc, out_path(outdir, name, ".pdf"))]


def draw_item(page: pymupdf.Page, it: dict) -> None:
    t = it.get("type")
    x, y = float(it.get("x", 0)), float(it.get("y", 0))
    w, h = float(it.get("w", 0)), float(it.get("h", 0))
    rect = pymupdf.Rect(x, y, x + w, y + h)
    color = hex_color(it.get("color"), (0, 0, 0))
    if t == "text":
        size = max(4.0, min(float(it.get("size", 14)), 200))
        font = FONT_MAP.get(it.get("font"), "helv")
        for n, line in enumerate(str(it.get("text", "")).split("\n")):
            page.insert_text((x, y + size * 1.0 + n * size * 1.2), line, fontsize=size, fontname=font, color=color)
    elif t == "image":
        page.insert_image(rect, stream=data_url_bytes(it.get("src", "")), keep_proportion=False, overlay=True)
    elif t == "whiteout":
        page.draw_rect(rect, color=None, fill=hex_color(it.get("color"), (1, 1, 1)), overlay=True)
    elif t == "highlight":
        page.draw_rect(rect, color=None, fill=hex_color(it.get("color"), (1, 0.92, 0.23)), fill_opacity=0.38, overlay=True)
    elif t == "rect":
        page.draw_rect(rect, color=color, width=float(it.get("width", 2)), overlay=True)
    elif t == "ellipse":
        page.draw_oval(rect, color=color, width=float(it.get("width", 2)), overlay=True)
    elif t == "line":
        page.draw_line((x, y), (x + w, y + h), color=color, width=float(it.get("width", 2)), overlay=True)
    elif t == "path":
        pts = [pymupdf.Point(px, py) for px, py in it.get("points", [])]
        if len(pts) > 1:
            page.draw_polyline(pts, color=color, width=float(it.get("width", 2)), overlay=True,
                               stroke_opacity=float(it.get("opacity", 1)), closePath=False, lineCap=1, lineJoin=1)
    elif t == "note":
        annot = page.add_text_annot((x, y), str(it.get("text", "")), icon="Comment")
        annot.set_colors(stroke=hex_color(it.get("color"), (1, 0.8, 0)))
        annot.update()


# --------------------------------------------------------------------------
# Security
# --------------------------------------------------------------------------


def unlock_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        try:
            doc = pymupdf.open(f)
        except Exception as exc:
            raise ToolError(f"Could not open {f.name}.") from exc
        if doc.needs_pass and not doc.authenticate(opts.get("password") or ""):
            raise ToolError(f"Wrong password for {f.name}." if opts.get("password") else f"{f.name} needs its password.")
        dest = out_path(outdir, f.stem + " (unlocked)", ".pdf")
        doc.save(dest, encryption=pymupdf.PDF_ENCRYPT_NONE, garbage=3, deflate=True)
        outputs.append(dest)
    return outputs


def protect_pdf(files, opts, outdir):
    pw = opts.get("password") or ""
    if len(pw) < 4:
        raise ToolError("Use a password with at least 4 characters.")
    if pw != (opts.get("confirm") or ""):
        raise ToolError("The two passwords don't match.")
    perm = pymupdf.PDF_PERM_ACCESSIBILITY
    if opts["allow_print"]:
        perm |= pymupdf.PDF_PERM_PRINT | pymupdf.PDF_PERM_PRINT_HQ
    if opts["allow_copy"]:
        perm |= pymupdf.PDF_PERM_COPY
    if opts["allow_edit"]:
        perm |= pymupdf.PDF_PERM_MODIFY | pymupdf.PDF_PERM_ANNOTATE | pymupdf.PDF_PERM_FORM | pymupdf.PDF_PERM_ASSEMBLE
    outputs = []
    for f in files:
        doc = open_pdf(f)
        dest = out_path(outdir, f.stem + " (protected)", ".pdf")
        # Owner password: random, so permissions can't be lifted with the open password.
        doc.save(dest, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=pw, owner_pw=uuid.uuid4().hex,
                 permissions=perm, garbage=3, deflate=True)
        outputs.append(dest)
    return outputs


# --------------------------------------------------------------------------
# Convert to PDF
# --------------------------------------------------------------------------

PAGE_SIZES = {"a4": (595.28, 841.89), "letter": (612, 792)}


def images_to_pdf(files, opts, outdir):
    from PIL import Image, ImageOps

    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    margin = {"none": 0, "small": 18, "big": 42}[opts["margin"]]
    single = opts["merge"]
    out = pymupdf.open()
    outputs = []
    for f in files:
        try:
            im = Image.open(f)
        except Exception as exc:
            raise ToolError(f"Could not read {f.name} as an image.") from exc
        frames = []
        n_frames = getattr(im, "n_frames", 1) if f.suffix.lower() in (".tif", ".tiff") else 1
        for k in range(n_frames):
            im.seek(k)
            fr = ImageOps.exif_transpose(im.copy())
            if fr.mode in ("RGBA", "LA", "P"):
                fr = fr.convert("RGBA")
                bg = Image.new("RGB", fr.size, "white")
                bg.paste(fr, mask=fr.getchannel("A"))
                fr = bg
            elif fr.mode != "RGB":
                fr = fr.convert("RGB")
            frames.append(fr)
        doc = out if single else pymupdf.open()
        for fr in frames:
            buf = io.BytesIO()
            if f.suffix.lower() in (".jpg", ".jpeg"):
                fr.save(buf, "JPEG", quality=92)
            else:
                fr.save(buf, "PNG", optimize=False)
            iw, ih = fr.size
            dpi = (im.info.get("dpi") or (96, 96))[0] or 96
            if opts["size"] == "fit":
                pw, ph = iw * 72 / dpi + 2 * margin, ih * 72 / dpi + 2 * margin
            else:
                pw, ph = PAGE_SIZES[opts["size"]]
                if (opts["orientation"] == "auto" and iw > ih) or opts["orientation"] == "landscape":
                    pw, ph = ph, pw
            page = doc.new_page(width=pw, height=ph)
            area = pymupdf.Rect(margin, margin, pw - margin, ph - margin)
            page.insert_image(area, stream=buf.getvalue(), keep_proportion=True)
        if not single:
            outputs.append(save_pdf(doc, out_path(outdir, f.stem, ".pdf")))
    if single:
        name = files[0].stem if len(files) == 1 else "images"
        outputs.append(save_pdf(out, out_path(outdir, name, ".pdf")))
    return outputs


def office_to_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".pdf")
        libreoffice_convert(f, dest, "pdf")
        outputs.append(dest)
    return outputs


def find_calibre() -> str | None:
    exe = shutil.which("ebook-convert")
    if exe:
        return exe
    for c in (r"C:\Program Files\Calibre2\ebook-convert.exe", r"C:\Program Files (x86)\Calibre2\ebook-convert.exe",
              "/Applications/calibre.app/Contents/MacOS/ebook-convert"):
        if Path(c).exists():
            return c
    return None


def calibre_convert(src: Path, dest: Path) -> None:
    exe = find_calibre()
    if not exe:
        raise ToolError("This conversion needs Calibre (free, calibre-ebook.com). Install it and try again.")
    try:
        subprocess.run([exe, str(src), str(dest)], check=True, capture_output=True, timeout=600)
    except (subprocess.SubprocessError, OSError) as exc:
        raise ToolError(f"Calibre could not convert {src.name}.") from exc
    if not dest.exists():
        raise ToolError(f"Calibre could not convert {src.name}.")


def ebook_to_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".pdf")
        try:
            # MuPDF reads EPUB, MOBI, FB2, CBZ and XPS directly.
            src = pymupdf.open(f)
            if src.is_reflowable:
                w, h = PAGE_SIZES[opts.get("size", "a4")]
                src.layout(width=w, height=h, fontsize=opts.get("font", 11))
            pdf = pymupdf.open("pdf", src.convert_to_pdf())
            if src.metadata:
                pdf.set_metadata({k: v for k, v in src.metadata.items() if k in ("title", "author", "subject") and v})
            toc = src.get_toc()
            if toc:
                try:
                    pdf.set_toc(toc)
                except Exception:
                    pass
            save_pdf(pdf, dest)
        except Exception:
            calibre_convert(f, dest)  # e.g. AZW3/KFX, or DRM-free files MuPDF can't parse
        outputs.append(dest)
    return outputs


def eps_to_pdf(files, opts, outdir):
    gs = shutil.which("gs") or shutil.which("gswin64c") or shutil.which("gswin32c")
    if not gs:
        for c in sorted(Path(r"C:\Program Files\gs").glob("*/bin/gswin64c.exe")) if Path(r"C:\Program Files\gs").exists() else []:
            gs = str(c)
    if not gs:
        raise ToolError("EPS to PDF needs Ghostscript (free, ghostscript.com). Install it and try again.")
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".pdf")
        cmd = [gs, "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dEPSCrop", "-sDEVICE=pdfwrite", f"-sOutputFile={dest}", str(f)]
        try:
            subprocess.run(cmd, check=True, capture_output=True, timeout=180)
        except (subprocess.SubprocessError, OSError) as exc:
            raise ToolError(f"Ghostscript could not convert {f.name}.") from exc
        outputs.append(dest)
    return outputs


def find_browser() -> str | None:
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome", "msedge", "microsoft-edge"):
        if shutil.which(name):
            return shutil.which(name)
    for c in (r"C:\Program Files\Google\Chrome\Application\chrome.exe",
              r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
              r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
              r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
              "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"):
        if Path(c).exists():
            return c
    return None


def url_to_pdf(files, opts, outdir):
    url = (opts.get("url") or "").strip()
    if not re.match(r"https?://", url):
        url = "https://" + url if url and "://" not in url else url
    if not re.match(r"https?://[^\s/$.?#].[^\s]*$", url):
        raise ToolError("Enter a valid web address, for example https://example.com")
    exe = find_browser()
    if not exe:
        raise ToolError("URL to PDF needs Google Chrome or Microsoft Edge installed.")
    host = re.sub(r"^https?://", "", url).split("/")[0]
    dest = out_path(outdir, host or "page", ".pdf")
    with tempfile.TemporaryDirectory() as profile:
        cmd = [exe, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", f"--user-data-dir={profile}",
               "--no-pdf-header-footer", "--run-all-compositor-stages-before-draw", "--virtual-time-budget=8000",
               f"--print-to-pdf={dest}"]
        if opts["device"] == "mobile":
            cmd += ["--window-size=412,915",
                    "--user-agent=Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"]
        cmd.append(url)
        try:
            subprocess.run(cmd, capture_output=True, timeout=90)
        except subprocess.TimeoutExpired as exc:
            raise ToolError("The page took too long to load.") from exc
    if not dest.exists() or dest.stat().st_size < 500:
        raise ToolError("Could not load that page. Check the address and your internet connection.")
    return [dest]


def outlook_to_pdf(files, opts, outdir):
    outputs = []
    for f in files:
        msg = read_msg(f) if f.suffix.lower() == ".msg" else read_eml(f)
        head = "".join(
            f"<tr><td style='color:#666;padding-right:12px;vertical-align:top'>{k}</td><td>{html.escape(v)}</td></tr>"
            for k, v in (("From", msg["from"]), ("To", msg["to"]), ("Cc", msg["cc"]), ("Date", msg["date"]),
                         ("Attachments", ", ".join(msg["attachments"]))) if v)
        body = msg["html"] or f"<pre style='white-space:pre-wrap;font-family:sans-serif'>{html.escape(msg['text'])}</pre>"
        body = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", "", body)
        body = re.sub(r"(?is)<img[^>]*>", "", body)  # remote/embedded images are skipped
        doc_html = (f"<h2 style='font-family:sans-serif'>{html.escape(msg['subject'] or '(no subject)')}</h2>"
                    f"<table style='font-family:sans-serif;font-size:10pt'>{head}</table><hr>"
                    f"<div style='font-family:sans-serif;font-size:10.5pt'>{body}</div>")
        dest = out_path(outdir, msg["subject"][:80] or f.stem, ".pdf")
        html_to_pdf(doc_html, dest)
        outputs.append(dest)
    return outputs


def html_to_pdf(content: str, dest: Path) -> None:
    story = pymupdf.Story(html=content)
    writer = pymupdf.DocumentWriter(str(dest))
    mediabox = pymupdf.paper_rect("a4")
    where = mediabox + (42, 42, -42, -42)
    more = True
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()


def read_eml(path: Path) -> dict:
    msg = email.message_from_bytes(path.read_bytes(), policy=email.policy.default)
    text_part = msg.get_body(preferencelist=("plain",))
    html_part = msg.get_body(preferencelist=("html",))
    atts = [a.get_filename() or "attachment" for a in msg.iter_attachments()]
    return {"subject": str(msg.get("subject", "")), "from": str(msg.get("from", "")), "to": str(msg.get("to", "")),
            "cc": str(msg.get("cc", "") or ""), "date": str(msg.get("date", "")),
            "text": text_part.get_content() if text_part else "", "html": html_part.get_content() if html_part else "",
            "attachments": atts}


def read_msg(path: Path) -> dict:
    """Minimal Outlook .msg reader (OLE compound file)."""
    import olefile

    try:
        ole = olefile.OleFileIO(str(path))
    except Exception as exc:
        raise ToolError(f"{path.name} is not a valid Outlook .msg file.") from exc

    def prop(code: str, root: str = "") -> str:
        for suffix, enc in (("001F", "utf-16-le"), ("001E", "cp1252"), ("0102", None)):
            name = f"{root}__substg1.0_{code}{suffix}"
            if ole.exists(name):
                data = ole.openstream(name).read()
                if enc:
                    return data.decode(enc, errors="replace").rstrip("\x00")
                return data.decode("utf-8", errors="replace")
        return ""

    atts = []
    for entry in ole.listdir():
        if entry[0].startswith("__attach_version1.0_") and len(entry) == 2 and entry[1].startswith("__substg1.0_3707"):
            atts.append(prop("3707", entry[0] + "/"))
    sender = prop("0C1A") or prop("0042")
    sender_mail = prop("0C1F") or prop("5D01")
    result = {"subject": prop("0037"), "from": f"{sender} <{sender_mail}>" if sender_mail else sender,
              "to": prop("0E04"), "cc": prop("0E03"), "date": "", "text": prop("1000"),
              "html": prop("1013"), "attachments": [a for a in atts if a]}
    ole.close()
    return result


# --------------------------------------------------------------------------
# Convert from PDF
# --------------------------------------------------------------------------


def pdf_to_images(fmt: str):
    def handler(files, opts, outdir):
        outputs = []
        dpi = int(opts["dpi"])
        for f in files:
            doc = open_pdf(f)
            pages = parse_pages(opts.get("pages", ""), doc.page_count)
            if fmt == "tiff":
                from PIL import Image

                frames = []
                for i in pages:
                    pix = doc[i].get_pixmap(dpi=dpi, alpha=False)
                    frames.append(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
                dest = out_path(outdir, f.stem, ".tiff")
                frames[0].save(dest, save_all=True, append_images=frames[1:], compression="tiff_deflate", dpi=(dpi, dpi))
                outputs.append(dest)
                continue
            for i in pages:
                pix = doc[i].get_pixmap(dpi=dpi, alpha=(fmt == "png" and opts.get("transparent", False)))
                stem = f.stem if len(pages) == 1 else f"{f.stem} - page {i + 1:0{len(str(doc.page_count))}d}"
                dest = out_path(outdir, stem, ".jpg" if fmt == "jpg" else ".png")
                if fmt == "jpg":
                    dest.write_bytes(pix.tobytes("jpeg", jpg_quality=opts["quality"]))
                else:
                    pix.save(dest)
                outputs.append(dest)
        return outputs
    return handler


def pdf_to_word(files, opts, outdir):
    import logging

    from pdf2docx import Converter

    logging.getLogger().setLevel(logging.WARNING)  # pdf2docx logs every page at INFO
    outputs = []
    for f in files:
        open_pdf(f).close()  # validates + password check
        dest = out_path(outdir, f.stem, ".docx")
        cv = Converter(str(f))
        try:
            cv.convert(str(dest), multi_processing=False)
        except Exception as exc:
            raise ToolError(f"Could not convert {f.name} to Word.") from exc
        finally:
            cv.close()
        outputs.append(dest)
    return outputs


def extract_tables(path: Path) -> list[tuple[str, list[list[Any]]]]:
    doc = open_pdf(path)
    tables = []
    for page in doc:
        try:
            found = page.find_tables()
        except Exception:
            continue
        for k, t in enumerate(found.tables):
            rows = [[("" if c is None else str(c)) for c in r] for r in t.extract()]
            if rows and any(any(c.strip() for c in r) for r in rows):
                tables.append((f"Page {page.number + 1} table {k + 1}", rows))
    return tables


def pdf_to_excel(files, opts, outdir):
    outputs = []
    for f in files:
        tables = extract_tables(f)
        if not tables:
            if opts.get("fallback", True):
                doc = open_pdf(f)
                tables = [(f"Page {p.number + 1}", [[line] for line in p.get_text("text", sort=True).splitlines()]) for p in doc]
            else:
                raise ToolError(f"No tables found in {f.name}.")
        dest = out_path(outdir, f.stem, ".xlsx")
        if opts["layout"] == "one":
            combined: list[list[Any]] = []
            for name, rows in tables:
                combined += [[name]] + rows + [[]]
            write_xlsx(dest, [("Tables", combined)], bold_header=False)
        else:
            write_xlsx(dest, tables, bold_header=True)
        outputs.append(dest)
    return outputs


def pdf_to_csv(files, opts, outdir):
    outputs = []
    for f in files:
        tables = extract_tables(f)
        if not tables:
            raise ToolError(f"No tables found in {f.name}. Try PDF to Text instead.")
        for name, rows in tables:
            stem = f.stem if len(tables) == 1 else f"{f.stem} - {name}"
            dest = out_path(outdir, stem, ".csv")
            write_csv(dest, rows)
            outputs.append(dest)
    return outputs


def pdf_to_pptx(files, opts, outdir):
    from pptx import Presentation
    from pptx.util import Emu

    outputs = []
    for f in files:
        doc = open_pdf(f)
        prs = Presentation()
        first = doc[0].rect
        prs.slide_width = Emu(int(first.width * 12700))
        prs.slide_height = Emu(int(first.height * 12700))
        blank = prs.slide_layouts[6]
        for page in doc:
            slide = prs.slides.add_slide(blank)
            pix = page.get_pixmap(dpi=int(opts["dpi"]), alpha=False)
            img = io.BytesIO(pix.tobytes("png"))
            # Fit the page into the slide, centered.
            sw, sh = prs.slide_width, prs.slide_height
            ratio = min(sw / pix.width, sh / pix.height)
            w, h = int(pix.width * ratio), int(pix.height * ratio)
            slide.shapes.add_picture(img, (sw - w) // 2, (sh - h) // 2, w, h)
            if opts["notes"]:
                text = page.get_text("text").strip()
                if text:
                    slide.notes_slide.notes_text_frame.text = text
        dest = out_path(outdir, f.stem, ".pptx")
        prs.save(dest)
        outputs.append(dest)
    return outputs


def build_epub(doc: pymupdf.Document, title: str, dest: Path) -> None:
    """Small, valid EPUB 3: one chapter per page, text reflowed into paragraphs."""
    uid = uuid.uuid4()
    chapters = []
    for page in doc:
        paras = []
        for b in page.get_text("blocks", sort=True):
            if b[6] != 0:
                continue
            text = " ".join(b[4].split())
            if text:
                paras.append(f"<p>{html.escape(text)}</p>")
        chapters.append("\n".join(paras) or "<p></p>")
    meta_title = html.escape(doc.metadata.get("title") or title)
    author = html.escape(doc.metadata.get("author") or "Unknown")
    with zipfile.ZipFile(dest, "w") as z:
        z.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml",
                   '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
                   '</rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
        items, spine, nav = [], [], []
        for i, body in enumerate(chapters, 1):
            name = f"page{i}.xhtml"
            z.writestr(f"OEBPS/{name}",
                       f'<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml">'
                       f"<head><title>Page {i}</title></head><body>{body}</body></html>", compress_type=zipfile.ZIP_DEFLATED)
            items.append(f'<item id="p{i}" href="{name}" media-type="application/xhtml+xml"/>')
            spine.append(f'<itemref idref="p{i}"/>')
            nav.append(f'<li><a href="{name}">Page {i}</a></li>')
        z.writestr("OEBPS/nav.xhtml",
                   '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" '
                   'xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body>'
                   f'<nav epub:type="toc"><ol>{"".join(nav)}</ol></nav></body></html>', compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/content.opf",
                   '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" '
                   'unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                   f'<dc:identifier id="uid">urn:uuid:{uid}</dc:identifier><dc:title>{meta_title}</dc:title>'
                   f'<dc:creator>{author}</dc:creator><dc:language>en</dc:language>'
                   '<meta property="dcterms:modified">2024-01-01T00:00:00Z</meta></metadata><manifest>'
                   '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
                   f'{"".join(items)}</manifest><spine>{"".join(spine)}</spine></package>',
                   compress_type=zipfile.ZIP_DEFLATED)


def pdf_to_ebook(fmt: str):
    def handler(files, opts, outdir):
        outputs = []
        for f in files:
            doc = open_pdf(f)
            dest = out_path(outdir, f.stem, "." + fmt)
            if fmt == "epub" and not find_calibre():
                build_epub(doc, f.stem, dest)
            else:
                calibre_convert(f, dest)
            outputs.append(dest)
        return outputs
    return handler


# --------------------------------------------------------------------------
# Registration
# --------------------------------------------------------------------------

O_PAGES = Option("pages", "Pages", type="text", default="", help="Leave empty for all pages, or e.g. 1-3, 5, 8-")
O_DPI = Option("dpi", "Resolution", default="150", type="select",
               choices=[("72", "72 DPI (screen)"), ("150", "150 DPI (good)"), ("220", "220 DPI (high)"), ("300", "300 DPI (print)")])
O_PASSWORD = Option("password", "Password", type="password", default="")
IMG_OPTS = [
    Option("size", "Page size", default="a4", choices=[("a4", "A4"), ("letter", "US Letter"), ("fit", "Same as image")]),
    Option("orientation", "Orientation", default="auto",
           choices=[("auto", "Automatic"), ("portrait", "Portrait"), ("landscape", "Landscape")], show_if=("size", "!fit")),
    Option("margin", "Margin", default="small", choices=[("none", "No margin"), ("small", "Small"), ("big", "Big")]),
    Option("merge", "Put all images into one PDF", type="checkbox", default=True),
]


def reg(slug, name, group, icon, desc, accept, handler, formats=None, options=None, **kw):
    register(Tool(slug, name, P, desc, accept, handler, group=group, icon=icon, formats=formats,
                  options=options or [], **kw))


# Organize
reg("merge-pdf", "Merge PDF", "Organize", "merge", "Merge 2 or more PDF files into a single PDF file", PDF, merge_pdf,
    ("PDF", "PDF"), [Option("bookmarks", "Add a bookmark for each file", type="checkbox", default=True)],
    long_description="Combine several PDFs into one. Drag the files into the order you want.")
reg("split-pdf", "Split PDF", "Organize", "scissors", "Split into one or multiple PDF files", PDF, split_pdf, ("PDF", "PDF"),
    [Option("mode", "Split", default="each", choices=[("each", "Every page into its own file"),
                                                      ("every", "Every N pages"),
                                                      ("ranges", "By page ranges (one file per range)"),
                                                      ("extract", "Extract selected pages into one file")]),
     Option("every", "Pages per file", type="number", default=2, min=1, show_if=("mode", "every")),
     Option("ranges", "Page ranges", type="text", default="1-2, 3-5", show_if=("mode", "ranges|extract"),
            help="Separate ranges with commas, e.g. 1-3, 4, 5-")])
reg("rearrange-pdf", "Rearrange PDF", "Organize", "layers", "Rearrange pages of PDF file", PDF, page_plan, ("PDF", "PDF"),
    [Option("plan", "", type="hidden", default="")], multiple=False, page="pages",
    long_description="Drag the pages into a new order, then save.")
reg("delete-pdf-pages", "PDF Page Deleter", "Organize", "trash", "Delete 1 or more pages from a PDF", PDF, page_plan,
    ("PDF", "PDF"), [Option("plan", "", type="hidden", default="")], multiple=False, page="pages",
    long_description="Click the pages you want to remove, then save.")
reg("rotate-pdf", "Rotate PDF", "Organize", "rotate", "Rotate one or more pages in a PDF file", PDF, rotate_pdf,
    ("PDF", "PDF"), [Option("plan", "", type="hidden", default="")], multiple=False, page="pages",
    long_description="Rotate single pages or all of them, then save.")
reg("crop-pdf", "Crop PDF", "Organize", "crop", "Free PDF cropper", PDF, crop_pdf, ("PDF", "PDF"),
    [Option("mode", "Crop", default="manual", choices=[("manual", "Draw the area to keep"),
                                                       ("auto", "Trim white margins automatically")]),
     O_PAGES, Option("plan", "", type="hidden", default="")], multiple=False, page="crop",
    long_description="Draw the area you want to keep, or let it trim white margins for you.")

# Optimize & extract
reg("compress-pdf", "Compress PDF", "Optimize & extract", "compress", "Lessen the file size of a PDF file", PDF, compress_pdf,
    ("PDF", "PDF"),
    [Option("level", "Compression", default="medium", choices=[("low", "Light (best quality)"), ("medium", "Recommended"),
                                                               ("high", "Strong (smallest file)")]),
     Option("strip", "Remove metadata", type="checkbox", default=False)])
reg("extract-images-pdf", "Extract images PDF", "Optimize & extract", "image", "Download the images from a PDF", PDF,
    extract_images, ("PDF", "IMG"), [Option("min_size", "Skip images smaller than (pixels)", type="number", default=32, min=0)])
reg("pdf-to-text", "PDF to Text", "Optimize & extract", "text", "Convert a PDF to Text", PDF, pdf_to_text, ("PDF", "TXT"),
    [O_PAGES, Option("markers", "Add page separators", type="checkbox", default=True)])
reg("extract-text-pdf", "Extract text from PDF", "Optimize & extract", "doc", "Extract text from PDF document", PDF,
    extract_text, ("PDF", "MD"),
    [Option("format", "Output", default="md", choices=[("md", "Markdown (keeps headings, lists, tables)"),
                                                       ("txt", "Plain text file")]), O_PAGES],
    long_description="Pull out the text with its structure: headings, lists and tables stay intact.")
reg("remove-watermark-pdf", "PDF Watermark Remover", "Optimize & extract", "eraser", "Remove Watermark from PDF", PDF,
    remove_watermark, ("PDF", "PDF"),
    [Option("text", "Watermark text (optional)", type="text", default="", help="If the watermark is text, type it exactly"),
     Option("all_annots", "Also remove all comments and stamps", type="checkbox", default=False)],
    long_description="Removes watermark layers, stamps and watermark text. Watermarks baked into scanned images can't be removed.")

# Edit & sign
EDIT_PLAN = [Option("plan", "", type="hidden", default="")]
reg("edit-pdf", "Edit PDF", "Edit & sign", "edit", "Free PDF Editor", PDF, apply_edits, None, EDIT_PLAN,
    multiple=False, page="editor", long_description="Add text, images, shapes and drawings, or white out content.")
reg("annotate-pdf", "Annotate PDF", "Edit & sign", "edit", "Highlight, draw and comment on a PDF", PDF, apply_edits, None,
    EDIT_PLAN, multiple=False, page="editor", long_description="Highlight, draw, add shapes and sticky notes.")
reg("add-text-pdf", "Add Text", "Edit & sign", "text", "Add Text to PDF", PDF, apply_edits, None, EDIT_PLAN,
    multiple=False, page="editor", long_description="Click anywhere on a page to type.")
reg("esign-pdf", "eSign PDF", "Edit & sign", "sign", "E-sign a PDF with a font or with your signature", PDF, apply_edits,
    None, EDIT_PLAN, multiple=False, page="editor",
    long_description="Draw, type or upload your signature and place it on the page.")
reg("create-pdf", "Create PDF", "Edit & sign", "plus", "Free PDF Creator", [], apply_edits, None,
    EDIT_PLAN + [Option("title", "Document title", type="text", default="New document")], multiple=False, page="editor",
    needs_files=False, long_description="Start from blank pages and add text, images and shapes.")
reg("add-page-numbers", "Add Numbers to PDF", "Edit & sign", "hash", "Add page numbers to a PDF file", PDF, add_page_numbers,
    ("PDF", "PDF"),
    [Option("position", "Position", default="bottom-center",
            choices=[("bottom-center", "Bottom center"), ("bottom-right", "Bottom right"), ("bottom-left", "Bottom left"),
                     ("top-center", "Top center"), ("top-right", "Top right"), ("top-left", "Top left")]),
     Option("format", "Format", default="{n}", choices=[("{n}", "1"), ("Page {n}", "Page 1"),
                                                        ("Page {n} of {total}", "Page 1 of 9"), ("{n} / {total}", "1 / 9"),
                                                        ("- {n} -", "- 1 -")]),
     Option("start", "Start at", type="number", default=1, min=0),
     Option("size", "Font size", type="number", default=11, min=4),
     Option("color", "Color", type="color", default="#333333"), O_PAGES])
reg("add-watermark-pdf", "Add Watermark", "Edit & sign", "stamp", "Stamp an image or text over your PDF", PDF, add_watermark,
    ("PDF", "PDF"),
    [Option("kind", "Watermark", default="text", choices=[("text", "Text"), ("image", "Image")]),
     Option("text", "Text", type="text", default="CONFIDENTIAL", show_if=("kind", "text")),
     Option("size", "Font size", type="number", default=60, min=4, show_if=("kind", "text")),
     Option("color", "Color", type="color", default="#9bc139", show_if=("kind", "text")),
     Option("image", "Image", type="file", default=None, accept=[".png", ".jpg", ".jpeg", ".webp"], show_if=("kind", "image")),
     Option("scale", "Image size (% of page)", type="number", default=40, min=5, show_if=("kind", "image")),
     Option("position", "Position", default="diagonal",
            choices=[("diagonal", "Diagonal (center)"), ("center", "Center"), ("top-left", "Top left"),
                     ("top-center", "Top center"), ("top-right", "Top right"), ("bottom-left", "Bottom left"),
                     ("bottom-center", "Bottom center"), ("bottom-right", "Bottom right")]),
     Option("opacity", "Opacity (%)", type="number", default=30, min=5), O_PAGES])

# Security
reg("unlock-pdf", "Unlock PDF", "Security", "unlock", "Remove the password from a PDF file (requires the password)", PDF,
    unlock_pdf, ("PDF", "PDF"), [O_PASSWORD])
reg("protect-pdf", "Protect PDF", "Security", "lock", "Add a password to a PDF file", PDF, protect_pdf, ("PDF", "PDF"),
    [O_PASSWORD, Option("confirm", "Repeat password", type="password", default=""),
     Option("allow_print", "Allow printing", type="checkbox", default=True),
     Option("allow_copy", "Allow copying text", type="checkbox", default=False),
     Option("allow_edit", "Allow editing", type="checkbox", default=False)],
    long_description="Encrypt a PDF with AES-256 so it needs a password to open.")

# Convert to PDF
reg("jpg-to-pdf", "JPG to PDF", "Convert to PDF", "image", "Upload images and receive as a PDF", [".jpg", ".jpeg"],
    images_to_pdf, ("JPG", "PDF"), IMG_OPTS)
reg("png-to-pdf", "PNG to PDF", "Convert to PDF", "image", "Upload images and receive as a PDF", [".png"], images_to_pdf,
    ("PNG", "PDF"), IMG_OPTS)
reg("images-to-pdf", "Images to PDF", "Convert to PDF", "image", "Add images to a PDF (any format)",
    [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif"], images_to_pdf, ("IMG", "PDF"), IMG_OPTS)
reg("heic-to-pdf", "HEIC to PDF", "Convert to PDF", "image", "Upload iPhone photos and receive as a PDF", [".heic", ".heif"],
    images_to_pdf, ("HEIC", "PDF"), IMG_OPTS)
reg("tiff-to-pdf", "TIFF to PDF", "Convert to PDF", "image", "Upload TIFF images (also multi-page) and receive a PDF",
    [".tif", ".tiff"], images_to_pdf, ("TIFF", "PDF"), IMG_OPTS)
reg("webp-to-pdf", "WEBP to PDF", "Convert to PDF", "image", "Upload images and receive as a PDF", [".webp"], images_to_pdf,
    ("WEBP", "PDF"), IMG_OPTS)
reg("gif-to-pdf", "GIF to PDF", "Convert to PDF", "image", "Upload images and receive as a PDF", [".gif"], images_to_pdf,
    ("GIF", "PDF"), IMG_OPTS)
reg("eps-to-pdf", "EPS to PDF", "Convert to PDF", "image", "Convert EPS graphics to PDF", [".eps", ".ps"], eps_to_pdf,
    ("EPS", "PDF"), requires="Ghostscript")
reg("word-to-pdf", "Word to PDF", "Convert to PDF", "doc", "Convert a Word document to PDF",
    [".docx", ".doc", ".odt", ".rtf", ".txt"], office_to_pdf, ("DOCX", "PDF"), requires="LibreOffice")
reg("powerpoint-to-pdf", "PowerPoint to PDF", "Convert to PDF", "slides", "Convert a PowerPoint presentation to PDF",
    [".pptx", ".ppt", ".odp"], office_to_pdf, ("PPTX", "PDF"), requires="LibreOffice")
reg("epub-to-pdf", "EPUB to PDF", "Convert to PDF", "book", "Convert EPUB file to PDF file", [".epub"], ebook_to_pdf,
    ("EPUB", "PDF"), [Option("size", "Page size", default="a4", choices=[("a4", "A4"), ("letter", "US Letter")]),
                      Option("font", "Font size", type="number", default=11, min=6)])
reg("mobi-to-pdf", "MOBI to PDF", "Convert to PDF", "book", "Convert MOBI file to PDF file", [".mobi"], ebook_to_pdf,
    ("MOBI", "PDF"), [Option("size", "Page size", default="a4", choices=[("a4", "A4"), ("letter", "US Letter")]),
                      Option("font", "Font size", type="number", default=11, min=6)])
reg("azw3-to-pdf", "AZW3 to PDF", "Convert to PDF", "book", "Convert AZW3 (Kindle) file to PDF file", [".azw3", ".azw"],
    ebook_to_pdf, ("AZW3", "PDF"), requires="Calibre")
reg("url-to-pdf", "URL to PDF", "Convert to PDF", "link", "Enter a URL and receive the PC or mobile web page as a PDF", [],
    url_to_pdf, ("URL", "PDF"),
    [Option("url", "Web address", type="url", default="", help="e.g. https://example.com"),
     Option("device", "Layout", default="desktop", choices=[("desktop", "Desktop"), ("mobile", "Mobile")])],
    needs_files=False, page="url", requires="Chrome or Edge")
reg("outlook-to-pdf", "MS Outlook to PDF", "Convert to PDF", "mail", "Upload an Outlook email (.msg or .eml) and get a PDF",
    [".msg", ".eml"], outlook_to_pdf, ("MSG", "PDF"))

# Convert from PDF
reg("pdf-to-jpg", "PDF to JPG", "Convert from PDF", "image", "Convert PDF to JPG and download each page as an image", PDF,
    pdf_to_images("jpg"), ("PDF", "JPG"),
    [O_DPI, Option("quality", "JPG quality", type="number", default=88, min=10), O_PAGES])
reg("pdf-to-png", "PDF to PNG", "Convert from PDF", "image", "Convert PDF to PNG and download each page as an image", PDF,
    pdf_to_images("png"), ("PDF", "PNG"),
    [O_DPI, Option("transparent", "Transparent background", type="checkbox", default=False), O_PAGES])
reg("pdf-to-tiff", "PDF to TIFF", "Convert from PDF", "image", "Convert PDF to a multi-page TIFF image", PDF,
    pdf_to_images("tiff"), ("PDF", "TIFF"), [O_DPI, O_PAGES])
reg("pdf-to-word", "PDF to Word", "Convert from PDF", "doc", "Convert a PDF to an editable Word document", PDF, pdf_to_word,
    ("PDF", "DOCX"))
reg("pdf-to-excel", "PDF to Excel", "Convert from PDF", "table", "Convert tables from PDF to XLSX", PDF, pdf_to_excel,
    ("PDF", "XLSX"),
    [Option("layout", "Tables", default="sheets", choices=[("sheets", "One sheet per table"), ("one", "All tables on one sheet")]),
     Option("fallback", "No tables found? Put each text line in a row", type="checkbox", default=True)])
reg("pdf-to-csv", "PDF to CSV", "Convert from PDF", "table", "Extract tables from PDF to CSV", PDF, pdf_to_csv, ("PDF", "CSV"))
reg("pdf-to-powerpoint", "PDF to PowerPoint", "Convert from PDF", "slides", "Turn every PDF page into a PowerPoint slide", PDF,
    pdf_to_pptx, ("PDF", "PPTX"), [O_DPI, Option("notes", "Copy page text into speaker notes", type="checkbox", default=True)])
reg("pdf-to-epub", "PDF to EPUB", "Convert from PDF", "book", "Convert PDF file to EPUB file", PDF, pdf_to_ebook("epub"),
    ("PDF", "EPUB"))
reg("pdf-to-mobi", "PDF to MOBI", "Convert from PDF", "book", "Convert PDF file to MOBI file", PDF, pdf_to_ebook("mobi"),
    ("PDF", "MOBI"), requires="Calibre")
reg("pdf-to-azw3", "PDF to AZW3", "Convert from PDF", "book", "Convert PDF file to AZW3 (Kindle) file", PDF,
    pdf_to_ebook("azw3"), ("PDF", "AZW3"), requires="Calibre")


def requirement_available(name: str) -> bool:
    """Is the external program a tool needs installed on this computer?"""
    checks = {
        "LibreOffice": find_libreoffice,
        "Calibre": find_calibre,
        "Chrome or Edge": find_browser,
        "Ghostscript": lambda: shutil.which("gs") or shutil.which("gswin64c") or shutil.which("gswin32c")
        or (Path(r"C:\Program Files\gs").exists() and any(Path(r"C:\Program Files\gs").glob("*/bin/gswin64c.exe"))),
    }
    if name == "Tesseract OCR":
        from .ai_tools import tesseract_cmd
        return bool(tesseract_cmd())
    if name in ("rembg", "faster-whisper"):
        import importlib.util
        return importlib.util.find_spec(name.replace("-", "_")) is not None
    if name == "yt-dlp":
        import importlib.util
        return importlib.util.find_spec("yt_dlp") is not None
    if name == "FFmpeg":
        from .video_tools import find_ffmpeg
        return bool(find_ffmpeg())
    check = checks.get(name)
    return bool(check()) if check else True
