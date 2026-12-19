"""Optional login for LocalWOW.

Everything is controlled by one settings file (``settings.yaml`` in the data folder, or the
path in ``LOCALWOW_SETTINGS``). With ``auth.enabled: false`` (the default) everyone can use
every tool and nothing here is active.

With the login switched on:
  * a local admin account exists. Its password is generated on first start, printed to the
    log once, and must be changed after the first login;
  * users can sign in with LDAP / Active Directory (ldap3, simple bind over LDAPS or StartTLS);
  * rules in the settings file give AD groups or single users access to all tools, or only to
    some sections, categories or tools.

The settings file is re-read when it changes, so new rules work without a restart.
"""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import threading
import time
from pathlib import Path
from typing import Any

import yaml
from werkzeug.security import check_password_hash, generate_password_hash

log = logging.getLogger("localtools.auth")

DATA_DIR = Path(os.environ.get("LOCALWOW_DATA", Path(__file__).resolve().parent.parent / "data"))
SETTINGS_PATH = Path(os.environ.get("LOCALWOW_SETTINGS", DATA_DIR / "settings.yaml"))
USERS_PATH = DATA_DIR / "users.json"
SECRET_PATH = DATA_DIR / "secret.key"
MIN_PASSWORD = 10

DEFAULT_SETTINGS = """\
# LocalWOW settings. Changes are picked up automatically, no restart needed.
#
# Login is OFF by default: everyone in your network can use every tool.
# Set auth.enabled to true to require a login.

auth:
  enabled: false

  # Hours until a user has to sign in again.
  session_hours: 12

  # The local admin account. Its password is generated on the first start with the login
  # switched on and printed to the log (docker compose logs localwow). It must be changed after
  # the first login. Forgot it? Run:  python app.py --reset-admin-password
  local_admin:
    enabled: true
    username: admin

  # Sign in with Active Directory / LDAP.
  ldap:
    enabled: false
    # One or more servers. Use ldaps:// (port 636) or start_tls: true, otherwise passwords
    # travel unencrypted through your network.
    servers: ["ldaps://dc01.example.local"]
    start_tls: false
    verify_certificate: true
    ca_file: ""                 # e.g. /data/company-ca.pem if your CA is not trusted yet
    base_dn: "DC=example,DC=local"

    # How to find users. Option 1 (recommended): a service account that may read the directory.
    bind_dn: ""                 # e.g. "CN=svc-localwow,OU=Service,DC=example,DC=local"
    bind_password: ""
    # Option 2 (no service account): users sign in directly with this name.
    # AD: "{username}@example.local" or "EXAMPLE\\\\{username}". OpenLDAP: "uid={username},ou=people,dc=example,dc=org"
    user_bind_format: "{username}@example.local"

    user_filter: "(&(objectClass=user)(sAMAccountName={username}))"   # OpenLDAP: (uid={username})
    # Also count groups inside groups (Active Directory only).
    nested_groups: true
    # OpenLDAP with posixGroup: "(&(objectClass=posixGroup)(memberUid={username}))"
    group_filter: ""

  # Who may use which tools. Every rule that matches a user adds tools; nothing else is allowed.
  # Match by AD group (name or full DN) or by user name. Give access with:
  #   tools: all                     every tool
  #   sections: [documents, media]   documents, media, data, developer, server, design, utilities, ai
  #   categories: [pdf, image]       pdf, converter, text, image, video, audio, data, dev, network,
  #                                  security, server, files, color, design, productivity, office,
  #                                  everyday, finance, ai
  #   tools: [merge-pdf, compress-pdf]   single tools (the name in the address: /tool/merge-pdf)
  #   deny_tools / deny_categories   remove tools again from this rule
  #   admin: true                    may open the admin page (and gets every tool)
  access:
    # For signed-in users that no rule matches: "none" or "all".
    default: none
    rules:
      - groups: ["LocalWOW-Admins"]
        admin: true
      - groups: ["IT"]
        tools: all
      - groups: ["Marketing"]
        sections: [documents, media, design]
      - users: ["jdoe"]
        categories: [pdf]
        tools: [qr-code-generator]

# Server tools read or change the server itself: Docker, disks, logs, cron jobs, the network
# scan and the folder tools (batch renamer, duplicate finder, backups). They are OFF until you
# switch them on here. With the login on, only admins can use them.
host_tools:
  enabled: false
  docker: true              # needs the Docker socket (in Docker: mount /var/run/docker.sock)
  docker_control: true      # allow start, stop and restart of containers
  disks: true               # disk usage and folder treemap
  logs: true
  log_paths: ["/var/log"]   # folders the log viewer may open (in Docker e.g. /host/var/log)
  cron: true
  cron_file: ""             # empty = crontab of the user running LocalWOW; or e.g. /host/etc/cron.d/localwow
  network_scan: true        # finds devices in your network (in Docker needs network_mode: host)
  backups: true             # backup scheduler and backup status
  smart: true               # disk health (S.M.A.R.T.), needs smartctl and root (in Docker: privileged + /dev)
  systemd: true             # systemd service list and status (not inside Docker)
  systemd_control: false    # allow start, stop and restart of services
  ports: true               # open ports overview (which programs listen on which port)
  home_assistant: true      # Home Assistant status board, uses the two lines below
  home_assistant_url: ""    # e.g. http://192.168.1.20:8123
  home_assistant_token: ""  # a long-lived access token (Home Assistant > Profile > Security)
  ca: true                  # certificate manager with your own CA (keeps CA keys in the data folder)
  metrics: true             # resource graphs (samples CPU, RAM, network, disks every 15 seconds)
  auth_logs: true           # SSH/sudo login log and Fail2ban (reads auth.log under log_paths)
  fail2ban_control: false   # allow ban and unban through fail2ban-client
  storage: true             # ZFS pools, mdadm RAID and Btrfs status
  files: true               # folder compare and the ISO/image checksum library (inside folders)
  # Folders the disk usage, renamer, duplicate finder and backup tools may open.
  # In Docker these are the paths INSIDE the container, e.g. mount /srv as /host/srv.
  folders: ["/srv", "/home"]
  allow_changes: true       # rename and delete files, write backups (false = look only)
"""

_lock = threading.Lock()
_cache: dict[str, Any] = {"mtime": None, "data": None, "warnings": []}


class AuthError(Exception):
    """A login problem that can be shown to the user."""


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
def ensure_settings_file() -> None:
    """Write the commented default settings on the very first start."""
    if not SETTINGS_PATH.exists():
        try:
            SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
            SETTINGS_PATH.write_text(DEFAULT_SETTINGS, encoding="utf-8")
            log.info("Created %s (login is off).", SETTINGS_PATH)
        except OSError as exc:
            log.warning("Could not create %s: %s", SETTINGS_PATH, exc)


def _normalize(raw: dict | None) -> tuple[dict, list[str]]:
    from tools import CATEGORIES, TOOLS
    from tools.registry import SECTIONS

    warnings: list[str] = []
    a = (raw or {}).get("auth") or {}
    la = a.get("local_admin") or {}
    ld = a.get("ldap") or {}
    acc = a.get("access") or {}
    servers = ld.get("servers") or ld.get("server") or []
    if isinstance(servers, str):
        servers = [servers]
    rules = []
    for i, r in enumerate(acc.get("rules") or []):
        if not isinstance(r, dict):
            warnings.append(f"Rule {i + 1} is not a list of settings and was ignored.")
            continue
        lst = lambda k: [str(x) for x in (r.get(k) if isinstance(r.get(k), list) else [r[k]] if r.get(k) not in (None, "") else [])]  # noqa: E731
        rule = {"groups": lst("groups") + lst("group"), "users": lst("users") + lst("user"), "admin": bool(r.get("admin")),
                "all": str(r.get("tools", "")).lower() in ("all", "*"), "tools": [] if str(r.get("tools", "")).lower() in ("all", "*") else lst("tools"),
                "sections": lst("sections"), "categories": lst("categories"), "deny_tools": lst("deny_tools"), "deny_categories": lst("deny_categories")}
        for s in rule["sections"]:
            if s not in SECTIONS:
                warnings.append(f"Rule {i + 1}: unknown section '{s}'.")
        for c in rule["categories"] + rule["deny_categories"]:
            if c not in CATEGORIES:
                warnings.append(f"Rule {i + 1}: unknown category '{c}'.")
        for t in rule["tools"] + rule["deny_tools"]:
            if t not in TOOLS:
                warnings.append(f"Rule {i + 1}: unknown tool '{t}'.")
        if not rule["groups"] and not rule["users"]:
            warnings.append(f"Rule {i + 1} has no groups or users and never matches.")
        rules.append(rule)
    default = str(acc.get("default", "none")).lower()
    data = {
        "enabled": bool(a.get("enabled", False)),
        "session_hours": max(0.25, float(a.get("session_hours", 12) or 12)),
        "local_admin": {"enabled": la.get("enabled", True) is not False, "username": str(la.get("username") or "admin")},
        "ldap": {"enabled": bool(ld.get("enabled", False)), "servers": [str(s) for s in servers], "start_tls": bool(ld.get("start_tls", False)),
                 "verify_certificate": ld.get("verify_certificate", True) is not False, "ca_file": str(ld.get("ca_file") or ""),
                 "base_dn": str(ld.get("base_dn") or ""), "bind_dn": str(ld.get("bind_dn") or ""), "bind_password": str(ld.get("bind_password") or ""),
                 "user_bind_format": str(ld.get("user_bind_format") or ""), "nested_groups": ld.get("nested_groups", True) is not False,
                 "user_filter": str(ld.get("user_filter") or "(&(objectClass=user)(sAMAccountName={username}))"),
                 "group_filter": str(ld.get("group_filter") or "")},
        "access": {"default": "all" if default in ("all", "*") else "none", "rules": rules},
        "host_tools": _host_tools((raw or {}).get("host_tools") or {}),
    }
    if data["enabled"] and data["ldap"]["enabled"] and not data["ldap"]["servers"]:
        warnings.append("LDAP is on, but no server is set.")
    if data["enabled"] and not data["local_admin"]["enabled"] and not data["ldap"]["enabled"]:
        warnings.append("The login is on, but neither the local admin nor LDAP is enabled. Nobody can sign in.")
    return data, warnings


HOST_KEYS = ("docker", "docker_control", "disks", "logs", "cron", "network_scan", "backups", "smart", "systemd", "ports",
             "home_assistant", "ca", "metrics", "auth_logs", "storage", "files", "allow_changes")


def _host_tools(h: dict) -> dict:
    lst = lambda v, d: [str(x) for x in v] if isinstance(v, list) else [str(v)] if v else d  # noqa: E731
    out = {"enabled": h.get("enabled") is True}
    for k in HOST_KEYS:
        out[k] = h.get(k, True) is not False
    out["log_paths"] = lst(h.get("log_paths"), ["/var/log"])
    out["folders"] = [str(Path(p)) for p in lst(h.get("folders"), [])]
    out["cron_file"] = str(h.get("cron_file") or "")
    out["systemd_control"] = h.get("systemd_control") is True
    out["fail2ban_control"] = h.get("fail2ban_control") is True
    out["home_assistant_url"] = str(h.get("home_assistant_url") or "").rstrip("/")
    out["home_assistant_token"] = str(h.get("home_assistant_token") or "")
    return out


def ensure_host_tools_block() -> None:
    """Older settings files have no host_tools section: add the commented default once."""
    try:
        text = SETTINGS_PATH.read_text(encoding="utf-8")
    except OSError:
        return
    if re.search(r"^host_tools\s*:", text, re.M):
        return
    block = DEFAULT_SETTINGS[DEFAULT_SETTINGS.index("\n# Server tools read"):]
    try:
        SETTINGS_PATH.write_text(text.rstrip("\n") + "\n" + block, encoding="utf-8")
        log.info("Added the host_tools section (off) to %s.", SETTINGS_PATH)
    except OSError as exc:
        log.warning("Could not update %s: %s", SETTINGS_PATH, exc)


def settings() -> dict:
    """The current settings; re-read when the file changes."""
    try:
        mtime = SETTINGS_PATH.stat().st_mtime
    except OSError:
        mtime = None
    with _lock:
        if _cache["data"] is None or mtime != _cache["mtime"]:
            raw = None
            if mtime is not None:
                try:
                    raw = yaml.safe_load(SETTINGS_PATH.read_text(encoding="utf-8"))
                except (OSError, yaml.YAMLError) as exc:
                    # A broken file must not silently open everything up: keep the last good
                    # settings, or stay locked if there are none.
                    log.error("Could not read %s: %s", SETTINGS_PATH, exc)
                    if _cache["data"] is not None:
                        _cache["warnings"] = [f"settings.yaml could not be read, using the last good version: {exc}"]
                        _cache["mtime"] = mtime
                        return _cache["data"]
                    data, _ = _normalize({"auth": {"enabled": True}})
                    _cache.update(mtime=mtime, data=data, warnings=[f"settings.yaml could not be read: {exc}"])
                    return data
            data, warnings = _normalize(raw)
            for w in warnings:
                log.warning("settings.yaml: %s", w)
            _cache.update(mtime=mtime, data=data, warnings=warnings)
            if data["enabled"]:
                ensure_admin(data)
        return _cache["data"]


def settings_warnings() -> list[str]:
    settings()
    return list(_cache["warnings"])


def secret_key() -> bytes:
    """Flask secret: SECRET_KEY env, else a random key kept in the data folder."""
    env = os.environ.get("SECRET_KEY")
    if env:
        return env.encode()
    try:
        if SECRET_PATH.exists():
            return SECRET_PATH.read_bytes()
        SECRET_PATH.parent.mkdir(parents=True, exist_ok=True)
        key = secrets.token_bytes(32)
        SECRET_PATH.write_bytes(key)
        os.chmod(SECRET_PATH, 0o600)
        return key
    except OSError:
        return secrets.token_bytes(32)  # sessions end on restart, still safe


# ---------------------------------------------------------------------------
# Local admin
# ---------------------------------------------------------------------------
def _load_users() -> dict:
    try:
        return json.loads(USERS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save_users(users: dict) -> None:
    USERS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = USERS_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(users, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(USERS_PATH)


def _announce(username: str, password: str) -> None:
    line = "=" * 64
    msg = (f"\n{line}\n  LocalWOW login is ON. Local admin account:\n    user:     {username}\n    password: {password}\n"
           f"  Change it after the first login (you will be asked to).\n{line}\n")
    print(msg, flush=True)
    log.warning("Generated a new password for the local admin '%s' (see the box above).", username)


def ensure_admin(cfg: dict | None = None, reset: bool = False) -> str | None:
    """Create the local admin with a random password if there is none. Returns the new password."""
    cfg = cfg or settings()
    if not cfg["local_admin"]["enabled"]:
        return None
    name = cfg["local_admin"]["username"]
    users = _load_users()
    if name in users and not reset:
        return None
    password = secrets.token_urlsafe(12)
    users[name] = {"hash": generate_password_hash(password), "must_change": True, "created": int(time.time())}
    try:
        _save_users(users)
    except OSError as exc:
        log.error("Could not save %s: %s", USERS_PATH, exc)
        return None
    _announce(name, password)
    return password


def check_local(username: str, password: str) -> dict | None:
    cfg = settings()
    if not cfg["local_admin"]["enabled"] or username != cfg["local_admin"]["username"]:
        return None
    u = _load_users().get(username)
    if not u or not check_password_hash(u["hash"], password or ""):
        raise AuthError("Wrong user name or password.")
    return {"user": username, "name": username, "source": "local", "groups": [], "admin": True, "must_change": bool(u.get("must_change"))}


def change_local_password(username: str, old: str, new: str) -> None:
    users = _load_users()
    u = users.get(username)
    if not u or not check_password_hash(u["hash"], old or ""):
        raise AuthError("The current password is wrong.")
    if len(new or "") < MIN_PASSWORD:
        raise AuthError(f"The new password needs at least {MIN_PASSWORD} characters.")
    if new == old:
        raise AuthError("The new password must be different from the old one.")
    users[username] = {**u, "hash": generate_password_hash(new), "must_change": False, "changed": int(time.time())}
    _save_users(users)


# ---------------------------------------------------------------------------
# LDAP / Active Directory
# ---------------------------------------------------------------------------
def _ldap_server(cfg: dict):
    import ssl

    from ldap3 import FIRST, Server, ServerPool, Tls

    tls = Tls(validate=ssl.CERT_REQUIRED if cfg["verify_certificate"] else ssl.CERT_NONE, ca_certs_file=cfg["ca_file"] or None)
    servers = [Server(u, tls=tls, connect_timeout=6) for u in cfg["servers"]]
    if not servers:
        raise AuthError("No LDAP server is configured.")
    return servers[0] if len(servers) == 1 else ServerPool(servers, FIRST, active=True, exhaust=True)


def _bind(server, user: str, password: str, cfg: dict, client_strategy=None):
    from ldap3 import Connection
    from ldap3.core.exceptions import LDAPException

    kw = {"client_strategy": client_strategy} if client_strategy else {}
    conn = Connection(server, user=user, password=password, receive_timeout=10, raise_exceptions=False, **kw)
    try:
        if cfg["start_tls"]:
            conn.open()
            conn.start_tls()
        ok = conn.bind()
    except LDAPException as exc:
        log.warning("LDAP connection failed: %s", exc)
        raise AuthError("The directory server could not be reached.") from exc
    return conn if ok else None


def ldap_login(username: str, password: str, cfg: dict | None = None, _strategy=None) -> dict:
    """Check a user's password against LDAP / AD and read their groups."""
    from ldap3 import SUBTREE
    from ldap3.utils.conv import escape_filter_chars

    cfg = cfg or settings()["ldap"]
    username = (username or "").strip()
    if not username or not password:
        # An empty password would be an anonymous bind, which many servers accept.
        raise AuthError("Wrong user name or password.")
    if len(username) > 128 or any(ch in username for ch in "\0\n\r"):
        raise AuthError("Wrong user name or password.")
    server = _ldap_server(cfg)
    flt = cfg["user_filter"].replace("{username}", escape_filter_chars(username))
    attrs = ["cn", "displayName", "mail", "memberOf", "sAMAccountName", "uid", "userPrincipalName"]

    if cfg["bind_dn"]:
        svc = _bind(server, cfg["bind_dn"], cfg["bind_password"], cfg, _strategy)
        if svc is None:
            log.error("LDAP: the service account (bind_dn) could not sign in.")
            raise AuthError("The directory login is not set up correctly. Ask your admin.")
        svc.search(cfg["base_dn"], flt, SUBTREE, attributes=attrs, size_limit=2)
        if len(svc.entries) != 1:
            raise AuthError("Wrong user name or password.")
        entry = svc.entries[0]
        user_conn = _bind(server, entry.entry_dn, password, cfg, _strategy)
        if user_conn is None:
            raise AuthError("Wrong user name or password.")
        user_conn.unbind()
        conn = svc
    else:
        fmt = cfg["user_bind_format"] or "{username}"
        conn = _bind(server, fmt.replace("{username}", username), password, cfg, _strategy)
        if conn is None:
            raise AuthError("Wrong user name or password.")
        conn.search(cfg["base_dn"], flt, SUBTREE, attributes=attrs, size_limit=2)
        if len(conn.entries) != 1:
            raise AuthError("Your account was found, but not in the configured base DN.")
        entry = conn.entries[0]

    def val(name):
        try:
            v = entry[name].value
        except Exception:  # noqa: BLE001 - attribute missing
            return None
        return v

    dn = entry.entry_dn
    groups = set()
    member_of = val("memberOf") or []
    for g in member_of if isinstance(member_of, list) else [member_of]:
        groups.add(str(g))
    try:
        if cfg["nested_groups"]:
            conn.search(cfg["base_dn"], f"(member:1.2.840.113556.1.4.1941:={escape_filter_chars(dn)})", SUBTREE, attributes=["cn"])
            groups.update(e.entry_dn for e in conn.entries)
        if cfg["group_filter"]:
            gf = cfg["group_filter"].replace("{username}", escape_filter_chars(username)).replace("{user_dn}", escape_filter_chars(dn))
            conn.search(cfg["base_dn"], gf, SUBTREE, attributes=["cn"])
            groups.update(e.entry_dn for e in conn.entries)
    except Exception as exc:  # noqa: BLE001 - group search is best effort
        log.warning("LDAP group search failed: %s", exc)
    conn.unbind()
    login = str(val("sAMAccountName") or val("uid") or username)
    return {"user": login, "name": str(val("displayName") or val("cn") or login), "source": "ldap",
            "groups": sorted(groups), "admin": False, "must_change": False}


# ---------------------------------------------------------------------------
# Rules
# ---------------------------------------------------------------------------
def _cn(dn: str) -> str:
    first = dn.split(",", 1)[0]
    return first.split("=", 1)[1] if "=" in first else first


def rule_matches(rule: dict, info: dict) -> bool:
    user = info.get("user", "").lower()
    if any(u.lower() in (user, "*") for u in rule["users"]):
        return True
    names = set()
    for g in info.get("groups", []):
        names.add(g.lower())
        names.add(_cn(g).lower())
    return any(g.lower() in names or g in ("*", "everyone") for g in rule["groups"])


def matching_rules(info: dict, cfg: dict | None = None) -> list[dict]:
    cfg = cfg or settings()
    return [r for r in cfg["access"]["rules"] if rule_matches(r, info)]


def is_admin(info: dict | None, cfg: dict | None = None) -> bool:
    if not info:
        return False
    if info.get("source") == "local" and info.get("admin"):
        return True
    return any(r["admin"] for r in matching_rules(info, cfg))


def allowed_tools(info: dict | None, cfg: dict | None = None) -> set[str]:
    """The tool slugs this user may use."""
    from tools import TOOLS
    from tools.registry import SECTIONS

    cfg = cfg or settings()
    everything = set(TOOLS)
    if not info:
        return set()
    if is_admin(info, cfg):
        return everything
    rules = matching_rules(info, cfg)
    if not rules:
        return everything if cfg["access"]["default"] == "all" else set()
    out: set[str] = set()
    for r in rules:
        mine = set(everything) if r["all"] else set()
        cats = set(r["categories"])
        for s in r["sections"]:
            cats.update(SECTIONS.get(s, {}).get("categories", []))
        mine.update(slug for slug, t in TOOLS.items() if t.category in cats)
        mine.update(t for t in r["tools"] if t in TOOLS)
        mine -= set(r["deny_tools"])
        mine -= {slug for slug, t in TOOLS.items() if t.category in r["deny_categories"]}
        out |= mine
    return out


# ---------------------------------------------------------------------------
# Login throttling (per user name and per address)
# ---------------------------------------------------------------------------
_fails: dict[str, list[float]] = {}
MAX_FAILS, WINDOW, LOCK = 6, 300, 120


def throttled(*keys: str) -> int:
    """Seconds to wait before the next try, 0 if allowed."""
    now = time.time()
    wait = 0
    for k in keys:
        hits = [t for t in _fails.get(k, []) if now - t < WINDOW]
        _fails[k] = hits
        if len(hits) >= MAX_FAILS:
            wait = max(wait, int(LOCK - (now - hits[-1])) + 1)
    return max(0, wait)


def record_fail(*keys: str) -> None:
    now = time.time()
    for k in keys:
        _fails.setdefault(k, []).append(now)


def clear_fails(*keys: str) -> None:
    for k in keys:
        _fails.pop(k, None)
