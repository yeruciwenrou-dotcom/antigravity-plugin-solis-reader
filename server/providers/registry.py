"""Unified TTS provider registry, cache-key resolution, and synthesis pipeline."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

from core.text_clean import is_cjk_dominant, speak_signed_numbers
from core.storage import (
    DEFAULT_ELEVENLABS_BASE_URL,
    DEFAULT_GEMINI_BASE_URL,
    PUBLIC_DASHSCOPE_BASE_URL,
    CacheIndex,
    atomic_write_bytes,
    load_config,
)
from providers.bailian import (
    BAILIAN_LANGUAGES,
    BAILIAN_MODELS,
    BAILIAN_VOICES,
    synthesize_bailian,
)
from providers.base import make_cache_key, mime_for_format, valid_audio
from core.storage import DEFAULT_CONFIG, service_origin
from providers.elevenlabs import (
    DEFAULT_ELEVENLABS_MODEL,
    DEFAULT_ELEVENLABS_VOICE,
    ELEVENLABS_MODELS,
    ELEVENLABS_VOICES,
    synthesize_elevenlabs,
)
from providers.gemini_tts import (
    DEFAULT_GEMINI_MODEL,
    DEFAULT_GEMINI_VOICE,
    GEMINI_MODELS,
    GEMINI_STYLES,
    GEMINI_VOICES,
    synthesize_gemini_tts,
)
from providers.local_say import (
    LOCAL_VOICES,
    get_local_voices,
    local_engine_voice,
    local_speech_text,
    is_local_tts_available,
    resolve_local_voice,
    synthesize_local,
)
from providers.openai_compat import OPENAI_PRESETS, OPENAI_VOICES, is_realtime_model, synthesize_openai_compat

PROVIDER_CATALOG = [
    {"id": "gemini", "label": "Google Gemini TTS", "labelEn": "Google Gemini TTS", "short": "Gemini", "shortEn": "Gemini"},
    {"id": "openai_compat", "label": "OpenAI / 本机 Kokoro 或 MLX-Audio", "labelEn": "OpenAI Realtime & Local Kokoro / MLX-Audio", "short": "OpenAI", "shortEn": "OpenAI"},
    {"id": "elevenlabs", "label": "ElevenLabs", "labelEn": "ElevenLabs", "short": "11Labs", "shortEn": "11Labs"},
    {"id": "bailian", "label": "阿里云百炼", "labelEn": "Alibaba Cloud Bailian", "short": "百炼", "shortEn": "Bailian"},
    {"id": "local", "label": "本机声音", "labelEn": "System Voice", "short": "本机", "shortEn": "Local"},
]

_VALID_PROVIDERS = {"gemini", "openai_compat", "elevenlabs", "bailian", "local"}


def get_catalogs() -> dict[str, Any]:
    return {
        "providers": PROVIDER_CATALOG,
        "geminiModels": GEMINI_MODELS,
        "geminiVoices": GEMINI_VOICES,
        "geminiStyles": [{"id": s["id"], "label": s["label"], "labelEn": s.get("labelEn", s["label"])} for s in GEMINI_STYLES],
        "elevenlabsModels": ELEVENLABS_MODELS,
        "elevenlabsVoices": ELEVENLABS_VOICES,
        "bailianModels": BAILIAN_MODELS,
        "bailianVoices": BAILIAN_VOICES,
        "bailianLanguages": BAILIAN_LANGUAGES,
        "openaiPresets": OPENAI_PRESETS,
        "openaiVoices": OPENAI_VOICES,
        "localVoices": get_local_voices(),
        "localTtsAvailable": is_local_tts_available(),
    }


def resolve_effective_params(
    cfg: dict[str, Any],
    overrides: dict[str, Any] | None = None,
    *,
    text: str = "",
) -> dict[str, Any]:
    ov = overrides or {}
    provider = str(ov.get("provider") or cfg.get("provider") or "local").strip()
    if provider not in _VALID_PROVIDERS:
        provider = "local"

    if provider != "local":
        prefix = "openai" if provider == "openai_compat" else provider
        base = prefix + "BaseUrl"
        current = str(cfg.get(base) or DEFAULT_CONFIG[base])
        requested = str(ov.get("baseUrl") or current)
        try:
            cur_origin = service_origin(current)
        except ValueError:
            cur_origin = None
        req_origin = service_origin(requested) if ov.get("baseUrl") else cur_origin
        if cur_origin is None or cur_origin != req_origin:
            cfg = {**cfg, prefix + "ApiKey": ""}

    if provider == "gemini":
        custom_model = str(
            ov.get("customModel")
            if ov.get("customModel") is not None
            else cfg.get("geminiCustomModel", "")
        ).strip()
        model = custom_model or str(ov.get("model") or cfg.get("geminiModel") or DEFAULT_GEMINI_MODEL).strip()
        custom_voice = str(
            ov.get("customVoice")
            if ov.get("customVoice") is not None
            else cfg.get("geminiCustomVoice", "")
        ).strip()
        voice = custom_voice or str(ov.get("voice") or cfg.get("geminiVoice") or DEFAULT_GEMINI_VOICE).strip()
        style = str(
            ov.get("style")
            if ov.get("style") is not None
            else cfg.get("geminiStyle", "")
        ).strip()
        return {
            "provider": "gemini",
            "model": model,
            "voice": voice,
            # Encode style in cache-key lang slot so changing style never collides
            "lang": f"style:{style}" if style else "",
            "style": style,
            "fmt": "wav",
            "rate_key": "1.0",
            "rate": float(cfg.get("rate") or 1.0),
            "baseUrl": str(ov.get("baseUrl") or cfg.get("geminiBaseUrl") or DEFAULT_GEMINI_BASE_URL).strip(),
            "apiKey": str(ov.get("apiKey") or cfg.get("geminiApiKey") or "").strip(),
        }

    if provider == "elevenlabs":
        model = str(ov.get("model") or cfg.get("elevenlabsModel") or DEFAULT_ELEVENLABS_MODEL).strip()
        custom_voice = str(
            ov.get("customVoice")
            if ov.get("customVoice") is not None
            else cfg.get("elevenlabsCustomVoice", "")
        ).strip()
        voice = custom_voice or str(ov.get("voice") or cfg.get("elevenlabsVoice") or DEFAULT_ELEVENLABS_VOICE).strip()
        return {
            "provider": "elevenlabs",
            "model": model,
            "voice": voice,
            "lang": "",
            "fmt": "mp3",
            "rate_key": "1.0",
            "rate": float(cfg.get("rate") or 1.0),
            "baseUrl": str(ov.get("baseUrl") or cfg.get("elevenlabsBaseUrl") or DEFAULT_ELEVENLABS_BASE_URL).strip(),
            "apiKey": str(ov.get("apiKey") or cfg.get("elevenlabsApiKey") or "").strip(),
        }

    if provider == "bailian":
        model = str(ov.get("model") or cfg.get("bailianModel") or "qwen-audio-3.1-tts-flash").strip()
        custom = str(
            ov.get("customVoice")
            if ov.get("customVoice") is not None
            else cfg.get("bailianCustomVoice", "")
        ).strip()
        voice = custom or str(ov.get("voice") or cfg.get("bailianVoice") or "longanlingxin_v3.1").strip()
        lang = str(
            ov.get("languageHint")
            if ov.get("languageHint") is not None
            else cfg.get("bailianLanguageHint", "")
        ).strip()
        fmt = str(cfg.get("format") or "mp3").strip().lower()
        # Cloud audio is rate-independent because playbackRate adjusts client-side
        rate_key = "1.0"
        return {
            "provider": provider,
            "model": model,
            "voice": voice,
            "lang": lang,
            "fmt": fmt,
            "rate_key": rate_key,
            "rate": float(cfg.get("rate") or 1.0),
            "baseUrl": str(ov.get("baseUrl") or cfg.get("bailianBaseUrl") or PUBLIC_DASHSCOPE_BASE_URL).strip(),
            "apiKey": str(ov.get("apiKey") or cfg.get("bailianApiKey") or "").strip(),
            "sampleRate": int(cfg.get("sampleRate") or 24000),
        }

    if provider == "openai_compat":
        model = str(ov.get("model") or cfg.get("openaiModel") or "gpt-realtime-2.1-mini").strip()
        voice = str(ov.get("voice") or cfg.get("openaiVoice") or "marin").strip()
        fmt = "wav" if is_realtime_model(model) else str(cfg.get("openaiFormat") or "mp3").strip().lower()
        base_url = str(ov.get("baseUrl") or cfg.get("openaiBaseUrl") or "https://api.openai.com/v1").strip()
        return {
            "provider": provider,
            "model": model,
            "voice": voice,
            "lang": "",
            "fmt": fmt,
            "rate_key": "1.0",
            "rate": float(cfg.get("rate") or 1.0),
            "baseUrl": base_url,
            "apiKey": str(ov.get("apiKey") or cfg.get("openaiApiKey") or "").strip(),
        }

    # Keyless local engine bakes rate into WAV, so include rate in cache key!
    eff_rate = round(max(0.5, min(2.0, float(ov.get("rate") or cfg.get("rate") or 1.0))), 2)
    raw_voice = str(ov.get("voice") if ov.get("voice") is not None else cfg.get("localVoice", "auto")).strip()
    if text and not any(c.isalpha() for c in text):
        text = {"en": "English", "zh": "中文"}.get(cfg.get("language"), text)
    eff_voice = resolve_local_voice(raw_voice, text) if text else raw_voice
    engine, eff_voice = local_engine_voice(eff_voice)
    return {
        "provider": "local",
        "model": engine,
        "voice": eff_voice,
        "lang": "",
        "fmt": "wav",
        "rate_key": f"{eff_rate:.2f}",
        "rate": eff_rate,
    }


def _speech_text(text: str, params: dict[str, Any]) -> str:
    if params["provider"] == "local":
        return local_speech_text(text, params["voice"])
    if params["provider"] == "openai_compat" and is_realtime_model(params["model"]):
        return speak_signed_numbers(text, chinese=is_cjk_dominant(text))
    return text


def cache_key_for_text(cfg: dict[str, Any], text: str, overrides: dict[str, Any] | None = None) -> str:
    clean = text.strip()
    p = resolve_effective_params(cfg, overrides, text=clean)
    clean = _speech_text(clean, p)
    return make_cache_key(
        provider=p["provider"],
        model=p["model"],
        voice=p["voice"],
        lang=p["lang"] + (("|" + p["baseUrl"].rstrip("/")) if p.get("baseUrl") else ""),
        rate_key=p["rate_key"],
        fmt=p["fmt"],
        text=clean,
    )


def synthesize_chunk(
    data_dir: Path,
    text: str,
    *,
    cache_index: CacheIndex | None = None,
    overrides: dict[str, Any] | None = None,
    use_cache: bool = True,
    config_snapshot: dict[str, Any] | None = None,
) -> dict[str, Any]:
    text_clean = text.strip()
    if not text_clean:
        raise ValueError("No text to synthesize.")

    cfg = config_snapshot if config_snapshot is not None else load_config(data_dir)
    p = resolve_effective_params(cfg, overrides, text=text_clean)
    ckey = cache_key_for_text(cfg, text_clean, overrides)
    cdir = data_dir / "cache"
    cdir.mkdir(parents=True, exist_ok=True)

    if use_cache:
        for ext in (p["fmt"], "mp3", "wav", "ogg", "aac", "flac"):
            cp = cdir / f"{ckey}.{ext}"
            if cp.exists() and cp.stat().st_size > 0:
                audio_bytes = cp.read_bytes()
                if not valid_audio(audio_bytes, ext):
                    continue
                try:
                    os.utime(cp, None)
                except OSError:
                    pass
                return {
                    "audioPath": str(cp),
                    "audioBytes": audio_bytes,
                    "format": ext,
                    "mimeType": mime_for_format(ext),
                    "cached": True,
                    "bytes": len(audio_bytes),
                    "provider": p["provider"],
                    "model": p["model"],
                    "voice": p["voice"],
                    "usage": {"cached": True},
                    "latencyMs": 0,
                    "cacheKey": ckey,
                }

    t0 = time.monotonic()
    if p["provider"] == "gemini":
        out = synthesize_gemini_tts(
            text_clean,
            api_key=p["apiKey"],
            base_url=p["baseUrl"],
            model=p["model"],
            voice=p["voice"],
            style=p.get("style", ""),
        )
    elif p["provider"] == "elevenlabs":
        out = synthesize_elevenlabs(
            text_clean,
            api_key=p["apiKey"],
            base_url=p["baseUrl"],
            model=p["model"],
            voice=p["voice"],
        )
    elif p["provider"] == "bailian":
        out = synthesize_bailian(
            text_clean,
            api_key=p["apiKey"],
            base_url=p["baseUrl"],
            model=p["model"],
            voice=p["voice"],
            language_hint=p["lang"],
            fmt=p["fmt"],
            sample_rate=p["sampleRate"],
        )
    elif p["provider"] == "openai_compat":
        out = synthesize_openai_compat(
            _speech_text(text_clean, p),
            api_key=p["apiKey"],
            base_url=p["baseUrl"],
            model=p["model"],
            voice=p["voice"],
            fmt=p["fmt"],
        )
    else:
        out = synthesize_local(
            text_clean,
            voice=p["voice"],
            rate=p["rate"],
        )
    latency_ms = int((time.monotonic() - t0) * 1000)

    if not valid_audio(out.audio_bytes, out.audio_format):
        raise ValueError("No playable audio was returned. Try another voice or check your audio settings.")
    # A retry with the OS default must not replace the requested voice in the cache.
    if out.model == "macos-say" and out.voice == "system" and p["voice"]:
        ckey = cache_key_for_text(cfg, text_clean, {**(overrides or {}), "voice": ""})
    out_path = cdir / f"{ckey}.{out.audio_format}"
    if use_cache:
        atomic_write_bytes(out_path, out.audio_bytes)
        if cache_index is not None:
            cache_index.note_written(ckey, len(out.audio_bytes))
            max_mb = int(cfg.get("maxCacheMb") or 0)
            if max_mb > 0:
                cache_index.prune_if_needed(max_mb)
        else:
            max_mb = int(cfg.get("maxCacheMb") or 0)
            if max_mb > 0:
                CacheIndex(data_dir).prune_if_needed(max_mb)

    return {
        "audioPath": str(out_path) if use_cache else "",
        "audioBytes": out.audio_bytes,
        "format": out.audio_format,
        "mimeType": mime_for_format(out.audio_format),
        "cached": False,
        "bytes": len(out.audio_bytes),
        "provider": out.provider,
        "model": out.model,
        "voice": out.voice,
        "usage": out.usage,
        "latencyMs": latency_ms,
        "cacheKey": ckey,
    }
