"""Document tools, batch 6: PDF stamp with signature, Markdown to PDF with themes, label printer."""
from __future__ import annotations

import datetime as dt
import html
import io
import math
import random
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw, ImageFilter

from .converters import out_path
from .media_tools import font, hex_rgb
from .pdf_tools import O_PAGES, PDF, find_browser, html_to_pdf, open_pdf, parse_pages, place_box
from .registry import Option, Tool, ToolError, register

# ---------------------------------------------------------------------------
# PDF stamp
# ---------------------------------------------------------------------------
STAMPS = {"approved": ("APPROVED", "#2e8b57"), "paid": ("PAID", "#2e8b57"), "draft": ("DRAFT", "#7a7a7a"), "confidential": ("CONFIDENTIAL", "#c0392b"),
          "received": ("RECEIVED", "#1f6fb2"), "copy": ("COPY", "#1f6fb2"), "void": ("VOID", "#c0392b"), "rejected": ("REJECTED", "#c0392b"),
          "checked": ("CHECKED", "#2e8b57"), "urgent": ("URGENT", "#d35400"),
          "genehmigt": ("GENEHMIGT", "#2e8b57"), "bezahlt": ("BEZAHLT", "#2e8b57"), "entwurf": ("ENTWURF", "#7a7a7a"), "vertraulich": ("VERTRAULICH", "#c0392b"),
          "eingegangen": ("EINGEGANGEN", "#1f6fb2"), "kopie": ("KOPIE", "#1f6fb2"), "geprueft": ("GEPRÜFT", "#2e8b57")}


def stamp_image(text: str, sub: str, color: tuple[int, int, int], rubber: bool, angle: float, sig: Image.Image | None = None) -> Image.Image:
    """Draw a rubber-stamp style box at high resolution; returns RGBA."""
    big, small = font(150), font(62)
    probe = ImageDraw.Draw(Image.new("L", (1, 1)))
    tw = probe.textbbox((0, 0), text, font=big)
    sw = probe.textbbox((0, 0), sub, font=small) if sub else (0, 0, 0, 0)
    sig_h = 0
    if sig is not None:
        sig_h = 220
        sig = sig.convert("RGBA")
        sig = sig.resize((max(1, int(sig.width * sig_h / sig.height)), sig_h), Image.LANCZOS)
    w = max(tw[2] - tw[0], sw[2] - sw[0], sig.width if sig is not None else 0) + 140
    h = (tw[3] - tw[1]) + (sw[3] - sw[1] + 40 if sub else 0) + 130 + (sig_h + 20 if sig is not None else 0)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    col = (*color, 255)
    d.rounded_rectangle((8, 8, w - 9, h - 9), radius=36, outline=col, width=14)
    d.rounded_rectangle((34, 34, w - 35, h - 35), radius=22, outline=col, width=5)
    y = 62
    d.text(((w - (tw[2] - tw[0])) / 2 - tw[0], y - tw[1]), text, font=big, fill=col)
    y += tw[3] - tw[1] + 34
    if sub:
        d.line((90, y - 14, w - 90, y - 14), fill=col, width=4)
        d.text(((w - (sw[2] - sw[0])) / 2 - sw[0], y + 6 - sw[1]), sub, font=small, fill=col)
        y += sw[3] - sw[1] + 40
    if rubber:  # worn ink: random speckles cut out of the stamp
        rnd = random.Random(hash(text + sub) & 0xFFFF)
        mask = Image.new("L", im.size, 255)
        md = ImageDraw.Draw(mask)
        for _ in range(int(w * h / 900)):
            x0, y0, r = rnd.randrange(w), rnd.randrange(h), rnd.choice((2, 3, 3, 4, 6))
            md.ellipse((x0, y0, x0 + r, y0 + r), fill=rnd.choice((0, 60, 120)))
        mask = mask.filter(ImageFilter.GaussianBlur(1.2))
        a = im.getchannel("A")
        im.putalpha(Image.composite(a, Image.new("L", im.size, 0), mask))
    if sig is not None:
        im.alpha_composite(sig, ((w - sig.width) // 2, h - sig_h - 60))
    if angle:
        im = im.rotate(angle, resample=Image.BICUBIC, expand=True)
    return im


def pdf_stamp(files, opts, outdir):
    preset = opts.get("preset", "approved")
    text, color_hex = STAMPS.get(preset, ("", "#c0392b"))
    if preset == "custom":
        text = (opts.get("text") or "").strip().upper()
        if not text:
            raise ToolError("Type the stamp text.")
    if opts.get("color_mode") == "custom":
        color_hex = opts.get("color") or color_hex
    sub_mode, today = opts.get("sub", "date"), dt.date.today()
    datestr = today.strftime("%d.%m.%Y") if opts.get("date_format", "de") == "de" else today.isoformat() if opts.get("date_format") == "iso" else today.strftime("%m/%d/%Y")
    name = (opts.get("name") or "").strip()
    sub = {"date": datestr, "date_name": f"{datestr} · {name}" if name else datestr, "name": name, "none": ""}.get(sub_mode, datestr)
    sig = None
    if opts.get("signature"):
        try:
            sig = Image.open(opts["signature"])
            sig.load()
        except Exception:  # noqa: BLE001
            raise ToolError("The signature picture could not be opened.")
    angle = max(-45, min(45, int(opts.get("angle") or 0)))
    im = stamp_image(text, sub, hex_rgb(color_hex, (192, 57, 43)), opts.get("style", "rubber") == "rubber", angle, sig)
    opacity = max(10, min(100, int(opts.get("opacity") or 90))) / 100
    if opacity < 1:
        im.putalpha(im.getchannel("A").point(lambda a: int(a * opacity)))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    png = buf.getvalue()
    scale = max(5, min(80, int(opts.get("size") or 28))) / 100
    out = []
    for f in files:
        doc = open_pdf(f)
        for i in parse_pages(opts.get("pages", ""), doc.page_count):
            page = doc[i]
            page.remove_rotation()
            r = page.rect
            w = r.width * scale
            h = w * im.height / im.width
            page.insert_image(place_box(r, w, h, opts.get("position", "top-right")), stream=png, overlay=True)
        dest = out_path(outdir, f"{f.stem} (stamped)", ".pdf")
        doc.save(dest, garbage=3, deflate=True)
        doc.close()
        out.append(dest)
    return out


# ---------------------------------------------------------------------------
# Markdown to PDF
# ---------------------------------------------------------------------------
BASE_CSS = """
@page { size: %(paper)s; margin: %(margin)smm %(margin)smm %(margin_b)smm; %(page_box)s }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-size: %(fs)spt; line-height: 1.6; }
img { max-width: 100%%; }
pre, code { font-family: "JetBrains Mono", "DejaVu Sans Mono", Consolas, monospace; font-size: .88em; }
pre { padding: 12px 14px; border-radius: 6px; overflow: visible; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; }
table { border-collapse: collapse; width: 100%%; margin: 1em 0; page-break-inside: avoid; }
th, td { padding: 6px 10px; text-align: left; vertical-align: top; }
h1, h2, h3, h4 { page-break-after: avoid; line-height: 1.25; }
blockquote { margin: 1em 0; padding: .2em 1em; }
hr { border: 0; height: 1px; margin: 2em 0; }
.toc { page-break-after: always; } .toc ul { list-style: none; padding-left: 1.2em; } .toc > ul { padding-left: 0; }
.toc a { text-decoration: none; color: inherit; }
.task-list-item { list-style: none; } .task-list-item input { margin-left: -1.4em; margin-right: .4em; }
.pagebreak { page-break-after: always; }
"""
THEMES = {
    "github": """body { font-family: -apple-system, "Segoe UI", "Noto Sans", "DejaVu Sans", Arial, sans-serif; color: #1f2328; }
h1, h2 { border-bottom: 1px solid #d1d9e0; padding-bottom: .3em; } a { color: #0969da; }
code { background: #eff1f3; padding: .15em .35em; border-radius: 4px; } pre { background: #f6f8fa; } pre code { background: none; padding: 0; }
th, td { border: 1px solid #d1d9e0; } th { background: #f6f8fa; } blockquote { color: #59636e; border-left: 4px solid #d1d9e0; } hr { background: #d1d9e0; }""",
    "academic": """body { font-family: "Libertinus Serif", "Latin Modern Roman", Georgia, "DejaVu Serif", "Times New Roman", serif; color: #111; text-align: justify; hyphens: auto; }
h1 { text-align: center; font-size: 1.9em; font-weight: 600; margin-bottom: .2em; } h2 { font-size: 1.3em; margin-top: 1.6em; } h2, h3 { font-weight: 600; }
a { color: #1a3d7c; } code { background: #f2f2f2; padding: .1em .3em; } pre { background: #f7f7f7; border: 1px solid #e3e3e3; }
th { border-top: 2px solid #111; border-bottom: 1px solid #111; } td { border-bottom: 1px solid #ddd; } tr:last-child td { border-bottom: 2px solid #111; }
blockquote { font-style: italic; border-left: 3px solid #bbb; } hr { background: #999; }""",
    "localwow": """body { font-family: "Inter", "Segoe UI", "DejaVu Sans", Arial, sans-serif; color: #202020; }
h1 { font-size: 2.1em; color: #202020; border-left: 6px solid #9bc139; padding-left: 14px; } h2 { color: #2b2b2b; border-bottom: 2px solid #9bc139; padding-bottom: .2em; }
h3 { color: #138a72; } a { color: #138a72; } code { background: #eef5e0; color: #2b2b2b; padding: .15em .35em; border-radius: 4px; }
pre { background: #202020; color: #e6e6e6; border-left: 4px solid #1abc9c; } pre code { background: none; color: inherit; }
th { background: #2b2b2b; color: #fff; } td { border-bottom: 1px solid #e2e2e2; } tr:nth-child(even) td { background: #f7f9f2; }
blockquote { background: #f2f9f7; border-left: 4px solid #1abc9c; color: #333; } hr { background: linear-gradient(90deg, #9bc139, #1abc9c); height: 2px; }""",
    "minimal": """body { font-family: "Helvetica Neue", Helvetica, "DejaVu Sans", Arial, sans-serif; color: #222; font-weight: 300; }
h1, h2, h3 { font-weight: 500; letter-spacing: -.01em; } h1 { font-size: 2.2em; } a { color: #222; } code { background: #f4f4f4; padding: .1em .3em; }
pre { background: #fafafa; border: 1px solid #eee; } td, th { border-bottom: 1px solid #eee; } th { font-weight: 500; } blockquote { color: #666; border-left: 2px solid #ccc; } hr { background: #eee; }""",
    "business": """body { font-family: "Calibri", "Carlito", "Segoe UI", "DejaVu Sans", Arial, sans-serif; color: #1d2733; }
h1 { color: #fff; background: #1f3b5a; padding: 14px 18px; border-radius: 4px; font-size: 1.8em; } h2 { color: #1f3b5a; border-bottom: 2px solid #1f3b5a; }
h3 { color: #2f6690; } a { color: #2f6690; } code { background: #edf2f7; padding: .1em .3em; } pre { background: #f4f7fa; border-left: 4px solid #2f6690; }
th { background: #1f3b5a; color: #fff; } td { border-bottom: 1px solid #d5dde6; } tr:nth-child(even) td { background: #f4f7fa; }
blockquote { border-left: 4px solid #2f6690; background: #f4f7fa; } hr { background: #1f3b5a; }""",
    "dark": """html, body { background: #202020; } body { font-family: "Inter", "Segoe UI", "DejaVu Sans", Arial, sans-serif; color: #e6e6e6; }
h1, h2 { color: #9bc139; } h3 { color: #1abc9c; } a { color: #1abc9c; } code { background: #2b2b2b; padding: .15em .35em; border-radius: 4px; }
pre { background: #161616; border: 1px solid #333; } th { background: #2b2b2b; } td, th { border-bottom: 1px solid #3a3a3a; } blockquote { border-left: 4px solid #9bc139; color: #bdbdbd; } hr { background: #3a3a3a; }
@page { background: #202020; }""",
}
PYG_STYLE = {"github": "default", "academic": "default", "localwow": "monokai", "minimal": "friendly", "business": "default", "dark": "monokai"}


def render_markdown(text: str, opts: dict, title: str) -> str:
    import markdown
    from pygments.formatters import HtmlFormatter

    text = re.sub(r"(?m)^\\pagebreak\s*$|^<!--\s*pagebreak\s*-->\s*$", '<div class="pagebreak"></div>', text)
    exts = ["extra", "sane_lists", "toc", "codehilite", "admonition", "smarty"]
    md = markdown.Markdown(extensions=exts, extension_configs={"codehilite": {"guess_lang": False, "css_class": "hl"}, "toc": {"permalink": False}})
    body = md.convert(text)
    body = re.sub(r"<li>\[( |x|X)\]", lambda m: f'<li class="task-list-item"><input type="checkbox" disabled{" checked" if m.group(1) != " " else ""}>', body)
    theme = opts.get("theme", "github")
    paper = {"a4": "A4", "letter": "Letter", "a5": "A5", "legal": "Legal"}.get(opts.get("paper", "a4"), "A4")
    margin = max(5, min(40, int(opts.get("margin") or 18)))
    numbers = opts.get("numbers", True)
    page_box = '@bottom-center { content: counter(page) " / " counter(pages); font: 9pt sans-serif; color: #888; }' if numbers else ""
    css = BASE_CSS % {"paper": paper, "margin": margin, "margin_b": margin + (4 if numbers else 0), "page_box": page_box, "fs": opts.get("font_size") or 11}
    css += THEMES.get(theme, THEMES["github"]) + HtmlFormatter(style=PYG_STYLE.get(theme, "default")).get_style_defs(".hl")
    css += " .hl pre { background: transparent; padding: 0; margin: 0; } .hl { border-radius: 6px; }"
    if theme in ("localwow", "dark"):
        css += " .hl { background: #161616; padding: 12px 14px; } pre { background: #161616; }"
    toc = f'<nav class="toc"><h2>{"Inhalt" if opts.get("lang") == "de" else "Contents"}</h2>{md.toc}</nav>' if opts.get("toc") and md.toc_tokens else ""
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>{css}</style></head>'
            f"<body>{toc}{body}</body></html>")


def markdown_to_pdf(files, opts, outdir):
    exe = find_browser()
    out = []
    for f in files:
        raw = f.read_text(encoding="utf-8", errors="replace")
        title = next((m.group(1).strip() for m in [re.search(r"(?m)^#\s+(.+)$", raw)] if m), f.stem)
        doc = render_markdown(raw, opts, title)
        dest = out_path(outdir, f.stem, ".pdf")
        if exe:
            with tempfile.TemporaryDirectory() as tmp:
                src = Path(tmp) / "doc.html"
                # Relative pictures next to the Markdown file can't be uploaded with it; inline data: URLs work.
                src.write_text(doc, encoding="utf-8")
                cmd = [exe, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", f"--user-data-dir={tmp}/p",
                       "--no-pdf-header-footer", "--run-all-compositor-stages-before-draw", "--virtual-time-budget=4000",
                       "--blink-settings=imagesEnabled=true", f"--print-to-pdf={dest}", src.as_uri()]
                try:
                    subprocess.run(cmd, capture_output=True, timeout=120)
                except subprocess.TimeoutExpired:
                    raise ToolError("Making the PDF took too long.")
        if not dest.exists() or dest.stat().st_size < 300:
            # No Chrome/Edge: simpler layout with the built-in PDF engine.
            html_to_pdf(re.sub(r"(?s)<style>.*?</style>", "", doc), dest)
        if opts.get("html"):
            hdest = out_path(outdir, f.stem, ".html")
            hdest.write_text(doc, encoding="utf-8")
            out.append(hdest)
        out.append(dest)
    return out


register(Tool("pdf-stamp", "PDF Stamp & Signature", "pdf", "Put an APPROVED, PAID or own stamp with date and signature on PDFs", PDF, pdf_stamp,
              group="Edit & sign", icon="stamp", formats=("PDF", "PDF"),
              long_description="Looks like a real rubber stamp (or clean, if you like). Adds today's date and your name, and an optional "
                               "signature picture inside the stamp. Choose the pages and the corner. Several PDFs at once.",
              options=[Option("preset", "Stamp", default="approved", choices=[
                  ("approved", "APPROVED"), ("paid", "PAID"), ("received", "RECEIVED"), ("checked", "CHECKED"), ("draft", "DRAFT"),
                  ("confidential", "CONFIDENTIAL"), ("copy", "COPY"), ("urgent", "URGENT"), ("rejected", "REJECTED"), ("void", "VOID"),
                  ("genehmigt", "GENEHMIGT"), ("bezahlt", "BEZAHLT"), ("eingegangen", "EINGEGANGEN"), ("geprueft", "GEPRÜFT"),
                  ("entwurf", "ENTWURF"), ("vertraulich", "VERTRAULICH"), ("kopie", "KOPIE"), ("custom", "Own text")]),
                  Option("text", "Stamp text", type="text", default="", show_if=("preset", "custom")),
                  Option("sub", "Second line", default="date", choices=[("date", "Today's date"), ("date_name", "Date and name"), ("name", "Name"), ("none", "Nothing")]),
                  Option("name", "Name", type="text", default="", show_if=("sub", "date_name|name")),
                  Option("date_format", "Date format", default="de", choices=[("de", "31.12.2025"), ("iso", "2025-12-31"), ("us", "12/31/2025")], show_if=("sub", "date|date_name")),
                  Option("signature", "Signature picture (optional)", type="file", accept=[".png", ".jpg", ".jpeg", ".webp"],
                         help="A PNG with a transparent background looks best. Make one with Signature Maker or eSign PDF."),
                  Option("position", "Position", default="top-right", choices=[("top-right", "Top right"), ("top-left", "Top left"), ("top-center", "Top center"),
                                                                                ("center", "Center"), ("bottom-right", "Bottom right"), ("bottom-left", "Bottom left"), ("bottom-center", "Bottom center")]),
                  Option("size", "Size (% of page width)", type="number", default=28, min=5),
                  Option("angle", "Tilt (degrees)", type="number", default=-12),
                  Option("style", "Look", default="rubber", choices=[("rubber", "Rubber stamp (worn ink)"), ("clean", "Clean")]),
                  Option("color_mode", "Color", default="preset", choices=[("preset", "Matching the stamp"), ("custom", "Own color")]),
                  Option("color", "Own color", type="color", default="#c0392b", show_if=("color_mode", "custom")),
                  Option("opacity", "Opacity (%)", type="number", default=90, min=10), O_PAGES]))

register(Tool("markdown-to-pdf", "Markdown to PDF", "pdf", "Turn Markdown files into nicely styled PDFs with themes", [".md", ".markdown", ".txt"], markdown_to_pdf,
              group="Convert to PDF", icon="doc", formats=("MD", "PDF"),
              long_description="Six themes (GitHub, Academic, LocalWOW, Minimal, Business, Dark), code highlighting, tables, task lists, "
                               "footnotes, a table of contents and page numbers. Put \\pagebreak on its own line for a new page.",
              options=[Option("theme", "Theme", default="github", choices=[("github", "GitHub"), ("academic", "Academic (serif)"), ("localwow", "LocalWOW"),
                                                                           ("minimal", "Minimal"), ("business", "Business"), ("dark", "Dark")]),
                       Option("paper", "Paper", default="a4", choices=[("a4", "A4"), ("letter", "Letter"), ("a5", "A5"), ("legal", "Legal")]),
                       Option("margin", "Margins (mm)", type="number", default=18, min=5),
                       Option("font_size", "Font size (pt)", default="11", choices=[(s, s) for s in ("9", "10", "11", "12", "13", "14")]),
                       Option("toc", "Table of contents", type="checkbox", default=False),
                       Option("numbers", "Page numbers", type="checkbox", default=True),
                       Option("html", "Also save as HTML", type="checkbox", default=False)]))

register(Tool("label-printer", "Label & Sticker Printer", "office", "Print address labels, stickers and QR labels on Avery/Herma sheets",
              [], None, group="Print", icon="grid", page="app", needs_files=False, multiple=False,
              long_description="Pick a sheet (Avery Zweckform, Herma, Avery US or your own size), type a label or fill many from a CSV, add "
                               "QR codes or barcodes, and skip labels you already used. Prints exactly to the millimetre."))
