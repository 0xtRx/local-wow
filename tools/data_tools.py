"""Data, developer and finance tools.

All of them run in the browser (page="app"). The server only helps where the
browser can't: reading Excel files, making QR codes and fetching exchange rates.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import urllib.request
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

from .converters import json_value, read_csv, read_workbook, trim_rows
from .registry import Tool, ToolError, register

TABLE_FILES = [".csv", ".tsv", ".txt", ".xlsx", ".xlsm", ".xls"]
MAX_ROWS = 200_000


def read_table(path: Path) -> list[dict[str, Any]]:
    """[{name, rows, total}] for the CSV viewer and the chart tool."""
    ext = path.suffix.lower()
    if ext in (".csv", ".tsv", ".txt"):
        sheets = [(path.stem, read_csv(path))]
    elif ext in (".xlsx", ".xlsm", ".xls"):
        sheets = read_workbook(path)
    else:
        raise ToolError(f"{path.name}: unsupported file type. Allowed: {', '.join(TABLE_FILES)}")
    out = []
    for name, rows in sheets:
        rows = trim_rows(rows)
        out.append({"name": name, "total": len(rows), "rows": [[json_value(c) for c in r] for r in rows[:MAX_ROWS]]})
    if not any(s["rows"] for s in out):
        raise ToolError(f"No tabular data found in {path.name}.")
    return out


# ---- QR codes ----

def make_qr(data: str, kind: str, ecc: str, scale: int, dark: str, light: str, border: int) -> tuple[bytes, str]:
    try:
        import segno
    except ImportError as exc:
        raise ToolError("QR codes need the 'segno' package (pip install segno).") from exc
    if not data:
        raise ToolError("Enter the text or link for the QR code.")
    try:
        qr = segno.make(data, error=ecc if ecc in "lmqh" else "m", micro=False)
    except Exception as exc:
        raise ToolError("That is too much text for a QR code.") from exc
    import io

    buf = io.BytesIO()
    light_c = None if light in ("", "transparent") else light
    if kind == "svg":
        qr.save(buf, kind="svg", scale=scale, dark=dark, light=light_c, border=border, xmldecl=False)
        return buf.getvalue(), "image/svg+xml"
    qr.save(buf, kind="png", scale=scale, dark=dark, light=light_c, border=border)
    return buf.getvalue(), "image/png"


# ---- Exchange rates (ECB reference rates, cached for offline use) ----

ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
RATES_FILE = Path(os.environ.get("LOCALWOW_DATA", Path(__file__).resolve().parent.parent / "data")) / "rates.json"


def parse_ecb(xml: bytes) -> dict[str, Any]:
    root = ElementTree.fromstring(xml)
    rates, date = {"EUR": 1.0}, None
    for el in root.iter():
        if el.tag.endswith("Cube"):
            if "time" in el.attrib:
                date = el.attrib["time"]
            if "currency" in el.attrib and "rate" in el.attrib:
                rates[el.attrib["currency"]] = float(el.attrib["rate"])
    if len(rates) < 10:
        raise ValueError("unexpected ECB data")
    return {"base": "EUR", "date": date, "rates": rates, "source": "European Central Bank"}


def get_rates(refresh: bool = False) -> dict[str, Any]:
    """Fresh ECB rates when online (at most every 6 hours), otherwise the last saved ones."""
    cached = None
    if RATES_FILE.exists():
        try:
            cached = json.loads(RATES_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            cached = None
    age_ok = cached and (dt.datetime.now().timestamp() - cached.get("fetched", 0) < 6 * 3600)
    if cached and age_ok and not refresh:
        return {**cached, "offline": False}
    try:
        with urllib.request.urlopen(ECB_URL, timeout=6) as r:
            data = parse_ecb(r.read())
        data["fetched"] = dt.datetime.now().timestamp()
        RATES_FILE.parent.mkdir(parents=True, exist_ok=True)
        RATES_FILE.write_text(json.dumps(data), encoding="utf-8")
        return {**data, "offline": False}
    except Exception:
        if cached:
            return {**cached, "offline": True}
        return {"base": "EUR", "date": None, "rates": {}, "offline": True}


# ---- Registration ----

APPS = [
    # (slug, name, category, group, icon, description, long description)
    ("csv-viewer", "CSV & Excel Viewer", "data", "View", "table", "Open CSV and Excel files as a table: sort, filter and search",
     "Click a column to sort, type in the filter row, export what you see as CSV."),
    ("csv-to-chart", "CSV / Excel to Chart", "data", "View", "chart", "Turn a CSV or Excel file into a chart",
     "Pick the label and value columns, choose a chart type and download it as an image."),
    ("json-formatter", "JSON Formatter", "data", "Format", "braces", "Format, validate, minify and explore JSON",
     "Shows exactly where an error is. Tree view, sort keys, minify, download."),
    ("file-diff", "Text & File Diff", "data", "Compare", "split", "Compare two texts or files and see what changed",
     "Side by side or inline, word-level highlights. Works with code, CSV, JSON and plain text."),
    ("vat-calculator", "VAT Calculator", "finance", "Tax", "percent", "Add or remove VAT (Umsatzsteuer) from a price",
     "Net to gross and gross to net with 19 %, 7 % or any rate."),
    ("currency-converter", "Currency Converter", "finance", "Money", "coins", "Convert between 30+ currencies",
     "Uses the European Central Bank's daily rates. They are saved, so it also works offline with the last known rates."),
    ("qr-code-generator", "QR Code Generator", "dev", "Generate", "qr", "Create QR codes for links, text, Wi-Fi, email and contacts",
     "Colors, size and error correction. Download as PNG or SVG."),
    ("password-generator", "Password Generator", "security", "Passwords", "key", "Create strong random passwords",
     "Uses your browser's secure random generator. Nothing is sent anywhere."),
    ("hash-generator", "Hash Generator", "security", "Hashes", "hash", "MD5, SHA-1, SHA-256, SHA-512 of text or files",
     "Hash a text or a file and compare it with an expected checksum."),
    ("base64", "Base64 Encode / Decode", "dev", "Encode", "code", "Encode or decode Base64 text and files",
     "Text, URL-safe Base64, and files to data URLs and back."),
    ("regex-tester", "Regex Tester", "dev", "Test", "search", "Test regular expressions with live highlighting",
     "Matches, groups and replace preview as you type. JavaScript regex flavor."),
]

for slug, name, cat, group, icon, desc, long in APPS:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))
