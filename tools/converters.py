"""Converter tools: CSV, Excel, JSON and XML conversions plus splitting.

Each handler receives the uploaded files, the parsed options and an output
folder, and returns the list of files it wrote there.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import math
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Iterable

import openpyxl
import xmltodict
from lxml import etree

from .registry import Option, Tool, ToolError, register

EXCEL_EXT = [".xlsx", ".xlsm", ".xls"]
CSV_EXT = [".csv", ".tsv", ".txt"]
XML_EXT = [".xml"]
JSON_EXT = [".json"]

# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------

Rows = list[list[Any]]


def cell_to_str(value: Any) -> str:
    """Render a spreadsheet value the way a person expects to read it."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float):
        if math.isnan(value):
            return ""
        if value.is_integer() and abs(value) < 1e15:
            return str(int(value))
        return repr(value)
    if isinstance(value, dt.datetime):
        if value.time() == dt.time(0, 0):
            return value.date().isoformat()
        return value.isoformat(sep=" ")
    if isinstance(value, (dt.date, dt.time)):
        return value.isoformat()
    return str(value)


def json_value(value: Any) -> Any:
    """Like cell_to_str but keeps numbers and booleans as JSON types."""
    if value is None:
        return None
    if isinstance(value, bool) or isinstance(value, int):
        return value
    if isinstance(value, float):
        if math.isnan(value):
            return None
        return int(value) if value.is_integer() and abs(value) < 1e15 else value
    return cell_to_str(value)


def trim_rows(rows: Rows) -> Rows:
    """Drop fully empty trailing rows and columns."""
    rows = [list(r) for r in rows]
    while rows and all(cell_to_str(c) == "" for c in rows[-1]):
        rows.pop()
    width = 0
    for r in rows:
        for i in range(len(r) - 1, -1, -1):
            if cell_to_str(r[i]) != "":
                width = max(width, i + 1)
                break
    return [(r + [None] * width)[:width] for r in rows]


def read_text(path: Path) -> str:
    data = path.read_bytes()
    for enc in ("utf-8-sig", "utf-16"):
        try:
            text = data.decode(enc)
            if enc == "utf-16" and not data[:2] in (b"\xff\xfe", b"\xfe\xff"):
                continue
            return text
        except UnicodeDecodeError:
            continue
    return data.decode("cp1252", errors="replace")


DELIMITERS = {"auto": None, "comma": ",", "semicolon": ";", "tab": "\t", "pipe": "|"}


def read_csv(path: Path, delimiter: str = "auto") -> Rows:
    text = read_text(path)
    if not text.strip():
        raise ToolError(f"{path.name} is empty.")
    delim = DELIMITERS.get(delimiter)
    if delim is None:
        if path.suffix.lower() == ".tsv":
            delim = "\t"
        else:
            try:
                delim = csv.Sniffer().sniff(text[:20000], delimiters=",;\t|").delimiter
            except csv.Error:
                delim = ","
    rows = list(csv.reader(io.StringIO(text, newline=""), delimiter=delim))
    return trim_rows(rows)


def write_csv(path: Path, rows: Iterable[list[Any]]) -> None:
    # utf-8-sig so Excel opens accented characters correctly.
    with path.open("w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.writer(fh)
        for row in rows:
            writer.writerow([cell_to_str(c) for c in row])


def read_workbook(path: Path) -> list[tuple[str, Rows]]:
    """Return [(sheet name, rows)] with cached formula results as values."""
    suffix = path.suffix.lower()
    try:
        if suffix == ".xls":
            import xlrd

            book = xlrd.open_workbook(str(path))
            sheets = []
            for sh in book.sheets():
                rows = []
                for r in range(sh.nrows):
                    row = []
                    for c in range(sh.ncols):
                        cell = sh.cell(r, c)
                        if cell.ctype == xlrd.XL_CELL_DATE:
                            row.append(xlrd.xldate.xldate_as_datetime(cell.value, book.datemode))
                        elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                            row.append(bool(cell.value))
                        elif cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                            row.append(None)
                        else:
                            row.append(cell.value)
                    rows.append(row)
                sheets.append((sh.name, trim_rows(rows)))
            return sheets
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        sheets = []
        for ws in wb.worksheets:
            sheets.append((ws.title, trim_rows([list(r) for r in ws.iter_rows(values_only=True)])))
        wb.close()
        return sheets
    except ToolError:
        raise
    except Exception as exc:  # corrupt / not really an Excel file
        raise ToolError(f"Could not read {path.name} as an Excel file ({exc}).") from exc


def select_sheets(path: Path, which: str) -> list[tuple[str, Rows]]:
    sheets = read_workbook(path)
    if which == "first":
        sheets = sheets[:1]
    sheets = [s for s in sheets if s[1]] or sheets[:1]
    return sheets


def write_xlsx(path: Path, sheets: list[tuple[str, Rows]], bold_header: bool = True) -> None:
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    used: set[str] = set()
    for name, rows in sheets:
        title = unique_name(safe_sheet_title(name), used)
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append([excel_value(v) for v in row])
        if bold_header and rows:
            for cell in ws[1]:
                cell.font = openpyxl.styles.Font(bold=True)
            ws.freeze_panes = "A2"
        autosize(ws, rows)
    if not wb.worksheets:
        wb.create_sheet("Sheet1")
    wb.save(path)


def excel_value(v: Any) -> Any:
    """Convert numeric-looking strings to numbers so Excel can calculate."""
    if isinstance(v, str):
        s = v.strip()
        if re.fullmatch(r"-?(0|[1-9]\d{0,14})", s):
            return int(s)
        if re.fullmatch(r"-?(0|[1-9]\d*)\.\d+", s) and len(s) < 17:
            return float(s)
        # Strip characters Excel refuses (control chars) to avoid corrupt files.
        return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", v)
    return v


def autosize(ws, rows: Rows) -> None:
    widths: dict[int, int] = {}
    for row in rows[:500]:
        for i, v in enumerate(row):
            widths[i] = max(widths.get(i, 0), len(cell_to_str(v)))
    for i, w in widths.items():
        ws.column_dimensions[openpyxl.utils.get_column_letter(i + 1)].width = min(max(w + 2, 8), 60)


def safe_sheet_title(name: str) -> str:
    name = re.sub(r"[\[\]:*?/\\]", "_", name or "Sheet").strip("'") or "Sheet"
    return name[:31]


def unique_name(name: str, used: set[str], limit: int = 31) -> str:
    candidate, n = name, 2
    while candidate.lower() in used:
        suffix = f" ({n})"
        candidate = name[: limit - len(suffix)] + suffix
        n += 1
    used.add(candidate.lower())
    return candidate


def safe_filename(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    return name[:120] or "file"


def headers_and_records(rows: Rows, has_header: bool = True) -> tuple[list[str], Rows]:
    if not rows:
        return [], []
    width = max(len(r) for r in rows)
    rows = [(list(r) + [None] * width)[:width] for r in rows]
    if has_header:
        raw_headers, body = rows[0], rows[1:]
    else:
        raw_headers, body = [None] * width, rows
    headers: list[str] = []
    used: set[str] = set()
    for i, h in enumerate(raw_headers):
        text = cell_to_str(h).strip() or f"Column {i + 1}"
        headers.append(unique_name(text, used, limit=10_000))
    return headers, body


# ---------------------------- XML helpers ---------------------------------

def parse_xml(path: Path) -> etree._Element:
    parser = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=True, remove_comments=True)
    try:
        return etree.parse(str(path), parser).getroot()
    except etree.XMLSyntaxError as exc:
        raise ToolError(f"{path.name} is not valid XML: {exc}") from exc


def local(tag: Any) -> str:
    return etree.QName(tag).localname if isinstance(tag, str) else ""


def find_record_elements(root: etree._Element) -> list[etree._Element]:
    """Find the list of repeating elements that most likely are the 'rows'."""
    best: tuple[int, int, list] | None = None  # (count, -depth, elements)
    stack = [(root, 0)]
    while stack:
        el, depth = stack.pop()
        groups: dict[str, list] = {}
        for child in el:
            if isinstance(child.tag, str):
                groups.setdefault(child.tag, []).append(child)
                stack.append((child, depth + 1))
        for elems in groups.values():
            # Rows must carry data of their own (children or attributes).
            if not any(len(e) or e.attrib for e in elems):
                continue
            key = (len(elems), -depth)
            if best is None or key > best[:2]:
                best = (len(elems), -depth, elems)
    if best is None:
        return [root]
    if best[0] == 1:
        # No repetition: the single data-bearing child is one record.
        return best[2]
    return best[2]


def flatten_element(el: etree._Element, prefix: str = "", out: dict | None = None) -> dict:
    out = {} if out is None else out

    def put(key: str, value: str) -> None:
        k, n = key, 2
        while k in out:
            k = f"{key}_{n}"
            n += 1
        out[k] = value

    for name, value in el.attrib.items():
        put(f"{prefix}{local(name)}", value)
    children = [c for c in el if isinstance(c.tag, str)]
    if not children:
        text = (el.text or "").strip()
        if prefix and (text or not el.attrib):
            put(prefix.rstrip("."), text)
        elif not prefix and text:
            put("value", text)
        return out
    for child in children:
        name = local(child.tag)
        if len(child) == 0 and not child.attrib:
            put(f"{prefix}{name}", (child.text or "").strip())
        elif len(child) == 0:
            # Leaf with attributes: attributes become sub-columns, text keeps the name.
            for an, av in child.attrib.items():
                put(f"{prefix}{name}.{local(an)}", av)
            if (child.text or "").strip():
                put(f"{prefix}{name}", child.text.strip())
        else:
            flatten_element(child, f"{prefix}{name}.", out)
    return out


def xml_to_table(path: Path) -> tuple[list[str], Rows]:
    root = parse_xml(path)
    records = [flatten_element(e) for e in find_record_elements(root)]
    headers: list[str] = []
    seen: set[str] = set()
    for rec in records:
        for k in rec:
            if k not in seen:
                seen.add(k)
                headers.append(k)
    if not headers:
        raise ToolError(f"No tabular data found in {path.name}.")
    rows = [[rec.get(h, "") for h in headers] for rec in records]
    return headers, rows


def xml_tag(name: Any, fallback: str = "field") -> str:
    """Make a string a valid XML element name."""
    s = re.sub(r"\s+", "_", str(name).strip())
    s = re.sub(r"[^\w.\-]", "_", s, flags=re.UNICODE)
    if not s:
        return fallback
    if not re.match(r"[^\W\d]", s, flags=re.UNICODE) and not s.startswith("_"):
        s = "_" + s
    if s.lower().startswith("xml"):
        s = "_" + s
    return s


def clean_xml_text(s: str) -> str:
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", s)


def table_to_xml(headers: list[str], rows: Rows, root_name: str, row_name: str) -> etree._Element:
    root = etree.Element(xml_tag(root_name, "rows"))
    tags = [xml_tag(h) for h in headers]
    for row in rows:
        r = etree.SubElement(root, xml_tag(row_name, "row"))
        for tag, value in zip(tags, row):
            etree.SubElement(r, tag).text = clean_xml_text(cell_to_str(value))
    return root


def write_xml(path: Path, root: etree._Element) -> None:
    etree.ElementTree(root).write(str(path), pretty_print=True, xml_declaration=True, encoding="UTF-8")


def json_to_xml_element(parent: etree._Element, key: str, value: Any) -> None:
    if isinstance(value, list):
        for item in value:
            json_to_xml_element(parent, key, item)
        return
    el = etree.SubElement(parent, xml_tag(key, "item"))
    if isinstance(value, dict):
        for k, v in value.items():
            if k.startswith("@") and not isinstance(v, (dict, list)):
                el.set(xml_tag(k[1:]), cell_to_str(v))
            elif k == "#text":
                el.text = clean_xml_text(cell_to_str(v))
            else:
                json_to_xml_element(el, k, v)
    elif value is None:
        pass
    elif isinstance(value, bool):
        el.text = "true" if value else "false"
    else:
        el.text = clean_xml_text(cell_to_str(value))


def load_json(path: Path) -> Any:
    try:
        return json.loads(read_text(path))
    except json.JSONDecodeError as exc:
        raise ToolError(f"{path.name} is not valid JSON: {exc}") from exc


# --------------------------------------------------------------------------
# Common options
# --------------------------------------------------------------------------

OPT_DELIMITER = Option(
    "delimiter", "CSV delimiter", default="auto",
    choices=[("auto", "Detect automatically"), ("comma", "Comma ( , )"), ("semicolon", "Semicolon ( ; )"),
             ("tab", "Tab"), ("pipe", "Pipe ( | )")],
)
OPT_SHEETS = Option(
    "sheets", "Sheets", default="all",
    choices=[("all", "All sheets"), ("first", "First sheet only")],
)
OPT_HEADER = Option("header", "First row is a header", type="checkbox", default=True)
OPT_ROOT = Option("root", "Root element name", type="text", default="rows")
OPT_ROW = Option("row", "Row element name", type="text", default="row")


def out_path(outdir: Path, stem: str, ext: str) -> Path:
    base = safe_filename(stem)
    path, n = outdir / f"{base}{ext}", 2
    while path.exists():
        path = outdir / f"{base} ({n}){ext}"
        n += 1
    return path


# --------------------------------------------------------------------------
# Handlers
# --------------------------------------------------------------------------

def excel_to_pdf(files: list[Path], opts: dict, outdir: Path) -> list[Path]:
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".pdf")
        if opts["engine"] == "libreoffice":
            libreoffice_convert(f, dest, "pdf")
        else:
            render_sheets_pdf(select_sheets(f, opts["sheets"]), dest, opts["orientation"], opts["header"])
        outputs.append(dest)
    return outputs


def find_libreoffice() -> str | None:
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    for candidate in (
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def libreoffice_convert(src: Path, dest: Path, fmt: str) -> None:
    exe = find_libreoffice()
    if not exe:
        raise ToolError("LibreOffice is not installed. Install it, or choose the 'Simple table' layout.")
    with tempfile.TemporaryDirectory() as tmp:
        profile = Path(tmp, "profile").as_uri()
        cmd = [exe, f"-env:UserInstallation={profile}", "--headless", "--convert-to", fmt, "--outdir", tmp, str(src)]
        try:
            subprocess.run(cmd, check=True, capture_output=True, timeout=180)
        except (subprocess.SubprocessError, OSError) as exc:
            raise ToolError(f"LibreOffice could not convert {src.name}.") from exc
        produced = Path(tmp, src.stem + "." + fmt)
        if not produced.exists():
            raise ToolError(f"LibreOffice could not convert {src.name}.")
        shutil.move(str(produced), dest)


def render_sheets_pdf(sheets: list[tuple[str, Rows]], dest: Path, orientation: str, bold_header: bool) -> None:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from xml.sax.saxutils import escape

    max_cols = max((max((len(r) for r in rows), default=0) for _, rows in sheets), default=0)
    if orientation == "auto":
        orientation = "landscape" if max_cols > 6 else "portrait"
    pagesize = landscape(A4) if orientation == "landscape" else A4
    margin = 28
    doc = SimpleDocTemplate(str(dest), pagesize=pagesize, leftMargin=margin, rightMargin=margin,
                            topMargin=margin, bottomMargin=margin, title=dest.stem)
    avail = pagesize[0] - 2 * margin
    title_style = ParagraphStyle("t", fontName="Helvetica-Bold", fontSize=13, spaceAfter=8)
    story: list[Any] = []
    for idx, (name, rows) in enumerate(sheets):
        if idx:
            story.append(PageBreak())
        if len(sheets) > 1:
            story.append(Paragraph(escape(name), title_style))
        if not rows:
            story.append(Paragraph("(empty sheet)", ParagraphStyle("e", fontSize=9)))
            continue
        ncols = max(len(r) for r in rows)
        font = 9 if ncols <= 8 else 8 if ncols <= 12 else 7 if ncols <= 16 else 6
        cell = ParagraphStyle("c", fontName="Helvetica", fontSize=font, leading=font * 1.25)
        head = ParagraphStyle("h", parent=cell, fontName="Helvetica-Bold")
        lens = [0] * ncols
        for r in rows[:300]:
            for i, v in enumerate(r):
                lens[i] = max(lens[i], min(len(cell_to_str(v)), 40))
        weights = [max(l, 3) for l in lens]
        total = sum(weights)
        widths = [avail * w / total for w in weights]
        data = []
        for ri, r in enumerate(rows):
            style = head if (ri == 0 and bold_header) else cell
            data.append([Paragraph(escape(cell_to_str(v)).replace("\n", "<br/>"), style) for v in r]
                        + [""] * (ncols - len(r)))
        table = Table(data, colWidths=widths, repeatRows=1 if bold_header else 0)
        ts = [
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#c8ccd4")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ]
        if bold_header:
            ts.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef0f5")))
        table.setStyle(TableStyle(ts))
        story.append(table)
        story.append(Spacer(1, 4))
    doc.build(story)


def csv_to_excel(files, opts, outdir):
    outputs = []
    if opts["combine"] and len(files) > 1:
        dest = out_path(outdir, "combined", ".xlsx")
        write_xlsx(dest, [(f.stem, read_csv(f, opts["delimiter"])) for f in files], opts["header"])
        return [dest]
    for f in files:
        dest = out_path(outdir, f.stem, ".xlsx")
        write_xlsx(dest, [(f.stem, read_csv(f, opts["delimiter"]))], opts["header"])
        outputs.append(dest)
    return outputs


def split_excel(files, opts, outdir):
    outputs = []
    for f in files:
        if opts["mode"] == "sheets":
            outputs += split_excel_by_sheet(f, outdir)
        else:
            n = opts["rows"]
            for name, rows in read_workbook(f):
                header, body = (rows[:1], rows[1:]) if opts["header"] else ([], rows)
                if not body:
                    continue
                parts = math.ceil(len(body) / n)
                for p in range(parts):
                    dest = out_path(outdir, f"{f.stem} - {name} - part {p + 1}", ".xlsx")
                    write_xlsx(dest, [(name, header + body[p * n:(p + 1) * n])], opts["header"])
                    outputs.append(dest)
    if not outputs:
        raise ToolError("Nothing to split: the workbook has no data.")
    return outputs


def split_excel_by_sheet(f: Path, outdir: Path) -> list[Path]:
    if f.suffix.lower() == ".xls":
        return [_write_one(outdir, f"{f.stem} - {n}", n, rows) for n, rows in read_workbook(f)]
    # Load once per sheet and delete the others so formatting is preserved.
    try:
        names = openpyxl.load_workbook(f, read_only=True).sheetnames
    except Exception as exc:
        raise ToolError(f"Could not read {f.name} as an Excel file ({exc}).") from exc
    if len(names) < 2:
        raise ToolError(f"{f.name} has only one sheet. Use 'Every N rows' to split it.")
    outputs = []
    keep_vba = f.suffix.lower() == ".xlsm"
    for name in names:
        wb = openpyxl.load_workbook(f, keep_vba=keep_vba)
        for other in list(wb.sheetnames):
            if other != name:
                del wb[other]
        wb.active = 0
        dest = out_path(outdir, f"{f.stem} - {name}", f.suffix.lower())
        wb.save(dest)
        outputs.append(dest)
    return outputs


def _write_one(outdir, stem, sheet, rows):
    dest = out_path(outdir, stem, ".xlsx")
    write_xlsx(dest, [(sheet, rows)], bold_header=False)
    return dest


def split_csv(files, opts, outdir):
    outputs = []
    for f in files:
        rows = read_csv(f, opts["delimiter"])
        header, body = (rows[:1], rows[1:]) if opts["header"] else ([], rows)
        if not body:
            raise ToolError(f"{f.name} has no data rows to split.")
        if opts["mode"] == "rows":
            size = opts["count"]
        else:
            size = math.ceil(len(body) / min(opts["count"], len(body)))
        parts = math.ceil(len(body) / size)
        for p in range(parts):
            dest = out_path(outdir, f"{f.stem}_part{p + 1}", ".csv")
            write_csv(dest, header + body[p * size:(p + 1) * size])
            outputs.append(dest)
    return outputs


def xml_to_excel(files, opts, outdir):
    outputs = []
    for f in files:
        headers, rows = xml_to_table(f)
        dest = out_path(outdir, f.stem, ".xlsx")
        write_xlsx(dest, [(f.stem, [headers] + rows)])
        outputs.append(dest)
    return outputs


def xml_to_csv(files, opts, outdir):
    outputs = []
    for f in files:
        headers, rows = xml_to_table(f)
        dest = out_path(outdir, f.stem, ".csv")
        write_csv(dest, [headers] + rows)
        outputs.append(dest)
    return outputs


def xml_to_json(files, opts, outdir):
    outputs = []
    for f in files:
        if opts["shape"] == "records":
            headers, rows = xml_to_table(f)
            data: Any = [dict(zip(headers, r)) for r in rows]
        else:
            try:
                data = xmltodict.parse(f.read_bytes(), disable_entities=True)
            except Exception as exc:
                raise ToolError(f"{f.name} is not valid XML: {exc}") from exc
        dest = out_path(outdir, f.stem, ".json")
        dest.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        outputs.append(dest)
    return outputs


def json_to_xml(files, opts, outdir):
    outputs = []
    for f in files:
        data = load_json(f)
        root_name = xml_tag(opts["root"] or "root", "root")
        if isinstance(data, dict) and len(data) == 1 and not isinstance(next(iter(data.values())), list):
            # Already has a single top-level key: use it as the root element.
            key, value = next(iter(data.items()))
            holder = etree.Element("tmp")
            json_to_xml_element(holder, key, value)
            root = holder[0]
        else:
            root = etree.Element(root_name)
            if isinstance(data, list):
                for item in data:
                    json_to_xml_element(root, opts["row"] or "item", item)
            elif isinstance(data, dict):
                for k, v in data.items():
                    json_to_xml_element(root, k, v)
            else:
                root.text = cell_to_str(data)
        dest = out_path(outdir, f.stem, ".xml")
        write_xml(dest, root)
        outputs.append(dest)
    return outputs


def excel_to_csv(files, opts, outdir):
    outputs = []
    for f in files:
        sheets = select_sheets(f, opts["sheets"])
        for name, rows in sheets:
            stem = f.stem if len(sheets) == 1 else f"{f.stem} - {name}"
            dest = out_path(outdir, stem, ".csv")
            write_csv(dest, rows)
            outputs.append(dest)
    return outputs


def excel_to_xml(files, opts, outdir):
    outputs = []
    for f in files:
        sheets = select_sheets(f, opts["sheets"])
        if len(sheets) == 1:
            headers, body = headers_and_records(sheets[0][1], opts["header"])
            root = table_to_xml(headers, body, opts["root"], opts["row"])
        else:
            root = etree.Element("workbook")
            for name, rows in sheets:
                headers, body = headers_and_records(rows, opts["header"])
                sheet_el = table_to_xml(headers, body, "sheet", opts["row"])
                sheet_el.set("name", name)
                root.append(sheet_el)
        dest = out_path(outdir, f.stem, ".xml")
        write_xml(dest, root)
        outputs.append(dest)
    return outputs


def csv_to_json(files, opts, outdir):
    outputs = []
    for f in files:
        rows = read_csv(f, opts["delimiter"])
        if opts["shape"] == "arrays":
            data: Any = rows
        else:
            headers, body = headers_and_records(rows, True)
            data = [dict(zip(headers, (typed(v) if opts["types"] else v for v in r))) for r in body]
        dest = out_path(outdir, f.stem, ".json")
        dest.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        outputs.append(dest)
    return outputs


def typed(v: str) -> Any:
    """Turn CSV text into JSON numbers/booleans/null where it is unambiguous."""
    s = v.strip()
    if s == "":
        return None
    if s.lower() in ("true", "false"):
        return s.lower() == "true"
    if re.fullmatch(r"-?(0|[1-9]\d{0,14})", s):
        return int(s)
    if re.fullmatch(r"-?(0|[1-9]\d*)\.\d+([eE][-+]?\d+)?", s):
        return float(s)
    return v


def csv_to_xml(files, opts, outdir):
    outputs = []
    for f in files:
        headers, body = headers_and_records(read_csv(f, opts["delimiter"]), opts["header"])
        dest = out_path(outdir, f.stem, ".xml")
        write_xml(dest, table_to_xml(headers, body, opts["root"], opts["row"]))
        outputs.append(dest)
    return outputs


# --------------------------------------------------------------------------
# Registration (order = order on the homepage)
# --------------------------------------------------------------------------

C = "converter"

register(Tool("excel-to-pdf", "Excel to PDF", C, "Convert Excel to PDF", EXCEL_EXT, excel_to_pdf, "#e9b308",
              options=[
                  Option("engine", "Layout", default="simple",
                         choices=[("simple", "Simple table (works everywhere)"),
                                  ("libreoffice", "Keep Excel formatting (needs LibreOffice)")]),
                  Option("sheets", "Sheets", default="all", choices=OPT_SHEETS.choices, show_if=("engine", "simple")),
                  Option("orientation", "Page orientation", default="auto",
                         choices=[("auto", "Automatic"), ("portrait", "Portrait"), ("landscape", "Landscape")],
                         show_if=("engine", "simple")),
                  Option("header", "Style first row as header", type="checkbox", default=True,
                         show_if=("engine", "simple")),
              ],
              long_description="Turn each sheet of a workbook into a clean, printable PDF table."))

register(Tool("csv-to-excel", "CSV to Excel", C, "Convert CSV to Excel", CSV_EXT, csv_to_excel, "#13b5c9",
              options=[OPT_DELIMITER, Option("header", "Bold, frozen header row", type="checkbox", default=True),
                       Option("combine", "Combine several CSV files into one workbook (one sheet each)",
                              type="checkbox", default=False)]))

register(Tool("split-excel", "Split Excel", C, "Split into one or multiple Excel files", EXCEL_EXT, split_excel,
              "#13b5c9",
              options=[
                  Option("mode", "Split by", default="sheets",
                         choices=[("sheets", "Each sheet into its own file"), ("rows", "Every N rows")]),
                  Option("rows", "Rows per file", type="number", default=1000, min=1, show_if=("mode", "rows")),
                  Option("header", "Repeat the header row in every file", type="checkbox", default=True,
                         show_if=("mode", "rows")),
              ]))

register(Tool("xml-to-excel", "XML to Excel", C, "Convert XML to Excel", XML_EXT, xml_to_excel, "#e9b308",
              long_description="Repeating XML elements become rows; their attributes and child elements become columns."))

register(Tool("split-csv", "Split CSV", C, "Split into one or multiple CSV files", CSV_EXT, split_csv, "#7c5cff",
              options=[
                  OPT_DELIMITER,
                  Option("mode", "Split by", default="rows",
                         choices=[("rows", "Rows per file"), ("files", "Number of files")]),
                  Option("count", "Rows per file / number of files", type="number", default=1000, min=1),
                  Option("header", "Repeat the header row in every file", type="checkbox", default=True),
              ]))

register(Tool("json-to-xml", "JSON to XML", C, "Convert JSON to XML", JSON_EXT, json_to_xml, "#3b82f6",
              options=[Option("root", "Root element name", type="text", default="root"),
                       Option("row", "Element name for array items", type="text", default="item")]))

register(Tool("excel-to-csv", "Excel to CSV", C, "Convert Excel to CSV", EXCEL_EXT, excel_to_csv, "#f43f5e",
              options=[OPT_SHEETS],
              long_description="Every selected sheet becomes its own CSV file."))

register(Tool("xml-to-csv", "XML to CSV", C, "Convert XML to CSV", XML_EXT, xml_to_csv, "#7c5cff",
              long_description="Repeating XML elements become rows; their attributes and child elements become columns."))

register(Tool("csv-to-json", "CSV to JSON", C, "Convert CSV to JSON", CSV_EXT, csv_to_json, "#22c55e",
              options=[
                  OPT_DELIMITER,
                  Option("shape", "Output", default="records",
                         choices=[("records", "Array of objects (header row as keys)"),
                                  ("arrays", "Array of arrays (raw rows)")]),
                  Option("types", "Detect numbers, true/false and empty values", type="checkbox", default=True,
                         show_if=("shape", "records")),
              ]))

register(Tool("excel-to-xml", "Excel to XML", C, "Convert Excel to XML", EXCEL_EXT, excel_to_xml, "#7c5cff",
              options=[OPT_SHEETS, OPT_HEADER, OPT_ROOT, OPT_ROW]))

register(Tool("xml-to-json", "XML to JSON", C, "Convert XML to JSON", XML_EXT, xml_to_json, "#7c5cff",
              options=[Option("shape", "Output", default="tree",
                              choices=[("tree", "Keep the full XML structure"),
                                       ("records", "Flat list of records (table-like)")])]))

register(Tool("csv-to-xml", "CSV to XML", C, "Convert CSV to XML", CSV_EXT, csv_to_xml, "#f97316",
              options=[OPT_DELIMITER, OPT_HEADER, OPT_ROOT, OPT_ROW]))



def json_records(data: Any) -> list[dict]:
    """The table inside a JSON document: a top-level array, or the biggest array of objects inside it."""
    if isinstance(data, list):
        return [x if isinstance(x, dict) else {"value": x} for x in data]
    best: list = []

    def walk(v: Any) -> None:
        nonlocal best
        if isinstance(v, list):
            objs = [x for x in v if isinstance(x, dict)]
            if len(objs) > len(best):
                best = objs
            for x in v:
                walk(x)
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)

    walk(data)
    return best if best else [data] if isinstance(data, dict) else [{"value": data}]


def flatten_json(obj: Any, prefix: str = "", out: dict | None = None, sep: str = ".") -> dict:
    out = {} if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            flatten_json(v, f"{prefix}{sep}{k}" if prefix else str(k), out, sep)
    elif isinstance(obj, list):
        if all(not isinstance(x, (dict, list)) for x in obj):
            out[prefix or "value"] = ", ".join("" if x is None else str(x) for x in obj)
        else:
            out[prefix or "value"] = json.dumps(obj, ensure_ascii=False)
    else:
        out[prefix or "value"] = obj
    return out


def json_table(path: Path, flat: bool) -> list[list[Any]]:
    recs = json_records(load_json(path))
    rows = [flatten_json(r) if flat else {k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()} for r in recs]
    headers: list[str] = []
    for r in rows:
        for k in r:
            if k not in headers:
                headers.append(k)
    if not headers:
        raise ToolError(f"No records found in {path.name}.")
    conv = lambda v: "" if v is None else ("true" if v is True else "false" if v is False else v)  # noqa: E731
    return [headers] + [[conv(r.get(h)) for h in headers] for r in rows]


def json_to_csv(files, opts, outdir):
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".csv")
        write_csv(dest, json_table(f, bool(opts.get("flatten", True))))
        outputs.append(dest)
    return outputs


def json_to_excel(files, opts, outdir):
    outputs = []
    for f in files:
        dest = out_path(outdir, f.stem, ".xlsx")
        write_xlsx(dest, [(f.stem[:31] or "Sheet1", json_table(f, bool(opts.get("flatten", True))))])
        outputs.append(dest)
    return outputs

OPT_FLATTEN = Option("flatten", "Nested objects become columns (address.city)", type="checkbox", default=True)
register(Tool("json-to-csv", "JSON to CSV", C, "Convert JSON to CSV", JSON_EXT, json_to_csv, "#22c55e", options=[OPT_FLATTEN],
              long_description="Finds the list of records in your JSON and turns it into a table. Nested objects become columns."))
register(Tool("json-to-excel", "JSON to Excel", C, "Convert JSON to Excel", JSON_EXT, json_to_excel, "#22c55e", options=[OPT_FLATTEN],
              long_description="Finds the list of records in your JSON and turns it into an Excel sheet. Nested objects become columns."))

# Card metadata: group, icon, (from, to) format badges.
_META = {
    "excel-to-pdf": ("Spreadsheets", "table", ("XLSX", "PDF")),
    "csv-to-excel": ("Spreadsheets", "table", ("CSV", "XLSX")),
    "excel-to-csv": ("Spreadsheets", "table", ("XLSX", "CSV")),
    "split-excel": ("Spreadsheets", "split", ("XLSX", "XLSX")),
    "split-csv": ("Spreadsheets", "split", ("CSV", "CSV")),
    "xml-to-excel": ("Data formats", "code", ("XML", "XLSX")),
    "excel-to-xml": ("Data formats", "code", ("XLSX", "XML")),
    "xml-to-csv": ("Data formats", "code", ("XML", "CSV")),
    "csv-to-xml": ("Data formats", "code", ("CSV", "XML")),
    "csv-to-json": ("Data formats", "braces", ("CSV", "JSON")),
    "json-to-xml": ("Data formats", "braces", ("JSON", "XML")),
    "xml-to-json": ("Data formats", "braces", ("XML", "JSON")),
    "json-to-csv": ("Data formats", "braces", ("JSON", "CSV")),
    "json-to-excel": ("Data formats", "braces", ("JSON", "XLSX")),
}
from .registry import TOOLS as _TOOLS  # noqa: E402

for _slug, (_group, _icon, _fmt) in _META.items():
    _t = _TOOLS[_slug]
    _t.group, _t.icon, _t.formats = _group, _icon, _fmt
