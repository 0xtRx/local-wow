"""Image tools: run every server-side image tool once through the HTTP API."""
import io
import sys
import zipfile
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS  # noqa: E402
from tools.pdf_tools import requirement_available  # noqa: E402

MAGIC = {".jpg": b"\xff\xd8", ".png": b"\x89PNG", ".gif": b"GIF8", ".webp": b"RIFF", ".tiff": (b"II*\x00", b"MM\x00*"),
         ".avif": b"\x00\x00\x00", ".bmp": b"BM", ".svg": b"<", ".eps": b"%!PS", ".pdf": b"%PDF"}


@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    d = tmp_path_factory.mktemp("img")
    im = Image.new("RGB", (240, 160), "white")
    dr = ImageDraw.Draw(im)
    dr.ellipse((60, 30, 180, 130), fill="#9bc139")
    dr.rectangle((10, 10, 40, 40), fill="#1abc9c")
    exif = Image.Exif()
    exif[0x010F] = "TestCam"
    im.save(d / "photo.jpg", quality=92, exif=exif)
    im.save(d / "photo.png")
    im.save(d / "photo.webp")
    im.save(d / "photo.tiff")
    im.save(d / "photo.avif")
    frames = [Image.new("RGB", (80, 60), c) for c in ("red", "green", "blue")]
    frames[0].save(d / "anim.gif", save_all=True, append_images=frames[1:], duration=120, loop=0)
    import pillow_heif
    pillow_heif.register_heif_opener()
    im.save(d / "photo.heic")
    (d / "logo.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">'
                                '<circle cx="32" cy="32" r="28" fill="#9bc139"/></svg>')
    try:
        from psd_tools import PSDImage
        PSDImage.frompil(im).save(d / "photo.psd")
    except Exception:
        pass
    return d


def post(slug, files, **opts):
    data = {**{k: str(v) for k, v in opts.items()}, "files": [(open(f, "rb"), f.name) for f in files]}
    return app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")


def check_output(r, ext):
    assert r.status_code == 200, r.get_json()
    name = r.headers["Content-Disposition"]
    if name.endswith('.zip"') or name.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(r.data)) as zf:
            data = zf.read(zf.namelist()[0])
    else:
        data = r.data
    magic = MAGIC[ext]
    assert data.startswith(magic if isinstance(magic, tuple) else (magic,)), (ext, data[:12])
    return data


SRC_FILE = {"HEIC": "photo.heic", "PNG": "photo.png", "JPG": "photo.jpg", "WEBP": "photo.webp", "SVG": "logo.svg",
            "GIF": "anim.gif", "TIFF": "photo.tiff", "PSD": "photo.psd", "EPS": None}
DST_EXT = {"JPG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif", "APNG": ".png", "TIFF": ".tiff", "AVIF": ".avif",
           "SVG": ".svg", "EPS": ".eps"}


@pytest.mark.parametrize("slug", [s for s, t in TOOLS.items() if t.category == "image" and t.formats
                                  and t.formats[0] in SRC_FILE and t.slug != "image-converter"])
def test_conversion(samples, slug):
    src, dst = TOOLS[slug].formats
    if SRC_FILE[src] is None or not (samples / SRC_FILE[src]).exists():
        pytest.skip(f"no {src} sample")
    check_output(post(slug, [samples / SRC_FILE[src]]), DST_EXT[dst])


def test_gif_frames_zip(samples):
    r = post("gif-to-png", [samples / "anim.gif"], frames="all")
    assert r.headers["X-File-Count"] == "3"


def test_gif_to_apng_is_animated(samples):
    r = post("gif-to-apng", [samples / "anim.gif"])
    assert getattr(Image.open(io.BytesIO(r.data)), "n_frames", 1) == 3


def test_png_to_eps_needs_nothing(samples):
    check_output(post("png-to-eps", [samples / "photo.png"]), ".eps")


@pytest.mark.parametrize("fmt", ["JPG", "PNG", "WEBP", "AVIF", "GIF", "TIFF", "BMP", "SVG"])
def test_image_converter(samples, fmt):
    check_output(post("image-converter", [samples / "photo.jpg"], format=fmt), {"BMP": ".bmp"}.get(fmt, DST_EXT.get(fmt)))


EDITS = [
    ("compress-image", {"level": "strong"}, ".jpg"),
    ("resize-image", {"mode": "percent", "percent": 50}, ".jpg"),
    ("flip-image", {"action": "rotate90"}, ".jpg"),
    ("black-white-image", {}, ".jpg"),
    ("pixelate-image", {}, ".jpg"),
    ("add-border-image", {}, ".jpg"),
    ("round-image", {}, ".png"),
    ("transparent-background", {}, ".png"),
    ("image-splitter", {}, ".jpg"),
    ("remove-metadata-image", {}, ".jpg"),
]


@pytest.mark.parametrize("slug,opts,ext", EDITS)
def test_edit(samples, slug, opts, ext):
    check_output(post(slug, [samples / "photo.jpg"], **opts), ext)


def test_resize_exact(samples):
    r = post("resize-image", [samples / "photo.png"], mode="size", width=100, height=0, keep="on")
    assert Image.open(io.BytesIO(r.data)).size == (100, 67)


def test_transparent_background_clears_white(samples):
    r = post("transparent-background", [samples / "photo.png"])
    im = Image.open(io.BytesIO(r.data)).convert("RGBA")
    assert im.getpixel((2, 2))[3] == 0 and im.getpixel((120, 80))[3] == 255


def test_metadata_removed(samples):
    assert Image.open(samples / "photo.jpg").getexif()
    r = post("remove-metadata-image", [samples / "photo.jpg"])
    assert not Image.open(io.BytesIO(r.data)).getexif()


def test_combine(samples):
    r = post("combine-images", [samples / "photo.png", samples / "photo.jpg"], direction="horizontal")
    assert Image.open(io.BytesIO(r.data)).width >= 480


def test_info_and_decode(samples):
    c = app.test_client()
    r = c.post("/api/image-info", data={"file": (open(samples / "photo.jpg", "rb"), "photo.jpg")})
    info = r.get_json()["info"]
    assert info["File"]["Dimensions"].startswith("240") and info["EXIF"]["Make"] == "TestCam"
    r = c.post("/api/image-to-png", data={"file": (open(samples / "photo.heic", "rb"), "photo.heic")})
    assert r.data.startswith(b"\x89PNG")


@pytest.mark.skipif(not requirement_available("LibreOffice"), reason="LibreOffice not installed")
def test_visio_requires():
    assert TOOLS["visio-to-pdf"].requires == "LibreOffice"
