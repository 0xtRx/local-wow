# LocalWOW

<img width="1379" height="1086" alt="image" src="https://github.com/user-attachments/assets/8acd78ab-b9ca-48ff-b56b-ca781653a3c8" />


A self-hosted, TinyWow-style collection of file tools. Everything runs on your
own computer: uploads go to a temporary folder and are deleted as soon as the
result is sent back.

## Install
```
git clone https://github.com/0xtRx/local-wow.git
cd local-wow
docker compose up -d --build
```

**Status:** 361 tools in 8 sections: Documents (49 PDF, 14 Converter, 8 Text),
Media (69 Image, 56 Video, 18 Audio), Data (9), Developer (26 Dev, 16 Network,
10 Security), Server (27 Server, 5 File Sharing), Design (7 Color, 6 Design),
Utilities (10 Productivity, 5 Office, 18 Everyday, 2 Finance) and AI (6, running on the CPU).
Optional login with Active Directory groups (see below).

**Finding tools:** the homepage groups everything into eight sections (tabs at the top,
sidebar on the left). Click ☆ on any tool to pin it to **Favorites**; **Recently used**
fills itself. Without the login both are stored in your browser; with the login on they are
saved per user on the server (`data/user-prefs.json`), so they follow you to every device. **Ctrl + K** opens quick search on
every page (Enter opens, Ctrl + Enter opens in a new tab). The button next to the filter
switches between cards and a compact list. Long groups show their first 8 tools and a
"Show all" button.

Dark mode is the default; the switch at the top right turns on light mode
(remembered in your browser). The site name is set in one place:
`SITE_NAME` in `app.py` (or the `SITE_NAME` environment variable). The footer credit
uses `AUTHOR_NAME` / `AUTHOR_URL` in the same place.

**Languages:** English and German, switch at the top right. Without a saved choice,
German is used only when the browser's first language is German; otherwise English.
All texts live in `tools/i18n.py` (English text -> German text). A string without a
German entry simply shows in English.

## Color tools

Run entirely in the browser (`static/apps/`): Palette Generator (space to generate,
lock, edit, drag to reorder, shades, undo, save, export as CSS/SCSS/Tailwind/JSON/SVG/PNG,
shareable link), Palette from Image, Shade Generator (50–950 scale), Color Picker &
Converter (screen eyedropper, pick from image, HEX/RGB/HSL/HSV/CMYK/OKLCH), Contrast
Checker (WCAG AA/AAA with fix suggestion) and Gradient Maker (linear/radial/conic, CSS + PNG).

## Image tools

- **Edit:** Compress, Resize, Flip & Rotate, Black & White, Pixelate, Add Border, Make Round,
  Make Background Transparent (solid backgrounds), Image Splitter, Crop (visual)
- **Create:** Add Text to Image, Add Images to Image (logos/stickers), Collage Maker,
  Profile Photo Maker, Chart Maker (bars, lines, area, pie, doughnut), Combine Images
- **Convert:** any-to-any Image Converter plus 34 one-click pairs (HEIC, PNG, JPG, WEBP, AVIF,
  GIF/APNG, TIFF, SVG, PSD, EPS*). Raster to SVG is vector tracing (vtracer).
- **Info:** View Metadata (EXIF, camera, GPS with map link), Remove Metadata
- **Visio:** VSD/VSDX to PDF, JPG, Word, PowerPoint (needs LibreOffice)

The visual tools (crop, text, overlays, collage, profile photo, chart) run in the browser
(`static/apps/`); formats the browser can't show (HEIC, TIFF, PSD…) are decoded by the
local server first. AI image tools (background remover, upscaler, generator, OCR…) and
GIF to MP4 come with phase 2.

## Video tools

Compress (by level or target size), Trim (visual timeline, also for audio), Resize (standard
resolutions or 16:9 / 9:16 / 1:1 / 4:5 with blurred or colored fill), Mute, Extract Audio,
Add Subtitles (burned in or as a selectable track), Video to GIF / WebP, a Video and an Audio
converter plus all one-click pairs (MP4, MOV, MKV, AVI, WEBM, GIF, MP3, WAV, M4A, AAC, OGG,
FLAC, M4R ringtones), and downloads from Instagram, TikTok, X, Facebook and 1000+ other sites
via yt-dlp, plus YouTube transcripts (existing subtitles).

FFmpeg comes with the `imageio-ffmpeg` pip package, so nothing extra has to be installed.
An FFmpeg on your PATH (or the `FFMPEG` environment variable) is used first if present.
The upload limit is 2 GB (`MAX_UPLOAD_MB`). Only download videos you have the right to use.
Transcription (audio/video/YouTube/podcast to text) and summaries come with the AI phase.

## Data, developer, text, network, everyday and finance tools

- **Audio:** Audio Cutter, Volume Normalizer (EBU R128 loudness), Merge Audio (pause or
  crossfade), Audio Converter and format pairs
- **Data:** CSV & Excel Viewer (sort, filter, search, export), CSV / Excel to Chart,
  JSON Formatter (exact error position, tree view, sort keys), Text & File Diff,
  Excel & CSV Compare (by row or key column), SQL on CSV / Excel (SQLite, SELECT only),
  CSV Merge & Deduplicate
- **Data (more):** JSON to CSV / Excel (nested objects become columns), Excel Formula Helper
  (English ⇄ German function names, `,` ⇄ `;`, indented view, help per function),
  Test Data Generator (names, emails, addresses, IBAN… in EN/DE; CSV, JSON or SQL)
- **Developer:** QR Code Generator (link, text, Wi-Fi, email, phone, SMS, contact; PNG/SVG),
  Base64, Regex Tester, JWT Decoder (HS256/384/512 check), UUID Generator (v4, v7, ULID),
  Cron Expression Helper, Timestamp Converter, YAML ⇄ JSON, SQL Formatter, HTML/CSS/JS/JSON
  Formatter (beautify or minify), XML Formatter (no external entities), Chmod Calculator,
  Nginx & .htaccess Generator, Docker Compose ⇄ docker run, Barcode Generator (EAN, UPC,
  Code 128/39, ISBN, ITF, GS1-128, PZN, Codabar)
- **Security:** Password Generator, Hash Generator, Checksum Verify (paste a hash or a
  SHA256SUMS file), Text Encryption (AES-256-GCM, done on the server because browsers only
  allow WebCrypto over HTTPS), EXIF Remover (many photos at once)
- **Design:** Favicon Generator (ICO, PNGs, manifest and HTML snippet as a zip), Image to
  Base64, SVG Optimizer, Meme Maker, Device Mockups (browser, laptop, monitor, tablet, phone).
  Color tools now include Color to Tailwind.
- **Productivity:** Diagram Editor (draw.io-style: shapes, connectors, text, styles, undo;
  save/open as .json; export PNG, SVG and vector PDF), Mind Map (keyboard-first, export
  PNG/SVG/outline), Kanban Board, Notes, Pomodoro Timer, Stopwatch & Countdown. Boards,
  notes and maps are saved in your browser; export them to move them elsewhere.
- **Text:** Word & Character Counter, Case Converter, Lorem Ipsum Generator, Markdown Editor
- **Network:** IP & Subnet Calculator (IPv4/IPv6, split into subnets), DNS Lookup (needs
  internet), URL Encoder / Decoder with URL parser, Port Checker (runs from the server),
  My IP & Headers, Speed Test (browser ⇄ server, good for Wi-Fi and LAN checks),
  Wake-on-LAN (saved devices). With Docker, Wake-on-LAN needs `network_mode: host` so the
  broadcast reaches your LAN.
- **Everyday:** Unit Converter, Time Zone Converter, Date Difference, Percentage Calculator,
  Random Picker & Dice (teams, coin, numbers), BMI Calculator, Age Calculator, World Clock
- **Finance:** VAT calculator (Umsatzsteuerrechner), Currency Converter

The currency converter uses the European Central Bank's daily reference rates. The server
fetches them when it is online (at most every 6 hours) and saves them in `data/rates.json`,
so without internet it keeps working with the last saved rates and says from which day they
are. You can also type your own rate (e.g. your bank's).

## AI tools (CPU, no GPU needed)

- **Remove Background** (rembg): cuts out people, animals and objects. Transparent, white,
  colored or blurred background; PNG, WEBP or JPG. About 1 to 3 seconds per photo.
- **Image to Text (OCR)** (Tesseract): text from photos, scans, screenshots and PDFs, to copy
  or download.
- **OCR PDF**: adds an invisible text layer to scanned PDFs, so they become searchable and
  copyable. The pages look the same.
- **Audio & Video to Text** (faster-whisper): transcripts as text, SRT or VTT subtitles,
  optional translation to English. One file at a time; others wait in a queue. With the
  default `small` model an hour of audio takes roughly 15 to 40 minutes on a normal server CPU
  (`base` and `tiny` are faster but less accurate).

The models are downloaded once, on first use, into `data/models` (in Docker `./data/models`)
and then work offline. To fetch them ahead of time, for example before the server goes
offline: `python app.py --download-models` (Docker:
`docker compose exec localwow python app.py --download-models`). That needs about 1 GB.
Without Docker, OCR needs Tesseract: `sudo apt install tesseract-ocr tesseract-ocr-deu`
(add `tesseract-ocr-fra` etc. for more languages). The Docker image already has it with
German, English, French, Spanish and Italian.

## Server tools (opt-in)

These tools read or change the server itself, so they are **off** until you switch them on in
`data/settings.yaml`. When the login is on, only admins see and use them.

| Tool | What it touches |
|---|---|
| Docker Overview | the Docker socket: containers, images, logs, start/stop/restart |
| Disk Usage & Treemap | mounted disks; folder sizes inside the allowed `folders` |
| Log Viewer | files under `log_paths`, and `journalctl` when it exists |
| Cron Job Editor | the crontab of the user running LocalWOW, or one `cron_file` |
| Network & IP Range Scanner | pings and connects to every address of a network or range you choose |
| Backup Scheduler | reads from and writes into the allowed `folders` |
| Batch File Renamer, Duplicate File Finder | rename and delete files inside the allowed `folders` |
| Disk Health (S.M.A.R.T.) | runs `smartctl` (package `smartmontools`); needs root or `sudo` rights for smartctl |
| Systemd Service Viewer | `systemctl` and `journalctl`; start/stop only with `systemd_control: true` |
| Open Ports Overview | `ss -tulpn` (program names of other users need root) |
| Backup Status Dashboard | the backup jobs plus backup folders you add (inside `folders`) |
| Home Assistant Board | your Home Assistant over its REST API with a long-lived token |
| Certificate Manager (local CA) | keeps a CA and certificates in `data/ca` (CA key readable only by LocalWOW) |
| Resource Graphs | reads `/proc` every 15 seconds and keeps 30 days in `data/metrics.json` |
| Login & Fail2ban Log | `auth.log` under `log_paths` (or `journalctl`); `fail2ban-client` for jails, ban/unban only with `fail2ban_control: true` (needs root) |
| ZFS & RAID Status | `zpool`, `zfs`, `/proc/mdstat`, `btrfs`; starting a scrub needs `allow_changes` and root |
| Folder Compare & Sync, ISO Checksum Library | read (and for sync, write) inside the allowed `folders` |
| Large File Finder | like Disk Usage: the allowed `folders` |
| Batch Video Compressor | reads and writes videos inside the allowed `folders` (FFmpeg, runs in the background) |
| Docker Image Updates | the Docker socket (switch `docker`); asks Docker Hub, GHCR or your registry for the current digest; pulling needs `docker_control: true` |
| Certificate Expiry Calendar | switch `ca`; connects to the HTTPS hosts you add; folder scans only inside the allowed `folders` |

```yaml
host_tools:
  enabled: true            # master switch
  docker: true             # each tool can be switched off on its own
  docker_control: false    # true = allow start/stop/restart
  log_paths: ["/var/log"]
  cron_file: ""            # empty = own crontab; in Docker e.g. /host/etc/cron.d/localwow
  folders: ["/srv", "/home"]
  allow_changes: true      # false = look only (no rename, delete, cron save or backups)
  smart: true              # Disk Health
  systemd: true
  systemd_control: false   # true = allow start/stop/restart/enable
  ports: true
  backups: true            # Backup Scheduler and Backup Status
  home_assistant: true
  home_assistant_url: "http://homeassistant.local:8123"
  home_assistant_token: "..."   # Profile > Security > Long-lived access tokens
  ca: true                 # Certificate Manager
  metrics: true            # Resource Graphs (sampling runs while LocalWOW runs)
  auth_logs: true          # Login & Fail2ban Log
  fail2ban_control: false  # true = allow ban/unban (LocalWOW must run as root)
  storage: true            # ZFS & RAID Status
  files: true              # Folder Compare & Sync, ISO Checksum Library, Batch Video Compressor
```

Changes apply right away. A path outside `folders` (also through symlinks) is refused.
The duplicate finder moves files to a `.localwow-trash` folder in the scanned folder unless you
pick "Delete for good". The last rename can be undone.

**Without Docker** (`./start.sh`) the tools see the server directly. Log files usually need the
user to be in the `adm` group (`sudo usermod -aG adm <user>`), Docker needs the `docker` group.

**With Docker** the container only sees what you mount. `docker-compose.yml` has the lines
ready to uncomment:

- `/var/run/docker.sock:/var/run/docker.sock` for the Docker overview. This gives LocalWOW full
  control over Docker, so keep the login on or the server tools off if others use the site.
- `/var/log:/host/var/log:ro` and `log_paths: ["/host/var/log"]` for the log viewer.
- `/etc/cron.d:/host/etc/cron.d` and `cron_file: "/host/etc/cron.d/localwow"` for the cron
  editor (lines in that file need a user name: `0 3 * * * root /usr/local/bin/backup.sh`).
- Folders such as `/srv:/host/srv` and `folders: ["/host/srv"]` for disk usage, renamer,
  duplicates and backups.
- `network_mode: host` for the network device scan and Wake-on-LAN (otherwise the container
  only sees the Docker network), and for the open ports overview to show the server's ports.
- Disk Health needs `privileged: true` (or `devices:` for each disk) so smartctl can read the drives.
- The systemd viewer does not work inside Docker. Run LocalWOW with `./start.sh` if you need it.
- Resource Graphs inside Docker see the container's own numbers unless you use `network_mode: host`
  and `pid: host`. The Fail2ban log needs `/var/log` mounted (see above); ban/unban and ZFS/RAID
  status work best without Docker (they need the host's `fail2ban-client`, `zpool` and root).

Ping & Traceroute, the SMB/NFS share tester, the SSL checker and the uptime monitor also run
on the server but only reach out over the network, so they are normal tools. The uptime
monitor and the backup scheduler run inside LocalWOW, so it has to keep running.

## Sharing, files, media, office and learning tools

- **Drop Folder** and **Pastebin** create links like `http://server:5000/d/…` and `/p/…`. These
  links work **without signing in** (that is the point of sharing), with an optional password,
  expiry and download limit or burn-after-read. Files live in `data/drop` and `data/pastes`
  and are deleted when they expire.
- **Create / Open Archive** (ZIP, 7z with password, tar.gz/xz/bz2; RAR needs `7zip` or `unar`),
  **File Type Identifier** (reads magic bytes in the browser).
- Media: **Batch Watermark**, **Video Thumbnail Grid**, **Slideshow to Video**, **Audiobook Maker**
  (M4B with chapters), **Audio Tag Editor** (ID3, MP4, FLAC, Ogg), **Photo Deduplicator** and
  **EXIF Photo Renamer** (both in the browser), **Subtitle Sync & Shift**.
- Docs: **E-Book Reader** (EPUB, library in the browser), **Markdown to Slides**, **PDF Form Filler**.
- Home lab: **WireGuard Config Generator** (keys and QR codes), **Docker Compose Builder**,
  **Reverse Proxy Generator** (Nginx, Caddy, Traefik).
- Office: **Meeting Time Planner**, **Calendar Event Creator (ICS)**, **vCard Editor**,
  **Email Signature Generator**. Learning: **Flashcards**, **Typing Speed Test**,
  **Morse & Binary Translator**. Text: **Spell Checker** (pyspellchecker, offline),
  **Readability Score** (Flesch/Amstad, Wiener Sachtextformel).
- **Text to Speech** uses Piper voices on the CPU (German Thorsten, Kerstin, Ramona; English
  Lessac, Ryan, Alan, Jenny). Each voice (20–110 MB) is downloaded on first use into
  `data/models/piper`; `python app.py --download-models` fetches them ahead of time.

## Batch 5: home, network, docs, media, dev and fun

- **RSS Reader** (feeds per user, checked every 30 minutes, OPML import/export) and
  **Bookmark Manager** (titles and icons fetched from the site itself, tags, folders, dead-link check,
  browser bookmark import/export). Both store data on the server, so every device sees the same.
- Network: **MAC Address Lookup** (offline, uses `ieee-data`), **Guest Wi-Fi Card**,
  **WHOIS & Expiry Watcher** (domain and SSL expiry, checked twice a day, notifications like the
  uptime monitor; WHOIS needs outgoing port 43). The LAN speed test already existed as Speed Test.
- Docs: **Compare PDF** (word-level highlights side by side, pixel view, marked PDFs).
- Media: **GIF Maker** (GIF, WebP, APNG, MP4), **Audio Waveform Video**, **Photo Map**
  (GPS from EXIF in the browser, OpenStreetMap tiles, GPX/GeoJSON export), **Sprite Sheet Maker**.
- Dev: **API Tester** (sent by the server), **Mock JSON API**, **Webhook Catcher**,
  **Git Diff Viewer**, **.env & Config Validator** (TOML needs Python 3.11+).
- Fun: **Sudoku**, **Crossword Maker**, **Secret Santa Draw**, **Countdown Pages**.

Public links that work without signing in: `/c/…` (countdown pages), `/s/…` (Secret Santa
links), `/mock/…` (mock API) and `/hook/…` (webhook catcher), like `/d/` and `/p/`.

## Batch 6: server, network, files, media, dev, docs and security

- **Disk Usage** now works like WizTree: folder tree with sizes, the 1000 largest files, a file type
  breakdown, a colored treemap you can zoom into, and trash/delete for selected entries.
- Server: **Certificate Manager (local CA)**, **Resource Graphs**, **Login & Fail2ban Log**,
  **ZFS & RAID Status** (see the table above).
- Network: **Network & IP Range Scanner** (CIDR, ranges like `192.168.1.10-50`, scan history,
  scheduled scans with a notification for new devices), **DNS Blocklist Tester** (Pi-hole/AdGuard),
  **HTTP Header & Redirect Checker**, **IPv6 & VLAN Calculator**.
- Files: **Encrypted File Vault** (encrypted in the browser, also over plain `http://` in the LAN),
  **Folder Compare & Sync**, **Large File Finder**, **ISO & Image Checksum Library**.
- Media: **Batch Video Compressor** (server folders, H.265/H.264/AV1), **Loudness Normalizer**
  (now with your own LUFS target and true peak), **Image Upscaler** (Real-ESRGAN on the CPU; the 5 MB
  model is downloaded once into `data/models/realesrgan`, or with `--download-models`; needs `onnx`
  and `onnxruntime`), **Screen Recording Trimmer**, **LUT Color Grading**.
- Dev: **cURL to Code**, **JSON Schema Validator & Generator**, **Regex Library**, **GraphQL Tester**,
  **Dockerfile Linter**, **OpenAPI Viewer**.
- Docs: **PDF Stamp & Signature**, **Markdown to PDF** (6 themes; best with Chrome/Chromium/Edge
  installed, otherwise a simpler layout), **Label & Sticker Printer** (Avery Zweckform, Avery US,
  own sizes, CSV merge, QR/barcodes).
- Security: **Password Strength Auditor** (also password-manager CSV exports, everything in the
  browser; the optional Have I Been Pwned check sends only 5 hash characters), **TOTP / 2FA Codes**,
  **SSH Key Generator**, **GPG Encrypt & Sign** (needs `gnupg` on the server: `sudo apt install gnupg`).

## Batch 7: photo effects, video, server, productivity and fun

- **Photo Filters**: 50 looks (natural, vintage, film, black & white, cinematic, duotone, creative) with
  strength, before/after, light/color sliders, `.cube` LUT import and export, and batch export as ZIP.
- Image: **Blur Faces & License Plates** (OpenCV detection, then edit the boxes; blur, pixelate, black bar
  or emoji), **Tilt-Shift**, **Color Splash**, **Photo Frames & Borders** (10 styles),
  **Panorama Stitcher** (needs overlapping photos with detail; plain sky does not match),
  **Screenshot Annotator** (arrows, steps, text, blur, crop; copy back to the clipboard).
- Video: **GIF & Clip to Sticker** (WhatsApp WebP, Telegram WebM, Discord GIF, APNG within their size limits),
  **Video Speed Ramp** (draw the speed curve, live preview), **Video Stabilizer** (FFmpeg vidstab, otherwise
  deshake). **Burn in subtitles** now has position, font, bold, outline and shadow options.
- Server: **Docker Image Updates** (checks twice a day), **Disk Health** now records S.M.A.R.T. history
  (every 6 hours, two years) with graphs, **Certificate Expiry Calendar** (HTTPS hosts, files, folders and
  the local CA; calendar feed for Outlook or phones with a reminder 14 days before).
- Productivity: **Clipboard Sync** between devices (room code or QR; with the login on, everyone also
  has a private room), **Whiteboard** (endless canvas, several people at once, PNG/SVG export).
- Fun: **QR Treasure Hunt** (printable QR cards, teams on their phones, questions, leaderboard),
  **Wheel of Fortune**, **Bingo Card Generator** (75/90 numbers or own words, caller screen, card check).

New public links without signing in: `/h/…` (treasure hunt pages for the players) and `/cal/…`
(the calendar feed; its secret token can be renewed in the tool).

OpenCV is pinned to version 4 (`opencv-python-headless<5`), because version 5 no longer ships
the face and plate detectors.

Crypto in the browser: browsers only offer `crypto.subtle` on HTTPS or localhost. On plain `http://`
in the LAN, the vault, TOTP and password tools use the bundled `@noble` libraries
(`static/vendor/noble.js`, MIT) instead, so they work either way.

## Login (optional)

Without a login, everyone in your network can use every tool. To require one, edit
`data/settings.yaml` (created on the first start; in Docker it is `./data/settings.yaml` next to
`docker-compose.yml`) and set:

```yaml
auth:
  enabled: true
```

Changes to the file apply right away, no restart needed.

- **Local admin:** on the first start with the login on, LocalWOW creates the user `admin` with a
  random password and prints it to the log (`docker compose logs localwow`). After the first
  sign-in you have to choose your own password. Forgot it? `python app.py --reset-admin-password`
  (Docker: `docker compose exec localwow python app.py --reset-admin-password`) prints a new one.
- **Active Directory / LDAP:** set `auth.ldap.enabled: true`, the server(s) (`ldaps://…`, or
  `start_tls: true`), `base_dn`, and either a read-only service account (`bind_dn` /
  `bind_password`) or `user_bind_format` such as `{username}@example.local`. Nested AD groups
  are followed. OpenLDAP works with `user_filter: (uid={username})` and a `group_filter`.
- **Who gets which tools:** rules under `auth.access.rules` match AD groups (name or full DN) or
  user names, and give `tools: all`, `sections: […]`, `categories: […]` or single `tools: […]`
  (the name in the address, e.g. `merge-pdf`), with optional `deny_tools` / `deny_categories`.
  All matching rules add up. `admin: true` gives every tool and the **Access settings** page
  (gear icon at the top), which shows the rules and can test a directory login.
  `access.default` decides what signed-in users without a matching rule get (`none` or `all`).
- Users only see the tools they may use, and blocked tools are refused by the server too.
  After 6 wrong passwords in 5 minutes, sign-in pauses for 2 minutes.

## Run it

### As a service with Docker (recommended for a server)

```
docker compose up -d --build
```

Then open `http://<server-ip>:5000` from any computer in your network. The
image already contains LibreOffice, Ghostscript, FFmpeg, Chromium and Tesseract, so every
tool works. `restart: unless-stopped` starts LocalWOW again after a reboot or a
crash, so you never need to run a script by hand. Update after changing files:
`docker compose up -d --build`. Logs: `docker compose logs -f`. Stop:
`docker compose down`.

### Without Docker

You need Python 3.10 or newer.

- **Linux / macOS:** `./start.sh`. It creates a virtual environment, installs
  the requirements and listens on all network interfaces (`HOST=0.0.0.0`), so
  other computers can open `http://<server-ip>:5000`. Use
  `HOST=127.0.0.1 ./start.sh` to keep it private to this machine.
- **Windows:** double-click `start.bat` (only reachable on this PC).
- **By hand:**
  ```
  python -m venv .venv
  .venv\Scripts\activate        (Windows)   |   source .venv/bin/activate   (macOS/Linux)
  pip install -r requirements.txt
  python app.py
  ```

The script has to stay running. To start it automatically without Docker, use
a systemd service that runs `start.sh`.

Settings (environment variables): `PORT` (default 5000), `HOST` (default
127.0.0.1 for `python app.py`, 0.0.0.0 for `start.sh` and Docker),
`MAX_UPLOAD_MB` (default 2048), `SITE_NAME`, `FFMPEG` (path to ffmpeg).

## PDF tools

| Group | Tools |
|---|---|
| Organize | Merge, Split, Rearrange (drag pages), Page Deleter (click pages), Rotate (per page or all), Crop (draw the area or auto-trim) |
| Optimize & extract | Compress, Extract images, PDF to Text, Extract text (Markdown), Watermark Remover |
| Edit & sign | Edit PDF, Annotate, Add Text, eSign (draw / type / upload signature), Create PDF, Add page numbers, Add watermark (text or image) |
| Security | Unlock (needs the password), Protect (AES-256) |
| Convert to PDF | JPG, PNG, Images, HEIC, TIFF, WEBP, GIF, EPS*, Word*, PowerPoint*, EPUB, MOBI, AZW3*, URL*, Outlook (.msg/.eml) |
| Convert from PDF | JPG, PNG, TIFF, Word, Excel, CSV, PowerPoint, EPUB, MOBI*, AZW3* |

\* These need a free program installed on the computer. The tool page shows
whether it was found:

- **LibreOffice** (libreoffice.org): Word to PDF, PowerPoint to PDF, Visio conversions, and the "keep formatting" layout of Excel to PDF
- **Calibre** (calibre-ebook.com): PDF to MOBI / AZW3, AZW3 to PDF (also gives nicer PDF to EPUB)
- **Ghostscript** (ghostscript.com): EPS to PDF and EPS images to PNG/JPG/SVG
- **Chrome or Edge**: URL to PDF (Edge is already on every Windows PC)

The PDF Translator from the screenshot is planned for the AI tools (phase 2).
Note: PyMuPDF and pdf2docx are AGPL licensed. That's fine for running this
yourself; get a commercial license if you ever sell or host it for others.

## Converter tools

| Tool | Input | Output | Options |
|---|---|---|---|
| Excel to PDF | .xlsx .xlsm .xls | PDF | simple table or LibreOffice layout, sheets, orientation |
| CSV to Excel | .csv .tsv .txt | .xlsx | delimiter, header style, combine several CSVs into one workbook |
| Split Excel | .xlsx .xlsm .xls | .xlsx files (zip) | one file per sheet (keeps formatting) or every N rows |
| XML to Excel | .xml | .xlsx | repeating elements become rows |
| Split CSV | .csv .tsv .txt | .csv files (zip) | rows per file or number of files |
| JSON to XML | .json | .xml | root / item element names |
| Excel to CSV | .xlsx .xlsm .xls | .csv (zip when several sheets) | all sheets or first |
| XML to CSV | .xml | .csv | |
| CSV to JSON | .csv .tsv .txt | .json | objects or arrays, type detection |
| Excel to XML | .xlsx .xlsm .xls | .xml | sheets, header row, element names |
| XML to JSON | .xml | .json | full structure or flat records |
| CSV to XML | .csv .tsv .txt | .xml | delimiter, header row, element names |

Every tool accepts several files at once; multiple results come back as a ZIP.

"Excel to PDF" has two layouts. *Simple table* works everywhere. *Keep Excel
formatting* uses LibreOffice (install it from libreoffice.org) and keeps
colours, column widths and print settings.

## Project layout

```
app.py                 Flask server: pages, /api/run/<tool>, /api/preview, /api/image-info, /api/image-to-png, /api/table, /api/qr, /api/hash, /api/rates, /api/util/<yaml|sql-format|sql|dns>
tools/registry.py      Tool / Option / category registry (+ category groups)
tools/converters.py    Converter tool handlers
tools/pdf_tools.py     PDF tool handlers
tools/image_tools.py   Image tool handlers (+ browser image apps registered there)
tools/video_tools.py   Video/audio tools (FFmpeg, yt-dlp)
tools/data_tools.py    Data, developer and finance tools (browser apps + small helpers)
tools/util_tools.py    Text, dev, network and everyday apps, CSV merge, YAML/SQL/DNS helpers
tools/extra_tools.py   Second batch: favicons, barcodes, formatters, Compose, ports, WoL, encryption + app list
static/palette.js      Favorites, recently used and the Ctrl+K quick search
tools/auth.py          Optional login: settings.yaml, local admin, LDAP/AD, access rules
tools/server_extra.py  Disk health, systemd, open ports, backup status, Home Assistant
tools/dev_extra.py     MAC lookup, WHOIS watcher, API tester, mock API, webhooks, config validator
tools/home_tools.py    RSS reader, bookmarks, countdown pages, Secret Santa
tools/media_extra.py   GIF maker, waveform video, PDF compare
tools/fun_tools.py     Browser-only apps: guest Wi-Fi, photo map, sprite sheet, git diff, Sudoku, crossword
tools/ai_tools.py      CPU AI tools: rembg, Tesseract OCR, faster-whisper (models in data/models)
static/apps/           Browser apps: color tools, image apps (imgkit.js, layer-editor.js)
templates/             Homepage, tool page, card, icons
static/style.css       Design (dark + light theme, colors at the top)
static/tool.js         Upload, options, run, download (all tools)
static/pages.js        Page grid: rearrange / delete / rotate
static/crop.js         Crop area picker
static/video.js        Trim timeline
static/editor.js       Visual editor: text, images, shapes, drawing, signatures
tests/                 python -m pytest
Dockerfile, docker-compose.yml   Run as a service (docker compose up -d --build)
```

### Adding a tool

Write a handler `def my_tool(files, opts, outdir) -> list[Path]`, then call
`register(Tool(slug, name, category, description, accept, handler, group=..., icon=..., formats=("PDF", "JPG"), options=[...]))`.
The homepage card, search, tool page, options form and API endpoint are
generated automatically. Icons are in `templates/_icons.html`. For a new category, add it to `CATEGORIES` in
`tools/registry.py` and import its module in `tools/__init__.py`.
Raise `ToolError("message")` for problems the user should see.
