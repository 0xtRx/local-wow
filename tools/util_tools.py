"""Text, developer, data, network and everyday tools.

Most of them are browser apps (page="app"). The server helps with YAML, SQL
formatting, SQL queries on CSV/Excel files, DNS lookups and merging CSV files.
"""
from __future__ import annotations

import csv
import io
import json
import re
import socket
import sqlite3
from pathlib import Path
from typing import Any

from .converters import headers_and_records, json_value, out_path, read_csv, read_workbook, trim_rows, write_csv, write_xlsx
from .registry import Option, Tool, ToolError, register

TABLES = [".csv", ".tsv", ".txt", ".xlsx", ".xlsm", ".xls"]


# ---- YAML <-> JSON ----

def yaml_json(text: str, direction: str, indent: int = 2) -> str:
    import yaml

    if not text.strip():
        return ""
    if direction == "yaml2json":
        try:
            docs = [d for d in yaml.safe_load_all(text)]
        except yaml.YAMLError as exc:
            mark = getattr(exc, "problem_mark", None)
            where = f" (line {mark.line + 1}, column {mark.column + 1})" if mark else ""
            raise ToolError(f"Invalid YAML{where}: {getattr(exc, 'problem', None) or exc}")
        data = docs[0] if len(docs) == 1 else docs
        return json.dumps(data, indent=indent or None, ensure_ascii=False, default=str)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ToolError(f"Invalid JSON (line {exc.lineno}, column {exc.colno}): {exc.msg}")
    return yaml.safe_dump(data, sort_keys=False, allow_unicode=True, indent=indent or 2, default_flow_style=False)


# ---- SQL ----

def sql_format(sql: str, case: str = "upper", indent: int = 2, compact: bool = False) -> str:
    import sqlparse

    if compact:
        return sqlparse.format(sql, keyword_case=case if case != "keep" else None, strip_comments=True, reindent=False).replace("\n", " ")
    return sqlparse.format(sql, keyword_case=case if case != "keep" else None, identifier_case=None, reindent=True,
                           indent_width=indent, use_space_around_operators=True, comma_first=False)


def table_name(name: str, used: set[str]) -> str:
    base = re.sub(r"\W+", "_", name.strip()).strip("_").lower() or "table"
    if base[0].isdigit():
        base = "t_" + base
    n, out = 2, base
    while out in used:
        out, n = f"{base}_{n}", n + 1
    used.add(out)
    return out


def load_tables(files: list[Path], con: sqlite3.Connection) -> list[dict[str, Any]]:
    """Every CSV / sheet becomes a table. Numbers are stored as numbers so SUM/AVG/ORDER BY work."""
    used: set[str] = set()
    info = []
    for f in files:
        sheets = [(f.stem, read_csv(f))] if f.suffix.lower() in (".csv", ".tsv", ".txt") else read_workbook(f)
        for sheet, rows in sheets:
            rows = trim_rows(rows)
            if not rows:
                continue
            headers, records = headers_and_records(rows, True)
            cols, seen = [], set()
            for i, h in enumerate(headers):
                c = re.sub(r"\s+", "_", str(h).strip()) or f"col{i + 1}"
                while c.lower() in seen:
                    c += "_"
                seen.add(c.lower())
                cols.append(c)
            name = table_name(sheet if len(sheets) > 1 else f.stem, used)
            con.execute(f'CREATE TABLE "{name}" ({", ".join(f"{chr(34)}{c}{chr(34)}" for c in cols)})')

            def conv(v):
                v = json_value(v)
                if isinstance(v, str):
                    s = v.strip()
                    if re.fullmatch(r"-?\d+", s) and len(s) < 16:
                        return int(s)
                    if re.fullmatch(r"-?\d*\.\d+([eE][-+]?\d+)?", s):
                        return float(s)
                return v
            con.executemany(f'INSERT INTO "{name}" VALUES ({",".join("?" * len(cols))})',
                            [[conv(r[i]) if i < len(r) else None for i in range(len(cols))] for r in records])
            info.append({"table": name, "columns": cols, "rows": len(records), "file": f.name})
    if not info:
        raise ToolError("No tabular data found in the files.")
    return info


def run_sql(files: list[Path], query: str, limit: int = 5000) -> dict[str, Any]:
    con = sqlite3.connect(":memory:")
    try:
        tables = load_tables(files, con)
        query = query.strip().rstrip(";")
        if not query:
            return {"tables": tables, "columns": [], "rows": []}
        if not re.match(r"(?is)^\s*(with|select|values|pragma\s+table_info)\b", query):
            raise ToolError("Only SELECT queries are allowed (the files are never changed).")
        try:
            cur = con.execute(query)
        except sqlite3.Error as exc:
            raise ToolError(f"SQL error: {exc}")
        cols = [d[0] for d in cur.description or []]
        rows = cur.fetchmany(limit + 1)
        return {"tables": tables, "columns": cols, "rows": [list(r) for r in rows[:limit]], "truncated": len(rows) > limit}
    finally:
        con.close()


# ---- DNS ----

DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "CAA", "SRV", "PTR"]


def dns_lookup(name: str, types: list[str], server: str = "") -> dict[str, Any]:
    name = name.strip().rstrip(".")
    name = re.sub(r"^\w+://", "", name).split("/")[0]
    if not name:
        raise ToolError("Enter a domain name or IP address.")
    import ipaddress
    try:
        ip = ipaddress.ip_address(name)
        name, types = ip.reverse_pointer, ["PTR"]
    except ValueError:
        pass
    try:
        import dns.resolver
        import dns.exception
    except ImportError:
        # Without dnspython only A/AAAA via the system resolver
        out = {}
        for fam, t in ((socket.AF_INET, "A"), (socket.AF_INET6, "AAAA")):
            try:
                out[t] = sorted({a[4][0] for a in socket.getaddrinfo(name, None, fam)})
            except OSError:
                out[t] = []
        return {"name": name, "records": {t: [{"value": v, "ttl": None} for v in vs] for t, vs in out.items()}, "server": "system"}
    res = dns.resolver.Resolver()
    if server.strip():
        res.nameservers = [server.strip()]
    res.lifetime = 5
    records: dict[str, list] = {}
    errors = 0
    for t in types:
        if t not in DNS_TYPES:
            continue
        try:
            ans = res.resolve(name, t)
            records[t] = [{"value": r.to_text(), "ttl": ans.rrset.ttl} for r in ans]
        except (dns.resolver.NoAnswer, dns.resolver.NXDOMAIN):
            records[t] = []
        except (dns.exception.Timeout, dns.resolver.NoNameservers, OSError):
            records[t] = []
            errors += 1
            if errors == len(records):  # the very first queries fail: offline, don't wait for every type
                break
    if errors and errors == len(records):
        raise ToolError("No answer from the DNS server. Is this computer online?")
    return {"name": name, "records": records, "server": ", ".join(res.nameservers)}


# ---- CSV merge & deduplicate (normal upload tool) ----

def merge_dedupe(files, opts, outdir):
    all_headers: list[str] = []
    tables = []
    for f in files:
        sheets = [(f.stem, read_csv(f, opts.get("delimiter", "auto")))] if f.suffix.lower() in (".csv", ".tsv", ".txt") else read_workbook(f)
        for _, rows in sheets:
            rows = trim_rows(rows)
            if not rows:
                continue
            h, recs = headers_and_records(rows, True)
            h = [str(x).strip() for x in h]
            tables.append((f.name, h, recs))
            for x in h:
                if x not in all_headers:
                    all_headers.append(x)
    if not tables:
        raise ToolError("No tabular data found in the files.")
    add_source = opts.get("source") and len(files) > 1
    headers = all_headers + (["Source file"] if add_source else [])
    merged = []
    for name, h, recs in tables:
        idx = {c: i for i, c in enumerate(h)}
        for r in recs:
            row = [r[idx[c]] if c in idx and idx[c] < len(r) else "" for c in all_headers]
            merged.append(row + ([name] if add_source else []))
    before = len(merged)
    mode = opts.get("dedupe", "all")
    if mode != "none":
        keys_raw = [k.strip().lower() for k in (opts.get("keys") or "").split(",") if k.strip()]
        key_idx = [i for i, c in enumerate(all_headers) if c.lower() in keys_raw] if mode == "columns" else list(range(len(all_headers)))
        if mode == "columns" and not key_idx:
            raise ToolError("None of the key columns were found. Check the column names.")
        norm = (lambda v: str(v).strip().lower()) if opts.get("loose") else (lambda v: str(v))
        seen, out = set(), []
        for row in merged:
            k = tuple(norm(row[i]) for i in key_idx)
            if k in seen:
                continue
            seen.add(k)
            out.append(row)
        if opts.get("keep") == "last":
            seen, out = set(), []
            for row in reversed(merged):
                k = tuple(norm(row[i]) for i in key_idx)
                if k not in seen:
                    seen.add(k)
                    out.append(row)
            out.reverse()
        merged = out
    stem = files[0].stem if len(files) == 1 else "merged"
    suffix = " (deduplicated)" if mode != "none" else ""
    if opts.get("format") == "xlsx":
        dest = out_path(outdir, stem + suffix, ".xlsx")
        write_xlsx(dest, [("Data", [headers] + merged)])
    else:
        dest = out_path(outdir, stem + suffix, ".csv")
        write_csv(dest, [headers] + merged)
    return [dest]


register(Tool("csv-merge-dedupe", "CSV Merge & Deduplicate", "data",
              "Combine several CSV or Excel files and remove duplicate rows", TABLES, merge_dedupe,
              options=[
                  Option("dedupe", "Remove duplicates", default="all", choices=[("all", "Rows that are completely the same"),
                                                                              ("columns", "Rows with the same key columns"),
                                                                              ("none", "Don't remove anything (only merge)")]),
                  Option("keys", "Key columns (comma separated)", type="text", default="", show_if=("dedupe", "columns"),
                         help="e.g. Email or Name, Birthday"),
                  Option("keep", "Keep", default="first", choices=[("first", "The first one"), ("last", "The last one")], show_if=("dedupe", "!none")),
                  Option("loose", "Ignore case and spaces when comparing", type="checkbox", default=True, show_if=("dedupe", "!none")),
                  Option("source", "Add a column with the source file name", type="checkbox", default=False),
                  Option("format", "Save as", default="csv", choices=[("csv", "CSV"), ("xlsx", "Excel (.xlsx)")]),
              ],
              multiple=True, group="Clean", icon="merge",
              long_description="Columns are matched by their header name, so the files don't need the same column order."))


# ---- Browser apps ----

APPS = [
    # Text
    ("word-counter", "Word & Character Counter", "text", "Text", "text", "Count words, characters, sentences and reading time",
     "Also shows the most used words and limits for tweets, meta descriptions and more."),
    ("case-converter", "Case Converter", "text", "Text", "text", "UPPER, lower, Title Case, camelCase, snake_case and more",
     "Converts as you type. Click a style to copy it."),
    ("lorem-ipsum", "Lorem Ipsum Generator", "text", "Generate", "doc", "Placeholder text in paragraphs, sentences or words",
     "Classic Lorem Ipsum or plain German/English filler text, also as HTML."),
    ("markdown-editor", "Markdown Editor", "text", "Write", "edit", "Write Markdown with a live preview",
     "Export as HTML or .md. Tables, code blocks, task lists. Saved in your browser."),
    # Developer
    ("jwt-decoder", "JWT Decoder", "dev", "Decode", "lock", "Decode a JSON Web Token and check its expiry",
     "Shows header, payload and the time claims. Can verify HS256/384/512 signatures with your secret."),
    ("uuid-generator", "UUID Generator", "dev", "Generate", "hash", "Create UUID v4 and v7 (and ULID) in bulk",
     "Upper or lower case, with or without dashes."),
    ("cron-helper", "Cron Expression Helper", "dev", "Time", "clock", "Explain a cron expression and see the next run times",
     "Build or paste a crontab line; the next runs are shown in your local time."),
    ("timestamp-converter", "Timestamp Converter", "dev", "Time", "clock", "Unix timestamps to dates and back",
     "Seconds, milliseconds, ISO 8601, any time zone. Live current timestamp."),
    ("yaml-json", "YAML ⇄ JSON Converter", "dev", "Convert", "braces", "Convert YAML to JSON and JSON to YAML",
     "Shows the line of a syntax error. Multiple YAML documents become a JSON array."),
    ("sql-formatter", "SQL Formatter", "dev", "Format", "code", "Beautify or minify SQL queries",
     "Keyword case, indentation and a one-line mode."),
    # Data
    ("excel-compare", "Excel & CSV Compare", "data", "Compare", "split", "Find the differences between two spreadsheets",
     "Compares cell by cell, or matches rows by a key column. Changed, added and removed rows are highlighted."),
    ("sql-on-csv", "SQL on CSV / Excel", "data", "View", "search", "Run SQL queries on CSV and Excel files",
     "Every file (and every sheet) becomes a table. Export the result as CSV. Your files are never changed."),
    # Network
    ("subnet-calculator", "IP & Subnet Calculator", "network", "IP", "grid", "Network, broadcast, host range and mask for IPv4 and IPv6",
     "Type an address with a prefix (e.g. 192.168.1.10/24) and split networks into subnets."),
    ("dns-lookup", "DNS Lookup", "network", "Lookup", "search", "Look up A, AAAA, MX, TXT, NS and other DNS records",
     "Uses your computer's DNS server, or one you choose (e.g. 1.1.1.1). Needs internet."),
    ("url-encoder", "URL Encoder / Decoder", "network", "Encode", "link", "Encode or decode URLs and see their parts",
     "Splits a URL into protocol, host, path and query parameters."),
    # Diagrams
    ("diagram-editor", "Diagram Editor", "productivity", "Visual", "diagram", "Draw flowcharts, network diagrams and mind maps",
     "Shapes, connectors that follow when you move things, text and colors. Save and open your diagrams, export PNG, SVG or PDF."),
    # Everyday
    ("unit-converter", "Unit Converter", "everyday", "Convert", "convert", "Length, weight, temperature, area, volume, speed, data and more", ""),
    ("timezone-converter", "Time Zone Converter", "everyday", "Time", "clock", "Compare times across time zones",
     "Pick a time and see it in other cities. Daylight saving time is handled."),
    ("date-calculator", "Date Difference", "everyday", "Time", "calendar", "Days between two dates, or add days to a date",
     "Also counts weekdays and weeks."),
    ("percentage-calculator", "Percentage Calculator", "everyday", "Math", "percent", "Percent of, percentage change and more",
     "All the usual percentage questions in one place."),
]

for slug, name, cat, group, icon, desc, long in APPS:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))


def svg_to_pdf(svg: str) -> bytes:
    """Vector PDF from the diagram editor's SVG export (MuPDF)."""
    import fitz
    if not svg.strip().startswith("<svg"):
        raise ToolError("Nothing to export.")
    try:
        src = fitz.open(stream=svg.encode("utf-8"), filetype="svg")
        return src.convert_to_pdf()
    except Exception as exc:  # noqa: BLE001
        raise ToolError(f"Could not create the PDF: {exc}")
