"""Pages, language selection and translations."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS  # noqa: E402
from tools.i18n import translate  # noqa: E402


def test_every_tool_page_renders():
    c = app.test_client()
    for slug in TOOLS:
        assert c.get(f"/tool/{slug}").status_code == 200, slug


def test_language_from_browser_and_cookie():
    c = app.test_client()
    assert 'lang="de"' in c.get("/", headers={"Accept-Language": "de-DE,de;q=0.9"}).text
    assert 'lang="en"' in c.get("/", headers={"Accept-Language": "fr-FR,de;q=0.8"}).text
    assert 'lang="en"' in c.get("/").text
    c.set_cookie("lang", "de")
    assert 'lang="de"' in c.get("/", headers={"Accept-Language": "en-US"}).text


def test_error_translation():
    assert translate("a.pdf has no pages.", "de") == "a.pdf hat keine Seiten."
    assert translate("a.pdf has no pages.", "en") == "a.pdf has no pages."


def test_footer_credit():
    assert "github.com/0xtRx" in app.test_client().get("/").text
