"""Bundled UI HTML, scene illustration, and ambient audio asset loaders with bounded caches."""

from __future__ import annotations

import base64
import os
import sys
from collections import OrderedDict
from pathlib import Path
from typing import Any

from core.storage import VALID_ARTWORKS

EXTRA_SCENE_ART_ASSETS = (
    "study_gemini_crunch",
    "study_gemini_glance",
    "fireplace_camp_side",
    "bailong_side",
    "study_bailong_side",
    "study_gemini_side",
    "study_gemini_crunch_side",
    "study_gemini_glance_side",
)
VALID_SCENE_ART_ASSETS = frozenset((*VALID_ARTWORKS, *EXTRA_SCENE_ART_ASSETS, "folios"))

_IMAGE_MIME = {"webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png"}
_SCENE_AUDIO_MAP = {
    "rain": ("rain.ogg", "audio/ogg"),
    "fireplace": ("fireplace.m4a", "audio/mp4"),
    "vinyl": ("vinyl.m4a", "audio/mp4"),
    "train": ("train.m4a", "audio/mp4"),
    "gemini": ("gemini-study.m4a", "audio/mp4"),
    "study": ("study.m4a", "audio/mp4"),
    "pad": ("pad.m4a", "audio/mp4"),
    "sample-en": ("sample-en.mp3", "audio/mpeg"),
    "sample-zh": ("sample-zh.mp3", "audio/mpeg"),
}

_AVAIL_ARTS_CACHE: tuple[str, int, list[str]] = ("", -1, [])
_SCENE_ART_LRU: OrderedDict[tuple[str, int, int], dict[str, Any]] = OrderedDict()
_SCENE_AUDIO_LRU: OrderedDict[tuple[str, int, int], dict[str, Any]] = OrderedDict()
_MAX_ART_CACHE = 24
_MAX_AUDIO_CACHE = 8


def load_app_html(plugin_root: Path) -> str:
    """Load the bundled single-file MCP App HTML (supporting dev hot-reload env override)."""
    env_html = os.environ.get("VOICE_READER_UI_HTML", "").strip()
    if env_html:
        p = Path(env_html).expanduser()
        if p.is_file():
            return p.read_text(encoding="utf-8")

    dist_html = plugin_root / "dist" / "app.html"
    if dist_html.is_file():
        return dist_html.read_text(encoding="utf-8")

    build_script = plugin_root / "tools" / "build_app.py"
    if build_script.is_file():
        tools_dir = str(plugin_root / "tools")
        if tools_dir not in sys.path:
            sys.path.insert(0, tools_dir)
        import build_app  # type: ignore

        return build_app.build_html_string(plugin_root)

    raise FileNotFoundError(f"Missing bundled app UI at {dist_html}")


def scenes_dir(plugin_root: Path) -> Path:
    env_dir = os.environ.get("VOICE_READER_SCENES_DIR", "").strip()
    if env_dir:
        p = Path(env_dir).expanduser()
        if p.is_dir():
            return p
    return plugin_root / "assets" / "scenes"


def available_scene_arts(plugin_root: Path) -> list[str]:
    """Return available built-in scene artwork IDs with directory-mtime memoization."""
    global _AVAIL_ARTS_CACHE
    sdir = scenes_dir(plugin_root)
    try:
        st = sdir.stat()
    except OSError:
        return []
    key_dir = str(sdir)
    if _AVAIL_ARTS_CACHE[0] == key_dir and _AVAIL_ARTS_CACHE[1] == st.st_mtime_ns:
        return list(_AVAIL_ARTS_CACHE[2])
    found: list[str] = []
    for name in VALID_ARTWORKS:
        for ext in ("webp", "jpg", "jpeg", "png"):
            if (sdir / f"{name}.{ext}").is_file():
                found.append(name)
                break
    _AVAIL_ARTS_CACHE = (key_dir, st.st_mtime_ns, found)
    return list(found)


def load_scene_art(plugin_root: Path, scene: str) -> dict[str, Any]:
    """Load and base64-encode a built-in scene illustration with bounded LRU cache."""
    clean = (scene or "").strip().lower()
    if clean not in VALID_SCENE_ART_ASSETS:
        raise ValueError(f"Unknown scene artwork: {scene}")
    sdir = scenes_dir(plugin_root)
    for ext in ("webp", "jpg", "jpeg", "png"):
        fp = sdir / f"{clean}.{ext}"
        if fp.is_file():
            st = fp.stat()
            ckey = (str(fp), st.st_mtime_ns, st.st_size)
            cached = _SCENE_ART_LRU.get(ckey)
            if cached is not None:
                _SCENE_ART_LRU.move_to_end(ckey)
                return cached
            raw = fp.read_bytes()
            b64 = base64.b64encode(raw).decode("ascii")
            res = {
                "scene": clean,
                "mimeType": _IMAGE_MIME[ext],
                "bytes": len(raw),
                "imageDataUri": f"data:{_IMAGE_MIME[ext]};base64,{b64}",
            }
            _SCENE_ART_LRU[ckey] = res
            while len(_SCENE_ART_LRU) > _MAX_ART_CACHE:
                _SCENE_ART_LRU.popitem(last=False)
            return res
    return {"scene": clean, "imageDataUri": "", "bytes": 0}


def load_scene_audio(plugin_root: Path, scene: str) -> dict[str, Any]:
    """Load and base64-encode a built-in recording with bounded LRU cache."""
    clean = (scene or "").strip().lower()
    if clean not in _SCENE_AUDIO_MAP:
        raise ValueError(f"Unknown scene audio: {scene}")
    filename, mime = _SCENE_AUDIO_MAP[clean]
    env_dir = os.environ.get("VOICE_READER_AUDIO_DIR", "").strip()
    candidates: list[Path] = []
    if env_dir:
        candidates.append(Path(env_dir).expanduser() / filename)
    candidates.append(plugin_root / "assets" / "audio" / filename)
    for fp in candidates:
        if fp.is_file():
            st = fp.stat()
            ckey = (str(fp), st.st_mtime_ns, st.st_size)
            cached = _SCENE_AUDIO_LRU.get(ckey)
            if cached is not None:
                _SCENE_AUDIO_LRU.move_to_end(ckey)
                return cached
            raw = fp.read_bytes()
            res = {
                "scene": clean,
                "mimeType": mime,
                "bytes": len(raw),
                "audioBase64": base64.b64encode(raw).decode("ascii"),
            }
            _SCENE_AUDIO_LRU[ckey] = res
            while len(_SCENE_AUDIO_LRU) > _MAX_AUDIO_CACHE:
                _SCENE_AUDIO_LRU.popitem(last=False)
            return res
    return {"scene": clean, "mimeType": mime, "bytes": 0, "audioBase64": ""}
