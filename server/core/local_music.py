"""Safe local music directory scanner & audio track loader for Focus Companion mode.

Zero external dependencies; strictly prevents path traversal (`..` / symlink escapes)
and restricts access exclusively to audio files inside the user-configured directory.
"""

from __future__ import annotations

import base64
from pathlib import Path
from typing import Any

from core.storage import resolve_safe_dir

ALLOWED_AUDIO_EXTS = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
}

MAX_TRACK_BYTES = 25 * 1024 * 1024  # 25 MiB safety ceiling for data-URI transfer


_TRACKS_LIST_CACHE: dict[tuple[str, int, int], dict[str, Any]] = {}


def _resolve_music_root(dir_path: str) -> Path | None:
    return resolve_safe_dir(dir_path)


def list_local_tracks(dir_path: str, *, limit: int = 200) -> dict[str, Any]:
    root = _resolve_music_root(dir_path)
    if root is None:
        return {
            "configured": bool((dir_path or "").strip()),
            "valid": False,
            "directory": (dir_path or "").strip(),
            "tracks": [],
            "totalCount": 0,
        }

    try:
        root_mtime_ns = root.stat().st_mtime_ns
    except OSError:
        root_mtime_ns = -1
    ckey = (str(root), root_mtime_ns, limit)
    cached = _TRACKS_LIST_CACHE.get(ckey)
    if cached is not None:
        return {**cached, "tracks": list(cached["tracks"])}

    tracks: list[dict[str, Any]] = []
    try:
        candidates = sorted(root.iterdir(), key=lambda x: x.name.lower())
    except OSError:
        candidates = []

    for entry in candidates:
        if len(tracks) >= limit:
            break
        if entry.name.startswith("."):
            continue
        try:
            real = entry.resolve(strict=True)
            real.relative_to(root)
            if not real.is_file():
                continue
            ext = real.suffix.lower()
            mime = ALLOWED_AUDIO_EXTS.get(ext)
            if not mime:
                continue
            sz = real.stat().st_size
            if sz <= 0 or sz > MAX_TRACK_BYTES:
                continue
            tracks.append(
                {
                    "name": real.name,
                    "title": real.stem,
                    "ext": ext.lstrip("."),
                    "mimeType": mime,
                    "sizeMb": round(sz / (1024 * 1024), 2),
                }
            )
        except (OSError, ValueError):
            continue

    res = {
        "configured": True,
        "valid": True,
        "directory": str(root),
        "tracks": tracks,
        "totalCount": len(tracks),
    }
    if root_mtime_ns >= 0:
        if len(_TRACKS_LIST_CACHE) > 8:
            _TRACKS_LIST_CACHE.clear()
        _TRACKS_LIST_CACHE[ckey] = res
    return {**res, "tracks": list(tracks)}


def load_local_track(dir_path: str, filename: str) -> dict[str, Any]:
    root = _resolve_music_root(dir_path)
    if root is None:
        raise ValueError("No valid local focus music folder is configured.")
    clean_name = (filename or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in (".", ".."):
        raise ValueError("Invalid track filename.")

    candidate = root / clean_name
    try:
        real = candidate.resolve(strict=True)
        real.relative_to(root)
    except (OSError, ValueError) as exc:
        raise ValueError("Selected audio file does not exist or is outside the allowed folder.") from exc

    if not real.is_file():
        raise ValueError("Selected path is not a valid file.")

    mime = ALLOWED_AUDIO_EXTS.get(real.suffix.lower())
    if not mime:
        raise ValueError("Unsupported audio format.")

    try:
        size_bytes = real.stat().st_size
    except OSError as exc:
        raise ValueError("Selected audio file cannot be read.") from exc
    if size_bytes <= 0:
        raise ValueError("Selected audio file is empty.")
    if size_bytes > MAX_TRACK_BYTES:
        raise ValueError("Audio track exceeds the 25 MB limit.")

    raw = real.read_bytes()
    if len(raw) > MAX_TRACK_BYTES:
        raise ValueError("Audio track exceeds the 25 MB limit.")

    b64 = base64.b64encode(raw).decode("ascii")
    return {
        "name": real.name,
        "title": real.stem,
        "mimeType": mime,
        "bytes": len(raw),
        "audioDataUri": f"data:{mime};base64,{b64}",
    }
