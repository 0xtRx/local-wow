"""Video tools: run the FFmpeg-based tools once on tiny generated clips."""
import io
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import app  # noqa: E402
from tools import TOOLS  # noqa: E402
from tools.video_tools import Media, find_ffmpeg, parse_time, vtt_to_text  # noqa: E402

pytestmark = pytest.mark.skipif(not find_ffmpeg(), reason="FFmpeg not available")


def ff(*args):
    subprocess.run([find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


@pytest.fixture(scope="module")
def s(tmp_path_factory):
    d = tmp_path_factory.mktemp("vid")
    src = ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=15:duration=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3"]
    ff(*src, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", d / "clip.mp4")
    ff("-i", d / "clip.mp4", "-c:v", "libx264", "-crf", "4", "-c:a", "copy", d / "big.mp4")
    ff("-i", d / "clip.mp4", "-c", "copy", d / "clip.mov")
    ff("-i", d / "clip.mp4", "-c", "copy", d / "clip.mkv")
    ff("-i", d / "clip.mp4", "-c:v", "mpeg4", "-c:a", "libmp3lame", d / "clip.avi")
    ff("-i", d / "clip.mp4", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-c:a", "libopus", d / "clip.webm")
    ff("-i", d / "clip.mp4", "-vf", "fps=5,scale=160:-1", d / "clip.gif")
    ff("-f", "lavfi", "-i", "sine=frequency=330:duration=2", d / "tone.wav")
    for ext, codec in ((".mp3", "libmp3lame"), (".m4a", "aac"), (".aac", "aac"), (".ogg", "libvorbis"), (".flac", "flac")):
        ff("-i", d / "tone.wav", "-c:a", codec, d / f"tone{ext}")
    (d / "subs.srt").write_text("1\n00:00:00,000 --> 00:00:02,000\nHallo Welt\n", encoding="utf-8")
    return d


SAMPLE = {"MP4": "clip.mp4", "MOV": "clip.mov", "MKV": "clip.mkv", "AVI": "clip.avi", "WEBM": "clip.webm", "GIF": "clip.gif",
          "MP3": "tone.mp3", "M4A": "tone.m4a", "AAC": "tone.aac", "OGG": "tone.ogg", "WAV": "tone.wav", "FLAC": "tone.flac"}


def post(slug, files, extra_files=None, **opts):
    data = {**{k: str(v) for k, v in opts.items()}, "files": [(open(f, "rb"), f.name) for f in files]}
    for k, f in (extra_files or {}).items():
        data[k] = (open(f, "rb"), f.name)
    r = app.test_client().post(f"/api/run/{slug}", data=data, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    return r


def save(tmp_path, r):
    name = r.headers["Content-Disposition"].split("filename=")[-1].strip('"')
    p = tmp_path / name.replace("/", "_")
    p.write_bytes(r.data)
    return p


@pytest.mark.parametrize("slug", [k for k, t in TOOLS.items() if t.category == "video" and t.formats and t.formats[0] in SAMPLE])
def test_pairs(s, tmp_path, slug):
    src, dst = TOOLS[slug].formats
    out = save(tmp_path, post(slug, [s / SAMPLE[src]]))
    info = Media(out)
    if dst in ("MP4", "MOV", "MKV", "AVI", "WEBM", "GIF"):
        assert info.has_video
    else:
        assert info.has_audio and not info.has_video


def test_compress(s, tmp_path):
    out = save(tmp_path, post("compress-video", [s / "big.mp4"], level="strong", max_height="0", target_mb=0, format="same"))
    assert out.suffix == ".mp4" and Media(out).has_video and out.stat().st_size < (s / "big.mp4").stat().st_size


def test_trim(s, tmp_path):
    out = save(tmp_path, post("trim-video", [s / "clip.mp4"], start="0:01", end="2"))
    assert 0.8 < Media(out).duration < 1.3
    out = save(tmp_path, post("trim-video", [s / "tone.mp3"], start="0.5", end=""))
    assert out.suffix == ".mp3"


def test_resize_social(s, tmp_path):
    out = save(tmp_path, post("resize-video", [s / "clip.mp4"], mode="9:16", fill="blur"))
    m = Media(out)
    assert (m.width, m.height) == (1080, 1920)
    out = save(tmp_path, post("resize-video", [s / "clip.mp4"], mode="height", height="360"))
    assert Media(out).height == 360


def test_mute_extract(s, tmp_path):
    assert not Media(save(tmp_path, post("mute-video", [s / "clip.mp4"]))).has_audio
    out = save(tmp_path, post("extract-audio", [s / "clip.mp4"], format="original"))
    assert out.suffix == ".m4a"


@pytest.mark.parametrize("mode", ["burn", "soft"])
def test_subtitles(s, tmp_path, mode):
    out = save(tmp_path, post("add-subtitles", [s / "clip.mp4"], {"subtitles": s / "subs.srt"}, mode=mode, size=20, color="#ffff00"))
    assert Media(out).has_video


def test_gif_webp(s, tmp_path):
    assert save(tmp_path, post("video-to-gif", [s / "clip.mp4"], fps=10, width=160, loop="on")).read_bytes()[:3] == b"GIF"
    assert save(tmp_path, post("video-to-webp", [s / "clip.mp4"], fps=10, width=160, quality=60)).read_bytes()[8:12] == b"WEBP"


def test_audio_to_video_with_cover(s, tmp_path):
    from PIL import Image
    Image.new("RGB", (300, 200), "red").save(s / "cover.png")
    out = save(tmp_path, post("mp3-to-mp4", [s / "tone.mp3"], {"cover": s / "cover.png"}))
    assert Media(out).has_video and Media(out).has_audio


def test_many_files_zip(s):
    r = post("mp4-to-mp3", [s / "clip.mp4", s / "big.mp4"])
    assert sorted(zipfile.ZipFile(io.BytesIO(r.data)).namelist()) == ["big.mp3", "clip.mp3"]


def test_helpers():
    assert parse_time("1:30") == 90 and parse_time("00:01:02.5") == 62.5 and parse_time("") is None
    assert vtt_to_text("WEBVTT\n\n00:00.000 --> 00:01.000\n<c>Hi</c> there\n\n00:01.000 --> 00:02.000\nHi there\n") == "Hi there"


def test_bad_url():
    r = app.test_client().post("/api/run/tiktok-download", data={"url": "not a link"})
    assert r.status_code == 400
