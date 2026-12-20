"""Zero-dependency Google Gemini TTS provider (REST generateContent with AUDIO modality).

Accepts a Google AI Studio API key.
Wraps raw 24 kHz 16-bit PCM responses into standard RIFF/WAVE bytes using Python's `wave` module.
"""

from __future__ import annotations

import base64
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from providers.base import SynthesisOutput, build_ssl_context, detect_audio_format, wrap_pcm_as_wav

DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com"
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash-tts"
DEFAULT_GEMINI_VOICE = "Aoede"

# Preview models scheduled for shutdown on 2026-12-18 (auto-migrated cleanly on load)
LEGACY_GEMINI_TTS_MODELS = frozenset({
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-pro-preview-tts",
    "gemini-3.1-flash-tts-preview",
})

GEMINI_MODELS = [
    {"id": "gemini-3.8-flash-tts", "label": "Gemini 3.8 Flash TTS（旗舰推荐 · 出版级表现力）", "labelEn": "Gemini 3.8 Flash TTS (Flagship · Expressive)"},
    {"id": "gemini-3.8-flash-lite-tts", "label": "Gemini 3.8 Flash-Lite TTS（超快低耗 · 高吞吐伴读）", "labelEn": "Gemini 3.8 Flash-Lite TTS (Ultra-Fast · Low Cost)"},
]

GEMINI_VOICES = [
    {"id": "Aoede", "label": "Aoede（柔和轻盈 · 推荐伴读）", "labelEn": "Aoede (Soft & airy · Recommended)"},
    {"id": "Kore", "label": "Kore（清澈知性 · 利落清晰）", "labelEn": "Kore (Crisp & thoughtful)"},
    {"id": "Leda", "label": "Leda（温润清晰 · 青年女声）", "labelEn": "Leda (Warm & clear · Youthful)"},
    {"id": "Zephyr", "label": "Zephyr（清朗自然 · 轻快流畅）", "labelEn": "Zephyr (Bright & breezy · Fluid)"},
    {"id": "Callirrhoe", "label": "Callirrhoe（舒展柔和 · 故事朗读）", "labelEn": "Callirrhoe (Unrushed & gentle · Storytelling)"},
    {"id": "Autonoe", "label": "Autonoe（明晰温暖 · 通用中英）", "labelEn": "Autonoe (Warm & articulate · All-purpose)"},
    {"id": "Puck", "label": "Puck（明亮灵动 · 播客节奏）", "labelEn": "Puck (Lively & conversational · Podcast)"},
    {"id": "Charon", "label": "Charon（沉稳低音 · 学术讲读）", "labelEn": "Charon (Deep & steady · Academic)"},
    {"id": "Fenrir", "label": "Fenrir（浑厚克制 · 叙事质感）", "labelEn": "Fenrir (Resonant & measured · Narrative)"},
    {"id": "Orus", "label": "Orus（坚定干练 · 报告精读）", "labelEn": "Orus (Firm & crisp · Briefings)"},
]

GEMINI_STYLES = [
    {"id": "", "label": "自然原声（默认）", "labelEn": "Natural (Default)", "style": ""},
    {
        "id": "warm_night",
        "label": "深夜轻缓（温柔安静、舒缓呼吸感）",
        "labelEn": "Late Night (Warm, quiet, unhurried)",
        "style": "calm, warm, gentle, unhurried late-night companion",
    },
    {
        "id": "crisp_study",
        "label": "专注学术（清晰克制、准确停顿）",
        "labelEn": "Study Focus (Clear, measured pacing)",
        "style": "clear, calm, thoughtful study narrator with measured pacing",
    },
    {
        "id": "podcast",
        "label": "播客明快（自然松弛、有节奏感）",
        "labelEn": "Podcast (Natural, engaging rhythm)",
        "style": "natural, engaging, well-paced conversational podcast host",
    },
]

_STYLE_METADATA = {item["id"]: item["style"] for item in GEMINI_STYLES}


def _resolve_gemini_endpoint(base_url: str, model: str) -> str:
    root = (base_url or DEFAULT_GEMINI_BASE_URL).strip().rstrip("/")
    eff_model = (model or DEFAULT_GEMINI_MODEL).strip()
    if eff_model.startswith("models/"):
        eff_model = eff_model[len("models/") :]
    if ":generateContent" in root:
        return root
    if root.endswith("/v1beta") or root.endswith("/v1"):
        return f"{root}/models/{urllib.parse.quote(eff_model, safe='.-_')}:generateContent"
    return f"{root}/v1beta/models/{urllib.parse.quote(eff_model, safe='.-_')}:generateContent"


def _parse_pcm_params(mime_type: str) -> tuple[int, int, int]:
    """Parse sample_rate, channels, sample_width from e.g. `audio/L16;codec=pcm;rate=24000`."""
    mt = (mime_type or "").lower()
    sr = 24000
    channels = 1
    sampwidth = 2
    m_rate = re.search(r"rate=(\d+)", mt)
    if m_rate:
        try:
            parsed = int(m_rate.group(1))
            if 8000 <= parsed <= 96000:
                sr = parsed
        except ValueError:
            pass
    m_ch = re.search(r"channels?=(\d+)", mt)
    if m_ch:
        try:
            parsed_ch = int(m_ch.group(1))
            if parsed_ch in (1, 2):
                channels = parsed_ch
        except ValueError:
            pass
    if "l24" in mt:
        sampwidth = 3
    elif "l8" in mt:
        sampwidth = 1
    return sr, channels, sampwidth


def _extract_inline_audio(resp_json: dict[str, Any]) -> tuple[bytes, str]:
    candidates = resp_json.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        fb = resp_json.get("promptFeedback") or {}
        reason = fb.get("blockReason") or "no candidates returned"
        raise RuntimeError(f"Gemini TTS returned no audio candidates ({reason}).")

    for cand in candidates:
        content = cand.get("content") if isinstance(cand, dict) else None
        parts = content.get("parts") if isinstance(content, dict) else None
        if not isinstance(parts, list):
            continue
        for part in parts:
            if not isinstance(part, dict):
                continue
            inline = part.get("inlineData") or part.get("inline_data")
            if isinstance(inline, dict) and inline.get("data"):
                b64_data = str(inline["data"]).strip()
                mime = str(inline.get("mimeType") or inline.get("mime_type") or "audio/L16;codec=pcm;rate=24000")
                try:
                    raw = base64.b64decode(b64_data)
                except Exception as exc:
                    raise RuntimeError(f"Failed to decode Gemini TTS Base64 audio: {exc}") from exc
                if raw:
                    return raw, mime

    finish = candidates[0].get("finishReason") if isinstance(candidates[0], dict) else ""
    raise RuntimeError(f"Gemini TTS response contained no audio data (finishReason={finish or 'unknown'}).")


def synthesize_gemini_tts(
    text: str,
    *,
    api_key: str,
    base_url: str = DEFAULT_GEMINI_BASE_URL,
    model: str = DEFAULT_GEMINI_MODEL,
    voice: str = DEFAULT_GEMINI_VOICE,
    style: str = "",
) -> SynthesisOutput:
    key = (api_key or "").strip()
    if not key:
        raise ValueError(
            "Gemini API key not configured. Create a key in Google AI Studio (aistudio.google.com/apikey), then paste it in Settings or set GEMINI_API_KEY."
        )

    eff_model = (model or DEFAULT_GEMINI_MODEL).strip()
    eff_voice = (voice or DEFAULT_GEMINI_VOICE).strip()
    eff_style = (style or "").strip()
    style_desc = _STYLE_METADATA.get(eff_style, "")

    # Gemini 3.8+ TTS treats `parts[].text` as a strict verbatim transcript and
    # reads structured `speechMetadata.style` for delivery control without ever
    # speaking stage directions aloud.
    part_obj: dict[str, Any] = {"text": text}
    if style_desc:
        part_obj["speechMetadata"] = {"style": style_desc}

    endpoint = _resolve_gemini_endpoint(base_url, eff_model)
    payload: dict[str, Any] = {
        "contents": [{"role": "user", "parts": [part_obj]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {
                        "voiceName": eff_voice,
                    }
                }
            },
        },
    }

    # Always pass key in header `x-goog-api-key` rather than URL query string
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": key,
        },
    )
    ssl_ctx = build_ssl_context() if endpoint.startswith("https://") else None

    try:
        for header in list(req.headers):
            if header.lower() in {"authorization", "x-goog-api-key", "xi-api-key"}:
                req.add_unredirected_header(header, req.headers.pop(header))
        with urllib.request.urlopen(req, timeout=60, context=ssl_ctx) as resp:
            raw_json = resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", errors="ignore")
        except Exception:
            pass
        detail = err_body
        try:
            parsed = json.loads(err_body)
            err_obj = parsed.get("error")
            if isinstance(err_obj, dict):
                detail = str(err_obj.get("message") or err_body)
        except Exception:
            pass
        if e.code in (401, 403):
            raise RuntimeError("Invalid or unauthorized Gemini API key (HTTP 401/403). Check your key in Settings.") from e
        if e.code == 404:
            raise RuntimeError(f"Gemini model {eff_model} is unavailable (HTTP 404). Try 3.8 Flash or 3.8 Lite.") from e
        if e.code == 429:
            raise RuntimeError("Gemini rate limit reached (HTTP 429). Wait briefly, try 3.8 Lite, or switch voice engines.") from e
        short_detail = detail.strip().splitlines()[0][:140] if detail else ""
        raise RuntimeError(f"Gemini TTS request failed (HTTP {e.code}){(': ' + short_detail) if short_detail else ''}") from e
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error reaching Gemini TTS: {e.reason}") from e

    try:
        data = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Gemini TTS returned invalid JSON: {raw_json[:200]}") from exc

    audio_raw, mime_type = _extract_inline_audio(data)
    detected = detect_audio_format(audio_raw, fallback="pcm")
    if detected in ("wav", "mp3", "ogg", "flac"):
        out_bytes = audio_raw
        out_fmt = detected
    else:
        sr, ch, sw = _parse_pcm_params(mime_type)
        out_bytes = wrap_pcm_as_wav(audio_raw, sample_rate=sr, channels=ch, sampwidth=sw)
        out_fmt = "wav"

    usage_meta = data.get("usageMetadata") if isinstance(data.get("usageMetadata"), dict) else {}
    return SynthesisOutput(
        audio_bytes=out_bytes,
        audio_format=out_fmt,
        provider="gemini",
        model=eff_model,
        voice=eff_voice,
        usage={
            "characters": len(text),
            "style": eff_style,
            "mimeType": mime_type,
            "promptTokenCount": usage_meta.get("promptTokenCount"),
            "candidatesTokenCount": usage_meta.get("candidatesTokenCount"),
        },
    )
