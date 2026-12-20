"""Zero-dependency ElevenLabs Text-to-Speech provider (REST /v1/text-to-speech)."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from providers.base import SynthesisOutput, build_ssl_context, detect_audio_format

DEFAULT_ELEVENLABS_BASE_URL = "https://api.elevenlabs.io"
DEFAULT_ELEVENLABS_MODEL = "eleven_flash_v2_5"
DEFAULT_ELEVENLABS_VOICE = "21m00Tcm4TlvDq8ikWAM"

ELEVENLABS_MODELS = [
    {"id": "eleven_flash_v2_5", "label": "Eleven Flash v2.5（超低延迟 · 32 语种）", "labelEn": "Eleven Flash v2.5 (Ultra-Low Latency · 32 Languages)"},
    {"id": "eleven_multilingual_v2", "label": "Eleven Multilingual v2（高表现力 · 29 语种）", "labelEn": "Eleven Multilingual v2 (Rich Expression · 29 Languages)"},
    {"id": "eleven_turbo_v2_5", "label": "Eleven Turbo v2.5（均衡快响）", "labelEn": "Eleven Turbo v2.5 (Balanced & Fast)"},
]

ELEVENLABS_VOICES = [
    {"id": "21m00Tcm4TlvDq8ikWAM", "label": "Rachel（清澈美式女声 · 经典伴读）", "labelEn": "Rachel (Clear US voice · Classic reader)"},
    {"id": "EXAVITQu4vr4xnSDxMaL", "label": "Sarah（温柔自然 · 叙事舒缓）", "labelEn": "Sarah (Warm & natural · Gentle narration)"},
    {"id": "XB0fDUnXU5powFXDhCwa", "label": "Charlotte（细腻柔和 · 深夜故事）", "labelEn": "Charlotte (Soft & intimate · Midnight stories)"},
    {"id": "JBFqnCBsd6RMkjVDRZzb", "label": "George（英式儒雅 · 学术讲读）", "labelEn": "George (Refined British · Academic)"},
    {"id": "pNInz6obpgDQGcFmaJgB", "label": "Adam（沉稳中低音 · 报告精读）", "labelEn": "Adam (Steady baritone · Briefings)"},
    {"id": "cjVigY5qzO86Huf0OWal", "label": "Eric（温和明朗 · 播客对谈）", "labelEn": "Eric (Warm & conversational · Podcast)"},
]


def _resolve_elevenlabs_endpoint(base_url: str, voice_id: str) -> str:
    root = (base_url or DEFAULT_ELEVENLABS_BASE_URL).strip().rstrip("/")
    vid = urllib.parse.quote((voice_id or DEFAULT_ELEVENLABS_VOICE).strip(), safe="")
    if "/text-to-speech/" in root:
        return root
    if root.endswith("/v1"):
        return f"{root}/text-to-speech/{vid}?output_format=mp3_44100_128"
    return f"{root}/v1/text-to-speech/{vid}?output_format=mp3_44100_128"


def synthesize_elevenlabs(
    text: str,
    *,
    api_key: str,
    base_url: str = DEFAULT_ELEVENLABS_BASE_URL,
    model: str = DEFAULT_ELEVENLABS_MODEL,
    voice: str = DEFAULT_ELEVENLABS_VOICE,
) -> SynthesisOutput:
    key = (api_key or "").strip()
    if not key:
        raise ValueError("ElevenLabs API key not configured. Paste it in Settings or set ELEVENLABS_API_KEY.")

    eff_model = (model or DEFAULT_ELEVENLABS_MODEL).strip()
    eff_voice = (voice or DEFAULT_ELEVENLABS_VOICE).strip()
    endpoint = _resolve_elevenlabs_endpoint(base_url, eff_voice)

    payload: dict[str, Any] = {
        "text": text,
        "model_id": eff_model,
    }
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
            "xi-api-key": key,
        },
    )
    ssl_ctx = build_ssl_context() if endpoint.startswith("https://") else None

    try:
        for header in list(req.headers):
            if header.lower() in {"authorization", "x-goog-api-key", "xi-api-key"}:
                req.add_unredirected_header(header, req.headers.pop(header))
        with urllib.request.urlopen(req, timeout=45, context=ssl_ctx) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            raw_bytes = resp.read()
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", errors="ignore")
        except Exception:
            pass
        detail = err_body
        try:
            parsed = json.loads(err_body)
            det = parsed.get("detail")
            if isinstance(det, dict):
                detail = str(det.get("message") or err_body)
            elif det:
                detail = str(det)
        except Exception:
            pass
        raise RuntimeError(f"ElevenLabs returned HTTP {e.code}: {detail[:240]}") from e
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error reaching ElevenLabs: {e.reason}") from e

    if not raw_bytes or len(raw_bytes) < 64:
        raise RuntimeError("ElevenLabs returned empty audio data.")
    if "application/json" in ctype:
        raise RuntimeError(
            f"ElevenLabs returned JSON instead of audio: {raw_bytes.decode('utf-8', errors='ignore')[:240]}"
        )

    actual_fmt = detect_audio_format(raw_bytes, fallback="mp3")
    return SynthesisOutput(
        audio_bytes=raw_bytes,
        audio_format=actual_fmt,
        provider="elevenlabs",
        model=eff_model,
        voice=eff_voice,
        usage={"characters": len(text)},
    )
