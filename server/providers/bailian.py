"""Alibaba Cloud Bailian (DashScope Qwen-Audio TTS) provider."""

from __future__ import annotations

import base64
import ipaddress
import json
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import urlsplit

from core.storage import PUBLIC_DASHSCOPE_BASE_URL
from providers.base import SynthesisOutput, build_ssl_context, detect_audio_format


def _validate_audio_download_url(audio_url: str, endpoint: str) -> str:
    """Validate a DashScope presigned audio download URL (allows signed query params, blocks SSRF)."""
    cleaned = audio_url.strip()
    parsed = urlsplit(cleaned)
    host = (parsed.hostname or "").lower()
    if not host or parsed.username is not None or parsed.password is not None or parsed.fragment or "\\" in cleaned:
        raise ValueError("Audio URL must not contain credentials, fragments or backslashes.")
    if parsed.scheme not in {"https", "http"}:
        raise ValueError("Audio URL must use HTTP or HTTPS.")
    ep = urlsplit(endpoint)
    ep_host = (ep.hostname or "").lower()
    if parsed.scheme == "http":
        allowed_http = (
            host == ep_host
            or host.endswith(".aliyuncs.com")
            or (host in {"localhost", "127.0.0.1", "::1"} and ep_host in {"localhost", "127.0.0.1", "::1"})
        )
        if not allowed_http:
            raise ValueError("Audio URL must use HTTPS (or official Alibaba Cloud OSS).")
    if host != ep_host:
        if host == "localhost":
            raise ValueError("Audio URL must not target localhost from a remote endpoint.")
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                raise ValueError("Audio URL must not target a private or loopback IP.")
        except ValueError as ip_err:
            if "Audio URL" in str(ip_err):
                raise
    return cleaned


class _SafeAudioRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Validate every HTTP redirect hop against SSRF rules (max 5 hops)."""

    max_redirections = 5

    def __init__(self, endpoint: str) -> None:
        super().__init__()
        self._endpoint = endpoint

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        try:
            safe_next = _validate_audio_download_url(newurl, self._endpoint)
        except ValueError as exc:
            raise urllib.error.HTTPError(
                newurl, code, f"Unsafe audio redirect target: {exc}", headers, fp
            ) from exc
        return super().redirect_request(req, fp, code, msg, headers, safe_next)

BAILIAN_MODELS = [
    {
        "id": "qwen-audio-3.1-tts-flash",
        "label": "3.1 Flash（高性价比 · 流畅自然）",
        "labelEn": "3.1 Flash (Fast · Natural)",
        "short": "Flash",
    },
    {
        "id": "qwen-audio-3.1-tts-plus",
        "label": "3.1 Plus（旗舰音质）",
        "labelEn": "3.1 Plus (Flagship Fidelity)",
        "short": "Plus",
    },
    {
        "id": "qwen-audio-3.1-tts-next",
        "label": "3.1 Next（音频创作）",
        "labelEn": "3.1 Next (Creative Audio)",
        "short": "Next",
    },
]

BAILIAN_VOICES = [
    {"id": "longanlingxin_v3.1", "label": "龙安灵心（默认 · 知心温暖女声）", "labelEn": "Lingxin (Default · Warm & gentle)"},
    {"id": "longanfengyue_v3.1", "label": "龙安风悦（温润叙事女声）", "labelEn": "Fengyue (Smooth & narrative)"},
    {"id": "longanya_v3.1", "label": "龙安雅（高雅气质女声）", "labelEn": "Ya (Poised & elegant)"},
    {"id": "longanhuan_v3.1", "label": "龙安欢（明快元气女声）", "labelEn": "Huan (Bright & lively)"},
    {"id": "longanlingxi_v3.1", "label": "龙安灵希（清亮播报女声）", "labelEn": "Lingxi (Crisp broadcast)"},
    {"id": "longanyang", "label": "龙安洋（阳光男声）", "labelEn": "Yang (Warm male voice)"},
]

BAILIAN_LANGUAGES = [
    {"id": "", "label": "默认（中文普通话）", "labelEn": "Default (Mandarin)"},
    {"id": "zh", "label": "中文（显式 zh）", "labelEn": "Chinese (zh)"},
    {"id": "en", "label": "英文（en）", "labelEn": "English (en)"},
    {"id": "yue", "label": "粤语", "labelEn": "Cantonese"},
    {"id": "sichuan", "label": "四川话", "labelEn": "Sichuanese"},
    {"id": "shanghai", "label": "上海话", "labelEn": "Shanghainese"},
    {"id": "dongbei", "label": "东北话", "labelEn": "Northeastern Mandarin"},
    {"id": "shaanxi", "label": "陕西话", "labelEn": "Shaanxi Dialect"},
]


def synthesize_bailian(
    text: str,
    *,
    api_key: str,
    base_url: str,
    model: str,
    voice: str,
    language_hint: str = "",
    fmt: str = "mp3",
    sample_rate: int = 24000,
) -> SynthesisOutput:
    if not api_key:
        raise ValueError("Alibaba Bailian API key not configured. Paste it in Settings or switch to keyless System Voice.")

    root = (base_url or PUBLIC_DASHSCOPE_BASE_URL).strip().rstrip("/")
    if root.endswith("/SpeechSynthesizer") or root.endswith("/generation"):
        endpoint = root
    else:
        endpoint = f"{root}/api/v1/services/audio/tts/SpeechSynthesizer"

    input_obj: dict[str, Any] = {
        "text": text,
        "voice": voice,
        "format": fmt,
        "sample_rate": sample_rate,
    }
    if language_hint and language_hint not in ("auto", ""):
        input_obj["language_hints"] = [language_hint]

    body = json.dumps({"model": model, "input": input_obj}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json, audio/mpeg, audio/wav, */*",
        },
    )
    ssl_ctx = build_ssl_context()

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
            code = parsed.get("code") or parsed.get("error", {}).get("code") or ""
            msg = parsed.get("message") or parsed.get("error", {}).get("message") or err_body
            detail = f"{code}: {msg}" if code else str(msg)
        except Exception:
            pass
        raise RuntimeError(f"Bailian TTS returned HTTP {e.code}: {detail[:260]}") from e
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error reaching Bailian TTS: {e.reason}") from e

    if ctype.startswith("audio/") or ctype.startswith("application/octet-stream"):
        actual_fmt = detect_audio_format(
            raw_bytes,
            "wav" if "wav" in ctype else ("mp3" if "mpeg" in ctype else fmt),
        )
        return SynthesisOutput(raw_bytes, actual_fmt, "bailian", model, voice, {"endpoint": endpoint})

    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception as e:
        raise RuntimeError(f"Failed to parse Bailian response (Content-Type={ctype}, bytes={len(raw_bytes)}).") from e

    if data.get("code") and not data.get("output"):
        raise RuntimeError(f"Bailian error {data.get('code')}: {data.get('message', '')}")

    output = data.get("output") or {}
    audio_obj = output.get("audio") or {}
    usage = data.get("usage") or {}
    if data.get("request_id"):
        usage["request_id"] = data["request_id"]

    b64_data = audio_obj.get("data")
    if isinstance(b64_data, str) and len(b64_data) > 32:
        try:
            audio_bytes = base64.b64decode(b64_data)
        except Exception as e:
            raise RuntimeError(f"Bailian returned invalid base64 audio data: {e}") from e
        return SynthesisOutput(
            audio_bytes, detect_audio_format(audio_bytes, fmt), "bailian", model, voice, usage
        )

    audio_url = audio_obj.get("url")
    if isinstance(audio_url, str) and audio_url.startswith("http"):
        try:
            safe_audio_url = _validate_audio_download_url(audio_url, endpoint)
        except ValueError as e:
            raise RuntimeError(f"Bailian returned an unsafe audio URL: {e}") from e
        dl_req = urllib.request.Request(safe_audio_url, method="GET")
        opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl_ctx),
            _SafeAudioRedirectHandler(endpoint),
        )
        try:
            with opener.open(dl_req, timeout=30) as aresp:
                audio_bytes = aresp.read(32 * 1024 * 1024 + 1)
                if len(audio_bytes) > 32 * 1024 * 1024:
                    raise RuntimeError("Bailian synthesized audio exceeds 32 MB limit.")
                actype = (aresp.headers.get("Content-Type") or "").lower()
        except Exception as e:
            raise RuntimeError(f"Failed to download Bailian synthesized audio: {e}") from e
        hint = "wav" if (".wav" in audio_url.lower() or "wav" in actype) else fmt
        return SynthesisOutput(
            audio_bytes, detect_audio_format(audio_bytes, hint), "bailian", model, voice, usage
        )

    raise RuntimeError(f"Bailian returned no audio data: {json.dumps(data, ensure_ascii=False)[:260]}")
