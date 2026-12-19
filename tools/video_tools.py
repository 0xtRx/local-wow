"""Video and audio tools (FFmpeg).

FFmpeg comes with the `imageio-ffmpeg` pip package, so nothing extra has to be
installed. An FFmpeg on the PATH (or the FFMPEG environment variable) is used
first when present. Downloads from social sites use `yt-dlp`.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path
from typing import Any

from .converters import out_path
from .registry import Option, Tool, ToolError, register

V = "video"

VIDEO_FORMATS: dict[str, list[str]] = {
    "MP4": [".mp4", ".m4v"], "MOV": [".mov", ".qt"], "AVI": [".avi"], "MKV": [".mkv"], "WEBM": [".webm"],
    "WMV": [".wmv"], "FLV": [".flv"], "3GP": [".3gp"], "MPEG": [".mpg", ".mpeg", ".ts", ".mts", ".m2ts"],
}
AUDIO_FORMATS: dict[str, list[str]] = {
    "MP3": [".mp3"], "WAV": [".wav"], "M4A": [".m4a"], "AAC": [".aac"], "OGG": [".ogg", ".oga"], "FLAC": [".flac"],
    "OPUS": [".opus"], "M4R": [".m4r"], "WMA": [".wma"], "AIFF": [".aif", ".aiff"],
}
ALL_VIDEO = sorted({e for v in VIDEO_FORMATS.values() for e in v})
ALL_AUDIO = sorted({e for v in AUDIO_FORMATS.values() for e in v})
SUBTITLES = [".srt", ".vtt", ".ass", ".ssa"]


# --------------------------------------------------------------------------
# FFmpeg helpers
# --------------------------------------------------------------------------

@lru_cache(maxsize=1)
def find_ffmpeg() -> str | None:
    env = os.environ.get("FFMPEG")
    if env and Path(env).exists():
        return env
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def ffmpeg(*args: Any, cwd: Path | None = None) -> None:
    exe = find_ffmpeg()
    if not exe:
        raise ToolError("Video tools need FFmpeg. Run: pip install imageio-ffmpeg")
    cmd = [exe, "-hide_banner", "-nostdin", "-y", "-loglevel", "error", *[str(a) for a in args]]
    proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace", cwd=cwd)
    if proc.returncode != 0:
        msg = (proc.stderr or "").strip().splitlines()
        raise ToolError(f"FFmpeg could not process the file: {msg[-1] if msg else 'unknown error'}")


class Media:
    """What FFmpeg says about a file (parsed from `ffmpeg -i`, so no ffprobe is needed)."""

    def __init__(self, path: Path):
        exe = find_ffmpeg()
        if not exe:
            raise ToolError("Video tools need FFmpeg. Run: pip install imageio-ffmpeg")
        err = subprocess.run([exe, "-hide_banner", "-i", str(path)], capture_output=True, text=True, errors="replace").stderr
        if "Invalid data found" in err or "Stream #" not in err:
            raise ToolError(f"Could not read {path.name} as a video or audio file.")
        m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", err)
        self.duration = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else 0.0
        v = re.search(r"Stream #\S+?(?:\[\w+\])?(?:\(\w+\))?: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})", err)
        a = re.search(r"Stream #\S+?(?:\[\w+\])?(?:\(\w+\))?: Audio: (\w+)", err)
        # A cover picture in an audio file is not a video.
        if v and "attached pic" in err[v.start():err.find("\n", v.start())]:
            v = None
        self.vcodec = v[1] if v else None
        self.width, self.height = (int(v[2]), int(v[3])) if v else (0, 0)
        self.acodec = a[1] if a else None
        fps = re.search(r"(\d+(?:\.\d+)?) fps", err)
        self.fps = float(fps[1]) if fps else 25.0
        rot = re.search(r"rotate\s*:\s*(-?\d+)|rotation of (-?\d+(?:\.\d+)?)", err)
        if rot and abs(int(float(rot[1] or rot[2]))) % 180 == 90:
            self.width, self.height = self.height, self.width

    @property
    def has_video(self) -> bool:
        return self.vcodec is not None

    @property
    def has_audio(self) -> bool:
        return self.acodec is not None


def parse_time(value: Any, name: str = "Time") -> float | None:
    """'90', '1:30', '00:01:30.5' -> seconds. Empty -> None."""
    s = str(value or "").strip().replace(",", ".")
    if not s:
        return None
    try:
        parts = [float(p) for p in s.split(":")]
    except ValueError:
        raise ToolError(f"{name}: use seconds or mm:ss (for example 1:30).")
    if len(parts) > 3 or any(p < 0 for p in parts):
        raise ToolError(f"{name}: use seconds or mm:ss (for example 1:30).")
    sec = 0.0
    for p in parts:
        sec = sec * 60 + p
    return sec


EVEN = "scale=trunc(iw/2)*2:trunc(ih/2)*2"  # H.264 needs even sizes

# Encoder settings per output container.
VIDEO_ENC = {
    "MP4": (".mp4", ["-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "160k"], ["-movflags", "+faststart"]),
    "MOV": (".mov", ["-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "160k"], ["-movflags", "+faststart"]),
    "MKV": (".mkv", ["-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "160k"], []),
    "AVI": (".avi", ["-c:v", "mpeg4", "-vtag", "xvid"], ["-c:a", "libmp3lame", "-q:a", "3"], []),
    "WEBM": (".webm", ["-c:v", "libvpx-vp9", "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4"],
             ["-c:a", "libopus", "-b:a", "128k"], []),
}
CRF = {"MP4": 23, "MOV": 23, "MKV": 23, "WEBM": 33}
AVI_Q = 4
AUDIO_ENC = {
    "MP3": (".mp3", ["-c:a", "libmp3lame"], True),
    "WAV": (".wav", ["-c:a", "pcm_s16le"], False),
    "M4A": (".m4a", ["-c:a", "aac", "-f", "ipod"], True),
    "M4R": (".m4r", ["-c:a", "aac", "-f", "ipod"], True),
    "AAC": (".aac", ["-c:a", "aac", "-f", "adts"], True),
    "OGG": (".ogg", ["-c:a", "libvorbis"], True),
    "OPUS": (".opus", ["-c:a", "libopus"], True),
    "FLAC": (".flac", ["-c:a", "flac"], False),
}
# Stream copy is possible (fast, lossless) when the source codecs fit the target container.
COPY_OK = {
    "MP4": ({"h264", "hevc", "mpeg4", "av1"}, {"aac", "mp3", "ac3", "alac", None}),
    "MOV": ({"h264", "hevc", "mpeg4", "prores"}, {"aac", "mp3", "pcm_s16le", "alac", None}),
    "MKV": ({"h264", "hevc", "mpeg4", "vp8", "vp9", "av1", "mpeg2video"}, {"aac", "mp3", "opus", "vorbis", "flac", "ac3", "pcm_s16le", None}),
    "WEBM": ({"vp8", "vp9", "av1"}, {"opus", "vorbis", None}),
}


def video_args(fmt: str, crf: int | None = None, quality_q: int | None = None) -> tuple[str, list[str], list[str], list[str]]:
    ext, v, a, extra = VIDEO_ENC[fmt]
    v = list(v)
    if fmt == "AVI":
        v += ["-q:v", str(quality_q or AVI_Q)]
    else:
        v += ["-crf", str(crf if crf is not None else CRF[fmt])]
    return ext, v, list(a), list(extra)


def convert_video(src: Path, fmt: str, dest_dir: Path, *, fast: bool = True, vf: list[str] | None = None,
                  crf: int | None = None, audio: bool = True, pre: list[str] | None = None, stem: str | None = None) -> Path:
    """Convert/re-encode a video into one of VIDEO_ENC's containers."""
    info = Media(src)
    if not info.has_video:
        raise ToolError(f"{src.name} has no video track.")
    ext, v, a, extra = video_args(fmt, crf)
    dest = out_path(dest_dir, stem or src.stem, ext)
    pre = pre or []
    if fast and not vf and crf is None and fmt in COPY_OK:
        vok, aok = COPY_OK[fmt]
        if info.vcodec in vok and (not audio or info.acodec in aok):
            try:
                ffmpeg(*pre, "-i", src, "-map", "0:v:0", *(["-map", "0:a?"] if audio else ["-an"]), "-c", "copy", *extra, dest)
                return dest
            except ToolError:
                dest.unlink(missing_ok=True)
    filters = [*(vf or []), EVEN]
    aud = (["-map", "0:a?", *a] if audio and info.has_audio else ["-an"])
    ffmpeg(*pre, "-i", src, "-map", "0:v:0", "-vf", ",".join(filters), *v, *aud, *extra, dest)
    return dest


def convert_audio(src: Path, fmt: str, dest_dir: Path, bitrate: str = "192k", pre: list[str] | None = None,
                  post: list[str] | None = None) -> Path:
    info = Media(src)
    if not info.has_audio:
        raise ToolError(f"{src.name} has no audio track.")
    ext, args, lossy = AUDIO_ENC[fmt]
    dest = out_path(dest_dir, src.stem, ext)
    rate = ["-b:a", bitrate] if lossy and fmt not in ("OGG",) else (["-q:a", "6"] if fmt == "OGG" else [])
    ffmpeg(*(pre or []), "-i", src, "-vn", "-map", "0:a:0", *(post or []), *args[:2], *rate, *args[2:], dest)
    return dest


def gif_filter(fps: int, width: int) -> str:
    scale = f"scale={width}:-1:flags=lanczos," if width else ""
    return (f"fps={fps},{scale}split[a][b];[a]palettegen=stats_mode=diff[p];"
            f"[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle")


def time_window(opts: dict) -> list[str]:
    start = parse_time(opts.get("start"), "Start")
    end = parse_time(opts.get("end"), "End")
    args = []
    if start:
        args += ["-ss", f"{start:.3f}"]
    if end is not None:
        if start and end <= start:
            raise ToolError("The end must be after the start.")
        args += ["-t", f"{end - (start or 0):.3f}"]
    return args


# --------------------------------------------------------------------------
# Handlers
# --------------------------------------------------------------------------

def to_video(target: str):
    def handler(files, opts, outdir):
        out = []
        for f in files:
            if f.suffix.lower() == ".gif":  # animated GIF -> video, no audio
                ext, v, _, extra = video_args(target)
                dest = out_path(outdir, f.stem, ext)
                ffmpeg("-i", f, "-vf", EVEN, *v, "-an", *extra, dest)
                out.append(dest)
            elif f.suffix.lower() in ALL_AUDIO:
                out.append(audio_to_video(f, target, opts, outdir))
            else:
                out.append(convert_video(f, target, outdir, fast=opts.get("fast", True)))
        return out
    return handler


def audio_to_video(f: Path, target: str, opts: dict, outdir: Path) -> Path:
    """Audio + a still picture (or a plain color) -> video, e.g. for uploading a song to YouTube."""
    ext, v, a, extra = video_args(target)
    dest = out_path(outdir, f.stem, ext)
    cover = opts.get("cover")
    if cover:
        src = ["-loop", "1", "-framerate", "1", "-i", cover]
        vf = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black," + EVEN
    else:
        color = (opts.get("color") or "#000000").lstrip("#")
        src = ["-f", "lavfi", "-i", f"color=c=0x{color}:s=1280x720:r=1"]
        vf = "format=yuv420p"
    ffmpeg(*src, "-i", f, "-map", "0:v", "-map", "1:a", "-vf", vf, *v, "-tune", "stillimage", "-r", "1", *a, "-shortest", *extra, dest)
    return dest


def to_audio(target: str):
    def handler(files, opts, outdir):
        out = []
        for f in files:
            post = []
            if target == "M4R":  # iPhone ringtones are at most 40 seconds
                post = ["-t", "40"]
            out.append(convert_audio(f, target, outdir, opts.get("bitrate") or "192k", pre=time_window(opts), post=post))
        return out
    return handler


def to_gif(files, opts, outdir):
    out = []
    for f in files:
        info = Media(f)
        if not info.has_video:
            raise ToolError(f"{f.name} has no video track.")
        if info.duration and info.duration - (parse_time(opts.get("start")) or 0) > 60 and not opts.get("end"):
            raise ToolError("GIFs longer than 60 seconds get huge. Set an end time (or use Trim Video first).")
        dest = out_path(outdir, f.stem, ".gif")
        ffmpeg(*time_window(opts), "-i", f, "-filter_complex", gif_filter(opts["fps"], opts["width"]), "-loop", "0" if opts.get("loop", True) else "-1", dest)
        out.append(dest)
    return out


def to_webp(files, opts, outdir):
    out = []
    for f in files:
        dest = out_path(outdir, f.stem, ".webp")
        scale = f",scale={opts['width']}:-1:flags=lanczos" if opts["width"] else ""
        ffmpeg(*time_window(opts), "-i", f, "-vf", f"fps={opts['fps']}{scale}", "-c:v", "libwebp_anim" if _has_anim_webp() else "libwebp",
               "-lossless", "0", "-q:v", str(opts.get("quality") or 70), "-loop", "0", "-an", dest)
        out.append(dest)
    return out


@lru_cache(maxsize=1)
def _has_anim_webp() -> bool:
    exe = find_ffmpeg()
    if not exe:
        return False
    return "libwebp_anim" in subprocess.run([exe, "-hide_banner", "-encoders"], capture_output=True, text=True).stdout


def same_format(f: Path) -> str:
    ext = f.suffix.lower()
    for k, exts in VIDEO_FORMATS.items():
        if ext in exts and k in VIDEO_ENC:
            return k
    return "MP4"


COMPRESS = {"light": (26, 5), "medium": (29, 7), "strong": (33, 10)}


def compress_video(files, opts, outdir):
    out = []
    for f in files:
        info = Media(f)
        fmt = same_format(f) if opts.get("format", "same") == "same" else opts["format"]
        vf = []
        h = int(opts.get("max_height") or 0)
        if h and info.height > h:
            vf.append(f"scale=-2:{h}")
        crf, q = COMPRESS.get(opts.get("level", "medium"), COMPRESS["medium"])
        if fmt == "WEBM":
            crf += 6
        ext, v, a, extra = video_args(fmt, crf, q)
        target = float(opts.get("target_mb") or 0)
        if target and info.duration:
            kbps = max(100, int(target * 8192 / info.duration) - 128)  # leave room for audio
            v = [x for x in v if x not in ("-crf", str(crf))]
            v += ["-b:v", f"{kbps}k", "-maxrate", f"{int(kbps * 1.2)}k", "-bufsize", f"{kbps * 2}k"]
        a = [x if x != "160k" else "128k" for x in a]
        dest = out_path(outdir, f"{f.stem} (compressed)", ext)
        ffmpeg("-i", f, "-map", "0:v:0", "-map", "0:a?", "-vf", ",".join([*vf, EVEN]), *v, *a, *extra, dest)
        if dest.stat().st_size >= f.stat().st_size and fmt == same_format(f) and not target:
            raise ToolError(f"{f.name} is already well compressed. Try a stronger level or a smaller resolution.")
        out.append(dest)
    return out


def trim_media(files, opts, outdir):
    out = []
    for f in files:
        info = Media(f)
        window = time_window(opts)
        if not window:
            raise ToolError("Set a start or an end time.")
        start = parse_time(opts.get("start")) or 0
        if info.duration and start >= info.duration:
            raise ToolError("The start is after the end of the file.")
        if not info.has_video:  # audio file: keep its format
            dest = out_path(outdir, f"{f.stem} (trimmed)", f.suffix.lower())
            ffmpeg(*window, "-i", f, "-map", "0:a", "-c", "copy", dest)
            out.append(dest)
            continue
        if opts.get("fast"):
            dest = out_path(outdir, f"{f.stem} (trimmed)", f.suffix.lower())
            ffmpeg(*window, "-i", f, "-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero", dest)
        else:
            dest = convert_video(f, same_format(f), outdir, fast=False, pre=window, stem=f"{f.stem} (trimmed)")
        out.append(dest)
    return out


def resize_video(files, opts, outdir):
    out = []
    for f in files:
        mode = opts["mode"]
        if mode == "height":
            vf = [f"scale=-2:{int(opts['height'])}"]
        elif mode == "custom":
            w, h = int(opts.get("width") or 0), int(opts.get("height_c") or 0)
            if not w and not h:
                raise ToolError("Enter a width or a height.")
            vf = [f"scale={w or -2}:{h or -2}"]
        else:  # canvas for social media: fit inside, fill the rest
            w, h = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350)}[mode]
            if opts.get("fill") == "blur":
                vf = [f"split[a][b];[a]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=30:3[bg];"
                      f"[b]scale={w}:{h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2"]
            else:
                color = (opts.get("color") or "#000000").lstrip("#")
                vf = [f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=0x{color}"]
        out.append(convert_video(f, same_format(f), outdir, fast=False, vf=vf, stem=f"{f.stem} (resized)"))
    return out


def mute_video(files, opts, outdir):
    out = []
    for f in files:
        dest = out_path(outdir, f"{f.stem} (muted)", f.suffix.lower())
        ffmpeg("-i", f, "-map", "0:v", "-c", "copy", "-an", dest)
        out.append(dest)
    return out


def extract_audio(files, opts, outdir):
    out = []
    for f in files:
        fmt = opts["format"]
        info = Media(f)
        if fmt == "original":  # copy the audio track as it is
            ext = {"aac": ".m4a", "mp3": ".mp3", "opus": ".opus", "vorbis": ".ogg", "flac": ".flac"}.get(info.acodec or "", None)
            if not ext:
                fmt = "MP3"
            else:
                dest = out_path(outdir, f.stem, ext)
                ffmpeg("-i", f, "-vn", "-map", "0:a:0", "-c:a", "copy", *(["-f", "ipod"] if ext == ".m4a" else []), dest)
                out.append(dest)
                continue
        out.append(convert_audio(f, fmt, outdir, opts.get("bitrate") or "192k"))
    return out


def ass_color(hex_color: str) -> str:
    h = (hex_color or "#ffffff").lstrip("#")
    return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def add_subtitles(files, opts, outdir):
    sub = opts.get("subtitles")
    if not sub:
        raise ToolError("Choose a subtitle file (.srt, .vtt or .ass).")
    out = []
    for f in files:
        if opts["mode"] == "soft":
            fmt = "MKV" if f.suffix.lower() == ".mkv" else "MP4"
            ext = ".mkv" if fmt == "MKV" else ".mp4"
            dest = out_path(outdir, f"{f.stem} (subtitled)", ext)
            codec = "srt" if fmt == "MKV" else "mov_text"
            lang = (opts.get("language") or "").strip()[:3]
            meta = ["-metadata:s:s:0", f"language={lang}"] if lang else []
            try:
                ffmpeg("-i", f, "-i", sub, "-map", "0:v", "-map", "0:a?", "-map", "1:0", "-c:v", "copy", "-c:a", "copy",
                       "-c:s", codec, *meta, *(["-movflags", "+faststart"] if fmt == "MP4" else []), dest)
            except ToolError:  # source codecs don't fit MP4: re-encode
                dest.unlink(missing_ok=True)
                ext_, v, a, extra = video_args(fmt)
                ffmpeg("-i", f, "-i", sub, "-map", "0:v", "-map", "0:a?", "-map", "1:0", "-vf", EVEN, *v, *a, "-c:s", codec, *meta, *extra, dest)
            out.append(dest)
        else:  # burn in: the subtitles filter is run from the subtitle's folder so Windows paths need no escaping
            align = {"bottom": 2, "top": 8, "middle": 5}.get(opts.get("position", "bottom"), 2)
            font = {"sans": "DejaVu Sans", "serif": "DejaVu Serif", "mono": "DejaVu Sans Mono", "condensed": "DejaVu Sans Condensed"}.get(opts.get("font", "sans"), "DejaVu Sans")
            outline = {"none": 0, "thin": 1, "normal": 2, "thick": 3}.get(opts.get("outline", "normal"), 2)
            style = (f"Fontname={font},Fontsize={int(opts['size'])},PrimaryColour={ass_color(opts.get('color'))},OutlineColour={ass_color(opts.get('outline_color') or '#000000')},"
                     f"BackColour=&H80000000,Bold={'1' if opts.get('bold') else '0'},Alignment={align},"
                     f"BorderStyle={'3' if opts.get('box') else '1'},Outline={max(1, outline) if opts.get('box') else outline},Shadow={'1' if opts.get('shadow') else '0'},"
                     f"MarginV={int(opts.get('margin') or 24)}")
            name = "subs" + sub.suffix.lower()
            local = sub.parent / name
            if sub != local:
                shutil.copy(sub, local)
            fmt = same_format(f)
            ext, v, a, extra = video_args(fmt)
            dest = out_path(outdir, f"{f.stem} (subtitled)", ext)
            filt = f"subtitles={name}" + (f":force_style='{style}'" if name.endswith((".srt", ".vtt")) else "") + "," + EVEN
            ffmpeg("-i", f.resolve(), "-map", "0:v:0", "-map", "0:a?", "-vf", filt, *v, *a, *extra, dest.resolve(), cwd=sub.parent)
            out.append(dest)
    return out


def any_video(files, opts, outdir):
    target = opts["format"]
    if target == "GIF":
        return to_gif(files, {**opts, "fps": 12, "width": 480, "loop": True}, outdir)
    if target == "WEBP":
        return to_webp(files, {**opts, "fps": 12, "width": 480}, outdir)
    return to_video(target)(files, opts, outdir)


def any_audio(files, opts, outdir):
    return to_audio(opts["format"])(files, opts, outdir)


# ---- Downloads (yt-dlp) ----

class _QuietLog:
    def debug(self, msg): pass
    def info(self, msg): pass
    def warning(self, msg): pass
    def error(self, msg): pass


def _ytdlp():
    try:
        import yt_dlp

        return yt_dlp
    except ImportError as exc:
        raise ToolError("Downloads need the 'yt-dlp' package (pip install yt-dlp).") from exc


def _dl_error(exc: Exception) -> str:
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(exc)).replace("ERROR: ", "")
    msg = msg.split("; please report")[0]
    if "Unable to connect to proxy" in msg or "Failed to resolve" in msg or "getaddrinfo" in msg:
        return "no internet connection to that site."
    return msg[:300]


def clean_url(opts) -> str:
    url = (opts.get("url") or "").strip()
    if not re.match(r"https?://", url):
        url = "https://" + url if url and "://" not in url else url
    if not re.match(r"https?://[^\s/]+\.[^\s/]+", url):
        raise ToolError("Enter a valid link, for example https://…")
    return url


def download_video(files, opts, outdir):
    yt_dlp = _ytdlp()
    url = clean_url(opts)
    audio = opts.get("what") == "audio"
    h = int(opts.get("quality") or 0)
    fmt = "bestaudio/best" if audio else (f"bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b" if h else "bv*+ba/b")
    ydl_opts: dict[str, Any] = {
        "outtmpl": str(outdir / "%(title).80B [%(id)s].%(ext)s"), "format": fmt, "noplaylist": True, "quiet": True, "logger": _QuietLog(),
        "no_warnings": True, "restrictfilenames": False, "ffmpeg_location": find_ffmpeg(), "noprogress": True,
        "merge_output_format": "mp4",
    }
    if audio:
        ydl_opts["postprocessors"] = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}]
    else:
        ydl_opts["postprocessors"] = [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}]
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
    except Exception as exc:
        raise ToolError(f"Download failed: {_dl_error(exc)}") from exc
    got = [p for p in outdir.iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
    if not got:
        raise ToolError("Download failed: nothing was downloaded.")
    return got


def vtt_to_text(text: str) -> str:
    lines, last = [], None
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith(("WEBVTT", "Kind:", "Language:", "NOTE")) or "-->" in line or line.isdigit():
            continue
        line = re.sub(r"<[^>]+>", "", line).strip()
        if line and line != last:
            lines.append(line)
            last = line
    return "\n".join(lines)


def youtube_transcript(files, opts, outdir):
    yt_dlp = _ytdlp()
    url = clean_url(opts)
    lang = (opts.get("language") or "en").strip() or "en"
    ydl_opts = {"skip_download": True, "writesubtitles": True, "writeautomaticsub": True, "subtitleslangs": [f"{lang}.*", lang],
                "subtitlesformat": "vtt", "outtmpl": str(outdir / "%(title).80B"), "quiet": True, "no_warnings": True,
                "noplaylist": True, "logger": _QuietLog()}
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
    except Exception as exc:
        raise ToolError(f"Download failed: {_dl_error(exc)}") from exc
    subs = sorted(outdir.glob("*.vtt"))
    if not subs:
        raise ToolError("This video has no subtitles in that language. Try another language code (e.g. en, de).")
    out = []
    for s in subs:
        if opts.get("format") == "vtt":
            out.append(s)
            continue
        dest = out_path(outdir, s.stem.rsplit(".", 1)[0], ".txt")
        dest.write_text(vtt_to_text(s.read_text(encoding="utf-8", errors="replace")), encoding="utf-8")
        s.unlink()
        out.append(dest)
    return out


# --------------------------------------------------------------------------
# Registration
# --------------------------------------------------------------------------

def reg(slug, name, group, icon, desc, accept, handler, formats=None, options=None, category=V, **kw):
    kw.setdefault("multiple", kw.get("needs_files", True))
    register(Tool(slug, name, category, desc, accept, handler, options=options or [], group=group, icon=icon,
                  formats=formats, **kw))


O_START = Option("start", "Start (mm:ss)", type="text", default="", help="Leave empty to start at the beginning.")
O_END = Option("end", "End (mm:ss)", type="text", default="", help="Leave empty to go to the end.")
O_BITRATE = Option("bitrate", "Audio quality", default="192k", choices=[("128k", "128 kbps (small)"), ("192k", "192 kbps (good)"),
                                                                       ("256k", "256 kbps (very good)"), ("320k", "320 kbps (best)")])
O_FAST = Option("fast", "Fast mode (copy without re-encoding when possible)", type="checkbox", default=True)
GIF_OPTS = [Option("fps", "Frames per second", type="number", default=12, min=1),
            Option("width", "Width (px, 0 = original)", type="number", default=480, min=0), O_START, O_END]
MEDIA = ALL_VIDEO + [".gif"]

reg("compress-video", "Compress Video", "Edit", "compress", "Lessen the file size of a video", ALL_VIDEO, compress_video, None,
    [Option("level", "Compression", default="medium", choices=[("light", "Light (best quality)"), ("medium", "Medium (recommended)"),
                                                                  ("strong", "Strong (smallest file)")]),
     Option("max_height", "Max. resolution", default="0", choices=[("0", "Keep"), ("1080", "1080p"), ("720", "720p"), ("480", "480p")]),
     Option("target_mb", "Target size in MB (optional)", type="number", default=0, min=0,
            help="Set this to get close to a size limit, e.g. 25 for email or Discord."),
     Option("format", "Save as", default="same", choices=[("same", "Same as original"), ("MP4", "MP4"), ("WEBM", "WEBM")])],
    long_description="Re-encodes with H.264 (or VP9 for WEBM). Long videos can take a few minutes.")
for fmt in ("MOV", "AVI", "MKV"):
    reg(f"compress-{fmt.lower()}", f"Compress {fmt}", "Edit", "compress", f"Compress {fmt} video", VIDEO_FORMATS[fmt], compress_video, None,
        [Option("level", "Compression", default="medium", choices=[("light", "Light (best quality)"), ("medium", "Medium (recommended)"),
                                                                      ("strong", "Strong (smallest file)")]),
         Option("max_height", "Max. resolution", default="0", choices=[("0", "Keep"), ("1080", "1080p"), ("720", "720p"), ("480", "480p")]),
         Option("target_mb", "Target size in MB (optional)", type="number", default=0, min=0),
         Option("format", "Save as", type="hidden", default="same")])
reg("trim-video", "Trim Video", "Edit", "scissors", "Select a start and stop of a video and download the trimmed video",
    ALL_VIDEO + ALL_AUDIO, trim_media, None,
    [O_START, O_END, Option("fast", "Fast cut (no re-encoding, cuts at the nearest keyframe)", type="checkbox", default=False)],
    page="video", multiple=False, long_description="Play the video and use the buttons to set the start and end. Works for audio files too.")
reg("resize-video", "Resize Video", "Edit", "resize", "Resize a video's resolution and maintain aspect ratio", ALL_VIDEO, resize_video, None,
    [Option("mode", "Resize to", default="height", choices=[("height", "Standard resolution"), ("custom", "Custom size"),
                                                             ("16:9", "16:9 (YouTube)"), ("9:16", "9:16 (Reels, TikTok, Shorts)"),
                                                             ("1:1", "1:1 (square post)"), ("4:5", "4:5 (Instagram portrait)")]),
     Option("height", "Resolution", default="720", choices=[("2160", "4K (2160p)"), ("1440", "1440p"), ("1080", "1080p"), ("720", "720p"),
                                                            ("480", "480p"), ("360", "360p")], show_if=("mode", "height")),
     Option("width", "Width (px, 0 = auto)", type="number", default=1280, min=0, show_if=("mode", "custom")),
     Option("height_c", "Height (px, 0 = auto)", type="number", default=0, min=0, show_if=("mode", "custom")),
     Option("fill", "Fill the empty space with", default="blur", choices=[("blur", "Blurred video"), ("color", "A color")],
            show_if=("mode", "16:9|9:16|1:1|4:5")),
     Option("color", "Color", type="color", default="#000000", show_if=("fill", "color"))])
reg("mute-video", "Mute Video", "Edit", "mute", "Upload a video and download the video with no sound", ALL_VIDEO, mute_video)
reg("extract-audio", "Extract Audio from Video", "Edit", "music", "Extract audio from your video", ALL_VIDEO, extract_audio, None,
    [Option("format", "Save as", default="MP3", choices=[("MP3", "MP3"), ("M4A", "M4A"), ("WAV", "WAV"), ("FLAC", "FLAC"), ("OGG", "OGG"),
                                                          ("original", "Original track (no re-encoding)")]),
     O_BITRATE])
reg("add-subtitles", "Add Subtitles", "Edit", "text", "Add subtitles to a video", ALL_VIDEO, add_subtitles, None,
    [Option("subtitles", "Subtitle file", type="file", accept=SUBTITLES, help=".srt, .vtt or .ass"),
     Option("mode", "Type", default="burn", choices=[("burn", "Burned in (always visible)"), ("soft", "Selectable track (can be turned off)")]),
     Option("size", "Font size", type="number", default=22, min=6, show_if=("mode", "burn")),
     Option("color", "Text color", type="color", default="#ffffff", show_if=("mode", "burn")),
     Option("position", "Position", default="bottom", choices=[("bottom", "Bottom"), ("middle", "Middle"), ("top", "Top")], show_if=("mode", "burn")),
     Option("font", "Font", default="sans", choices=[("sans", "Sans-serif"), ("serif", "Serif"), ("condensed", "Condensed"), ("mono", "Monospace")], show_if=("mode", "burn")),
     Option("bold", "Bold", type="checkbox", default=False, show_if=("mode", "burn")),
     Option("outline", "Outline", default="normal", choices=[("none", "None"), ("thin", "Thin"), ("normal", "Normal"), ("thick", "Thick")], show_if=("mode", "burn")),
     Option("outline_color", "Outline color", type="color", default="#000000", show_if=("mode", "burn")),
     Option("shadow", "Drop shadow", type="checkbox", default=False, show_if=("mode", "burn")),
     Option("margin", "Distance from the edge (px)", type="number", default=24, min=0, show_if=("mode", "burn")),
     Option("box", "Dark box behind the text", type="checkbox", default=False, show_if=("mode", "burn")),
     Option("language", "Language code (e.g. eng, deu)", type="text", default="", show_if=("mode", "soft"))],
    multiple=False)

reg("video-to-gif", "Video to GIF", "GIF & WebP", "image", "Upload a video and convert it to an animated GIF", ALL_VIDEO, to_gif,
    ("VIDEO", "GIF"), GIF_OPTS + [Option("loop", "Loop forever", type="checkbox", default=True)])
reg("video-to-webp", "Video to WebP", "GIF & WebP", "image", "Upload a video file to convert to animated WebP", ALL_VIDEO, to_webp,
    ("VIDEO", "WEBP"), GIF_OPTS + [Option("quality", "Quality", type="number", default=70, min=1)])
for src in ("MP4", "MOV", "MKV", "AVI"):
    reg(f"{src.lower()}-to-gif", f"{src} to GIF", "GIF & WebP", "image", f"Convert {src} to GIF", VIDEO_FORMATS[src], to_gif,
        (src, "GIF"), GIF_OPTS + [Option("loop", "Loop forever", type="checkbox", default=True)])

reg("video-converter", "Video Converter", "Convert video", "convert", "Convert any video to MP4, MOV, MKV, AVI, WEBM, GIF or WebP",
    MEDIA, any_video, ("VIDEO", "ANY"),
    [Option("format", "Convert to", default="MP4", choices=[(k, k) for k in ("MP4", "MOV", "MKV", "AVI", "WEBM", "GIF", "WEBP")]), O_FAST])
reg("audio-converter", "Audio Converter", "Convert", "music", "Convert any audio (or video) to MP3, WAV, M4A, FLAC, OGG…",
    ALL_AUDIO + ALL_VIDEO, any_audio, ("AUDIO", "ANY"),
    [Option("format", "Convert to", default="MP3", choices=[(k, k) for k in ("MP3", "WAV", "M4A", "AAC", "FLAC", "OGG", "OPUS", "M4R")]),
     O_BITRATE], category="audio")

VIDEO_PAIRS = [("MOV", "MP4"), ("WEBM", "MP4"), ("MKV", "MP4"), ("AVI", "MP4"), ("MP4", "AVI"), ("MP4", "MOV"), ("MP4", "WEBM"),
               ("MOV", "AVI"), ("WEBM", "MOV"), ("MKV", "AVI"), ("AVI", "MOV"), ("MKV", "MOV"), ("AVI", "MKV"), ("GIF", "MOV"),
               ("GIF", "WEBM"), ("GIF", "MP4"), ("M4A", "MP4"), ("AAC", "MP4"), ("MP3", "MP4")]
AUDIO_PAIRS = [("MP4", "MP3"), ("M4A", "MP3"), ("OGG", "MP3"), ("MOV", "MP3"), ("MP4", "WAV"), ("M4A", "WAV"), ("AAC", "MP3"),
               ("MKV", "MP3"), ("WEBM", "MP3"), ("OGG", "WAV"), ("MP4", "OGG"), ("MOV", "WAV"), ("AVI", "MP3"), ("AAC", "WAV"),
               ("AAC", "M4R"), ("AAC", "FLAC"), ("WAV", "MP3"), ("FLAC", "MP3"), ("MP3", "WAV")]
ALL_FMT = {**VIDEO_FORMATS, **AUDIO_FORMATS, "GIF": [".gif"]}
for src, dst in VIDEO_PAIRS:
    opts = []
    if src in AUDIO_FORMATS:
        opts = [Option("cover", "Picture to show (optional)", type="file", accept=[".jpg", ".jpeg", ".png", ".webp"],
                       help="Without a picture the video shows a plain color."),
                Option("color", "Background color", type="color", default="#000000")]
    elif src != "GIF":
        opts = [O_FAST]
    kind = f"{src} audio" if src in AUDIO_FORMATS else "animated GIF" if src == "GIF" else src
    reg(f"{src.lower()}-to-{dst.lower()}", f"{src} to {dst}", "Convert video", "video", f"Convert {kind} to {dst}",
        ALL_FMT[src], to_video(dst), (src, dst), opts)
for src, dst in AUDIO_PAIRS:
    opts = [O_BITRATE] if dst in ("MP3", "OGG", "M4R") else []
    from_audio = src in AUDIO_FORMATS
    reg(f"{src.lower()}-to-{dst.lower()}", f"{src} to {dst}", "Convert" if from_audio else "Video to audio", "music",
        f"Convert {src} to {dst} audio", ALL_FMT[src], to_audio(dst), (src, dst), opts, category="audio" if from_audio else V,
        long_description="iPhone ringtones can be at most 40 seconds; longer audio is cut." if dst == "M4R" else "")

# ---- Audio editing ----

def normalize_audio(files, opts, outdir):
    """EBU R128 loudness normalization (two-pass loudnorm), keeps the format."""
    target = {"music": -14, "speech": -16, "broadcast": -23}.get(opts.get("target"), -14)
    if opts.get("target") == "custom":
        try:
            target = max(-40.0, min(-5.0, float(str(opts.get("lufs") or -14).replace(",", "."))))
        except ValueError:
            raise ToolError("Target loudness must be a number like -14.")
    tp = {"1": -1.0, "1.5": -1.5, "2": -2.0, "0.1": -0.1}.get(str(opts.get("peak")), -1.5)
    out = []
    for f in files:
        info = Media(f)
        if not info.has_audio:
            raise ToolError(f"{f.name} has no audio track.")
        exe = find_ffmpeg()
        probe = subprocess.run([exe, "-hide_banner", "-nostdin", "-i", str(f), "-af", f"loudnorm=I={target}:TP={tp}:LRA=11:print_format=json",
                                "-f", "null", "-"], capture_output=True, text=True, errors="replace").stderr
        m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", probe)
        af = f"loudnorm=I={target}:TP={tp}:LRA=11"
        if m:
            import json as _json
            j = _json.loads(m.group(0))
            af += (f":measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}"
                   f":measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
        ext = f.suffix.lower()
        dest = out_path(outdir, f"{f.stem} (normalized)", ext)
        if info.has_video:
            ffmpeg("-i", f, "-map", "0:v?", "-map", "0:a:0", "-c:v", "copy", "-af", af, "-ar", "48000",
                   *(["-c:a", "aac", "-b:a", "192k"] if ext in (".mp4", ".mov", ".m4v", ".mkv") else []), dest)
        else:
            fmt = next((k for k, v in AUDIO_FORMATS.items() if ext in v and k in AUDIO_ENC), "MP3")
            if fmt == "MP3" and ext != ".mp3":
                dest = dest.with_suffix(".mp3")
            e, args, lossy = AUDIO_ENC[fmt]
            ffmpeg("-i", f, "-vn", "-af", af, "-ar", "48000" if fmt != "MP3" else "44100", *args[:2],
                   *(["-b:a", "192k"] if lossy and fmt != "OGG" else []), *args[2:], dest)
        out.append(dest)
    return out


def merge_audio(files, opts, outdir):
    if len(files) < 2:
        raise ToolError("Add at least two audio files to merge.")
    fmt = opts.get("format", "MP3")
    gap = float(opts.get("gap") or 0)
    fade = float(opts.get("crossfade") or 0)
    inputs, labels = [], []
    for i, f in enumerate(files):
        if not Media(f).has_audio:
            raise ToolError(f"{f.name} has no audio track.")
        inputs += ["-i", f]
    # resample everything to the same layout first
    parts = [f"[{i}:a:0]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a{i}]" for i in range(len(files))]
    if fade > 0:
        chain, last = [], "a0"
        for i in range(1, len(files)):
            nxt = f"x{i}"
            chain.append(f"[{last}][a{i}]acrossfade=d={fade}:c1=tri:c2=tri[{nxt}]")
            last = nxt
        graph = ";".join(parts + chain)
        out_label = last
    else:
        seq = []
        for i in range(len(files)):
            seq.append(f"[a{i}]")
            if gap > 0 and i < len(files) - 1:
                parts.append(f"anullsrc=r=44100:cl=stereo,atrim=duration={gap}[g{i}]")
                seq.append(f"[g{i}]")
        graph = ";".join(parts) + f";{''.join(seq)}concat=n={len(seq)}:v=0:a=1[out]"
        out_label = "out"
    ext, args, lossy = AUDIO_ENC[fmt]
    dest = out_path(outdir, "merged", ext)
    ffmpeg(*inputs, "-filter_complex", graph, "-map", f"[{out_label}]", *args[:2], *(["-b:a", opts.get("bitrate") or "192k"] if lossy and fmt != "OGG" else []),
           *args[2:], dest)
    return [dest]


reg("audio-cutter", "Audio Cutter", "Edit", "scissors", "Cut a part out of a song, podcast or recording", ALL_AUDIO, trim_media, None,
    [O_START, O_END], page="video", multiple=False, category="audio",
    long_description="Play the audio and set the start and end with the buttons or the handles.")
reg("normalize-audio", "Loudness Normalizer", "Edit", "music", "Make quiet or loud audio (and videos) the same loudness",
    ALL_AUDIO + ALL_VIDEO, normalize_audio, None,
    [Option("target", "Target loudness", default="music", choices=[("music", "Music / streaming (-14 LUFS)"), ("speech", "Podcast / speech (-16 LUFS)"),
                                                                    ("broadcast", "TV / broadcast (-23 LUFS)"),
                                                                    ("custom", "Custom LUFS value")]),
     Option("lufs", "Target (LUFS)", type="text", default="-14", show_if=("target", "custom"), help="Between -40 and -5, e.g. -14 or -18."),
     Option("peak", "Max. true peak", default="1.5", choices=[("0.1", "-0.1 dBTP"), ("1", "-1 dBTP (streaming)"), ("1.5", "-1.5 dBTP (recommended)"),
                                                               ("2", "-2 dBTP (safe for MP3)")])],
    category="audio", long_description="Uses EBU R128 loudness measurement in two passes, the same method as Spotify and YouTube. "
                                       "Works for a whole batch of audio files or videos at once; the video picture is not re-encoded.")
reg("merge-audio", "Merge Audio", "Edit", "merge", "Join several audio files into one", ALL_AUDIO + ALL_VIDEO, merge_audio, None,
    [Option("format", "Save as", default="MP3", choices=[(k, k) for k in ("MP3", "WAV", "M4A", "FLAC", "OGG")]), O_BITRATE,
     Option("gap", "Pause between files (seconds)", type="number", default=0, min=0),
     Option("crossfade", "Crossfade (seconds, 0 = off)", type="number", default=0, min=0)],
    category="audio", long_description="Drag the files into the order you want.")

O_URL = Option("url", "Link", type="url", default="")
DL_OPTS = [O_URL, Option("what", "Download", default="video", choices=[("video", "Video (MP4)"), ("audio", "Only audio (MP3)")]),
           Option("quality", "Max. quality", default="1080", choices=[("0", "Best available"), ("1080", "1080p"), ("720", "720p"),
                                                                       ("480", "480p")], show_if=("what", "video"))]
DL_NOTE = "Only download videos you own or have permission to use."
for slug, name, site in [("instagram-download", "Instagram Download", "Instagram"), ("tiktok-download", "TikTok Video Download", "TikTok"),
                         ("twitter-download", "Twitter / X Download", "Twitter / X"), ("facebook-download", "Facebook Download", "Facebook")]:
    reg(slug, name, "Download", "download", f"Download video from {site}", [], download_video, None, DL_OPTS,
        needs_files=False, page="url", requires="yt-dlp", long_description=DL_NOTE)
reg("video-downloader", "Video Downloader", "Download", "download", "Download a video from a link (1000+ sites)", [], download_video, None,
    DL_OPTS, needs_files=False, page="url", requires="yt-dlp", long_description=DL_NOTE)
reg("youtube-transcript", "YouTube Transcript", "Download", "doc", "Get the transcript (subtitles) of a YouTube video", [],
    youtube_transcript, None,
    [O_URL, Option("language", "Language code", type="text", default="en", help="e.g. en, de, es. Auto-generated subtitles are used if needed."),
     Option("format", "Save as", default="txt", choices=[("txt", "Plain text"), ("vtt", "Subtitles with timestamps (.vtt)")])],
    needs_files=False, page="url", requires="yt-dlp")
