"""One background thread for scheduled work: uptime checks, backups and cleanup of expired shares."""
from __future__ import annotations

import logging
import threading
import time
from typing import Callable

log = logging.getLogger("localtools")

_tasks: list[tuple[str, float, Callable[[], None]]] = []
_last: dict[str, float] = {}
_started = False
_lock = threading.Lock()


def every(seconds: float, name: str):
    """Decorator: run fn every `seconds` in the background thread."""
    def deco(fn):
        _tasks.append((name, seconds, fn))
        return fn
    return deco


def _loop() -> None:
    while True:
        now = time.time()
        for name, secs, fn in list(_tasks):
            if now - _last.get(name, 0) >= secs:
                _last[name] = now
                try:
                    fn()
                except Exception:  # noqa: BLE001
                    log.exception("Background task %s failed", name)
        time.sleep(2)


def start() -> None:
    global _started
    with _lock:
        if _started:
            return
        _started = True
    threading.Thread(target=_loop, daemon=True, name="localwow-background").start()
