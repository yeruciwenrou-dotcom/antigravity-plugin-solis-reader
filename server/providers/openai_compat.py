"""OpenAI Realtime (`gpt-realtime-2.1-mini` / `gpt-realtime-2.1`) and
OpenAI-compatible `/v1/audio/speech` provider.

Zero external pip dependencies:
- Models containing `realtime` automatically use a pure-stdlib RFC 6455 TLS
  WebSocket client against `/v1/realtime?model=...` (future-proof past the
  2027-01-06 shutdown of legacy `tts-1` / `tts-1-hd` / `gpt-4o-mini-tts`),
  receiving 24 kHz mono PCM16 and wrapping into standard RIFF WAV.
- Non-realtime models (local Kokoro-FastAPI, Apple Silicon MLX-Audio,
  SiliconFlow, or custom gateways) use standard HTTP POST `/v1/audio/speech`.
"""

from __future__ import annotations

import base64
import json
import os
import socket
import struct
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from core.storage import DEFAULT_OPENAI_BASE_URL
from providers.base import (
    SynthesisOutput,
    build_ssl_context,
    detect_audio_format,
    wrap_pcm_as_wav,
)

DEFAULT_OPENAI_MODEL = "gpt-realtime-2.1-mini"
DEFAULT_OPENAI_VOICE = "marin"

LEGACY_OFFICIAL_OPENAI_TTS_MODELS = frozenset({
    "gpt-4o-mini-tts",
    "tts-1",
    "tts-1-hd",
})

OPENAI_VOICES = [
    {"id": "marin", "label": "Marin（自然清亮 · 官方首推）", "labelEn": "Marin (Natural & clear · Top pick)"},
    {"id": "cedar", "label": "Cedar（温厚沉稳 · 精读推荐）", "labelEn": "Cedar (Warm & steady · Deep reading)"},
    {"id": "coral", "label": "Coral（温和亲切 · 清晰伴读）", "labelEn": "Coral (Friendly & articulate · Companion)"},
    {"id": "sage", "label": "Sage（冷静克制 · 学术报告）", "labelEn": "Sage (Calm & composed · Academic)"},
    {"id": "shimmer", "label": "Shimmer（柔和轻盈 · 清澈女声）", "labelEn": "Shimmer (Soft & luminous · Gentle)"},
    {"id": "ballad", "label": "Ballad（抒情缓叙 · 故事质感）", "labelEn": "Ballad (Lyrical & unhurried · Stories)"},
    {"id": "verse", "label": "Verse（富有节奏 · 表达生动）", "labelEn": "Verse (Expressive & lively · Dynamic)"},
    {"id": "alloy", "label": "Alloy（中性均衡 · 通用清晰）", "labelEn": "Alloy (Balanced & neutral · All-purpose)"},
    {"id": "ash", "label": "Ash（低沉磁性 · 质感男声）", "labelEn": "Ash (Deep & textured · Baritone)"},
    {"id": "echo", "label": "Echo（稳重干练 · 平实叙事）", "labelEn": "Echo (Grounded & crisp · Narration)"},
]

OPENAI_PRESETS = [
    {
        "id": "openai",
        "label": "OpenAI 官方（gpt-realtime-2.1-mini · 推荐）",
        "labelEn": "OpenAI Realtime (gpt-realtime-2.1-mini · Recommended)",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-realtime-2.1-mini",
        "voice": "marin",
        "needsKey": True,
    },
    {
        "id": "openai-realtime-pro",
        "label": "OpenAI 旗舰（gpt-realtime-2.1 · 精读）",
        "labelEn": "OpenAI Flagship (gpt-realtime-2.1 · Studio)",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-realtime-2.1",
        "voice": "cedar",
        "needsKey": True,
    },
    {
        "id": "kokoro-local",
        "label": "本机 Kokoro-FastAPI（免 Key · 127.0.0.1:8880）",
        "labelEn": "Local Kokoro-FastAPI (Keyless · 127.0.0.1:8880)",
        "baseUrl": "http://127.0.0.1:8880/v1",
        "model": "kokoro",
        "voice": "af_heart",
        "needsKey": False,
    },
    {
        "id": "mlx-audio",
        "label": "本机 MLX-Audio（Apple Silicon · 127.0.0.1:8000）",
        "labelEn": "Local MLX-Audio (Apple Silicon · 127.0.0.1:8000)",
        "baseUrl": "http://127.0.0.1:8000/v1",
        "model": "mlx-community/Kokoro-82M-bf16",
        "voice": "af_heart",
        "needsKey": False,
    },
    {
        "id": "custom",
        "label": "自定义 OpenAI 兼容网关",
        "labelEn": "Custom OpenAI-Compatible Endpoint",
        "baseUrl": "",
        "model": "tts-1",
        "voice": "alloy",
        "needsKey": False,
    },
]

_REALTIME_NARRATOR_INSTRUCTIONS = (
    "You are an audiobook narrator reading a provided passage verbatim from start to finish. "
    "Read EVERY word and EVERY sentence inside the <text> tags aloud in its original language, "
    "including all quoted dialogue, first-person lines, titles, and punctuation pauses. "
    "Never skip quoted speech, never insert multi-second silences, and never add commentary, "
    "greetings, explanations, or read the <text> tags themselves."
)


def is_realtime_model(model: str) -> bool:
    return "realtime" in (model or "").strip().lower()


def _is_loopback(url: str) -> bool:
    try:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
        return host in ("127.0.0.1", "localhost", "::1", "0.0.0.0")
    except Exception:
        return False


def _resolve_speech_endpoint(base_url: str) -> str:
    root = (base_url or DEFAULT_OPENAI_BASE_URL).strip().rstrip("/")
    if root.endswith("/audio/speech"):
        return root
    if root.endswith("/v1"):
        return f"{root}/audio/speech"
    return f"{root}/v1/audio/speech"


def _resolve_realtime_ws_endpoint(base_url: str, model: str) -> str:
    root = (base_url or DEFAULT_OPENAI_BASE_URL).strip().rstrip("/")
    parsed = urllib.parse.urlparse(root)
    scheme = parsed.scheme.lower()
    if scheme == "https":
        ws_scheme = "wss"
    elif scheme == "http":
        ws_scheme = "ws"
    elif scheme in ("wss", "ws"):
        ws_scheme = scheme
    else:
        ws_scheme = "wss"

    path = parsed.path.rstrip("/")
    if path.endswith("/audio/speech"):
        path = path[: -len("/audio/speech")] + "/realtime"
    elif path.endswith("/realtime"):
        pass
    elif path.endswith("/v1"):
        path = f"{path}/realtime"
    elif not path:
        path = "/v1/realtime"
    else:
        path = f"{path}/realtime"

    qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    if "model" not in qs:
        qs["model"] = [model]
    query = urllib.parse.urlencode([(k, v) for k, vals in qs.items() for v in vals])
    return urllib.parse.urlunparse((ws_scheme, parsed.netloc, path, "", query, ""))


def _ws_encode_frame(opcode: int, payload: bytes) -> bytes:
    mask = os.urandom(4)
    hdr = bytearray([0x80 | (opcode & 0x0F)])
    n = len(payload)
    if n < 126:
        hdr.append(0x80 | n)
    elif n < 65536:
        hdr.extend([0x80 | 126, (n >> 8) & 0xFF, n & 0xFF])
    else:
        hdr.extend([0x80 | 127] + list(struct.pack("!Q", n)))
    hdr.extend(mask)
    masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
    return bytes(hdr) + masked


def _synthesize_openai_realtime(
    text: str,
    *,
    api_key: str,
    base_url: str,
    model: str,
    voice: str,
) -> SynthesisOutput:
    ws_url = _resolve_realtime_ws_endpoint(base_url, model)
    parsed = urllib.parse.urlparse(ws_url)
    host = parsed.hostname or "api.openai.com"
    is_tls = parsed.scheme.lower() == "wss"
    default_port = 443 if is_tls else 80
    port = parsed.port or default_port
    path_with_query = parsed.path + (f"?{parsed.query}" if parsed.query else "")
    host_lit = f"[{host}]" if ":" in host else host
    host_header = host_lit if port == default_port else f"{host_lit}:{port}"
    if api_key and ("\r" in api_key or "\n" in api_key):
        raise ValueError("OpenAI API key must not contain newline characters.")

    try:
        raw_sock = socket.create_connection((host, port), timeout=30)
    except OSError as exc:
        raise RuntimeError(f"Network error connecting to OpenAI Realtime {host}:{port}: {exc}") from exc

    sock: Any = raw_sock
    try:
        if is_tls:
            ssl_ctx = build_ssl_context()
            sock = ssl_ctx.wrap_socket(raw_sock, server_hostname=host)
        sock.settimeout(45)

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        req_lines = [
            f"GET {path_with_query} HTTP/1.1",
            f"Host: {host_header}",
            "Upgrade: websocket",
            "Connection: Upgrade",
            f"Sec-WebSocket-Key: {ws_key}",
            "Sec-WebSocket-Version: 13",
        ]
        if api_key:
            req_lines.append(f"Authorization: Bearer {api_key}")
        sock.sendall(("\r\n".join(req_lines) + "\r\n\r\n").encode("utf-8"))

        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                raise RuntimeError("OpenAI Realtime WebSocket handshake closed unexpectedly.")
            buf += chunk
        head_bytes, buf = buf.split(b"\r\n\r\n", 1)
        head_text = head_bytes.decode("utf-8", errors="replace")
        status_line = head_text.split("\r\n", 1)[0]
        if " 101 " not in status_line and not status_line.endswith(" 101"):
            extra = buf.decode("utf-8", errors="ignore")
            try:
                sock.settimeout(1.5)
                more = sock.recv(4096)
                if more:
                    extra += more.decode("utf-8", errors="ignore")
            except Exception:
                pass
            detail = extra.strip()
            try:
                parsed_err = json.loads(detail)
                if isinstance(parsed_err.get("error"), dict):
                    detail = str(parsed_err["error"].get("message") or detail)
            except Exception:
                pass
            hint = ""
            if "401" in status_line or "403" in status_line:
                hint = " (check OpenAI API key or billing/credits)"
            elif "404" in status_line:
                hint = f" (model {model} unavailable; try gpt-realtime-2.1-mini)"
            elif "429" in status_line:
                hint = " (rate limit or quota exceeded)"
            raise RuntimeError(
                f"OpenAI Realtime handshake failed ({status_line}){hint}: {detail[:240]}"
            )

        def send_json(obj: dict[str, Any]) -> None:
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            sock.sendall(_ws_encode_frame(0x1, data))

        def read_exact(n: int) -> bytes:
            nonlocal buf
            while len(buf) < n:
                c = sock.recv(65536)
                if not c:
                    raise EOFError("OpenAI Realtime connection closed before audio completed.")
                buf += c
            res, buf = buf[:n], buf[n:]
            return res

        def recv_event() -> dict[str, Any] | None:
            frag_opcode: int | None = None
            frag_chunks: list[bytes] = []
            while True:
                b1, b2 = read_exact(2)
                fin = bool(b1 & 0x80)
                op = b1 & 0x0F
                masked = bool(b2 & 0x80)
                n = b2 & 0x7F
                if n == 126:
                    n = struct.unpack("!H", read_exact(2))[0]
                elif n == 127:
                    n = struct.unpack("!Q", read_exact(8))[0]
                mask_key = read_exact(4) if masked else b""
                payload = read_exact(n)
                if masked:
                    payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

                if op == 0x9:  # Ping -> Pong
                    sock.sendall(_ws_encode_frame(0xA, payload[:125]))
                    continue
                if op == 0xA:  # Pong
                    continue
                if op == 0x8:  # Close
                    return None

                if op != 0x0:
                    frag_opcode = op
                    frag_chunks = [payload]
                else:
                    frag_chunks.append(payload)

                if fin:
                    full = b"".join(frag_chunks)
                    eff_op = frag_opcode
                    frag_opcode = None
                    frag_chunks = []
                    if eff_op == 0x1:
                        return json.loads(full.decode("utf-8"))

        # Wait for session.created (or immediate error)
        first = recv_event()
        if first and first.get("type") == "error":
            err_msg = (first.get("error") or {}).get("message") or str(first)
            raise RuntimeError(f"OpenAI Realtime initialization error: {err_msg}")

        send_json(
            {
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "output_modalities": ["audio"],
                    "instructions": _REALTIME_NARRATOR_INSTRUCTIONS,
                    "audio": {
                        "output": {
                            "format": {"type": "audio/pcm", "rate": 24000},
                            "voice": voice,
                        }
                    },
                },
            }
        )
        send_json(
            {
                "type": "conversation.item.create",
                "item": {
                    "type": "message",
                    "role": "user",
                    "content": [{"type": "input_text", "text": f"<text>\n{text}\n</text>"}],
                },
            }
        )
        send_json(
            {
                "type": "response.create",
                "response": {"output_modalities": ["audio"]},
            }
        )

        pcm_chunks: list[bytes] = []
        usage: dict[str, Any] = {"endpoint": ws_url, "characters": len(text)}
        while True:
            ev = recv_event()
            if ev is None:
                break
            et = ev.get("type", "")
            if et == "error":
                err_msg = (ev.get("error") or {}).get("message") or str(ev)
                raise RuntimeError(f"OpenAI Realtime error: {err_msg[:260]}")
            elif et in ("response.output_audio.delta", "response.audio.delta"):
                delta = ev.get("delta") or ""
                if delta:
                    try:
                        pcm_chunks.append(base64.b64decode(delta))
                    except Exception as exc:
                        raise RuntimeError(f"OpenAI Realtime returned invalid base64 audio delta: {exc}") from exc
            elif et == "response.done":
                resp_obj = ev.get("response") or {}
                if isinstance(resp_obj.get("usage"), dict):
                    usage["realtimeUsage"] = resp_obj["usage"]
                status = resp_obj.get("status")
                if status and status != "completed":
                    raise RuntimeError(
                        f"OpenAI Realtime stream ended abnormally (status={status}): {str(resp_obj.get('status_details') or '')[:220]}"
                    )
                break

        try:
            sock.sendall(_ws_encode_frame(0x8, b""))
        except Exception:
            pass

        pcm = b"".join(pcm_chunks)
        if len(pcm) < 64:
            raise RuntimeError("OpenAI Realtime returned no valid audio frames.")

        wav_bytes = wrap_pcm_as_wav(pcm, sample_rate=24000, channels=1, sampwidth=2)
        return SynthesisOutput(
            audio_bytes=wav_bytes,
            audio_format="wav",
            provider="openai_compat",
            model=model,
            voice=voice,
            usage=usage,
        )
    finally:
        try:
            sock.close()
        except Exception:
            pass


def synthesize_openai_compat(
    text: str,
    *,
    api_key: str,
    base_url: str,
    model: str,
    voice: str,
    fmt: str = "mp3",
) -> SynthesisOutput:
    eff_model = (model or DEFAULT_OPENAI_MODEL).strip()
    eff_voice = (voice or DEFAULT_OPENAI_VOICE).strip()

    if is_realtime_model(eff_model):
        if not api_key and not _is_loopback(base_url or DEFAULT_OPENAI_BASE_URL):
            raise ValueError(
                "OpenAI API key not configured (optional for local 127.0.0.1 servers)."
            )
        return _synthesize_openai_realtime(
            text,
            api_key=api_key,
            base_url=base_url or DEFAULT_OPENAI_BASE_URL,
            model=eff_model,
            voice=eff_voice,
        )

    endpoint = _resolve_speech_endpoint(base_url)
    if not api_key and not _is_loopback(endpoint):
        raise ValueError(
            "OpenAI-compatible API key not configured (optional for local 127.0.0.1 / localhost servers such as Kokoro)."
        )

    eff_fmt = (fmt or "mp3").strip().lower()
    if eff_fmt not in ("mp3", "wav", "opus", "aac", "flac"):
        eff_fmt = "mp3"

    payload: dict[str, Any] = {
        "model": eff_model,
        "input": text,
        "voice": eff_voice,
        "response_format": eff_fmt,
    }
    headers = {
        "Content-Type": "application/json",
        "Accept": "audio/mpeg, audio/wav, audio/ogg, application/octet-stream, */*",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers=headers,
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
            err = parsed.get("error")
            if isinstance(err, dict):
                detail = str(err.get("message") or err_body)
            elif parsed.get("detail"):
                detail = str(parsed.get("detail"))
        except Exception:
            pass
        raise RuntimeError(f"OpenAI-compatible TTS returned HTTP {e.code}: {detail[:260]}") from e
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error reaching TTS endpoint {endpoint}: {e.reason}") from e

    if not raw_bytes or len(raw_bytes) < 64:
        raise RuntimeError(f"TTS endpoint returned empty audio ({endpoint}).")
    if ctype.startswith("text/") or "json" in ctype or "xml" in ctype:
        raise RuntimeError("The speech service returned a document instead of audio.")

    actual_fmt = detect_audio_format(raw_bytes, eff_fmt)
    return SynthesisOutput(
        audio_bytes=raw_bytes,
        audio_format=actual_fmt,
        provider="openai_compat",
        model=eff_model,
        voice=eff_voice,
        usage={"endpoint": endpoint, "characters": len(text)},
    )
