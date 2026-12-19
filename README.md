> [!WARNING]
> LocalWOW is still under development. Many things still need fixing or finishing, some tools haven't been fully tested yet, and bugs may appear. Use it at your own risk and please report issues.

<img width="2560" height="1280" alt="banner" src="https://github.com/user-attachments/assets/39e5cf37-976c-4e49-95e6-c46ceb620a27" />


# LocalWOW

**361 file, media, developer and server tools that run on your own server.**
Convert PDFs, edit images, compress videos, format JSON, scan your network or check your disks,
all from one fast web page in your LAN. Nothing is sent to the cloud: uploads land in a temporary
folder and are deleted as soon as the result is sent back.

- One homepage for everything, grouped into 8 sections with tabs, a sidebar and instant filtering
- **Ctrl + K** quick search on every page, ☆ favorites and a "recently used" list
- Dark mode by default with a light mode switch, English and German interface
- Works offline (except tools that obviously need the internet, like video downloads or DNS lookups)
- Optional login with local admin, Active Directory / LDAP and per-group tool access
- AI tools that run on a normal CPU, no GPU needed

<a href="https://www.buymeacoffee.com/0xtRx" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" style="height: 60px !important;width: 217px !important;" ></a>

## Contents

- [Installation](#installation)
- [Configuration](#configuration)
- [Adding a tool](#adding-a-tool)
- [Project layout](#project-layout)
- [Tools](#tools)
- [License](#license)

## Installation

### Docker (recommended for a server)

```bash
git clone https://github.com/0xtRx/local-wow.git
cd local-wow
docker compose up -d --build
```

Open `http://<server-ip>:5000` from any computer in your network.

The image already contains LibreOffice, Ghostscript, FFmpeg, Chromium, Tesseract (DE, EN, FR, ES, IT),
fonts and the network helpers, so nearly every tool works out of the box. `restart: unless-stopped`
brings LocalWOW back after a reboot or crash. Settings, accounts, shared files and AI models are kept
in `./data` next to `docker-compose.yml`.

| Task | Command |
|---|---|
| Update after pulling new code | `docker compose up -d --build` |
| Follow the logs | `docker compose logs -f` |
| Stop | `docker compose down` |

To use another port, change the left number in `ports: "5000:5000"`.

### Without Docker

You need **Python 3.10 or newer**.

- **Linux / macOS:** `./start.sh` creates a virtual environment, installs the requirements and listens
  on all interfaces, so other computers can open `http://<server-ip>:5000`.
  Use `HOST=127.0.0.1 ./start.sh` to keep it on this machine only.
- **Windows:** double-click `start.bat` (reachable only on this PC).
- **By hand:**
  ```bash
  python -m venv .venv
  source .venv/bin/activate        # Windows: .venv\Scripts\activate
  pip install -r requirements.txt
  python app.py
  ```

The process has to keep running. To start it at boot without Docker, create a systemd service that
runs `start.sh`.

#### Optional programs

Most tools only need the Python packages. A few use free programs when they are installed; the tool page
shows whether they were found.

| Program | Unlocks | Ubuntu / Debian |
|---|---|---|
| LibreOffice | Word, PowerPoint and Visio conversions, "keep formatting" Excel to PDF | `sudo apt install libreoffice` |
| Ghostscript | EPS to PDF / PNG / JPG / SVG | `sudo apt install ghostscript` |
| Chrome / Chromium / Edge | URL to PDF, nicer Markdown to PDF | `sudo apt install chromium` |
| Calibre | PDF to MOBI / AZW3, AZW3 to PDF (not in the Docker image) | `sudo apt install calibre` |
| Tesseract | OCR tools | `sudo apt install tesseract-ocr tesseract-ocr-deu` |
| 7-Zip / unar | opening RAR archives | `sudo apt install 7zip unar` |
| smartmontools, gnupg, whois | Disk Health, GPG, WHOIS watcher | `sudo apt install smartmontools gnupg whois` |

FFmpeg ships with the `imageio-ffmpeg` pip package, so nothing extra is needed for video and audio.
An FFmpeg on your `PATH` (or in the `FFMPEG` variable) is used first.

#### AI models

The AI tools download their models once, on first use, into `data/models` and then work offline.
To fetch everything ahead of time (about 1 GB):

```bash
python app.py --download-models
# Docker: docker compose exec localwow python app.py --download-models
```

With the default `small` Whisper model, an hour of audio takes roughly 15 to 40 minutes on a normal server CPU.

## Configuration

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `5000` | Port to listen on |
| `HOST` | `127.0.0.1` (`0.0.0.0` with `start.sh` and Docker) | Interface to listen on |
| `MAX_UPLOAD_MB` | `2048` | Largest upload in MB |
| `SITE_NAME` | `LocalWOW` | Name shown in the header and the browser tab |
| `AUTHOR_NAME` / `AUTHOR_URL` | `tRx` / GitHub link | Footer credit (empty `AUTHOR_URL` = no link) |
| `LOCALWOW_DATA` | `./data` (`/data` in Docker) | Folder for settings, accounts, shares and models |
| `LOCALWOW_SETTINGS` | `<data>/settings.yaml` | Path of the settings file |
| `LOCALWOW_MODELS` | `<data>/models` | Where AI models are stored |
| `FFMPEG` | bundled | Path to your own `ffmpeg` |
| `SECRET_KEY` | random, saved in the data folder | Session signing key |
| `EXTRACT_LIMIT_GB` | `20` | Largest total size when unpacking an archive |

### settings.yaml

On the first start LocalWOW writes `data/settings.yaml` with every option explained in comments.
Changes are picked up right away, no restart needed.

#### Login (off by default)

Without a login, everyone in your network can use every tool. To require one:

```yaml
auth:
  enabled: true
```

- **Local admin:** on the first start with the login on, LocalWOW creates the user `admin`, prints a
  random password to the log (`docker compose logs localwow`) and asks you to change it after the first
  sign-in. Forgot it? `python app.py --reset-admin-password`
  (Docker: `docker compose exec localwow python app.py --reset-admin-password`).
- **Active Directory / LDAP:** set `auth.ldap.enabled: true`, the `servers` (`ldaps://…` or
  `start_tls: true`), `base_dn`, and either a read-only service account (`bind_dn` / `bind_password`)
  or `user_bind_format` such as `{username}@example.local`. Nested AD groups are followed.
  OpenLDAP works with `user_filter: (uid={username})` and a `group_filter`.
- **Who gets which tools:** each rule matches AD groups or user names and adds tools. All matching
  rules add up; `access.default` (`none` or `all`) covers signed-in users without a rule.

```yaml
auth:
  enabled: true
  access:
    default: none
    rules:
      - groups: ["LocalWOW-Admins"]
        admin: true                       # every tool + the Access settings page
      - groups: ["IT"]
        tools: all
      - groups: ["Marketing"]
        sections: [documents, media, design]
      - users: ["jdoe"]
        categories: [pdf]
        tools: [qr-code-generator]        # the name in the address: /tool/qr-code-generator
        deny_tools: [pdf-to-word]
```

Users only see the tools they may use, and the server refuses the rest. After 6 wrong passwords in
5 minutes, sign-in pauses for 2 minutes. With the login on, favorites and recent tools are saved per
user, so they follow you to every device.

#### Server tools (off by default)

The Server category reads or changes the machine itself (Docker, disks, logs, cron, systemd, files),
so it stays off until you switch it on. With the login on, only admins can use it.

```yaml
host_tools:
  enabled: true              # master switch
  docker: true
  docker_control: false      # true = allow start/stop/restart of containers
  log_paths: ["/var/log"]
  cron_file: ""              # empty = crontab of the user running LocalWOW
  folders: ["/srv", "/home"] # the only folders the file tools may open
  allow_changes: true        # false = look only (no rename, delete, cron save or backups)
  systemd_control: false
  fail2ban_control: false
  home_assistant_url: "http://homeassistant.local:8123"
  home_assistant_token: "..."
```

Every server tool also has its own switch (`smart`, `systemd`, `ports`, `backups`, `ca`, `metrics`,
`storage`, `files`, …); see the comments in `settings.yaml`. Paths outside `folders` are refused,
also through symlinks. The duplicate finder moves files to a `.localwow-trash` folder unless you pick
"Delete for good".

**Without Docker** the tools see the server directly. Log files usually need the `adm` group
(`sudo usermod -aG adm <user>`), Docker needs the `docker` group, S.M.A.R.T. and Fail2ban need root.

**With Docker** the container only sees what you mount. `docker-compose.yml` has the lines ready to
uncomment; point the settings at the paths *inside* the container:

| Feature | docker-compose.yml | settings.yaml |
|---|---|---|
| Docker overview / updates | `/var/run/docker.sock:/var/run/docker.sock` | `docker: true` |
| Log viewer, Fail2ban log | `/var/log:/host/var/log:ro` | `log_paths: ["/host/var/log"]` |
| Cron editor | `/etc/cron.d:/host/etc/cron.d` | `cron_file: "/host/etc/cron.d/localwow"` |
| File tools, disk usage, backups | `/srv:/host/srv` | `folders: ["/host/srv"]` |
| Network scan, Wake-on-LAN, open ports | `network_mode: host` (remove `ports:`) | |
| Disk Health | `privileged: true` | `smart: true` |

The Docker socket gives LocalWOW full control over Docker, so keep the login on if others use the site.
The systemd viewer does not work inside Docker; use `./start.sh` if you need it.

#### Public links

Sharing tools create links that work **without signing in**, with optional password and expiry:
`/d/` (drop folder), `/p/` (pastebin), `/c/` (countdown pages), `/s/` (Secret Santa), `/h/` (QR treasure
hunt), `/mock/` (mock API), `/hook/` (webhook catcher) and `/cal/` (certificate calendar feed).

### Languages

English and German, switch at the top right. Without a saved choice, German is used when the browser's
first language is German. All texts live in `tools/i18n.py` (English text → German text); a string
without a German entry is shown in English.

## Adding a tool

Every tool registers itself in `tools/registry.py`. The homepage card, search, tool page, options form,
API endpoint, access rules and favorites are all generated from that entry, so a new tool is usually one
function plus one `register(...)` call.

### 1. A file tool (upload → process → download)

Use this for anything that takes files and returns files. Put it in the module of its category
(for example `tools/converters.py`):

```python
from pathlib import Path
from .registry import Option, Tool, ToolError, register

def tsv_to_csv(files: list[Path], opts: dict, outdir: Path) -> list[Path]:
    out = []
    for f in files:
        text = f.read_text(encoding="utf-8-sig")
        if not text.strip():
            raise ToolError("The file is empty.")          # shown to the user
        target = outdir / (f.stem + ".csv")
        target.write_text(text.replace("\t", opts["delimiter"]), encoding="utf-8")
        out.append(target)
    return out                                              # several files are zipped automatically

register(Tool(
    "tsv-to-csv",                  # slug: the address /tool/tsv-to-csv and the API /api/run/tsv-to-csv
    "TSV to CSV",                  # name on the card
    "converter",                   # category key from CATEGORIES
    "Convert tab-separated files to CSV",
    [".tsv", ".txt"],              # accepted extensions
    tsv_to_csv,
    group="Spreadsheets",          # a group from the category's "groups" list
    icon="table",                  # an icon from templates/_icons.html
    formats=("TSV", "CSV"),        # badge on the card
    options=[Option("delimiter", "Delimiter", default=",",
                    choices=[(",", "Comma"), (";", "Semicolon")])],
    long_description="Shown under the title on the tool page.",
))
```

`Option` types: `select`, `number` (with `min`), `text`, `checkbox`, `password`, `url`, `color`,
`hidden` and `file`. Use `show_if=("other_option", "value")` to show an option only for certain choices.
Set `requires="LibreOffice"` when the tool needs an external program, and `multiple=False` for one file
at a time. Other page layouts: `page="pages"` (page grid), `"crop"`, `"editor"`, `"url"` and `"video"`.

### 2. A browser app (runs in the page)

For interactive tools (calculators, editors, generators) register a tool with `page="app"` and no handler:

```python
register(Tool("my-app", "My App", "everyday", "What it does in one line", [], handler=None,
              group="Math", icon="percent", page="app", needs_files=False, multiple=False))
```

Then add two files with the same slug:

- `templates/apps/my-app.html` with `<div id="app-root" class="app-my-app"></div>`
- `static/apps/my-app.js`, which builds the UI inside `#app-root`. `window.T()` translates strings,
  `window.ImgKit` has image helpers and `window.LWX` has `get`, `post`, `upload`, `poll`, `zip`,
  `esc` and formatting helpers.

### 3. A server API for an app

When a browser app needs the server, add a Flask route under `/api/x/<slug>/` so access rules apply to it:

```python
from flask import Blueprint, jsonify, request
from .webutil import api
from .registry import ToolError

bp = Blueprint("my_tools", __name__)

@bp.post("/api/x/my-app/calc")
@api                                   # ToolError → 400 with the message, other errors → logged 500
def calc():
    n = int(request.form.get("n") or 0)
    if n < 0:
        raise ToolError("Enter a positive number.")
    return jsonify(result=n * 2)
```

Register the blueprint in the `for _bp in (...)` list in `app.py`, and call it from JavaScript with
`LWX.post("/api/x/my-app/calc", { n: 21 })`. Long jobs can use `webutil.start_job()` and `LWX.poll()`.

### Checklist

1. **New module?** Import it in `tools/__init__.py` (the import order is the order on the homepage).
2. **New category?** Add it to `CATEGORIES` in `tools/registry.py` (name, color, icon, blurb, groups)
   and to a section in `SECTIONS`.
3. **German text:** add the tool name, description, options and UI strings to a `DE.update({...})`
   block in `tools/i18n.py`. Server code calls `webutil.get_lang()` when it needs the language.
4. **Tests:** add a test in `tests/` and run `python -m pytest`.

## Project layout

```
app.py              Flask app: pages, /api/run/<tool>, shared helpers, login gate
tools/registry.py   Tool, Option, CATEGORIES and SECTIONS
tools/*.py          Tool handlers and blueprints, one module per area (pdf_tools, image_tools, video_tools, …)
tools/auth.py       Login, settings.yaml, LDAP/AD, access rules
tools/i18n.py       German translations
tools/webutil.py    API decorator, uploads, background jobs
templates/          Homepage, tool page, icons, app templates (templates/apps/)
static/             Styles, homepage, tool page scripts; browser apps in static/apps/
tests/              pytest suite
data/               Settings, accounts, shares and models (created on first start, not in git)
Dockerfile, docker-compose.yml, start.sh, start.bat
```

## Tools

| Section | Categories | Highlights |
|---|---|---|
| **Documents** | PDF (49), Converter (14), Text (8) | Merge, split, compress, sign and edit PDFs; PDF ⇄ Word/Excel/PowerPoint/images/e-books; Excel, CSV, JSON and XML converters; Markdown editor, spell checker |
| **Media** | Image (69), Video (56), Audio (18) | Any-to-any image, video and audio converters; crop, resize, compress, 50 photo filters, collage, blur faces; trim, resize, subtitle and stabilize videos; downloads via yt-dlp |
| **Data** | Data (9) | CSV & Excel viewer, charts, SQL on CSV, compare, merge & deduplicate, test data |
| **Developer** | Developer (26), Network (16), Security (10) | JSON/YAML/SQL/XML formatters, regex, JWT, API & GraphQL tester, cURL to code; subnet calculator, DNS, port checker, network scanner, Wake-on-LAN; passwords, hashes, TOTP, SSH keys, GPG |
| **Server** | Server (27), File Sharing (5) | Docker overview & image updates, disk usage treemap, logs, cron, systemd, S.M.A.R.T., ZFS/RAID, backups, uptime monitor, local CA; drop folder and pastebin links |
| **Design** | Color (7), Design (6) | Palette generator, color picker, contrast checker, gradients; favicons, SVG optimizer, memes, device mockups |
| **Utilities** | Productivity (10), Office (5), Everyday (18), Finance (2) | Diagram editor, mind map, whiteboard, Kanban, notes; ICS, vCards, label printer; unit, time zone and date tools, games; VAT and currency |
| **AI** | AI (6) | Background remover, image upscaler, OCR, searchable PDFs, audio/video transcription, text to speech (all on the CPU) |

Many tools accept several files at once and return a ZIP. The complete list:

### Documents

<details>
<summary><b>PDF Tools</b> (49): Merge, split, convert, sign and secure PDF files.</summary>

- **Organize:** Merge PDF, Split PDF, Rearrange PDF, PDF Page Deleter, Rotate PDF, Crop PDF
- **Optimize & extract:** Compress PDF, Extract images PDF, PDF to Text, Extract text from PDF, PDF Watermark Remover, Compare PDF
- **Edit & sign:** Edit PDF, Annotate PDF, Add Text, eSign PDF, Create PDF, Add Numbers to PDF, Add Watermark, PDF Form Filler, PDF Stamp & Signature
- **Security:** Unlock PDF, Protect PDF
- **Convert to PDF:** JPG to PDF, PNG to PDF, Images to PDF, HEIC to PDF, TIFF to PDF, WEBP to PDF, GIF to PDF, EPS to PDF, Word to PDF, PowerPoint to PDF, EPUB to PDF, MOBI to PDF, AZW3 to PDF, URL to PDF, MS Outlook to PDF, Markdown to PDF
- **Convert from PDF:** PDF to JPG, PDF to PNG, PDF to TIFF, PDF to Word, PDF to Excel, PDF to CSV, PDF to PowerPoint, PDF to EPUB, PDF to MOBI, PDF to AZW3

</details>

<details>
<summary><b>Converter Tools</b> (14): Move data between Excel, CSV, JSON and XML.</summary>

- **Spreadsheets:** Excel to PDF, CSV to Excel, Split Excel, Split CSV, Excel to CSV
- **Data formats:** XML to Excel, JSON to XML, XML to CSV, CSV to JSON, Excel to XML, XML to JSON, CSV to XML, JSON to CSV, JSON to Excel

</details>

<details>
<summary><b>Text Tools</b> (8): Count, convert, generate and write text.</summary>

- **Text:** Word & Character Counter, Case Converter, Readability Score
- **Write:** Markdown Editor, Markdown to Slides, Spell Checker
- **Read:** E-Book Reader
- **Generate:** Lorem Ipsum Generator

</details>

### Media

<details>
<summary><b>Image Tools</b> (69): Convert, compress, resize, crop and edit images.</summary>

- **Edit:** Compress Image, Resize Image, Flip & Rotate Image, Black & White, Pixelate Image, Add Border to Image, Make Round Image, Make Background Transparent, Image Splitter, Crop Image, Batch Watermark, LUT Color Grading, Photo Filters, Blur Faces & License Plates, Tilt-Shift, Color Splash, Photo Frames & Borders, Screenshot Annotator
- **Create:** Combine Images, Add Text to Image, Add Images to Image, Collage Maker, Profile Photo Maker, Chart Maker, GIF Maker, Panorama Stitcher
- **Organize:** Photo Deduplicator, EXIF Photo Renamer, Photo Map
- **Convert:** Image Converter, HEIC to JPG, HEIC to PNG, PNG to JPG, JPG to PNG, WEBP to JPG, WEBP to PNG, PNG to WEBP, JPG to WEBP, SVG to PNG, PNG to SVG, JPG to SVG, JPG to GIF, PNG to GIF, WEBP to GIF, GIF to JPG, GIF to PNG, GIF to APNG, TIFF to JPG, TIFF to PNG, JPG to TIFF, PNG to TIFF, JPG to AVIF, PNG to AVIF, WEBP to AVIF, HEIC to AVIF, GIF to AVIF, PSD to JPG, PSD to PNG, PSD to SVG, TIFF to SVG, EPS to PNG, EPS to JPG, EPS to SVG, PNG to EPS
- **Info:** View Metadata
- **Visio:** Visio to PDF, Visio to JPG, Visio to Word, Visio to PowerPoint

</details>

<details>
<summary><b>Video Tools</b> (56): Compress, trim, resize and convert videos and audio.</summary>

- **Edit:** Compress Video, Compress MOV, Compress AVI, Compress MKV, Trim Video, Resize Video, Mute Video, Extract Audio from Video, Add Subtitles, Video Thumbnail Grid, Subtitle Sync & Shift, Screen Recording Trimmer, Video Stabilizer, Video Speed Ramp
- **Create:** Slideshow to Video
- **GIF & WebP:** Video to GIF, Video to WebP, MP4 to GIF, MOV to GIF, MKV to GIF, AVI to GIF, GIF & Clip to Sticker
- **Convert video:** Video Converter, MOV to MP4, WEBM to MP4, MKV to MP4, AVI to MP4, MP4 to AVI, MP4 to MOV, MP4 to WEBM, MOV to AVI, WEBM to MOV, MKV to AVI, AVI to MOV, MKV to MOV, AVI to MKV, GIF to MOV, GIF to WEBM, GIF to MP4, M4A to MP4, AAC to MP4, MP3 to MP4
- **Video to audio:** MP4 to MP3, MOV to MP3, MP4 to WAV, MKV to MP3, WEBM to MP3, MP4 to OGG, MOV to WAV, AVI to MP3
- **Download:** Instagram Download, TikTok Video Download, Twitter / X Download, Facebook Download, Video Downloader, YouTube Transcript

</details>

<details>
<summary><b>Audio Tools</b> (18): Cut, normalize, merge and convert audio files.</summary>

- **Edit:** Audio Cutter, Loudness Normalizer, Merge Audio, Audio Tag Editor (ID3)
- **Create:** Audiobook Maker, Audio Waveform Video
- **Convert:** Audio Converter, M4A to MP3, OGG to MP3, M4A to WAV, AAC to MP3, OGG to WAV, AAC to WAV, AAC to M4R, AAC to FLAC, WAV to MP3, FLAC to MP3, MP3 to WAV

</details>

### Data

<details>
<summary><b>Data Tools</b> (9): View, chart, format, compare and generate data.</summary>

- **View:** CSV & Excel Viewer, CSV / Excel to Chart, SQL on CSV / Excel
- **Format:** JSON Formatter
- **Compare:** Text & File Diff, Excel & CSV Compare
- **Clean:** CSV Merge & Deduplicate
- **Generate:** Test Data Generator
- **Spreadsheets:** Excel Formula Helper

</details>

### Developer

<details>
<summary><b>Developer Tools</b> (26): Formatters, encoders, generators, JWT, cron and server configs.</summary>

- **Generate:** QR Code Generator, UUID Generator, Barcode Generator
- **Encode:** Base64 Encode / Decode
- **Decode:** JWT Decoder
- **Format:** SQL Formatter, HTML, CSS & JS Formatter, XML Formatter, Git Diff Viewer
- **Convert:** YAML ⇄ JSON Converter, cURL to Code
- **Time:** Cron Expression Helper, Timestamp Converter
- **Test:** Regex Tester, .env & Config Validator, JSON Schema Validator & Generator, Regex Library
- **Server:** Chmod Calculator, Nginx & .htaccess Generator, Docker Compose ⇄ docker run, Dockerfile Linter
- **API:** API Tester, Mock JSON API, Webhook Catcher, GraphQL Tester, OpenAPI Viewer

</details>

<details>
<summary><b>Network Tools</b> (16): IPs, ports, DNS, ping, device scan, shares and Wake-on-LAN.</summary>

- **IP:** IP & Subnet Calculator, My IP & Headers, IPv6 & VLAN Calculator
- **Lookup:** DNS Lookup, MAC Address Lookup, WHOIS & Expiry Watcher
- **Test:** Port Checker, Speed Test, Ping & Traceroute, SMB & NFS Share Tester, DNS Blocklist Tester, HTTP Header & Redirect Checker
- **Encode:** URL Encoder / Decoder, Guest Wi-Fi Card
- **Devices:** Wake-on-LAN, Network & IP Range Scanner

</details>

<details>
<summary><b>Security Tools</b> (10): Passwords, hashes, checksums, encryption and privacy.</summary>

- **Passwords:** Password Generator, Password Strength Auditor, TOTP / 2FA Code Generator
- **Hashes:** Hash Generator, Checksum Verify
- **Encryption:** Text Encryption, Encrypted File Vault, SSH Key Generator, GPG Encrypt & Sign
- **Privacy:** EXIF Remover

</details>

### Server

<details>
<summary><b>Server Tools</b> (27): Docker, disks, logs, cron, backups, monitoring and home-lab configs.</summary>

- **Docker:** Docker Overview, Docker Image Updates
- **System:** Disk Usage & Treemap, Log Viewer, Cron Job Editor, Systemd Service Viewer, Open Ports Overview
- **Monitor:** SSL Certificate Checker, Uptime Monitor, Disk Health (S.M.A.R.T.), Home Assistant Board, Resource Graphs, ZFS & RAID Status
- **Security:** Certificate Manager (local CA), Login & Fail2ban Log, Certificate Expiry Calendar
- **Files:** Batch File Renamer, Duplicate File Finder, Folder Compare & Sync, Large File Finder, ISO & Image Checksum Library, Batch Video Compressor
- **Backup:** Backup Scheduler, Backup Status Dashboard
- **Config:** WireGuard Config Generator, Docker Compose Builder, Reverse Proxy Generator

</details>

<details>
<summary><b>File Sharing</b> (5): Share files and text in your network, pack and unpack archives.</summary>

- **Share:** Drop Folder, Pastebin
- **Archives:** Create Archive, Open Archive
- **Identify:** File Type Identifier

</details>

### Design

<details>
<summary><b>Color Tools</b> (7): Palettes, pickers, contrast and gradients, right in your browser.</summary>

- **Palettes:** Palette Generator, Palette from Image, Shade Generator
- **Colors:** Color Picker & Converter, Contrast Checker, Gradient Maker, Color to Tailwind

</details>

<details>
<summary><b>Design Tools</b> (6): Favicons, SVGs, memes and device mockups.</summary>

- **Web:** Favicon Generator, Image to Base64, SVG Optimizer, Sprite Sheet Maker
- **Social:** Meme Maker
- **Mockups:** Device Mockups

</details>

### Utilities

<details>
<summary><b>Productivity Tools</b> (10): Diagrams, mind maps, boards, notes and timers.</summary>

- **Visual:** Diagram Editor, Mind Map, Whiteboard
- **Organize:** Notes, Kanban Board, Clipboard Sync
- **Focus:** Pomodoro Timer, Stopwatch & Countdown
- **Read:** RSS Reader, Bookmark Manager

</details>

<details>
<summary><b>Office Tools</b> (5): Meetings, calendar invites, contacts and email signatures.</summary>

- **Plan:** Meeting Time Planner, Calendar Event Creator (ICS)
- **Contacts:** vCard Editor
- **Email:** Email Signature Generator
- **Print:** Label & Sticker Printer

</details>

<details>
<summary><b>Everyday Tools</b> (18): Units, time zones, dates, health and random picks.</summary>

- **Convert:** Unit Converter
- **Time:** Time Zone Converter, Date Difference, Age Calculator, World Clock, Countdown Pages
- **Math:** Percentage Calculator
- **Health:** BMI Calculator
- **Learn:** Flashcards, Typing Speed Test, Morse & Binary Translator
- **Fun:** Random Picker & Dice, Secret Santa Draw, Sudoku, Crossword Maker, QR Treasure Hunt, Wheel of Fortune, Bingo Card Generator

</details>

<details>
<summary><b>Finance Tools</b> (2): VAT and currency calculators.</summary>

- **Tax:** VAT Calculator
- **Money:** Currency Converter

</details>

### AI

<details>
<summary><b>AI Tools</b> (6): Background removal, text recognition and transcription. Runs on your server's CPU, nothing goes to the cloud.</summary>

- **Image:** Remove Background, Image Upscaler (AI)
- **Text:** Image to Text (OCR), OCR PDF
- **Audio:** Audio & Video to Text, Text to Speech

</details>

## License

MIT, see [LICENSE](LICENSE).

LocalWOW uses PyMuPDF and pdf2docx, which are AGPL licensed. That is fine for running it yourself;
get a commercial license from their authors if you sell it or host it for others.
