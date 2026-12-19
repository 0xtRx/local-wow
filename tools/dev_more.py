"""Developer tools, batch 6: cURL to code, JSON Schema, regex library, GraphQL tester, Dockerfile linter
and OpenAPI viewer. Most of it runs in the browser; the server sends requests (no CORS trouble),
validates JSON Schema and lints Dockerfiles."""
from __future__ import annotations

import json
import re
from typing import Any

from flask import Blueprint, jsonify, request

from .dev_extra import send_request
from .i18n import translate
from .registry import Tool, ToolError, register
from . import webutil
from .webutil import api

bp = Blueprint("dev_more", __name__)


# ---------------------------------------------------------------------------
# GraphQL tester / OpenAPI "try it": both send through the API tester's request code
# ---------------------------------------------------------------------------
@bp.post("/api/x/graphql-tester/send")
@api
def graphql_send():
    j = json.loads(request.form.get("req", "{}"))
    variables = j.get("variables") or "{}"
    try:
        variables = json.loads(variables) if isinstance(variables, str) else variables
    except json.JSONDecodeError as exc:
        raise ToolError(f"The variables are not valid JSON (line {exc.lineno}).")
    body = {"query": j.get("query", ""), "variables": variables}
    if j.get("operationName"):
        body["operationName"] = j["operationName"]
    headers = [h for h in j.get("headers", []) if h.get("k")] + [{"k": "Content-Type", "v": "application/json"}, {"k": "Accept", "v": "application/json"}]
    return jsonify(send_request({"url": j.get("url", ""), "method": "POST", "headers": headers, "body_type": "json", "body": json.dumps(body),
                                 "insecure": j.get("insecure"), "timeout": 60}))


@bp.post("/api/x/openapi-viewer/send")
@api
def openapi_send():
    return jsonify(send_request(json.loads(request.form.get("req", "{}"))))


@bp.post("/api/x/openapi-viewer/fetch")
@api
def openapi_fetch():
    r = send_request({"url": request.form.get("url", ""), "method": "GET", "headers": [{"k": "Accept", "v": "application/json, application/yaml, */*"}], "timeout": 20})
    if r["status"] >= 400 or r["text"] is None:
        raise ToolError(f"The file could not be loaded (HTTP {r['status']}).")
    return jsonify(text=r["text"])


# ---------------------------------------------------------------------------
# JSON Schema: validate (jsonschema library, drafts 4 to 2020-12) and generate from examples
# ---------------------------------------------------------------------------
def _load(text: str, what: str) -> Any:
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        try:
            import yaml

            return yaml.safe_load(text)
        except Exception:  # noqa: BLE001
            raise ToolError({"schema": "The schema is not valid JSON (line {n}, column {c}).", "data": "The data is not valid JSON (line {n}, column {c}).",
                             "example": "The example is not valid JSON (line {n}, column {c})."}[what].format(n=exc.lineno, c=exc.colno))


def validate_schema(schema_text: str, data_text: str) -> dict:
    import jsonschema
    from jsonschema import validators

    schema = _load(schema_text, "schema")
    data = _load(data_text, "data")
    cls = validators.validator_for(schema, default=jsonschema.Draft202012Validator)
    try:
        cls.check_schema(schema)
    except jsonschema.SchemaError as exc:
        return {"schema_ok": False, "schema_error": exc.message, "path": "/".join(str(p) for p in exc.absolute_path), "valid": False, "errors": []}
    v = cls(schema, format_checker=cls.FORMAT_CHECKER)
    errs = sorted(v.iter_errors(data), key=lambda e: (list(map(str, e.absolute_path)), e.validator))
    return {"schema_ok": True, "draft": cls.META_SCHEMA.get("$schema", ""), "valid": not errs,
            "errors": [{"path": "/" + "/".join(str(p) for p in e.absolute_path), "message": e.message, "keyword": str(e.validator),
                        "schema_path": "/".join(str(p) for p in e.absolute_schema_path)} for e in errs[:500]]}


FORMATS = [("date-time", r"^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$"), ("date", r"^\d{4}-\d\d-\d\d$"),
           ("time", r"^\d\d:\d\d(:\d\d)?$"), ("email", r"^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$"), ("uri", r"^[a-z][a-z0-9+.-]*://\S+$"),
           ("uuid", r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"),
           ("ipv4", r"^(\d{1,3}\.){3}\d{1,3}$"), ("ipv6", r"^[0-9a-fA-F:]+:[0-9a-fA-F:]*$")]


def _type(v: Any) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    if isinstance(v, str):
        return "string"
    if isinstance(v, list):
        return "array"
    return "object"


def infer(samples: list[Any], opts: dict) -> dict:
    """Merge the structure of several example values into one schema."""
    types = {}
    for s in samples:
        types.setdefault(_type(s), []).append(s)
    if "integer" in types and "number" in types:
        types["number"] += types.pop("integer")
    out = []
    for t, vals in types.items():
        sch: dict[str, Any] = {"type": t}
        if t == "object":
            keys: dict[str, list] = {}
            for v in vals:
                for k, x in v.items():
                    keys.setdefault(k, []).append(x)
            sch["properties"] = {k: infer(xs, opts) for k, xs in keys.items()}
            req = [k for k, xs in keys.items() if len(xs) == len(vals)] if opts.get("required", True) else []
            if req:
                sch["required"] = req
            if opts.get("strict"):
                sch["additionalProperties"] = False
        elif t == "array":
            items = [x for v in vals for x in v]
            if items:
                sch["items"] = infer(items, opts)
        elif t == "string" and opts.get("formats", True):
            for name, rx in FORMATS:
                if all(re.match(rx, v) for v in vals):
                    sch["format"] = name
                    break
            if opts.get("enums") and 1 < len(set(vals)) <= 6 and len(vals) >= 4:
                sch["enum"] = sorted(set(vals))
        if opts.get("examples") and t not in ("object", "array", "null"):
            sch["examples"] = list(dict.fromkeys(vals))[:2]
        out.append(sch)
    if not out:
        return {}
    if len(out) == 1:
        return out[0]
    if all(set(o) == {"type"} for o in out):
        return {"type": sorted(o["type"] for o in out)}
    return {"anyOf": out}


def generate_schema(text: str, opts: dict) -> dict:
    data = _load(text, "example")
    samples = data if opts.get("each") and isinstance(data, list) else [data]
    sch = infer(samples, opts)
    head = {"$schema": "https://json-schema.org/draft/2020-12/schema"}
    if opts.get("title"):
        head["title"] = opts["title"]
    return {**head, **sch}


@bp.post("/api/x/json-schema/validate")
@api
def js_validate():
    r = validate_schema(request.form.get("schema", ""), request.form.get("data", ""))
    return jsonify(r)


@bp.post("/api/x/json-schema/generate")
@api
def js_generate():
    f = request.form
    opts = {k: f.get(k) == "1" for k in ("required", "strict", "formats", "enums", "examples", "each")}
    opts["title"] = f.get("title", "").strip()
    return jsonify(schema=generate_schema(f.get("data", ""), opts))


# ---------------------------------------------------------------------------
# Dockerfile linter (rules in the style of hadolint, written for LocalWOW)
# ---------------------------------------------------------------------------
def _logical_lines(text: str) -> list[tuple[int, str]]:
    out, buf, start = [], "", 0
    escape = "\\"
    m = re.match(r"\s*#\s*escape\s*=\s*(\S)", text)
    if m:
        escape = m.group(1)
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.rstrip()
        if not buf and (not line.strip() or line.lstrip().startswith("#")):
            continue
        if buf and line.lstrip().startswith("#"):
            continue
        if not buf:
            start = n
        if line.endswith(escape):
            buf += line[:-1] + " "
            continue
        out.append((start, buf + line))
        buf = ""
    if buf:
        out.append((start, buf))
    return out


def lint_dockerfile(text: str) -> dict:
    issues: list[dict] = []
    add = lambda n, sev, rule, msg, **kw: issues.append({"line": n, "severity": sev, "rule": rule, "msg": msg, "vars": kw})  # noqa: E731
    lines = _logical_lines(text)
    if not lines:
        raise ToolError("The Dockerfile is empty.")
    stages, aliases, has_user, last_user, has_health, cmd_count, entry_count = 0, set(), False, None, False, 0, 0
    first = True
    for n, line in lines:
        m = re.match(r"\s*(\w+)\s*(.*)", line)
        if not m:
            continue
        ins, arg = m.group(1).upper(), m.group(2).strip()
        if first and ins not in ("FROM", "ARG"):
            add(n, "error", "DL3061", "The Dockerfile must start with FROM (only ARG may come before it).")
        first = False
        if ins == "FROM":
            stages += 1
            cmd_count = entry_count = 0
            fm = re.match(r"(--platform=\S+\s+)?(\S+)(\s+AS\s+(\S+))?", arg, re.I)
            image = fm.group(2) if fm else arg
            if fm and fm.group(4):
                if fm.group(4).lower() in aliases:
                    add(n, "error", "DL3024", "Stage name {name} is used twice.", name=fm.group(4))
                aliases.add(fm.group(4).lower())
            if image.lower() not in aliases and image != "scratch" and "$" not in image:
                if image.endswith(":latest"):
                    add(n, "warning", "DL3007", "Using the latest tag makes builds unpredictable. Pin a version, e.g. {image}:1.2.", image=image.rsplit(":", 1)[0])
                elif ":" not in image.split("/")[-1] and "@" not in image:
                    add(n, "warning", "DL3006", "Give the image {image} a version tag, otherwise latest is used.", image=image)
        elif ins == "MAINTAINER":
            add(n, "warning", "DL4000", "MAINTAINER is deprecated. Use LABEL org.opencontainers.image.authors=\"…\" instead.")
        elif ins == "RUN":
            cmds = [c.strip() for c in re.split(r"&&|;|\|\|", arg)]
            if re.search(r"\bapt-get\s+install\b", arg):
                if not re.search(r"\s-y\b|--yes|--assume-yes|-qq?y|-yq", arg):
                    add(n, "error", "DL3014", "apt-get install needs -y, otherwise the build waits for an answer.")
                if "--no-install-recommends" not in arg:
                    add(n, "info", "DL3015", "Add --no-install-recommends to keep the image small.")
                if "rm -rf /var/lib/apt/lists" not in arg:
                    add(n, "info", "DL3009", "Delete the apt lists in the same RUN (rm -rf /var/lib/apt/lists/*) to keep the image small.")
                if not re.search(r"apt-get\s+update", arg):
                    add(n, "warning", "DL3027u", "Run apt-get update in the same RUN as apt-get install, otherwise an old package list is cached.")
                pkgs = re.search(r"install\s+(.*?)(?:&&|;|$)", arg)
                if pkgs and not re.search(r"\S+=\S+", pkgs.group(1)):
                    add(n, "info", "DL3008", "Pin package versions (pkg=1.2.3) for repeatable builds.")
            if re.search(r"(^|\s)apt\s+(install|update|upgrade)", arg):
                add(n, "warning", "DL3027", "Use apt-get instead of apt in scripts; apt has no stable command line interface.")
            if re.search(r"apt-get\s+(dist-)?upgrade", arg):
                add(n, "warning", "DL3005", "Don't run apt-get upgrade in a Dockerfile; update the base image instead.")
            if re.search(r"\bapk\s+add\b", arg) and "--no-cache" not in arg:
                add(n, "info", "DL3019", "Use apk add --no-cache to avoid keeping the package index.")
            if re.search(r"\bpip3?\s+install\b", arg) and "--no-cache-dir" not in arg:
                add(n, "info", "DL3042", "Use pip install --no-cache-dir to keep the image small.")
            if re.search(r"\b(yum|dnf)\s+install\b", arg) and not re.search(r"\s-y\b", arg):
                add(n, "error", "DL3030", "yum/dnf install needs -y, otherwise the build waits for an answer.")
            if re.search(r"\bnpm\s+install\b", arg) and not re.search(r"npm\s+ci|--production|--omit=dev", arg):
                add(n, "info", "NPM1", "For images, npm ci (or --omit=dev) gives repeatable, smaller installs.")
            if any(re.match(r"cd\s", c) for c in cmds):
                add(n, "info", "DL3003", "Use WORKDIR instead of cd to change folders.")
            if re.search(r"\bsudo\b", arg):
                add(n, "warning", "DL3004", "Don't use sudo; RUN already runs as root (or switch with USER).")
            if re.search(r"(curl|wget)[^|;&]*\|\s*(ba)?sh\b", arg):
                add(n, "warning", "SEC1", "Piping a download into a shell runs unchecked code. Download, verify a checksum, then run it.")
            if re.search(r"curl\b", arg) and re.search(r"wget\b", arg):
                add(n, "info", "DL4001", "Use either curl or wget, not both.")
            if re.search(r"chmod\s+(-R\s+)?777", arg):
                add(n, "warning", "SEC2", "chmod 777 gives everyone write access. Use the smallest permissions you need.")
            if re.search(r"\|", arg) and not re.search(r"set -o pipefail|SHELL", arg):
                add(n, "info", "DL4006", "With a pipe, failures on the left side are hidden. Start with set -o pipefail or set SHELL [\"/bin/bash\", \"-o\", \"pipefail\", \"-c\"].")
        elif ins in ("CMD", "ENTRYPOINT"):
            if ins == "CMD":
                cmd_count += 1
                if cmd_count > 1:
                    add(n, "warning", "DL4003", "Only the last CMD counts; the earlier ones are ignored.")
            else:
                entry_count += 1
                if entry_count > 1:
                    add(n, "warning", "DL4004", "Only the last ENTRYPOINT counts; the earlier ones are ignored.")
            if not arg.startswith("["):
                add(n, "warning", "DL3025", "Use the JSON form, e.g. {ins} [\"app\", \"--flag\"], so signals reach your program.", ins=ins)
        elif ins == "ADD":
            if not re.search(r"https?://|\.(tar|tgz|tar\.gz|tar\.bz2|tar\.xz|txz)\b", arg) and not arg.startswith("--"):
                add(n, "warning", "DL3020", "Use COPY instead of ADD for files and folders.")
            elif re.search(r"https?://", arg):
                add(n, "info", "DL3021u", "ADD with a URL is not cached well. Prefer RUN curl with a checksum check.")
        elif ins == "COPY":
            parts = [p for p in arg.split() if not p.startswith("--")]
            if len(parts) > 2 and not parts[-1].endswith("/"):
                add(n, "error", "DL3021", "With more than two arguments the target of COPY must end with /.")
            if re.match(r"\.\s+\.?/?$", " ".join(parts)) or parts[:1] == ["."]:
                add(n, "info", "CTX1", "COPY . copies the whole build folder. Make sure a .dockerignore keeps out .git, node_modules and secrets.")
        elif ins == "WORKDIR":
            if not arg.startswith("/") and not arg.startswith("$") and not re.match(r"[A-Za-z]:", arg):
                add(n, "warning", "DL3000", "Use an absolute path for WORKDIR.")
        elif ins == "USER":
            has_user = True
            last_user = arg
        elif ins == "EXPOSE":
            for p in arg.split():
                num = p.split("/")[0]
                if num.isdigit() and not 0 < int(num) < 65536:
                    add(n, "error", "DL3011", "{port} is not a valid port (1–65535).", port=p)
        elif ins == "HEALTHCHECK":
            has_health = True
        elif ins in ("ENV", "ARG"):
            for key in re.findall(r"(\w*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY)\w*)\s*[= ]\s*\S+", arg, re.I):
                add(n, "warning", "SEC3", "{key} looks like a secret. Values in ENV/ARG stay in the image; use build secrets or runtime variables.", key=key)
            if ins == "ENV" and re.match(r"\w+\s+[^=]+$", arg) and "=" not in arg:
                add(n, "info", "LEG1", "Use the form ENV KEY=value; the form without = is deprecated.")
        elif ins == "SHELL":
            if not arg.startswith("["):
                add(n, "error", "DL4005s", "SHELL must use the JSON form, e.g. SHELL [\"/bin/bash\", \"-c\"].")
        elif ins not in ("LABEL", "VOLUME", "ONBUILD", "STOPSIGNAL", "ARG"):
            add(n, "error", "DL1000", "Unknown instruction {ins}.", ins=ins)
    if not has_user or (last_user or "").split(":")[0] in ("root", "0"):
        add(lines[-1][0], "warning", "DL3002", "The container runs as root. Add a user and switch to it with USER.")
    if not has_health:
        add(lines[-1][0], "info", "HC1", "No HEALTHCHECK: Docker can't tell when the app hangs.")
    order = {"error": 0, "warning": 1, "info": 2}
    issues.sort(key=lambda i: (i["line"], order[i["severity"]]))
    return {"issues": issues, "stages": stages, "instructions": len(lines),
            "counts": {s: sum(1 for i in issues if i["severity"] == s) for s in order}}


@bp.post("/api/x/dockerfile-linter/lint")
@api
def docker_lint():
    r = lint_dockerfile(request.form.get("text", ""))
    lang = webutil.get_lang()
    for i in r["issues"]:
        msg = translate(i["msg"], lang)
        for k, v in i.pop("vars").items():
            msg = msg.replace("{" + k + "}", str(v))
        i["msg"] = msg
    return jsonify(r)


# ---------------------------------------------------------------------------
for slug, name, group, icon, desc, long in [
    ("curl-to-code", "cURL to Code", "Convert", "convert", "Turn a curl command into Python, JavaScript, Go, PHP, PowerShell and more",
     "Paste a curl command (also the ones \"Copy as cURL\" in the browser gives you). Headers, cookies, JSON and form data, files, "
     "basic auth and -k are converted. Everything happens in your browser."),
    ("json-schema", "JSON Schema Validator & Generator", "Test", "braces", "Check JSON against a schema, or make a schema from an example",
     "Supports drafts 4, 6, 7, 2019-09 and 2020-12 with formats (email, date, uuid …). The generator merges several examples, finds "
     "required fields and formats, and can forbid unknown fields."),
    ("regex-library", "Regex Library", "Test", "search", "Ready-made regular expressions with explanations and live tests",
     "More than 50 tested patterns for e-mail, IPs, URLs, dates, IBAN, UUIDs, log lines and more, each in JavaScript, Python, PCRE "
     "and Go style. Save your own patterns in the browser."),
    ("graphql-tester", "GraphQL Tester", "API", "diagram", "Run GraphQL queries and explore the schema",
     "Loads the schema by introspection, shows types and fields with docs (click a field to insert it), and supports variables, "
     "headers, a query outline and saved queries. The server sends the request, so CORS does not get in the way."),
    ("dockerfile-linter", "Dockerfile Linter", "Server", "shield", "Find mistakes and security problems in Dockerfiles",
     "Checks more than 35 rules: unpinned images, apt-get without -y, running as root, secrets in ENV, ADD instead of COPY, shell form "
     "CMD, missing HEALTHCHECK and more. Each finding explains how to fix it."),
    ("openapi-viewer", "OpenAPI Viewer", "API", "book", "Read OpenAPI / Swagger files as clear documentation and try the endpoints",
     "Open a YAML or JSON file or a URL (OpenAPI 3.x and Swagger 2.0). Endpoints are grouped by tag with parameters, bodies, responses "
     "and example values. \"Try it\" sends real requests through the server."),
]:
    register(Tool(slug, name, "dev", desc, [], None, group=group, icon=icon, page="app", needs_files=False, multiple=False, long_description=long))
