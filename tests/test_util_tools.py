"""Audio edit tools, CSV merge and the /api/util helpers (YAML, SQL format, SQL on CSV, DNS)."""
import csv
import io
import subprocess
import sys
from pathlib import Path

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS, util_tools  # noqa: E402
from tools.video_tools import Media, find_ffmpeg  # noqa: E402

needs_ffmpeg = pytest.mark.skipif(not find_ffmpeg(), reason="FFmpeg not available")


def run(slug, files, **opts):
    data = {**{k: str(v) for k, v in opts.items()}, "files": [(open(f, "rb"), f.name) for f in files]}
    return app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")


def util(endpoint, files=None, **form):
    data = dict(form)
    if files:
        data["files"] = [(open(f, "rb"), f.name) for f in files]
    return app.test_client().post(f"/api/util/{endpoint}", data=data, content_type="multipart/form-data")


@pytest.fixture(scope="module")
def tones(tmp_path_factory):
    if not find_ffmpeg():
        pytest.skip("FFmpeg not available")
    d = tmp_path_factory.mktemp("aud")
    for name, vol, dur in (("quiet.wav", 0.05, 3), ("loud.mp3", 0.9, 2)):
        subprocess.run([find_ffmpeg(), "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=440:duration={dur}", "-af", f"volume={vol}", d / name], check=True)
    return d


def media_of(r, tmp_path, name):
    p = tmp_path / name
    p.write_bytes(r.data)
    return Media(p)


@needs_ffmpeg
def test_audio_cutter(tones, tmp_path):
    r = run("audio-cutter", [tones / "quiet.wav"], start="0:01", end="0:02")
    assert r.status_code == 200, r.get_json()
    assert 0.8 < media_of(r, tmp_path, "cut.wav").duration < 1.3


@needs_ffmpeg
def test_normalize_audio(tones, tmp_path):
    r = run("normalize-audio", [tones / "quiet.wav"], target="music")
    assert r.status_code == 200, r.get_json()
    m = media_of(r, tmp_path, "n.wav")
    assert m.duration > 2.5 and m.has_audio


@needs_ffmpeg
def test_merge_audio(tones, tmp_path):
    r = run("merge-audio", [tones / "quiet.wav", tones / "loud.mp3"], format="MP3", gap=1)
    assert r.status_code == 200, r.get_json()
    assert 5.5 < media_of(r, tmp_path, "m.mp3").duration < 6.6
    r = run("merge-audio", [tones / "quiet.wav", tones / "loud.mp3"], format="WAV", crossfade=1)
    assert r.status_code == 200, r.get_json()
    assert 3.5 < media_of(r, tmp_path, "x.wav").duration < 4.4
    assert run("merge-audio", [tones / "quiet.wav"]).status_code == 400


def test_csv_merge_dedupe(tmp_path):
    (tmp_path / "a.csv").write_text("Email,Name\na@x.de,Anna\nb@x.de,Ben\n", encoding="utf-8")
    wb = openpyxl.Workbook()
    for row in (["Name", "Email", "City"], ["Anna", "A@X.de ", "Berlin"], ["Cara", "c@x.de", "Köln"]):
        wb.active.append(row)
    wb.save(tmp_path / "b.xlsx")
    r = run("csv-merge-dedupe", [tmp_path / "a.csv", tmp_path / "b.xlsx"], dedupe="columns", keys="email", keep="first", loose="on", source="on", format="csv")
    assert r.status_code == 200, r.get_json()
    rows = list(csv.reader(io.StringIO(r.data.decode("utf-8-sig"))))
    assert rows[0] == ["Email", "Name", "City", "Source file"]
    assert [x[1] for x in rows[1:]] == ["Anna", "Ben", "Cara"]
    r = run("csv-merge-dedupe", [tmp_path / "a.csv", tmp_path / "b.xlsx"], dedupe="none", format="csv")
    assert len(list(csv.reader(io.StringIO(r.data.decode("utf-8-sig"))))) == 5
    r = run("csv-merge-dedupe", [tmp_path / "a.csv"], dedupe="columns", keys="nope")
    assert r.status_code == 400


def test_yaml_json():
    d = util("yaml", text="a: 1\nb: [x, y]\n", direction="yaml2json", indent="2").get_json()
    assert '"b": [' in d["result"] and '"a": 1' in d["result"]
    d = util("yaml", text='{"a": {"b": true}}', direction="json2yaml").get_json()
    assert d["result"].strip() == "a:\n  b: true"
    r = util("yaml", text="a: [1,\n", direction="yaml2json")
    assert r.status_code == 400 and "YAML" in r.get_json()["error"]


def test_sql_format():
    d = util("sql-format", text="select a,b from t where x=1", case="upper").get_json()
    assert d["result"].startswith("SELECT a,") and "\nFROM t" in d["result"]
    d = util("sql-format", text="SELECT a\nFROM t", compact="1", case="lower").get_json()
    assert d["result"] == "select a from t"


def test_sql_on_csv(tmp_path):
    (tmp_path / "sales.csv").write_text("city,amount\nBerlin,10\nKöln,5\nBerlin,2.5\n", encoding="utf-8")
    d = util("sql", [tmp_path / "sales.csv"], query="SELECT city, SUM(amount) AS total FROM sales GROUP BY city ORDER BY total DESC").get_json()
    assert d["tables"][0]["table"] == "sales" and d["rows"] == [["Berlin", 12.5], ["Köln", 5]]
    r = util("sql", [tmp_path / "sales.csv"], query="DROP TABLE sales")
    assert r.status_code == 400
    r = util("sql", [tmp_path / "sales.csv"], query="SELECT nope FROM sales")
    assert r.status_code == 400 and "SQL" in r.get_json()["error"]


def test_dns_bad_input():
    assert util("dns", name="  ").status_code == 400


def test_new_apps_render():
    c = app.test_client()
    for slug in ("word-counter", "jwt-decoder", "sql-on-csv", "subnet-calculator", "unit-converter", "percentage-calculator"):
        assert TOOLS[slug].page == "app"
        html = c.get(f"/tool/{slug}").get_data(as_text=True)
        assert f'class="app-{slug}"' in html and f"apps/{slug}.js" in html
    c.set_cookie("lang", "de")
    assert "Prozentrechner" in c.get("/tool/percentage-calculator").get_data(as_text=True)


def test_diagram_svg_to_pdf():
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect x="10" y="10" width="80" height="40" fill="#dae8fc" stroke="#333"/>'
           '<text font-family="Helvetica" font-size="14" x="50" y="35" text-anchor="middle">Grüße</text></svg>')
    r = util("svg-pdf", svg=svg)
    assert r.status_code == 200 and r.data.startswith(b"%PDF")
    import fitz
    page = fitz.open(stream=r.data, filetype="pdf")[0]
    assert "Grüße" in page.get_text() and round(page.rect.width) == 200
    assert util("svg-pdf", svg="hello").status_code == 400
    assert "diagram-editor.js" in app.test_client().get("/tool/diagram-editor").get_data(as_text=True)
