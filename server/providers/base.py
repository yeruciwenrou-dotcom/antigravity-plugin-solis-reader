"""TTS provider abstraction and shared helpers."""

from __future__ import annotations

import hashlib
import io
import os
import ssl
import wave
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any

from core.audio_formats import valid_audio  # Re-export for provider callers.
from core.text_clean import CLEAN_VERSION


@dataclass
class SynthesisOutput:
    audio_bytes: bytes
    audio_format: str
    provider: str
    model: str
    voice: str
    usage: dict[str, Any] = field(default_factory=dict)


@lru_cache(maxsize=1)
def build_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    stats = ctx.cert_store_stats()
    if stats.get("x509_ca", 0) < 10:
        for ca_file in (
            "/etc/ssl/cert.pem",
            "/private/etc/ssl/cert.pem",
            "/opt/homebrew/etc/openssl@3/cert.pem",
            "/etc/ssl/certs/ca-certificates.crt",
            "/etc/pki/tls/certs/ca-bundle.crt",
        ):
            if os.path.exists(ca_file):
                ctx.load_verify_locations(cafile=ca_file)
                break
    return ctx


def mime_for_format(fmt: str) -> str:
    f = (fmt or "mp3").lower()
    if f == "wav":
        return "audio/wav"
    if f in ("opus", "ogg"):
        return "audio/ogg"
    if f == "aac":
        return "audio/aac"
    if f == "flac":
        return "audio/flac"
    if f == "pcm":
        return "audio/pcm"
    return "audio/mpeg"


def detect_audio_format(raw: bytes, fallback: str = "mp3") -> str:
    if len(raw) >= 4:
        if raw[:4] == b"RIFF":
            return "wav"
        if raw[:4] == b"OggS":
            return "ogg"
        if raw[:4] == b"fLaC":
            return "flac"
        if raw[:3] == b"ID3" or raw[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
            return "mp3"
    return (fallback or "mp3").lower()


def wrap_pcm_as_wav(
    pcm_bytes: bytes,
    *,
    sample_rate: int = 24000,
    channels: int = 1,
    sampwidth: int = 2,
) -> bytes:
    """Wrap raw signed little-endian PCM bytes in a standard RIFF WAV container."""
    frame_size = max(1, channels * sampwidth)
    usable = len(pcm_bytes) - (len(pcm_bytes) % frame_size)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes[:usable])
    return buf.getvalue()


def make_cache_key(
    *,
    provider: str,
    model: str,
    voice: str,
    lang: str,
    rate_key: str,
    fmt: str,
    text: str,
    clean_version: str = CLEAN_VERSION,
) -> str:
    payload = f"{provider}|{model}|{voice}|{lang}|{rate_key}|{fmt}|{clean_version}|{text}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]
