"""Batch 5 tools that run fully in the browser: guest Wi-Fi card, photo map, sprite sheet maker,
Git diff viewer, Sudoku and crossword maker."""
from __future__ import annotations

from .registry import Tool, register

for slug, name, cat, group, icon, desc, long in [
    ("guest-wifi", "Guest Wi-Fi Card", "network", "Encode", "lock", "Print a card with a QR code so guests join your Wi-Fi",
     "Network name, password and a QR code that phones scan to connect. Several designs, A6 or business-card size, ready to print or frame."),
    ("photo-map", "Photo Map", "image", "Organize", "image", "Show where your photos were taken on a map",
     "Reads the GPS position from the photos in your browser. A photo list by date and export as GPX, GeoJSON or CSV. The map tiles come from OpenStreetMap."),
    ("sprite-sheet", "Sprite Sheet Maker", "design", "Web", "palette", "Pack icons or animation frames into one sprite sheet",
     "Grid or tight packing, padding and power-of-two sizes. Exports the PNG with CSS classes and a JSON atlas for games."),
    ("git-diff", "Git Diff Viewer", "dev", "Format", "code", "Read a git diff or patch file side by side",
     "Paste the output of git diff or open a .patch: a list of files, added and removed lines, side-by-side or inline, with word highlights."),
    ("sudoku", "Sudoku", "everyday", "Fun", "star", "Play Sudoku in four levels, or solve one you type in",
     "New puzzles every time with a single solution. Notes, hints, mistakes check, undo and a timer. Prints nicely too."),
    ("crossword", "Crossword Maker", "everyday", "Fun", "list", "Make a crossword from your own words and clues",
     "Type words with clues and the grid is built for you. Play it on screen or print it with or without the solution."),
]:
    register(Tool(slug, name, cat, desc, [], handler=None, group=group, icon=icon, page="app", needs_files=False, multiple=False,
                  long_description=long))
