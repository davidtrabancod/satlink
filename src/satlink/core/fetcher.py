"""Fetch and locally cache TLE data from CelesTrak."""

import json
import os
import threading
import time
from pathlib import Path

import requests


_REFRESH_AFTER_SECONDS = 2 * 60 * 60
_FAILURE_RETRY_SECONDS = 5 * 60
_CELESTRAK_URLS = (
    "https://celestrak.org/NORAD/elements/gp.php",
    "https://celestrak.com/NORAD/elements/gp.php",
)
_refresh_locks = {}
_refresh_locks_guard = threading.Lock()
_failed_fetch_until = {}


def _cache_path(group_name: str) -> Path:
    """Use a per-user cache that remains available after an app restart."""
    cache_root = os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_CACHE_HOME")
    if cache_root:
        base = Path(cache_root)
    elif os.name == "nt":
        base = Path.home() / "AppData" / "Local"
    else:
        base = Path.home() / ".cache"
    return base / "SatLink" / "tle" / f"{group_name}.json"


def _read_cache(group_name: str):
    try:
        record = json.loads(_cache_path(group_name).read_text(encoding="utf-8"))
        satellites = record["satellites"]
        fetched_at = float(record["fetched_at"])
        if isinstance(satellites, list) and satellites:
            return satellites, fetched_at
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None, None


def _write_cache(group_name: str, satellites):
    path = _cache_path(group_name)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = path.with_name(f"{path.name}.{threading.get_ident()}.tmp")
        temp_path.write_text(
            json.dumps({"fetched_at": time.time(), "satellites": satellites}),
            encoding="utf-8",
        )
        temp_path.replace(path)
    except OSError:
        # Keep the app usable if the local cache directory is not writable.
        pass


def _mark_stale(satellites, fetched_at: float, source: str):
    return [
        {
            **satellite,
            "_tle_stale": True,
            "_tle_fetched_at": fetched_at,
            "_tle_source": source,
        }
        for satellite in satellites
    ]


def _read_bundled_snapshot(group_name: str):
    """Load the last known TLE set shipped with the app as an offline fallback."""
    path = Path(__file__).with_name("assets") / "tle" / f"{group_name}.json"
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
        satellites = record["satellites"]
        fetched_at = float(record["fetched_at"])
        if isinstance(satellites, list) and satellites:
            return _mark_stale(satellites, fetched_at, "bundled")
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return []


def _download_tles(group_name: str):
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }

    response = None
    for base_url in _CELESTRAK_URLS:
        try:
            response = requests.get(
                base_url,
                params={"GROUP": group_name, "FORMAT": "tle"},
                headers=headers,
                timeout=(3.05, 9),
            )
            response.raise_for_status()
            break
        except requests.RequestException as exc:
            response = None
            response_text = getattr(getattr(exc, "response", None), "text", "").strip()
            detail = f"; respuesta: {response_text[:240]}" if response_text else ""
            print(f"Error cargando TLEs desde {base_url} ({exc}){detail}.")
    if response is None:
        return []

    lines = [line.strip() for line in response.text.splitlines() if line.strip()]
    satellites = []
    for index in range(0, len(lines) - 2, 3):
        name, line1, line2 = lines[index:index + 3]
        if line1.startswith("1 ") and line2.startswith("2 "):
            satellites.append({"name": name, "line1": line1, "line2": line2})
    return satellites


def _refresh_in_background(group_name: str):
    with _refresh_locks_guard:
        if time.time() < _failed_fetch_until.get(group_name, 0):
            return
        lock = _refresh_locks.setdefault(group_name, threading.Lock())
    if not lock.acquire(blocking=False):
        return

    def refresh():
        try:
            satellites = _download_tles(group_name)
            if satellites:
                _write_cache(group_name, satellites)
                with _refresh_locks_guard:
                    _failed_fetch_until.pop(group_name, None)
            else:
                with _refresh_locks_guard:
                    _failed_fetch_until[group_name] = time.time() + _FAILURE_RETRY_SECONDS
        finally:
            lock.release()

    try:
        threading.Thread(target=refresh, daemon=True).start()
    except RuntimeError:
        lock.release()


def fetch_tle_by_group(group_name: str = "stations"):
    """Return cached TLEs and refresh them no more than CelesTrak requires."""
    cached_satellites, fetched_at = _read_cache(group_name)
    now = time.time()
    if cached_satellites:
        if now - fetched_at > _REFRESH_AFTER_SECONDS:
            _refresh_in_background(group_name)
            return _mark_stale(cached_satellites, fetched_at, "local")
        return cached_satellites

    with _refresh_locks_guard:
        if now < _failed_fetch_until.get(group_name, 0):
            return _read_bundled_snapshot(group_name)

    satellites = _download_tles(group_name)
    if satellites:
        _write_cache(group_name, satellites)
        with _refresh_locks_guard:
            _failed_fetch_until.pop(group_name, None)
        return satellites

    with _refresh_locks_guard:
        _failed_fetch_until[group_name] = time.time() + _FAILURE_RETRY_SECONDS
    return _read_bundled_snapshot(group_name)
