#!/usr/bin/env bash
# Starts LocalWOW. Reachable from other computers in your network by default.
# Override with e.g.  HOST=127.0.0.1 PORT=8080 ./start.sh
set -e
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-5000}"
exec python app.py
