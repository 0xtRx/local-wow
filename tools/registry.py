"""Central tool registry.

Every tool registers itself here. The homepage, search, tool pages and the
conversion API are all generated from this registry, so adding a new tool
(or a whole new category such as PDF or Image tools) only means writing a
handler function and calling ``register``.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

# Categories shown on the homepage, in display order.
CATEGORIES: dict[str, dict[str, Any]] = {
    # -- Documents --
    "pdf": {"name": "PDF Tools", "color": "#9bc139", "icon": "pdf",
            "blurb": "Merge, split, convert, sign and secure PDF files.",
            "groups": ["Organize", "Optimize & extract", "Edit & sign", "Security",
                       "Convert to PDF", "Convert from PDF"]},
    "converter": {"name": "Converter Tools", "color": "#1abc9c", "icon": "convert",
                  "blurb": "Move data between Excel, CSV, JSON and XML.",
                  "groups": ["Spreadsheets", "Data formats"]},
    "text": {"name": "Text Tools", "color": "#7cc4f2", "icon": "text",
             "blurb": "Count, convert, generate and write text.",
             "groups": ["Text", "Write", "Read", "Generate"]},
    # -- Media --
    "image": {"name": "Image Tools", "color": "#4aa8d8", "icon": "image",
              "blurb": "Convert, compress, resize, crop and edit images.",
              "groups": ["Edit", "Create", "Organize", "Convert", "Info", "Visio"]},
    "video": {"name": "Video Tools", "color": "#e0796b", "icon": "video",
              "blurb": "Compress, trim, resize and convert videos and audio.",
              "groups": ["Edit", "Create", "GIF & WebP", "Convert video", "Video to audio", "Download"]},
    "audio": {"name": "Audio Tools", "color": "#d98bd0", "icon": "music",
              "blurb": "Cut, normalize, merge and convert audio files.",
              "groups": ["Edit", "Create", "Convert"]},
    # -- Data --
    "data": {"name": "Data Tools", "color": "#e6b450", "icon": "table",
             "blurb": "View, chart, format, compare and generate data.",
             "groups": ["View", "Format", "Compare", "Clean", "Generate", "Spreadsheets"]},
    # -- Developer --
    "dev": {"name": "Developer Tools", "color": "#9b8cf2", "icon": "code",
            "blurb": "Formatters, encoders, generators, JWT, cron and server configs.",
            "groups": ["Generate", "Encode", "Decode", "Format", "Convert", "Time", "Test", "Server", "API"]},
    "network": {"name": "Network Tools", "color": "#6fb3a0", "icon": "link",
                "blurb": "IPs, ports, DNS, ping, device scan, shares and Wake-on-LAN.",
                "groups": ["IP", "Lookup", "Test", "Encode", "Devices"]},
    "security": {"name": "Security Tools", "color": "#e06c75", "icon": "lock",
                 "blurb": "Passwords, hashes, checksums, encryption and privacy.",
                 "groups": ["Passwords", "Hashes", "Encryption", "Privacy"]},
    # -- Server --
    "server": {"name": "Server Tools", "color": "#6ea8fe", "icon": "server",
               "blurb": "Docker, disks, logs, cron, backups, monitoring and home-lab configs.",
               "groups": ["Docker", "System", "Monitor", "Security", "Files", "Backup", "Config"]},
    "files": {"name": "File Sharing", "color": "#d6b25e", "icon": "folder",
              "blurb": "Share files and text in your network, pack and unpack archives.",
              "groups": ["Share", "Archives", "Identify"]},
    # -- Design --
    "color": {"name": "Color Tools", "color": "#5abe6a", "icon": "palette",
              "blurb": "Palettes, pickers, contrast and gradients, right in your browser.",
              "groups": ["Palettes", "Colors"]},
    "design": {"name": "Design Tools", "color": "#f0a35e", "icon": "frame",
               "blurb": "Favicons, SVGs, memes and device mockups.",
               "groups": ["Web", "Social", "Mockups"]},
    # -- Utilities --
    "productivity": {"name": "Productivity Tools", "color": "#c7a6ff", "icon": "diagram",
                     "blurb": "Diagrams, mind maps, boards, notes and timers.",
                     "groups": ["Visual", "Organize", "Focus", "Read"]},
    "office": {"name": "Office Tools", "color": "#86c5da", "icon": "mail",
               "blurb": "Meetings, calendar invites, contacts and email signatures.",
               "groups": ["Plan", "Contacts", "Email", "Print"]},
    "everyday": {"name": "Everyday Tools", "color": "#e8a07a", "icon": "calendar",
                 "blurb": "Units, time zones, dates, health and random picks.",
                 "groups": ["Convert", "Time", "Math", "Health", "Learn", "Fun"]},
    "finance": {"name": "Finance Tools", "color": "#5fc3a8", "icon": "coins",
                "blurb": "VAT and currency calculators.",
                "groups": ["Tax", "Money"]},
}

# Top-level sections: the homepage groups the categories into these so 300+ tools stay easy to scan.
SECTIONS: dict[str, dict[str, Any]] = {
    "documents": {"name": "Documents", "icon": "pdf", "color": "#9bc139", "categories": ["pdf", "converter", "text"]},
    "media": {"name": "Media", "icon": "image", "color": "#4aa8d8", "categories": ["image", "video", "audio"]},
    "data": {"name": "Data", "icon": "table", "color": "#e6b450", "categories": ["data"]},
    "developer": {"name": "Developer", "icon": "code", "color": "#9b8cf2", "categories": ["dev", "network", "security"]},
    "server": {"name": "Server", "icon": "server", "color": "#6ea8fe", "categories": ["server", "files"]},
    "design": {"name": "Design", "icon": "palette", "color": "#5abe6a", "categories": ["color", "design"]},
    "utilities": {"name": "Utilities", "icon": "bolt", "color": "#e8a07a", "categories": ["productivity", "office", "everyday", "finance"]},
    "ai": {"name": "AI", "icon": "sparkle", "color": "#e879f9", "categories": ["ai"]},
}

# Shown on the homepage until the visitor has their own favorites / recent tools.
POPULAR = ["merge-pdf", "compress-pdf", "pdf-to-word", "image-converter", "compress-image", "resize-image",
           "mp4-to-mp3", "compress-video", "qr-code-generator", "diagram-editor", "csv-viewer", "password-generator"]


class ToolError(Exception):
    """An error caused by the user's input; its message is shown in the UI."""


@dataclass
class Option:
    name: str
    label: str
    type: str = "select"  # select | number | text | checkbox | password | url | color | hidden | file
    default: Any = None
    choices: list[tuple[str, str]] = field(default_factory=list)  # (value, label)
    help: str = ""
    min: int | None = None
    show_if: tuple[str, str] | None = None  # (other option, "value" | "a|b" | "!value")
    accept: list[str] = field(default_factory=list)  # for type="file"


Handler = Callable[[list[Path], dict[str, Any], Path], list[Path]]


@dataclass
class Tool:
    slug: str
    name: str
    category: str
    description: str
    accept: list[str]  # file extensions, e.g. [".csv"]
    handler: Handler
    color: str = "#6c5ce7"
    options: list[Option] = field(default_factory=list)
    multiple: bool = True  # accept several files at once
    long_description: str = ""
    group: str = ""
    icon: str = "file"
    formats: tuple[str, str] | None = None  # shown as "CSV -> XLSX" on cards
    requires: str = ""  # external program needed, shown on the tool page
    page: str = "upload"  # tool page layout: upload | pages | crop | editor | url
    needs_files: bool = True

    @property
    def category_name(self) -> str:
        return CATEGORIES[self.category]["name"]

    def parse_options(self, form: dict[str, str], files: dict[str, Any] | None = None) -> dict[str, Any]:
        values: dict[str, Any] = {}
        for opt in self.options:
            raw = form.get(opt.name)
            if opt.type == "file":
                values[opt.name] = (files or {}).get(opt.name)
            elif opt.type == "checkbox":
                values[opt.name] = raw in ("on", "true", "1")
            elif opt.type == "number":
                try:
                    values[opt.name] = int(raw) if raw not in (None, "") else opt.default
                except ValueError:
                    raise ToolError(f"{opt.label} must be a whole number.")
                if opt.min is not None and values[opt.name] < opt.min:
                    raise ToolError(f"{opt.label} must be at least {opt.min}.")
            elif opt.type == "select":
                allowed = {c[0] for c in opt.choices}
                values[opt.name] = raw if raw in allowed else opt.default
            else:
                values[opt.name] = raw if raw is not None else opt.default
        return values

    def to_card(self) -> dict[str, Any]:
        return {
            "slug": self.slug,
            "name": self.name,
            "category": self.category,
            "category_name": self.category_name,
            "category_color": CATEGORIES[self.category]["color"],
            "description": self.description,
            "color": CATEGORIES[self.category]["color"],
            "group": self.group,
            "icon": self.icon,
            "formats": self.formats,
            "requires": self.requires,
        }


TOOLS: dict[str, Tool] = {}


def register(tool: Tool) -> Tool:
    if tool.slug in TOOLS:
        raise ValueError(f"Duplicate tool slug: {tool.slug}")
    if tool.category not in CATEGORIES:
        raise ValueError(f"Unknown category: {tool.category}")
    TOOLS[tool.slug] = tool
    return tool
