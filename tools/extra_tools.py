"""More tools: productivity, design, developer, network, everyday and security helpers.

Most of them are browser apps (static/apps/<slug>.js). The server parts live here: favicon packs,
barcodes, code/XML formatting, Docker Compose conversion, port checks, Wake-on-LAN and text
encryption.
"""
from __future__ import annotations

import base64
import io
import ipaddress
import json
import os
import re
import shlex
import socket
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from .registry import TOOLS, Option, Tool, ToolError, register

# ---------------------------------------------------------------------------
# Favicon generator (upload tool)
# ---------------------------------------------------------------------------

FAVICON_ACCEPT = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".heic", ".heif", ".tif", ".tiff", ".avif"]


def _square(im, mode: str, bg: str):
    from PIL import Image

    im = im.convert("RGBA")
    w, h = im.size
    if mode == "crop":
        s = min(w, h)
        im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
    else:
        s = max(w, h)
        canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0) if bg == "transparent" else bg)
        canvas.paste(im, ((s - w) // 2, (s - h) // 2), im)
        im = canvas
    return im


def favicon_pack(files, opts, outdir):
    from PIL import Image

    f = files[0]
    if f.suffix.lower() == ".svg":
        import fitz  # MuPDF renders SVG

        doc = fitz.open(f)
        page = doc[0]
        zoom = 1024 / max(page.rect.width, page.rect.height, 1)
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=True)
        im = Image.open(io.BytesIO(pix.tobytes("png")))
    else:
        try:
            from pillow_heif import register_heif_opener

            register_heif_opener()
        except ImportError:
            pass
        try:
            im = Image.open(f)
            im.load()
        except Exception as exc:  # noqa: BLE001
            raise ToolError(f"{f.name} could not be read as an image.") from exc
    bg = opts.get("bg") or "transparent"
    if bg != "transparent" and not re.fullmatch(r"#[0-9a-fA-F]{6}", bg):
        bg = "transparent"
    im = _square(im, opts.get("fit", "pad"), bg if opts.get("background") else "transparent")
    name = (opts.get("name") or "My site").strip()[:60] or "My site"
    color = opts.get("theme") if re.fullmatch(r"#[0-9a-fA-F]{6}", opts.get("theme") or "") else "#202020"
    pngs = {"favicon-16x16.png": 16, "favicon-32x32.png": 32, "favicon-48x48.png": 48, "apple-touch-icon.png": 180,
            "android-chrome-192x192.png": 192, "android-chrome-512x512.png": 512, "mstile-150x150.png": 150}
    dest = outdir / "favicon-package.zip"
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for fname, size in pngs.items():
            img = im.resize((size, size), Image.LANCZOS)
            if fname == "apple-touch-icon.png" and im.getextrema()[3][0] < 255:  # iOS shows black behind transparency
                solid = Image.new("RGBA", img.size, "#ffffff")
                solid.alpha_composite(img)
                img = solid
            b = io.BytesIO()
            img.save(b, "PNG", optimize=True)
            z.writestr(fname, b.getvalue())
        b = io.BytesIO()
        im.resize((256, 256), Image.LANCZOS).save(b, "ICO", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
        z.writestr("favicon.ico", b.getvalue())
        manifest = {"name": name, "short_name": name[:12], "icons": [
            {"src": "/android-chrome-192x192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/android-chrome-512x512.png", "sizes": "512x512", "type": "image/png"}],
            "theme_color": color, "background_color": color, "display": "standalone"}
        z.writestr("site.webmanifest", json.dumps(manifest, indent=2))
        z.writestr("browserconfig.xml", f'<?xml version="1.0" encoding="utf-8"?>\n<browserconfig><msapplication><tile>'
                   f'<square150x150logo src="/mstile-150x150.png"/><TileColor>{color}</TileColor></tile></msapplication></browserconfig>\n')
        z.writestr("favicon-snippet.html", f"""<!-- Put the files in the root of your website and this in <head> -->
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="{color}">
""")
    return [dest]


# ---------------------------------------------------------------------------
# Barcodes
# ---------------------------------------------------------------------------

BARCODES = {"code128": "Code 128", "ean13": "EAN-13", "ean8": "EAN-8", "upca": "UPC-A", "code39": "Code 39",
            "isbn13": "ISBN-13", "itf": "ITF (Interleaved 2 of 5)", "gs1_128": "GS1-128", "pzn": "PZN", "codabar": "Codabar"}


def make_barcode(kind: str, data: str, fmt: str = "svg", text: bool = True, height: float = 15.0,
                 color: str = "#000000", bg: str = "#ffffff") -> tuple[bytes, str]:
    import barcode
    from barcode.writer import ImageWriter, SVGWriter

    if kind not in BARCODES:
        raise ToolError("Unknown barcode type.")
    data = (data or "").strip()
    if not data:
        raise ToolError("Enter the content of the barcode.")
    cls = barcode.get_barcode_class(kind)
    writer = ImageWriter() if fmt == "png" else SVGWriter()
    opts = {"module_height": max(5.0, min(60.0, float(height))), "write_text": bool(text), "foreground": color,
            "background": bg, "quiet_zone": 4, "font_size": 10, "text_distance": 4}
    if fmt == "png":
        opts["dpi"] = 300
    try:
        code = cls(data, writer=writer)
        out = io.BytesIO()
        code.write(out, options=opts)
    except Exception as exc:  # noqa: BLE001 - python-barcode raises many types for bad input
        raise ToolError(f"This content doesn't fit {BARCODES[kind]}: {exc}")
    return out.getvalue(), code.get_fullcode()


# ---------------------------------------------------------------------------
# Code formatting (HTML, CSS, JavaScript, XML)
# ---------------------------------------------------------------------------

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr", "!doctype"}
INLINE = {"a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "dfn", "em", "i", "kbd", "mark", "q", "s", "samp", "small",
          "span", "strong", "sub", "sup", "time", "u", "var", "label", "button", "option"}
RAW = {"script", "style", "pre", "textarea"}
TOKEN = re.compile(r"<!--.*?-->|<!\[CDATA\[.*?\]\]>|<(/?)([a-zA-Z!][\w:-]*)((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>|([^<]+)", re.S)


def html_minify(src: str) -> str:
    out, raw = [], None
    for m in TOKEN.finditer(src):
        tok = m.group(0)
        name = (m.group(2) or "").lower()
        if raw:
            out.append(tok)
            if m.group(1) and name == raw:
                raw = None
            continue
        if tok.startswith("<!--"):
            if tok.startswith("<!--[if"):
                out.append(tok)
            continue
        if m.group(4) is not None:
            t = re.sub(r"\s+", " ", tok)
            out.append(t)
            continue
        attrs = re.sub(r"\s+", " ", m.group(3) or "").rstrip()
        out.append(f"<{m.group(1)}{m.group(2)}{attrs}>")
        if name in RAW and not m.group(1) and not attrs.endswith("/"):
            raw = name
    html = "".join(out)
    html = re.sub(r">\s+<", "><", html)
    return html.strip()


def html_beautify(src: str, indent: str = "  ") -> str:
    lines, depth, raw, buf = [], 0, None, ""

    def push(s: str) -> None:
        s = s.strip()
        if s:
            lines.append(indent * depth + s)

    for m in TOKEN.finditer(src):
        tok = m.group(0)
        close, name = m.group(1), (m.group(2) or "").lower()
        if raw:
            buf += tok
            if close and name == raw:
                body = buf[: -len(tok)]
                if raw in ("script", "style") and body.strip():
                    try:
                        import jsbeautifier
                        import cssbeautifier

                        o = jsbeautifier.default_options()
                        o.indent_size = len(indent)
                        body = (cssbeautifier.beautify(body, o) if raw == "style" else jsbeautifier.beautify(body, o))
                        for ln in body.splitlines():
                            lines.append(indent * (depth + 1) + ln if ln.strip() else "")
                    except ImportError:
                        lines.append(body)
                else:
                    lines[-1] += body  # pre/textarea: keep exactly
                if raw in ("pre", "textarea"):
                    lines[-1] += tok
                else:
                    push(tok)
                raw, buf = None, ""
            continue
        if m.group(4) is not None:
            text = re.sub(r"\s+", " ", tok).strip()
            if text:
                push(text)
            continue
        if tok.startswith("<!--") or tok.startswith("<![CDATA["):
            push(tok)
            continue
        attrs = (m.group(3) or "").strip()
        if close:
            depth = max(0, depth - 1)
            # <p>text</p> on one line when the tag only holds a short text
            if len(lines) >= 2 and not lines[-1].lstrip().startswith("<") and lines[-2].lstrip().lower().startswith(f"<{name}") \
                    and len(lines[-2].strip()) + len(lines[-1].strip()) < 100 and not lines[-2].rstrip().endswith("/>"):
                text = lines.pop().strip()
                lines[-1] += text + tok
            elif lines and lines[-1].lstrip().lower().startswith(f"<{name}") and not lines[-1].rstrip().endswith("/>") and lines[-1].rstrip().endswith(">") \
                    and "</" not in lines[-1]:
                lines[-1] += tok
            else:
                push(tok)
            continue
        push(f"<{m.group(2)}{(' ' + re.sub(r'\s+', ' ', attrs)) if attrs else ''}>")
        if name in RAW and not attrs.endswith("/"):
            raw, buf = name, ""
        elif name not in VOID and not attrs.endswith("/"):
            depth += 1
    return "\n".join(lines) + "\n"


def code_format(lang: str, mode: str, text: str, indent: int = 2) -> str:
    if not text.strip():
        return ""
    ind = "\t" if indent == 0 else " " * max(1, min(8, indent))
    if lang == "html":
        return html_minify(text) if mode == "minify" else html_beautify(text, ind)
    if lang == "css":
        if mode == "minify":
            import rcssmin

            return rcssmin.cssmin(text)
        import cssbeautifier
        import jsbeautifier

        o = jsbeautifier.default_options()
        o.indent_size, o.indent_char = (1, "\t") if indent == 0 else (len(ind), " ")
        return cssbeautifier.beautify(text, o) + "\n"
    if lang == "js":
        if mode == "minify":
            import rjsmin

            return rjsmin.jsmin(text)
        import jsbeautifier

        o = jsbeautifier.default_options()
        o.indent_size, o.indent_char = (1, "\t") if indent == 0 else (len(ind), " ")
        return jsbeautifier.beautify(text, o) + "\n"
    if lang == "json":
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ToolError(f"Invalid JSON (line {exc.lineno}, column {exc.colno}): {exc.msg}")
        return json.dumps(data, ensure_ascii=False, separators=(",", ":")) if mode == "minify" else json.dumps(data, ensure_ascii=False, indent=ind) + "\n"
    if lang == "xml":
        return xml_format(text, mode, ind)
    raise ToolError("Unknown language.")


def xml_format(text: str, mode: str = "pretty", ind: str = "  ") -> str:
    from lxml import etree

    parser = etree.XMLParser(remove_blank_text=True, resolve_entities=False, no_network=True, remove_comments=False)
    try:
        root = etree.fromstring(text.strip().encode("utf-8"), parser)
    except etree.XMLSyntaxError as exc:
        line, col = (exc.position if getattr(exc, "position", None) else (exc.lineno, 0))
        raise ToolError(f"Invalid XML (line {line}, column {col}): {exc.msg if hasattr(exc, 'msg') else exc}")
    tree = root.getroottree()
    decl = text.lstrip().startswith("<?xml")
    if mode == "minify":
        out = etree.tostring(tree, encoding="unicode")
        return (f'<?xml version="1.0" encoding="UTF-8"?>' if decl else "") + out
    etree.indent(tree, space=ind)
    out = etree.tostring(tree, encoding="unicode", pretty_print=True)
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n' if decl else "") + out


# ---------------------------------------------------------------------------
# Docker Compose <-> docker run
# ---------------------------------------------------------------------------

def _env_items(env: Any) -> list[str]:
    if isinstance(env, dict):
        return [f"{k}={'' if v is None else v}" for k, v in env.items()]
    return [str(e) for e in env or []]


def compose_to_run(text: str) -> str:
    import yaml

    try:
        doc = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise ToolError(f"Invalid YAML: {exc}")
    if not isinstance(doc, dict) or not isinstance(doc.get("services"), dict):
        raise ToolError("No services found. A docker-compose file needs a services: section.")
    out = []
    for name, svc in doc["services"].items():
        svc = svc or {}
        if svc.get("build") and not svc.get("image"):
            out.append(f"# {name}: uses build: - build the image first, e.g. docker build -t {name} {svc['build'] if isinstance(svc['build'], str) else (svc['build'] or {}).get('context', '.')}")
        args = ["docker", "run", "-d", "--name", str(svc.get("container_name") or name)]
        if svc.get("restart"):
            args += ["--restart", str(svc["restart"])]
        for p in svc.get("ports") or []:
            if isinstance(p, dict):
                p = f"{p.get('published', '')}:{p.get('target')}" + (f"/{p['protocol']}" if p.get("protocol") else "")
            args += ["-p", str(p)]
        for e in _env_items(svc.get("environment")):
            args += ["-e", e]
        for ef in ([svc["env_file"]] if isinstance(svc.get("env_file"), str) else svc.get("env_file") or []):
            args += ["--env-file", str(ef if isinstance(ef, str) else ef.get("path"))]
        for v in svc.get("volumes") or []:
            if isinstance(v, dict):
                v = f"{v.get('source', '')}:{v.get('target')}" + (":ro" if v.get("read_only") else "")
            args += ["-v", str(v)]
        nets = svc.get("networks")
        if svc.get("network_mode"):
            args += ["--network", str(svc["network_mode"])]
        elif nets:
            for n in (nets if isinstance(nets, list) else list(nets)):
                args += ["--network", str(n)]
        for k, flag in (("hostname", "--hostname"), ("user", "--user"), ("working_dir", "--workdir"), ("entrypoint", "--entrypoint"),
                        ("mem_limit", "--memory"), ("cpus", "--cpus"), ("shm_size", "--shm-size"), ("pid", "--pid"), ("ipc", "--ipc")):
            if svc.get(k) is not None:
                val = svc[k] if not isinstance(svc[k], list) else " ".join(map(str, svc[k]))
                args += [flag, str(val)]
        if svc.get("privileged"):
            args.append("--privileged")
        if svc.get("init"):
            args.append("--init")
        if svc.get("tty"):
            args.append("-t")
        if svc.get("stdin_open"):
            args.append("-i")
        for c in svc.get("cap_add") or []:
            args += ["--cap-add", str(c)]
        for d in svc.get("devices") or []:
            args += ["--device", str(d)]
        for h in svc.get("extra_hosts") or []:
            args += ["--add-host", str(h)]
        for d in svc.get("dns") or [] if isinstance(svc.get("dns"), list) else [svc["dns"]] if svc.get("dns") else []:
            args += ["--dns", str(d)]
        labels = svc.get("labels") or {}
        for lb in (_env_items(labels) if isinstance(labels, dict) else labels):
            args += ["--label", str(lb)]
        lg = svc.get("logging") or {}
        if lg.get("driver"):
            args += ["--log-driver", str(lg["driver"])]
        for k, v in (lg.get("options") or {}).items():
            args += ["--log-opt", f"{k}={v}"]
        hc = svc.get("healthcheck") or {}
        if hc.get("test"):
            t = hc["test"]
            t = " ".join(t[1:]) if isinstance(t, list) and t and t[0] in ("CMD", "CMD-SHELL") else (t if isinstance(t, str) else " ".join(t))
            args += ["--health-cmd", t]
            for k, flag in (("interval", "--health-interval"), ("timeout", "--health-timeout"), ("retries", "--health-retries")):
                if hc.get(k) is not None:
                    args += [flag, str(hc[k])]
        args.append(str(svc.get("image") or name))
        cmd = svc.get("command")
        if cmd:
            args += cmd if isinstance(cmd, list) else shlex.split(str(cmd))
        line = " ".join(shlex.quote(str(a)) for a in args)
        out.append(f"# {name}\n" + line.replace(" -", " \\\n  -") if len(line) > 90 else f"# {name}\n{line}")
    net_cmds = [f"docker network create {n}" for n in (doc.get("networks") or {}) if n != "default"]
    vol_cmds = [f"docker volume create {v}" for v in (doc.get("volumes") or {})]
    head = net_cmds + vol_cmds
    return ("\n".join(head) + "\n\n" if head else "") + "\n\n".join(out) + "\n"


RUN_FLAGS_WITH_VALUE = {"-p": "ports", "--publish": "ports", "-e": "environment", "--env": "environment", "-v": "volumes",
                        "--volume": "volumes", "--name": "container_name", "--restart": "restart", "--network": "network",
                        "--net": "network", "--hostname": "hostname", "-h": "hostname", "-u": "user", "--user": "user",
                        "-w": "working_dir", "--workdir": "working_dir", "--entrypoint": "entrypoint", "--env-file": "env_file",
                        "-m": "mem_limit", "--memory": "mem_limit", "--cpus": "cpus", "--shm-size": "shm_size", "--cap-add": "cap_add",
                        "--device": "devices", "--add-host": "extra_hosts", "--dns": "dns", "-l": "labels", "--label": "labels",
                        "--log-driver": "log_driver", "--log-opt": "log_opt", "--mount": "mount", "--health-cmd": "health_cmd",
                        "--pid": "pid", "--ipc": "ipc"}
RUN_BOOL = {"-d": None, "--detach": None, "--rm": None, "-i": "stdin_open", "--interactive": "stdin_open", "-t": "tty",
            "--tty": "tty", "-it": "both", "-ti": "both", "--privileged": "privileged", "--init": "init"}


def run_to_compose(text: str) -> str:
    import yaml

    text = re.sub(r"\\\s*\n", " ", text)
    services: dict[str, Any] = {}
    for line in [ln for ln in re.split(r"\n|\s&&\s", text) if ln.strip() and not ln.strip().startswith("#")]:
        try:
            parts = shlex.split(line)
        except ValueError as exc:
            raise ToolError(f"Could not read the command: {exc}")
        if "run" not in parts or parts[0] not in ("docker", "podman", "sudo"):
            continue
        parts = parts[parts.index("run") + 1:]
        svc: dict[str, Any] = {}
        i = 0
        while i < len(parts):
            a = parts[i]
            if not a.startswith("-"):
                break
            val = None
            if "=" in a and a.startswith("--"):
                a, val = a.split("=", 1)
            if a in RUN_BOOL:
                k = RUN_BOOL[a]
                if k == "both":
                    svc["stdin_open"] = svc["tty"] = True
                elif k:
                    svc[k] = True
                i += 1
                continue
            if a in RUN_FLAGS_WITH_VALUE:
                if val is None:
                    i += 1
                    val = parts[i] if i < len(parts) else ""
                k = RUN_FLAGS_WITH_VALUE[a]
                if k in ("ports", "volumes", "cap_add", "devices", "extra_hosts", "dns", "labels", "env_file"):
                    svc.setdefault(k, []).append(val)
                elif k == "environment":
                    svc.setdefault("environment", {})
                    kk, _, vv = val.partition("=")
                    svc["environment"][kk] = vv
                elif k == "network":
                    if val in ("host", "none", "bridge") or val.startswith("container:"):
                        svc["network_mode"] = val
                    else:
                        svc.setdefault("networks", []).append(val)
                elif k == "log_driver":
                    svc.setdefault("logging", {})["driver"] = val
                elif k == "log_opt":
                    kk, _, vv = val.partition("=")
                    svc.setdefault("logging", {}).setdefault("options", {})[kk] = vv
                elif k == "health_cmd":
                    svc["healthcheck"] = {"test": ["CMD-SHELL", val]}
                elif k == "mount":
                    o = dict(x.split("=", 1) if "=" in x else (x, True) for x in val.split(","))
                    src, tgt = o.get("source") or o.get("src", ""), o.get("target") or o.get("dst") or o.get("destination", "")
                    svc.setdefault("volumes", []).append(f"{src}:{tgt}" + (":ro" if "readonly" in o or "ro" in o else ""))
                else:
                    svc[k] = val
                i += 1
                continue
            i += 1  # unknown flag: skip it (and keep going)
        if i >= len(parts):
            raise ToolError("No image found in the docker run command.")
        image, cmd = parts[i], parts[i + 1:]
        svc = {"image": image, **svc}
        if cmd:
            svc["command"] = cmd if len(cmd) > 1 else cmd[0]
        name = svc.get("container_name") or re.sub(r"[^a-z0-9_-]", "-", image.split("/")[-1].split(":")[0].lower()) or "app"
        while name in services:
            name += "-2"
        services[name] = svc
    if not services:
        raise ToolError("No docker run command found.")
    doc: dict[str, Any] = {"services": services}
    nets = sorted({n for s in services.values() for n in s.get("networks", [])})
    if nets:
        doc["networks"] = {n: {"external": True} for n in nets}
    named = sorted({v.split(":")[0] for s in services.values() for v in s.get("volumes", [])
                    if ":" in v and not v.split(":")[0].startswith(("/", ".", "~", "$"))})
    if named:
        doc["volumes"] = {v: None for v in named}
    return yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, default_flow_style=False, width=1000).replace(": null", ":")


# ---------------------------------------------------------------------------
# Network: ports and Wake-on-LAN
# ---------------------------------------------------------------------------

SERVICES = {20: "FTP data", 21: "FTP", 22: "SSH", 23: "Telnet", 25: "SMTP", 53: "DNS", 80: "HTTP", 110: "POP3", 111: "RPC",
            123: "NTP", 135: "MS RPC", 139: "NetBIOS", 143: "IMAP", 161: "SNMP", 389: "LDAP", 443: "HTTPS", 445: "SMB",
            465: "SMTPS", 514: "Syslog", 587: "SMTP submission", 631: "IPP printing", 636: "LDAPS", 873: "rsync", 993: "IMAPS",
            995: "POP3S", 1080: "SOCKS", 1194: "OpenVPN", 1433: "MS SQL", 1521: "Oracle", 1883: "MQTT", 2049: "NFS", 2375: "Docker",
            2376: "Docker TLS", 3000: "Dev server / Grafana", 3306: "MySQL / MariaDB", 3389: "Remote Desktop", 5000: "LocalWOW / Flask",
            5060: "SIP", 5432: "PostgreSQL", 5672: "RabbitMQ", 5900: "VNC", 6379: "Redis", 8000: "HTTP alt", 8080: "HTTP alt",
            8081: "HTTP alt", 8086: "InfluxDB", 8123: "Home Assistant", 8443: "HTTPS alt", 8883: "MQTT TLS", 9000: "Portainer / MinIO",
            9090: "Prometheus / Cockpit", 9100: "Node exporter", 9200: "Elasticsearch", 9443: "Portainer", 11211: "Memcached",
            25565: "Minecraft", 27017: "MongoDB", 32400: "Plex", 51820: "WireGuard"}


def parse_ports(spec: str, limit: int = 1024) -> list[int]:
    ports: list[int] = []
    for part in re.split(r"[,\s]+", spec.strip()):
        if not part:
            continue
        m = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
        if not m:
            raise ToolError(f"'{part}' is not a port or a range like 8000-8010.")
        a, b = int(m.group(1)), int(m.group(2) or m.group(1))
        if not (1 <= a <= 65535 and 1 <= b <= 65535) or b < a:
            raise ToolError("Ports go from 1 to 65535.")
        ports.extend(range(a, b + 1))
        if len(ports) > limit:
            raise ToolError(f"Check at most {limit} ports at a time.")
    if not ports:
        raise ToolError("Enter at least one port.")
    return list(dict.fromkeys(ports))


def check_ports(host: str, spec: str, timeout: float = 1.5) -> dict[str, Any]:
    host = re.sub(r"^\w+://", "", host.strip()).split("/")[0]
    if host.startswith("[") and "]" in host:
        host = host[1:host.index("]")]
    elif host.count(":") == 1:
        host = host.split(":")[0]
    if not host:
        raise ToolError("Enter a host name or IP address.")
    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ToolError(f"Could not find the host {host}.")
    addr = infos[0][4][0]
    fam = infos[0][0]
    ports = parse_ports(spec)

    def probe(p: int) -> dict[str, Any]:
        import time

        t0 = time.perf_counter()
        s = socket.socket(fam, socket.SOCK_STREAM)
        s.settimeout(timeout)
        try:
            code = s.connect_ex((addr, p))
            state = "open" if code == 0 else "closed"
        except socket.timeout:
            state = "filtered"
        except OSError:
            state = "closed"
        finally:
            s.close()
        ms = round((time.perf_counter() - t0) * 1000, 1)
        if state == "closed" and ms >= timeout * 1000 - 5:
            state = "filtered"
        return {"port": p, "state": state, "ms": ms if state == "open" else None, "service": SERVICES.get(p, "")}

    with ThreadPoolExecutor(max_workers=min(64, len(ports))) as pool:
        results = list(pool.map(probe, ports))
    return {"host": host, "address": addr, "results": results}


def wake_on_lan(mac: str, broadcast: str = "255.255.255.255", port: int = 9) -> str:
    clean = re.sub(r"[^0-9a-fA-F]", "", mac or "")
    if len(clean) != 12:
        raise ToolError("Enter a MAC address like 00:11:22:33:44:55.")
    try:
        ipaddress.IPv4Address(broadcast)
    except ValueError:
        raise ToolError("The broadcast address must be an IPv4 address like 192.168.1.255.")
    if not 1 <= int(port) <= 65535:
        raise ToolError("Ports go from 1 to 65535.")
    packet = bytes.fromhex("FF" * 6 + clean * 16)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for _ in range(3):
            s.sendto(packet, (broadcast, int(port)))
    return ":".join(clean[i:i + 2] for i in range(0, 12, 2)).upper()


def server_addresses() -> list[str]:
    out = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            out.add(info[4][0])
    except OSError:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            out.add(s.getsockname()[0])
    except OSError:
        pass
    return sorted(a for a in out if not a.startswith("127.") and a != "::1")


# ---------------------------------------------------------------------------
# Text encryption (AES-256-GCM, key from the password with PBKDF2)
# ---------------------------------------------------------------------------

ENC_PREFIX = "LWENC1:"


def encrypt_text(text: str, password: str) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

    if not password:
        raise ToolError("Enter a password.")
    salt, nonce = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=310_000).derive(password.encode("utf-8"))
    ct = AESGCM(key).encrypt(nonce, text.encode("utf-8"), None)
    return ENC_PREFIX + base64.b64encode(salt + nonce + ct).decode("ascii")


def decrypt_text(blob: str, password: str) -> str:
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

    blob = re.sub(r"\s+", "", blob or "")
    if blob.startswith(ENC_PREFIX):
        blob = blob[len(ENC_PREFIX):]
    try:
        raw = base64.b64decode(blob, validate=True)
    except ValueError:
        raise ToolError("This is not text that was encrypted with this tool.")
    if len(raw) < 16 + 12 + 16:
        raise ToolError("This is not text that was encrypted with this tool.")
    salt, nonce, ct = raw[:16], raw[16:28], raw[28:]
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=310_000).derive(password.encode("utf-8"))
    try:
        return AESGCM(key).decrypt(nonce, ct, None).decode("utf-8")
    except InvalidTag:
        raise ToolError("Wrong password, or the text was changed.")


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------

register(Tool("favicon-generator", "Favicon Generator", "design", "Create a complete favicon set from one image",
              FAVICON_ACCEPT, favicon_pack, group="Web", icon="star", multiple=False,
              long_description="ICO, PNGs for browsers, Apple and Android, a web manifest and the HTML snippet, in one zip.",
              options=[Option("fit", "Make it square", default="pad", choices=[("pad", "Fit the whole image (add space)"), ("crop", "Crop to a square")]),
                       Option("background", "Fill the empty space with a color", type="checkbox", default=False),
                       Option("bg", "Background color", type="color", default="#ffffff", show_if=("background", "on")),
                       Option("name", "Name of your site (for the manifest)", type="text", default="My site"),
                       Option("theme", "Theme color", type="color", default="#202020")]))

APPS = [
    # slug, name, category, group, icon, description, long description
    ("pomodoro-timer", "Pomodoro Timer", "productivity", "Focus", "clock", "Work in focused blocks with short breaks",
     "25 minutes of work, 5 minutes of break, a long break after four rounds. All times can be changed."),
    ("stopwatch-timer", "Stopwatch & Countdown", "productivity", "Focus", "clock", "Stopwatch with laps and a countdown timer",
     "Big, readable numbers, laps you can copy, and an alarm when the countdown ends."),
    ("notes", "Notes", "productivity", "Organize", "edit", "A quick scratchpad for notes, saved in your browser",
     "Several notes with search. Saved automatically in this browser; export as text whenever you like."),
    ("kanban-board", "Kanban Board", "productivity", "Organize", "table", "Plan tasks in columns and drag them along",
     "Columns, cards with colors and due dates, drag and drop. Saved in your browser, export and import as JSON."),
    ("mind-map", "Mind Map", "productivity", "Visual", "diagram", "Collect and structure ideas as a mind map",
     "Enter adds a sibling, Tab adds a child. Automatic layout, colors per branch, export PNG/SVG and save as JSON."),
    ("image-to-base64", "Image to Base64", "design", "Web", "code", "Turn an image into a data URL for HTML or CSS",
     "Get the data URL, an <img> tag, CSS background and Markdown, ready to copy."),
    ("svg-optimizer", "SVG Optimizer", "design", "Web", "compress", "Make SVG files smaller and cleaner",
     "Removes editor data, comments and metadata, rounds numbers and shows the size before and after."),
    ("meme-maker", "Meme Maker", "design", "Social", "image", "Add top and bottom text to any picture",
     "Classic outlined meme text, free text boxes you can drag, and export as PNG or JPG."),
    ("device-mockup", "Device Mockups", "design", "Mockups", "frame", "Put screenshots into phone, laptop and browser frames",
     "Choose a device, a background and a shadow, then download a nice PNG."),
    ("code-formatter", "HTML, CSS & JS Formatter", "dev", "Format", "code", "Beautify or minify HTML, CSS, JavaScript and JSON",
     "Clean indentation or the smallest possible code, with the size difference."),
    ("xml-formatter", "XML Formatter", "dev", "Format", "code", "Format, validate and minify XML",
     "Shows the line of a syntax error. External entities are never loaded."),
    ("chmod-calculator", "Chmod Calculator", "dev", "Server", "lock", "Linux file permissions as numbers and letters",
     "Click the boxes or type 755 or rwxr-xr-x. Also setuid, setgid and the sticky bit."),
    ("server-config", "Nginx & .htaccess Generator", "dev", "Server", "code", "Create web server configs for common tasks",
     "HTTPS redirect, www, reverse proxy, caching, compression, security headers, SPA fallback and more."),
    ("compose-converter", "Docker Compose ⇄ docker run", "dev", "Server", "convert", "Convert docker-compose.yml to docker run and back",
     "Ports, volumes, environment, networks, restart policy, health checks and more."),
    ("barcode-generator", "Barcode Generator", "dev", "Generate", "qr", "EAN, UPC, Code 128, Code 39 and more as SVG or PNG",
     "Check digits are added for you. Several barcodes at once, one per line."),
    ("tailwind-colors", "Color to Tailwind", "color", "Colors", "palette", "Find the closest Tailwind color or build a full scale",
     "Paste any color and get the nearest Tailwind class, or a 50–950 scale for your config."),
    ("excel-formula-helper", "Excel Formula Helper", "data", "Spreadsheets", "table", "Translate formulas between English and German Excel",
     "SVERWEIS ⇄ VLOOKUP, ; ⇄ , and a readable, indented view of long formulas, with help for each function."),
    ("test-data-generator", "Test Data Generator", "data", "Generate", "table", "Random names, emails, addresses and numbers for testing",
     "Pick the columns, the language and how many rows. Export as CSV, JSON or SQL."),
    ("port-checker", "Port Checker", "network", "Test", "link", "See which ports are open on a host",
     "Checks TCP ports from this server, e.g. 22, 80, 443 or ranges like 8000-8100."),
    ("my-ip", "My IP & Headers", "network", "IP", "info", "Your IP address, browser and the headers the server sees",
     "Also shows the server's own addresses. The public IP is looked up only when you ask."),
    ("speed-test", "Speed Test", "network", "Test", "bolt", "Measure the speed between this device and the server",
     "Ping, download and upload to your LocalWOW server, e.g. to test Wi-Fi or your LAN."),
    ("wake-on-lan", "Wake-on-LAN", "network", "Devices", "bolt", "Switch on computers in your network",
     "Sends the magic packet from the server. Save your devices for one-click wake-up."),
    ("random-picker", "Random Picker & Dice", "everyday", "Fun", "grid", "Pick a name, shuffle a list, roll dice or flip a coin",
     "Also splits a list into teams. Uses secure random numbers."),
    ("bmi-calculator", "BMI Calculator", "everyday", "Health", "percent", "Body mass index with a healthy weight range",
     "Metric or imperial units. The WHO categories for adults."),
    ("age-calculator", "Age Calculator", "everyday", "Time", "calendar", "Exact age in years, months and days",
     "Also the day of the week you were born and how long until your next birthday."),
    ("world-clock", "World Clock", "everyday", "Time", "clock", "Live clocks for the cities you choose",
     "Analog and digital, with day and night and the difference to your time."),
    ("checksum-verify", "Checksum Verify", "security", "Hashes", "shield", "Check a download against its SHA-256 or MD5 checksum",
     "Paste the checksum or drop the SHA256SUMS file. The algorithm is detected for you."),
    ("text-encryption", "Text Encryption", "security", "Encryption", "lock", "Encrypt and decrypt text with a password",
     "AES-256-GCM with a key derived from your password. Only someone with the password can read it."),
]

for slug, name, cat, group, icon, desc, long in APPS:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False,
                  multiple=False, long_description=long))

# The EXIF remover is a privacy tool and handles many photos at once.
if "remove-metadata-image" in TOOLS:
    _t = TOOLS["remove-metadata-image"]
    _t.category, _t.group, _t.multiple = "security", "Privacy", True
    _t.name, _t.description = "EXIF Remover", "Strip EXIF, GPS and camera data from many photos at once"
