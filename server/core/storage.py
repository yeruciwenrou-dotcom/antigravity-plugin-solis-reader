"""Secure local storage, atomic writes, and fast cache indexing.

Zero external dependencies (Python 3.10+ stdlib).
"""

from __future__ import annotations

import json
import os
import secrets
from contextlib import nullcontext
import time
from urllib.parse import urlsplit
from pathlib import Path
from typing import Any

from core.transactions import file_lock, serialized

PLUGIN_ID = "solis-reader"
PUBLIC_DASHSCOPE_BASE_URL = "https://dashscope.aliyuncs.com"
DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com"
DEFAULT_ELEVENLABS_BASE_URL = "https://api.elevenlabs.io"

VALID_PROVIDERS = ("gemini", "openai_compat", "elevenlabs", "bailian", "local")
VALID_GEMINI_STYLES = ("", "warm_night", "crisp_study", "podcast")
VALID_SCENES = ("", "rain", "fireplace", "vinyl", "train", "salt", "gemini", "study")
VALID_LAYER_SCENES = ("", "rain", "fireplace", "vinyl", "train", "salt", "gemini", "study", "pad")
VALID_ARTWORKS = (
    "pixel",
    "train",
    "rain",
    "koi",
    "fireplace",
    "fireplace_camp",
    "vinyl",
    "mirror",
    "salt",
    "salt_helm",
    "salt_anchor",
    "rose",
    "blue",
    "daydragon",
    "daycat",
    "bailong",
    "gemini",
    "study_bailong",
    "study_gemini",
)
VALID_DIPTYCH_LEFT = ("rose", "daydragon", "bailong", "study_bailong")
VALID_DIPTYCH_RIGHT = ("blue", "daycat", "gemini", "study_gemini")
VALID_STUDY_VARIANTS = ("game", "crunch", "glance")
VALID_SNOW_AMOUNTS = (0.45, 1.0, 2.6)
VALID_THEMES = ("", "light", "dark")
VALID_VISUAL_MODES = ("minimal", "scene")
VALID_READ_BACKDROPS = ("paper", "bokeh")
VALID_SPACES = ("scenic", "read")
VALID_LISTEN_MODES = ("chat", "report")
VALID_STEP_MODES = ("reply", "seek")
VALID_LANGUAGES = ("auto", "zh", "en")

DEFAULT_CONFIG: dict[str, Any] = {
    "provider": "local",
    # Google Gemini TTS
    "geminiApiKey": "",
    "geminiBaseUrl": DEFAULT_GEMINI_BASE_URL,
    "geminiModel": "gemini-3.8-flash-tts",
    "geminiCustomModel": "",
    "geminiVoice": "Aoede",
    "geminiCustomVoice": "",
    "geminiStyle": "",
    # ElevenLabs
    "elevenlabsApiKey": "",
    "elevenlabsBaseUrl": DEFAULT_ELEVENLABS_BASE_URL,
    "elevenlabsModel": "eleven_flash_v2_5",
    "elevenlabsVoice": "21m00Tcm4TlvDq8ikWAM",
    "elevenlabsCustomVoice": "",
    # Bailian (Alibaba Cloud DashScope)
    "bailianApiKey": "",
    "bailianBaseUrl": PUBLIC_DASHSCOPE_BASE_URL,
    "bailianModel": "qwen-audio-3.1-tts-flash",
    "bailianVoice": "longanlingxin_v3.1",
    "bailianCustomVoice": "",
    "bailianLanguageHint": "",
    # OpenAI Realtime (`gpt-realtime-2.1-mini`) & OpenAI-compatible (/v1/audio/speech: Kokoro, MLX-Audio)
    "openaiApiKey": "",
    "openaiBaseUrl": DEFAULT_OPENAI_BASE_URL,
    "openaiModel": "gpt-realtime-2.1-mini",
    "openaiVoice": "marin",
    "openaiFormat": "mp3",
    "openaiPreset": "openai",
    # Keyless local fallback ("auto" picks English voice on English text/OS, Chinese on Chinese)
    "localVoice": "auto",
    # Audio & playback preferences
    "format": "mp3",
    "sampleRate": 24000,
    "rate": 1.0,
    "autoRead": False,
    "listenMode": "report",
    "reportAutoAdvance": False,
    "cleanMarkdown": True,
    "skipCodeBlocks": True,
    "maxCacheMb": 0,
    "scene": "gemini",
    "artwork": "gemini",
    "snowAmount": 2.6,
    "wideDiptych": False,
    "wideCustomDiptych": True,
    "diptychLeft": "bailong",
    "diptychRight": "gemini",
    "studyGeminiVariant": "game",
    "customArtDir": "",
    "customArtFile": "",
    "sceneVolume": 20,
    "layerScene": "",
    "layerVolume": 25,
    "uiSoundVolume": 50,
    "companionActive": True,
    "scenicMuted": False,
    "musicDir": "",
    "musicVolume": 40,
    "notesMirrorDir": "",
    "exportDir": "",
    "activeSpace": "scenic",
    "visualMode": "scene",
    "readBackdrop": "paper",
    "sceneMotion": True,
    "scenicSubtitles": False,
    "stepControlMode": "reply",
    "crossWindowAmbient": True,
    "stickyPanelAcrossConvs": True,
    "theme": "",
    "language": "auto",
    "voiceGuideDismissed": False,
}

SECRET_KEYS = ("geminiApiKey", "elevenlabsApiKey", "bailianApiKey", "openaiApiKey")


def _infer_plugin_id() -> str:
    try:
        plugin_root = Path(__file__).resolve().parents[2]
        if plugin_root.parent.name == "plugins" and plugin_root.name:
            return plugin_root.name
    except Exception:
        pass
    return PLUGIN_ID


def resolve_data_dir(explicit: str | None = None) -> Path:
    """Resolve persistent per-plugin data directory safely isolated from legacy & sibling channels."""
    app_data = os.environ.get("ANTIGRAVITY_APP_DATA_DIR")
    default_root = (
        Path(app_data).expanduser()
        if app_data
        else (Path.home() / ".gemini" / "antigravity")
    )
    raw = (
        explicit
        or os.environ.get("PLUGIN_DATA")
        or os.environ.get("VOICE_READER_DATA_DIR")
        or str(default_root / "plugin_data" / _infer_plugin_id())
    )
    d = Path(raw).expanduser()
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    (d / "cache").mkdir(parents=True, exist_ok=True)
    return d


def resolve_brain_dir() -> Path:
    app_dir = os.environ.get("ANTIGRAVITY_APP_DATA_DIR")
    if app_dir:
        p = Path(app_dir).expanduser() / "brain"
        if p.exists():
            return p
    return Path.home() / ".gemini" / "antigravity" / "brain"


def atomic_write_bytes(path: Path, data: bytes, *, mode: int | None = None) -> None:
    """Concurrency-safe atomic file replacement using unique pid+random temp filename."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{secrets.token_hex(4)}.tmp"
    try:
        with os.fdopen(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, mode or 0o600), "wb") as stream:
            stream.write(data)
        if mode is not None:
            try:
                os.chmod(tmp, mode)
            except OSError:
                pass
        # Windows readers can briefly prevent a rename while the old file is open.
        for attempt in range(7):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if os.name != "nt" or attempt == 6:
                    raise
                time.sleep(0.005 * 2**attempt)
        if mode is not None:
            try:
                os.chmod(path, mode)
            except OSError:
                pass
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise


def atomic_write_text(path: Path, text: str, *, mode: int | None = None) -> None:
    atomic_write_bytes(path, text.encode("utf-8"), mode=mode)


def resolve_safe_dir(dir_path: str) -> Path | None:
    """Resolve an existing user-configured directory safely (following symlinks to a real dir)."""
    raw = (dir_path or "").strip()
    if not raw:
        return None
    p = Path(raw).expanduser()
    try:
        resolved = p.resolve(strict=True)
    except OSError:
        return None
    return resolved if resolved.is_dir() else None


def config_path(data_dir: Path) -> Path:
    return data_dir / "config.json"


_RAW_JSON_FILE_CACHE: dict[str, tuple[int, int, int, dict[str, Any]]] = {}


def _read_cached_json_dict(path: Path) -> dict[str, Any]:
    """Read a JSON dict file with (inode, mtime_ns, size) memoization to eliminate redundant disk parses."""
    key = str(path)
    try:
        st = path.stat()
    except OSError:
        _RAW_JSON_FILE_CACHE.pop(key, None)
        return {}
    sig = (st.st_ino, st.st_mtime_ns, st.st_size)
    cached = _RAW_JSON_FILE_CACHE.get(key)
    if cached is not None and cached[:3] == sig:
        return cached[3]
    for attempt in range(3):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            data = raw if isinstance(raw, dict) else {}
            break
        except PermissionError:
            if attempt < 2:
                time.sleep(0.02 * (attempt + 1))
                continue
            return cached[3] if cached is not None else {}
        except Exception:
            return {}
    if len(_RAW_JSON_FILE_CACHE) > 32:
        _RAW_JSON_FILE_CACHE.clear()
    _RAW_JSON_FILE_CACHE[key] = (sig[0], sig[1], sig[2], data)
    return data


def _sanitize_snow_amount(val: Any) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return 2.6
    # Smoothly upgrade legacy v0.5.0-0.5.2 Heavy Snow (1.4) to the dense blizzard preset (2.6)
    if 1.3 <= f <= 1.6:
        return 2.6
    return min(VALID_SNOW_AMOUNTS, key=lambda x: abs(x - f))


SERVICE_NAMES = ("gemini", "elevenlabs", "bailian", "openai")


def service_origin(value: str) -> tuple[str, str, int]:
    url = urlsplit(value.strip())
    host = (url.hostname or "").lower()
    if not host or url.username is not None or url.password is not None or url.query or url.fragment or "\\" in value:
        raise ValueError("Use a service URL without credentials, query parameters or fragments.")
    if url.scheme != "https" and not (url.scheme == "http" and host in {"localhost", "127.0.0.1", "::1"}):
        raise ValueError("Use HTTPS or a local loopback address.")
    return url.scheme, host, url.port or (443 if url.scheme == "https" else 80)


def load_config(data_dir: Path) -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    cp = config_path(data_dir)
    loaded = _read_cached_json_dict(cp)
    loaded_keys: set[str] = set(loaded.keys())
    for k, v in loaded.items():
        if k in DEFAULT_CONFIG:
            cfg[k] = v

    # Optional env fallbacks when not explicitly stored
    if not cfg.get("geminiApiKey"):
        env_g = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or ""
        if env_g.strip():
            cfg["geminiApiKey"] = env_g.strip()
    if not cfg.get("elevenlabsApiKey") and os.environ.get("ELEVENLABS_API_KEY"):
        cfg["elevenlabsApiKey"] = os.environ["ELEVENLABS_API_KEY"].strip()
    if not cfg.get("bailianApiKey") and os.environ.get("DASHSCOPE_API_KEY"):
        cfg["bailianApiKey"] = os.environ["DASHSCOPE_API_KEY"].strip()
    if not cfg.get("openaiApiKey") and os.environ.get("OPENAI_API_KEY"):
        cfg["openaiApiKey"] = os.environ["OPENAI_API_KEY"].strip()

    for service in SERVICE_NAMES:
        base, secret = service + "BaseUrl", service + "ApiKey"
        try:
            origin = service_origin(cfg[base] or DEFAULT_CONFIG[base])
        except ValueError:
            cfg[secret] = ""
            continue
        if origin != service_origin(DEFAULT_CONFIG[base]) and not loaded.get(secret):
            cfg[secret] = ""  # Environment credentials belong to the official service only.

    if cfg.get("provider") not in VALID_PROVIDERS:
        cfg["provider"] = "local"
    if cfg.get("geminiModel") in (
        "gemini-2.5-flash-preview-tts",
        "gemini-2.5-pro-preview-tts",
        "gemini-3.1-flash-tts-preview",
    ):
        cfg["geminiModel"] = "gemini-3.8-flash-tts"
    # Official OpenAI legacy TTS models shut down 2027-01-06; migrate official endpoint
    # seamlessly to Realtime 2.1 Mini while leaving custom gateways untouched.
    if (
        str(cfg.get("openaiBaseUrl") or "").strip().lower().startswith("https://api.openai.com")
        and cfg.get("openaiModel") in ("gpt-4o-mini-tts", "tts-1", "tts-1-hd")
    ):
        cfg["openaiModel"] = "gpt-realtime-2.1-mini"
        if cfg.get("openaiPreset") == "openai-hd":
            cfg["openaiPreset"] = "openai"
    if cfg.get("geminiStyle") not in VALID_GEMINI_STYLES:
        cfg["geminiStyle"] = ""
    if cfg.get("scene") not in VALID_SCENES:
        cfg["scene"] = ""
    # Smooth v0.4.0 -> v0.5.x migration: infer initial artwork from legacy `scene`
    # Snow room ("train") defaults to iconic cat station ("pixel")
    if "artwork" not in loaded_keys and cfg.get("scene") in VALID_ARTWORKS:
        cfg["artwork"] = "pixel" if cfg["scene"] == "train" else cfg["scene"]
    if cfg.get("artwork") not in VALID_ARTWORKS:
        cfg["artwork"] = "gemini"
    cfg["snowAmount"] = _sanitize_snow_amount(cfg.get("snowAmount", 2.6))
    for option in ("wideDiptych", "wideCustomDiptych"):
        if not isinstance(cfg.get(option), bool):
            cfg[option] = DEFAULT_CONFIG[option]
    if cfg.get("diptychLeft") not in VALID_DIPTYCH_LEFT:
        cfg["diptychLeft"] = "bailong"
    if cfg.get("diptychRight") not in VALID_DIPTYCH_RIGHT:
        cfg["diptychRight"] = "gemini"
    if cfg.get("studyGeminiVariant") not in VALID_STUDY_VARIANTS:
        cfg["studyGeminiVariant"] = "game"
    if not isinstance(cfg.get("customArtDir"), str):
        cfg["customArtDir"] = ""
    if not isinstance(cfg.get("customArtFile"), str):
        cfg["customArtFile"] = ""
    if cfg.get("layerScene") not in VALID_LAYER_SCENES:
        cfg["layerScene"] = ""
    if cfg.get("theme") not in VALID_THEMES:
        cfg["theme"] = ""
    if cfg.get("visualMode") not in VALID_VISUAL_MODES:
        cfg["visualMode"] = "scene"
    if cfg.get("readBackdrop") not in VALID_READ_BACKDROPS:
        cfg["readBackdrop"] = "paper"
    if cfg.get("activeSpace") not in VALID_SPACES:
        cfg["activeSpace"] = "scenic"
    if cfg.get("listenMode") not in VALID_LISTEN_MODES:
        cfg["listenMode"] = "chat" if cfg.get("autoRead") else "report"
    if cfg.get("stepControlMode") not in VALID_STEP_MODES:
        cfg["stepControlMode"] = "reply"
    if cfg.get("language") not in VALID_LANGUAGES:
        cfg["language"] = "auto"
    return cfg


@serialized("storage")
def save_config(data_dir: Path, patch: dict[str, Any]) -> dict[str, Any]:
    patch = dict(patch)
    cfg = load_config(data_dir)
    # Only persist keys explicitly stored in config.json (never accidentally freeze env vars to disk unless passed in patch)
    cp = config_path(data_dir)
    stored_raw = _read_cached_json_dict(cp)
    for sk in SECRET_KEYS:
        cfg[sk] = str(stored_raw.get(sk) or "").strip()

    for service in SERVICE_NAMES:
        base, secret = service + "BaseUrl", service + "ApiKey"
        if base not in patch:
            continue
        target = str(patch[base] or "").strip() or DEFAULT_CONFIG[base]
        patch[base] = target
        try:
            before = service_origin(cfg[base] or DEFAULT_CONFIG[base])
        except ValueError:
            before = None
        if service_origin(target) != before:
            cfg[secret] = ""

    clear_gemini = bool(patch.pop("clearGeminiApiKey", False))
    clear_elevenlabs = bool(patch.pop("clearElevenlabsApiKey", False))
    clear_bailian = bool(patch.pop("clearBailianApiKey", False))
    clear_openai = bool(patch.pop("clearOpenaiApiKey", False))

    for k, v in patch.items():
        if k not in DEFAULT_CONFIG:
            continue
        if k in SECRET_KEYS:
            if isinstance(v, str) and v.strip() and "****" not in v:
                cfg[k] = v.strip()
        elif k == "provider":
            if isinstance(v, str) and v.strip() in VALID_PROVIDERS:
                cfg["provider"] = v.strip()
        elif k == "geminiStyle":
            if isinstance(v, str) and v.strip() in VALID_GEMINI_STYLES:
                cfg["geminiStyle"] = v.strip()
        elif k == "theme":
            if isinstance(v, str) and v.strip() in VALID_THEMES:
                cfg["theme"] = v.strip()
        elif k == "scene":
            if isinstance(v, str) and v.strip() in VALID_SCENES:
                cfg["scene"] = v.strip()
        elif k == "artwork":
            if isinstance(v, str) and v.strip() in VALID_ARTWORKS:
                cfg["artwork"] = v.strip()
        elif k == "snowAmount":
            cfg["snowAmount"] = _sanitize_snow_amount(v)
        elif k in ("wideDiptych", "wideCustomDiptych"):
            if isinstance(v, bool):
                cfg[k] = v
        elif k == "diptychLeft":
            if isinstance(v, str) and v.strip() in VALID_DIPTYCH_LEFT:
                cfg["diptychLeft"] = v.strip()
        elif k == "diptychRight":
            if isinstance(v, str) and v.strip() in VALID_DIPTYCH_RIGHT:
                cfg["diptychRight"] = v.strip()
        elif k == "studyGeminiVariant":
            if isinstance(v, str) and v.strip() in VALID_STUDY_VARIANTS:
                cfg["studyGeminiVariant"] = v.strip()
        elif k == "layerScene":
            if isinstance(v, str) and v.strip() in VALID_LAYER_SCENES:
                cfg["layerScene"] = v.strip()
        elif k == "visualMode":
            if isinstance(v, str) and v.strip() in VALID_VISUAL_MODES:
                cfg["visualMode"] = v.strip()
        elif k == "readBackdrop":
            if isinstance(v, str) and v.strip() in VALID_READ_BACKDROPS:
                cfg["readBackdrop"] = v.strip()
        elif k == "activeSpace":
            if isinstance(v, str) and v.strip() in VALID_SPACES:
                cfg["activeSpace"] = v.strip()
        elif k == "listenMode":
            if isinstance(v, str) and v.strip() in VALID_LISTEN_MODES:
                cfg["listenMode"] = v.strip()
                cfg["autoRead"] = (cfg["listenMode"] == "chat")
        elif k == "stepControlMode":
            if isinstance(v, str) and v.strip() in VALID_STEP_MODES:
                cfg["stepControlMode"] = v.strip()
        elif k == "language":
            if isinstance(v, str) and v.strip() in VALID_LANGUAGES:
                cfg["language"] = v.strip()
        elif k == "rate":
            try:
                cfg["rate"] = round(max(0.5, min(2.0, float(v))), 2)
            except (TypeError, ValueError):
                pass
        elif k in ("sampleRate", "maxCacheMb", "sceneVolume", "layerVolume", "uiSoundVolume", "musicVolume"):
            try:
                val = int(v)
                if k in ("sceneVolume", "layerVolume", "uiSoundVolume", "musicVolume"):
                    val = max(0, min(100, val))
                elif k == "maxCacheMb":
                    val = max(0, val)
                cfg[k] = val
            except (TypeError, ValueError):
                pass
        elif k == "autoRead":
            cfg["autoRead"] = bool(v)
            if "listenMode" not in patch:
                cfg["listenMode"] = "chat" if cfg["autoRead"] else "report"
        elif k in (
            "cleanMarkdown",
            "skipCodeBlocks",
            "companionActive",
            "scenicMuted",
            "sceneMotion",
            "scenicSubtitles",
            "reportAutoAdvance",
            "crossWindowAmbient",
            "stickyPanelAcrossConvs",
            "voiceGuideDismissed",
        ):
            cfg[k] = bool(v)
        elif isinstance(v, str):
            cfg[k] = v.strip()

    if clear_gemini:
        cfg["geminiApiKey"] = ""
    if clear_elevenlabs:
        cfg["elevenlabsApiKey"] = ""
    if clear_bailian:
        cfg["bailianApiKey"] = ""
    if clear_openai:
        cfg["openaiApiKey"] = ""

    atomic_write_text(
        config_path(data_dir),
        json.dumps(cfg, ensure_ascii=False, indent=2),
        mode=0o600,
    )
    _RAW_JSON_FILE_CACHE.pop(str(cp), None)
    return cfg


def mask_api_key(key: str) -> str:
    k = (key or "").strip()
    if not k:
        return ""
    if len(k) <= 10:
        return "*" * len(k)
    return f"{k[:6]}****{k[-4:]}"


def get_public_config(data_dir: Path) -> dict[str, Any]:
    cfg = load_config(data_dir)
    cp = config_path(data_dir)
    stored_raw = _read_cached_json_dict(cp)

    pub = {k: v for k, v in cfg.items() if k not in SECRET_KEYS}

    g_key = (cfg.get("geminiApiKey") or "").strip()
    if (stored_raw.get("geminiApiKey") or "").strip():
        g_src = "config"
    elif (os.environ.get("GEMINI_API_KEY") or "").strip():
        g_src = "env:GEMINI_API_KEY"
    elif (os.environ.get("GOOGLE_API_KEY") or "").strip():
        g_src = "env:GOOGLE_API_KEY"
    else:
        g_src = "none"

    e_key = (cfg.get("elevenlabsApiKey") or "").strip()
    if (stored_raw.get("elevenlabsApiKey") or "").strip():
        e_src = "config"
    elif (os.environ.get("ELEVENLABS_API_KEY") or "").strip():
        e_src = "env:ELEVENLABS_API_KEY"
    else:
        e_src = "none"

    b_key = (cfg.get("bailianApiKey") or "").strip()
    if (stored_raw.get("bailianApiKey") or "").strip():
        b_src = "config"
    elif (os.environ.get("DASHSCOPE_API_KEY") or "").strip():
        b_src = "env:DASHSCOPE_API_KEY"
    else:
        b_src = "none"

    o_key = (cfg.get("openaiApiKey") or "").strip()
    if (stored_raw.get("openaiApiKey") or "").strip():
        o_src = "config"
    elif (os.environ.get("OPENAI_API_KEY") or "").strip():
        o_src = "env:OPENAI_API_KEY"
    else:
        o_src = "none"

    pub["hasGeminiApiKey"] = bool(g_key)
    pub["geminiApiKeyMasked"] = mask_api_key(g_key)
    pub["geminiKeySource"] = g_src if g_key else "none"
    pub["hasElevenlabsApiKey"] = bool(e_key)
    pub["elevenlabsApiKeyMasked"] = mask_api_key(e_key)
    pub["elevenlabsKeySource"] = e_src if e_key else "none"
    pub["hasBailianApiKey"] = bool(b_key)
    pub["bailianApiKeyMasked"] = mask_api_key(b_key)
    pub["bailianKeySource"] = b_src if b_key else "none"
    pub["hasOpenaiApiKey"] = bool(o_key)
    pub["openaiApiKeyMasked"] = mask_api_key(o_key)
    pub["openaiKeySource"] = o_src if o_key else "none"
    pub["hasSavedConfig"] = cp.is_file()
    pub["configFile"] = str(cp)
    return pub


def _session_guard(data_dir: Path):
    # Windows readers can block replacement. Coordinate across hooks and the
    # server using a separate file, never the inode being replaced.
    if os.name == "nt":
        return file_lock(data_dir / ".latest_session.lock")
    return nullcontext()


def write_latest_session(
    data_dir: Path, conversation_id: str, transcript_path: str
) -> None:
    p = data_dir / "latest_session.json"
    payload = {
        "conversationId": conversation_id,
        "transcriptPath": transcript_path,
        "updatedAt": time.time(),
    }
    with _session_guard(data_dir):
        atomic_write_text(p, json.dumps(payload, ensure_ascii=False))


def _read_session_snapshot(path: Path) -> dict[str, Any]:
    # A single open ties the contents to one revision. A stat followed by a
    # separate open may see two revisions during an atomic replacement.
    for attempt in range(4):
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
            return value if isinstance(value, dict) else {}
        except PermissionError:
            if attempt == 3:
                break
            time.sleep(0.005 * 2**attempt)
        except (OSError, ValueError, RecursionError):
            break
    return {}


def read_latest_session(data_dir: Path) -> dict[str, Any]:
    path = data_dir / "latest_session.json"
    if os.name == "nt" and not data_dir.is_dir():
        return {}
    try:
        with _session_guard(data_dir):
            return _read_session_snapshot(path)
    except OSError:
        # Read-only directories may allow reading but not creating a lock.
        return _read_session_snapshot(path)


def log_hook_event(data_dir: Path, message: str) -> None:
    lp = data_dir / "hook_debug.log"
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {message}\n"
    try:
        if lp.exists() and lp.stat().st_size > 60_000:
            tail = lp.read_text(encoding="utf-8", errors="ignore")[-25_000:]
            atomic_write_text(lp, tail + line)
        else:
            with lp.open("a", encoding="utf-8") as f:
                f.write(line)
    except OSError:
        pass


class CacheIndex:
    """Directory-mtime indexed audio cache metadata so polling never re-stats thousands of files."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.cache_dir = data_dir / "cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._dir_mtime_ns: int = -1
        self._stems: set[str] = set()
        self._stats_cache: dict[str, Any] | None = None
        self._stats_at: float = 0.0

    def _ensure_fresh(self, *, force: bool = False) -> None:
        try:
            st = self.cache_dir.stat()
            mtime_ns = st.st_mtime_ns
        except OSError:
            self._stems = set()
            self._stats_cache = {
                "files": 0,
                "totalBytes": 0,
                "totalMb": 0.0,
                "olderThan7dFiles": 0,
                "olderThan30dFiles": 0,
                "cacheDir": str(self.cache_dir),
            }
            return

        now = time.time()
        if (
            not force
            and self._stats_cache is not None
            and mtime_ns == self._dir_mtime_ns
            and (now - self._stats_at) < 900.0
        ):
            return

        stems: set[str] = set()
        files = 0
        total = 0
        old7 = 0
        old30 = 0
        try:
            with os.scandir(self.cache_dir) as it:
                for entry in it:
                    if not entry.is_file():
                        continue
                    name = entry.name
                    if name.startswith(".") or name.endswith(".tmp"):
                        continue
                    try:
                        est = entry.stat()
                    except OSError:
                        continue
                    if est.st_size <= 0:
                        continue
                    stem, ext = os.path.splitext(name)
                    if ext.lower() in (".mp3", ".wav", ".ogg", ".opus", ".aac", ".m4a", ".flac"):
                        stems.add(stem)
                    files += 1
                    total += est.st_size
                    age_days = (now - est.st_mtime) / 86400.0
                    if age_days >= 7.0:
                        old7 += 1
                    if age_days >= 30.0:
                        old30 += 1
        except OSError:
            pass

        self._dir_mtime_ns = mtime_ns
        self._stems = stems
        self._stats_at = now
        self._stats_cache = {
            "files": files,
            "totalBytes": total,
            "totalMb": round(total / (1024 * 1024), 2),
            "olderThan7dFiles": old7,
            "olderThan30dFiles": old30,
            "cacheDir": str(self.cache_dir),
        }

    def invalidate(self) -> None:
        self._dir_mtime_ns = -1
        self._stats_cache = None

    def available_stems(self) -> set[str]:
        # Only re-scan when the directory mtime actually changed (no timer-based rescan)
        try:
            mtime_ns = self.cache_dir.stat().st_mtime_ns
        except OSError:
            self._ensure_fresh()
            return self._stems
        if self._stats_cache is None or mtime_ns != self._dir_mtime_ns:
            self._ensure_fresh(force=True)
        return self._stems

    def stats(self, *, force: bool = False) -> dict[str, Any]:
        self._ensure_fresh(force=force)
        return dict(self._stats_cache or {})

    def note_written(self, stem: str, size_bytes: int) -> None:
        if self._stats_cache is not None and stem not in self._stems:
            self._stems.add(stem)
            self._stats_cache["files"] += 1
            self._stats_cache["totalBytes"] += size_bytes
            self._stats_cache["totalMb"] = round(
                self._stats_cache["totalBytes"] / (1024 * 1024), 2
            )
            try:
                self._dir_mtime_ns = self.cache_dir.stat().st_mtime_ns
            except OSError:
                self._dir_mtime_ns = -1
        else:
            self.invalidate()

    def clear(self, *, older_than_days: int | None = None) -> dict[str, Any]:
        removed = 0
        freed = 0
        now = time.time()
        cutoff = (
            (now - older_than_days * 86400.0)
            if (older_than_days is not None and older_than_days > 0)
            else None
        )
        if self.cache_dir.exists():
            for f in self.cache_dir.iterdir():
                if not f.is_file() or f.name.startswith(".") or f.name.endswith(".tmp"):
                    continue
                try:
                    st = f.stat()
                    if cutoff is not None and st.st_mtime > cutoff:
                        continue
                    freed += st.st_size
                    f.unlink()
                    removed += 1
                except OSError:
                    pass
        self.invalidate()
        return {"removedFiles": removed, "freedMb": round(freed / (1024 * 1024), 2)}

    def prune_if_needed(self, max_mb: int) -> None:
        if max_mb <= 0 or not self.cache_dir.exists():
            return
        limit_bytes = max_mb * 1024 * 1024
        # Fast path: avoid scanning cache_dir when fresh index already confirms size <= limit
        st_cache = self.stats()
        if int(st_cache.get("totalBytes", 0)) <= limit_bytes:
            return
        items: list[tuple[float, int, Path]] = []
        total = 0
        for f in self.cache_dir.iterdir():
            if not f.is_file() or f.name.startswith("."):
                continue
            try:
                st = f.stat()
                total += st.st_size
                items.append((st.st_mtime, st.st_size, f))
            except OSError:
                pass
        if total <= limit_bytes:
            return
        items.sort(key=lambda x: x[0])
        target = int(limit_bytes * 0.8)
        for _, sz, fp in items:
            if total <= target:
                break
            try:
                fp.unlink()
                total -= sz
            except OSError:
                pass
        self.invalidate()
