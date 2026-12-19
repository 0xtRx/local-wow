import time
"""Optional login: settings file, generated admin password, LDAP (ldap3 mock) and access rules."""
import sys
from pathlib import Path

import pytest
from ldap3 import MOCK_SYNC, Server

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import auth  # noqa: E402

LDAP_CFG = """
  ldap:
    enabled: true
    servers: ["ldaps://mock"]
    base_dn: "DC=example,DC=local"
    bind_dn: "CN=svc,OU=Service,DC=example,DC=local"
    bind_password: "svcpw"
    nested_groups: false
"""
RULES = """
  access:
    default: none
    rules:
      - groups: ["Marketing"]
        sections: [design]
        tools: [merge-pdf]
      - users: ["boss"]
        admin: true
"""


@pytest.fixture
def env(tmp_path, monkeypatch):
    settings = tmp_path / "settings.yaml"
    monkeypatch.setattr(auth, "SETTINGS_PATH", settings)
    monkeypatch.setattr(auth, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(auth, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(auth, "_fails", {})
    shown = {}
    monkeypatch.setattr(auth, "_announce", lambda u, p: shown.update(user=u, password=p))

    def write(text):
        settings.write_text(text, encoding="utf-8")
        auth._cache["data"] = None  # re-read even if the mtime did not change
    return {"write": write, "shown": shown, "client": app.test_client()}


def test_default_file_keeps_everything_open(env):
    auth.ensure_settings_file()
    assert "enabled: false" in auth.SETTINGS_PATH.read_text()
    c = env["client"]
    assert c.get("/").status_code == 200
    assert c.get("/tool/merge-pdf").status_code == 200
    assert c.get("/login").status_code == 302  # nothing to sign in to


def test_login_required_and_admin_must_change_password(env):
    env["write"]("auth:\n  enabled: true\n")
    c = env["client"]
    r = c.get("/tool/merge-pdf")
    assert r.status_code == 302 and "/login" in r.headers["Location"]
    assert c.get("/api/tools").status_code == 401
    pw = env["shown"]["password"]
    assert env["shown"]["user"] == "admin" and len(pw) >= 12
    assert c.post("/login", data={"username": "admin", "password": "nope"}).status_code == 200
    r = c.post("/login", data={"username": "admin", "password": pw})
    assert r.headers["Location"].endswith("/account/password")
    assert c.get("/").headers["Location"].endswith("/account/password")  # forced until changed
    r = c.post("/account/password", data={"old": pw, "new": "short", "again": "short"})
    assert r.status_code == 200 and b"10" in r.data
    r = c.post("/account/password", data={"old": pw, "new": "a-much-better-pw", "again": "a-much-better-pw"})
    assert r.status_code == 302
    assert c.get("/").status_code == 200 and c.get("/admin").status_code == 200
    assert len(c.get("/api/tools").get_json()) == len(auth.allowed_tools({"user": "admin", "source": "local", "admin": True}))
    # the generated password no longer works, the new one does
    c2 = app.test_client()
    assert b"Wrong" in c2.post("/login", data={"username": "admin", "password": pw}).data
    assert c2.post("/login", data={"username": "admin", "password": "a-much-better-pw"}).status_code == 302


def test_throttling(env):
    env["write"]("auth:\n  enabled: true\n")
    c = env["client"]
    for _ in range(6):
        c.post("/login", data={"username": "admin", "password": "x"})
    r = c.post("/login", data={"username": "admin", "password": env["shown"]["password"]})
    assert r.status_code == 200 and b"Too many" in r.data


def _mock_directory(monkeypatch):
    server = Server("mock")
    from ldap3 import Connection
    conn = Connection(server, client_strategy=MOCK_SYNC)
    add = conn.strategy.add_entry
    add("CN=svc,OU=Service,DC=example,DC=local", {"objectClass": ["user"], "userPassword": "svcpw", "sAMAccountName": "svc"})
    add("CN=Mia Muster,OU=Users,DC=example,DC=local", {"objectClass": ["user"], "userPassword": "mia-pw", "sAMAccountName": "mia",
        "displayName": "Mia Muster", "memberOf": ["CN=Marketing,OU=Groups,DC=example,DC=local", "CN=Staff,OU=Groups,DC=example,DC=local"]})
    add("CN=Bob,OU=Users,DC=example,DC=local", {"objectClass": ["user"], "userPassword": "bob-pw", "sAMAccountName": "bob", "memberOf": []})
    add("CN=Boss,OU=Users,DC=example,DC=local", {"objectClass": ["user"], "userPassword": "boss-pw", "sAMAccountName": "boss", "memberOf": []})
    monkeypatch.setattr(auth, "_ldap_server", lambda cfg: server)
    real = auth._bind
    monkeypatch.setattr(auth, "_bind", lambda s, u, p, cfg, strategy=None: real(s, u, p, cfg, MOCK_SYNC))


def test_ldap_rules(env, monkeypatch):
    _mock_directory(monkeypatch)
    env["write"]("auth:\n  enabled: true\n" + LDAP_CFG + RULES)
    info = auth.ldap_login("mia", "mia-pw")
    assert info["name"] == "Mia Muster" and any("Marketing" in g for g in info["groups"])
    with pytest.raises(auth.AuthError):
        auth.ldap_login("mia", "wrong")
    with pytest.raises(auth.AuthError):
        auth.ldap_login("mia", "")  # never an anonymous bind
    with pytest.raises(auth.AuthError):
        auth.ldap_login("*)(sAMAccountName=*", "x")  # filter characters are escaped

    c = env["client"]
    r = c.post("/login", data={"username": "mia", "password": "mia-pw"})
    assert r.status_code == 302
    tools = {t["slug"] for t in c.get("/api/tools").get_json()}
    assert "merge-pdf" in tools and "meme-maker" in tools and "palette-generator" in tools
    assert "port-checker" not in tools and "compress-pdf" not in tools
    assert c.get("/tool/meme-maker").status_code == 200
    assert c.get("/tool/port-checker").status_code == 403
    assert c.post("/api/util/ports", data={"host": "127.0.0.1", "ports": "22"}).status_code == 403
    assert c.post("/api/run/compress-pdf").status_code == 403
    assert c.get("/admin").status_code == 403
    assert b"port-checker" not in c.get("/").data

    # no matching rule and default none: signed in, but no tools
    c2 = app.test_client()
    c2.post("/login", data={"username": "bob", "password": "bob-pw"})
    assert c2.get("/api/tools").get_json() == []
    # a user rule with admin: true
    c3 = app.test_client()
    c3.post("/login", data={"username": "boss", "password": "boss-pw"})
    assert c3.get("/admin").status_code == 200
    j = c3.post("/admin/ldap-test", data={"username": "mia", "password": "mia-pw"}).get_json()
    assert j["rules"] == [1] and 0 < j["count"] < j["total"]


def test_broken_settings_do_not_open_everything(env):
    env["write"]("auth: [this is: not valid")
    assert auth.settings()["enabled"] is True
    assert env["client"].get("/").status_code == 302


def test_favorites_saved_per_user(tmp_path, monkeypatch):
    import app as appmod
    from tools import auth as a
    monkeypatch.setattr(appmod, "PREFS_PATH", tmp_path / "prefs.json")
    s = tmp_path / "settings.yaml"
    s.write_text("auth:\n  enabled: true\n", encoding="utf-8")
    monkeypatch.setattr(a, "SETTINGS_PATH", s)
    monkeypatch.setattr(a, "USERS_PATH", tmp_path / "users.json")
    monkeypatch.setattr(a, "_cache", {"mtime": None, "data": None, "warnings": []})
    monkeypatch.setattr(a, "_announce", lambda u, p: None)
    c = appmod.app.test_client()
    assert c.post("/api/prefs", json={"favs": ["merge-pdf"]}).status_code in (401, 302)
    with c.session_transaction() as ss:
        ss["auth"] = {"user": "bob", "name": "bob", "source": "ldap", "groups": [], "t": time.time()}
    r = c.post("/api/prefs", json={"favs": ["merge-pdf", "nope"], "recent": ["sudoku"]})
    assert r.get_json() == {"favs": ["merge-pdf"], "recent": ["sudoku"]}
    assert b'window.LW_PREFS = {"favs": ["merge-pdf"]' in c.get("/").data
    c2 = appmod.app.test_client()  # another device, same user
    with c2.session_transaction() as ss:
        ss["auth"] = {"user": "bob", "name": "bob", "source": "ldap", "groups": [], "t": time.time()}
    assert b'"merge-pdf"' in c2.get("/").data
