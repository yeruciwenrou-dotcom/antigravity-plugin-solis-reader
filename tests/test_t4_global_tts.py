"""Unit tests for T4: Google Gemini TTS, ElevenLabs, bilingual LaTeX/voice, and Agent setup."""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

import mcp_server  # noqa: E402
from core.exporter import export_reply_audio  # noqa: E402
from core.storage import CacheIndex, get_public_config, load_config, save_config  # noqa: E402
from core.text_clean import clean_text_for_speech, detect_speech_language  # noqa: E402
from providers.elevenlabs import synthesize_elevenlabs  # noqa: E402
from providers.gemini_tts import (  # noqa: E402
    _resolve_gemini_endpoint,
    synthesize_gemini_tts,
    wrap_pcm_as_wav,
)
from providers.local_say import local_engine_voice, resolve_local_voice  # noqa: E402
from providers.registry import cache_key_for_text, resolve_effective_params, synthesize_chunk  # noqa: E402


class _FakeHTTPResponse:
    def __init__(self, body: bytes, content_type: str = "application/json") -> None:
        self._body = body
        self.headers = {"Content-Type": content_type}

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> "_FakeHTTPResponse":
        return self

    def __exit__(self, *args: object) -> bool:
        return False


class TestT4GlobalTTS(unittest.TestCase):
    def test_gemini_endpoint_and_pcm_to_wav_wrapping(self) -> None:
        self.assertEqual(
            _resolve_gemini_endpoint("https://generativelanguage.googleapis.com", "gemini-3.8-flash-tts"),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent",
        )
        self.assertEqual(
            _resolve_gemini_endpoint("https://proxy.example/v1beta", "models/gemini-3.8-flash-lite-tts"),
            "https://proxy.example/v1beta/models/gemini-3.8-flash-lite-tts:generateContent",
        )

        # Synthetic 24 kHz 16-bit mono PCM (0.05s = 1200 frames = 2400 bytes)
        raw_pcm = b"\x00\x01" * 1200
        wav_bytes = wrap_pcm_as_wav(raw_pcm, sample_rate=24000, channels=1, sampwidth=2)
        self.assertTrue(wav_bytes.startswith(b"RIFF"))
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            self.assertEqual((wf.getnchannels(), wf.getsampwidth(), wf.getframerate()), (1, 2, 24000))
            self.assertEqual(wf.getnframes(), 1200)

    def test_gemini_tts_header_key_no_query_leak_and_style_prompt(self) -> None:
        pcm = b"\x10\x00" * 600
        resp_obj = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "inlineData": {
                                    "mimeType": "audio/L16;codec=pcm;rate=24000",
                                    "data": base64.b64encode(pcm).decode("ascii"),
                                }
                            }
                        ]
                    }
                }
            ],
            "usageMetadata": {"promptTokenCount": 14, "candidatesTokenCount": 42},
        }
        captured: dict[str, object] = {}

        def fake_urlopen(req, timeout=None, context=None):  # type: ignore
            captured["url"] = req.full_url
            captured["headers"] = {k.lower(): v for k, v in req.header_items()}
            captured["payload"] = json.loads(req.data.decode("utf-8"))
            return _FakeHTTPResponse(json.dumps(resp_obj).encode("utf-8"))

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            out = synthesize_gemini_tts(
                "Hello world.",
                api_key="AIzaTestSecretKey999",
                model="gemini-3.8-flash-lite-tts",
                voice="Aoede",
                style="warm_night",
            )

        self.assertNotIn("key=", str(captured["url"]))
        self.assertNotIn("AIzaTestSecretKey999", str(captured["url"]))
        self.assertEqual(captured["headers"]["x-goog-api-key"], "AIzaTestSecretKey999")  # type: ignore
        payload = captured["payload"]
        self.assertEqual(payload["generationConfig"]["responseModalities"], ["AUDIO"])  # type: ignore
        self.assertEqual(
            payload["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"],  # type: ignore
            "Aoede",
        )
        part0 = payload["contents"][0]["parts"][0]  # type: ignore
        self.assertEqual(part0["text"], "Hello world.")
        self.assertIn("late-night", part0["speechMetadata"]["style"])
        self.assertEqual(out.audio_format, "wav")
        self.assertTrue(out.audio_bytes.startswith(b"RIFF"))

    def test_gemini_cache_key_isolation_and_zero_cost_wav_export(self) -> None:
        cfg_plain = {"provider": "gemini", "geminiModel": "gemini-3.8-flash-tts", "geminiVoice": "Kore", "geminiStyle": "", "rate": 1.0}
        cfg_warm = {**cfg_plain, "geminiStyle": "warm_night"}
        cfg_fast = {**cfg_plain, "rate": 1.5}
        self.assertNotEqual(
            cache_key_for_text(cfg_plain, "Good evening."),
            cache_key_for_text(cfg_warm, "Good evening."),
        )
        # Client-side playbackRate must NOT invalidate cloud Gemini cache key
        self.assertEqual(
            cache_key_for_text(cfg_plain, "Good evening."),
            cache_key_for_text(cfg_fast, "Good evening."),
        )

        # Verify end-to-end cache + zero-spend WAV stitching export for Gemini TTS
        pcm = b"\x05\x00" * 480
        resp_obj = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "inlineData": {
                                    "mimeType": "audio/L16;codec=pcm;rate=24000",
                                    "data": base64.b64encode(pcm).decode("ascii"),
                                }
                            }
                        ]
                    }
                }
            ]
        }
        calls = 0

        def fake_urlopen(req, timeout=None, context=None):  # type: ignore
            nonlocal calls
            calls += 1
            return _FakeHTTPResponse(json.dumps(resp_obj).encode("utf-8"))

        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            out_dir = d / "exports"
            save_config(d, {"provider": "gemini", "geminiApiKey": "AIzaDemoKey123456", "exportDir": str(out_dir)})
            cidx = CacheIndex(d)
            with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
                p1 = "First paragraph of the research note explaining the finite-data reference certification procedure in clear detail for overnight study playback."
                p2 = "Second paragraph of the research note comparing two quantum state preparations and verifying all cached segments export cleanly without extra API calls."
                r1 = synthesize_chunk(d, p1, cache_index=cidx)
                r2 = synthesize_chunk(d, p2, cache_index=cidx)
                self.assertFalse(r1["cached"])
                self.assertFalse(r2["cached"])
                self.assertEqual(calls, 2)

                # Export using cached chunks should require zero extra API calls
                full_text = f"{p1}\n\n{p2}"
                exp = export_reply_audio(
                    d,
                    text=full_text,
                    title="GeminiPodcast",
                    already_clean=True,
                    synthesize_missing=False,
                    cache_index=cidx,
                )
                self.assertTrue(exp["ok"], msg=str(exp))
                self.assertEqual(exp["format"], "wav")
                self.assertEqual(exp["synthesizedChunks"], 0)
                self.assertEqual(calls, 2)
                with wave.open(exp["filePath"], "rb") as wf:
                    self.assertEqual(wf.getnframes(), 960)

    def test_elevenlabs_synthesis_request(self) -> None:
        fake_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\xff\xfb\x90\x00" + (b"\x00" * 120)
        captured: dict[str, object] = {}

        def fake_urlopen(req, timeout=None, context=None):  # type: ignore
            captured["url"] = req.full_url
            captured["headers"] = {k.lower(): v for k, v in req.header_items()}
            captured["payload"] = json.loads(req.data.decode("utf-8"))
            return _FakeHTTPResponse(fake_mp3, content_type="audio/mpeg")

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            out = synthesize_elevenlabs(
                "Testing ElevenLabs voice.",
                api_key="sk_test_11labs_key",
                model="eleven_multilingual_v2",
                voice="EXAVITQu4vr4xnSDxMaL",
            )
        self.assertIn("/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL", str(captured["url"]))
        self.assertEqual(captured["headers"]["xi-api-key"], "sk_test_11labs_key")  # type: ignore
        self.assertEqual(captured["payload"]["model_id"], "eleven_multilingual_v2")  # type: ignore
        self.assertEqual(out.audio_format, "mp3")

    def test_env_key_detection_and_zero_disk_freeze(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "AIzaEnvDetectedKey8888"}, clear=False):
                pub = get_public_config(d)
                self.assertTrue(pub["hasGeminiApiKey"])
                self.assertEqual(pub["geminiKeySource"], "env:GEMINI_API_KEY")
                self.assertNotIn("AIzaEnvDetectedKey8888", json.dumps(pub))
                # Saving an unrelated setting must NOT freeze env key into config.json
                save_config(d, {"rate": 1.25})
                raw_disk = json.loads((d / "config.json").read_text(encoding="utf-8"))
                self.assertEqual(raw_disk.get("geminiApiKey"), "")

    def test_configure_voice_reader_and_open_settings_mcp_tools(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            old_dir, old_idx = mcp_server.DATA_DIR, mcp_server.CACHE_INDEX
            mcp_server.DATA_DIR = d
            mcp_server.CACHE_INDEX = CacheIndex(d)
            try:
                with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "AIzaEnvTest00001111"}, clear=False):
                    st = mcp_server._handle_tool_call("configure_voice_reader", {"action": "status"})
                    sc = st["structuredContent"]
                    self.assertTrue(sc["hasGeminiApiKey"])
                    self.assertEqual(sc["geminiKeySource"], "env:GEMINI_API_KEY")
                    self.assertNotIn("AIzaEnvTest00001111", json.dumps(st))

                    applied = mcp_server._handle_tool_call(
                        "configure_voice_reader",
                        {"action": "apply", "provider": "gemini", "voice": "Aoede", "style": "warm_night"},
                    )
                    self.assertTrue(applied["structuredContent"]["ok"])
                    self.assertEqual(applied["structuredContent"]["config"]["provider"], "gemini")
                    self.assertEqual(applied["structuredContent"]["config"]["geminiVoice"], "Aoede")
                    self.assertEqual(applied["structuredContent"]["config"]["geminiStyle"], "warm_night")

                    opened = mcp_server._handle_tool_call(
                        "open_voice_reader",
                        {"openSettings": True, "highlightProvider": "gemini", "title": "Paper Draft"},
                    )
                    osc = opened["structuredContent"]
                    self.assertTrue(osc["initialOpenSettings"])
                    self.assertEqual(osc["initialHighlightProvider"], "gemini")
                    self.assertEqual(osc["initialTitle"], "Paper Draft")
            finally:
                mcp_server.DATA_DIR = old_dir
                mcp_server.CACHE_INDEX = old_idx

    def test_bilingual_latex_cleaning_and_auto_local_voice(self) -> None:
        self.assertEqual(detect_speech_language("Let $\\partial_t \\psi = -i \\hbar \\nabla^2 \\psi$."), "en")
        self.assertEqual(detect_speech_language("考虑薛定谔方程 $\\partial_t \\psi$ 与能量。"), "zh")

        en_raw = (
            "Consider $i\\hbar \\frac{\\partial}{\\partial t} \\ket{\\psi} = \\hat{H} \\ket{\\psi}$ "
            "with $\\nabla^2 \\phi \\leq 10^{-5}$.\n```python\nx = 1\n```\nDone."
        )
        en_clean = clean_text_for_speech(en_raw)
        self.assertIn("h-bar", en_clean)
        self.assertIn("partial", en_clean)
        self.assertIn("over", en_clean)
        self.assertIn("ket psi", en_clean)
        self.assertIn("del", en_clean)
        self.assertIn("less than or equal to", en_clean)
        self.assertIn("minus 5", en_clean)
        self.assertIn("(code block skipped)", en_clean)
        self.assertNotIn("分之", en_clean)
        self.assertNotIn("此处略过", en_clean)

        zh_raw = "当 $\\frac{1}{2} \\hbar \\omega \\leq 10^{-5}$ 时，满足 $\\ket{\\psi}$。"
        zh_clean = clean_text_for_speech(zh_raw)
        self.assertIn("2分之1", zh_clean)
        self.assertIn("约化普朗克常数", zh_clean)
        self.assertIn("小于等于", zh_clean)

        self.assertEqual(resolve_local_voice("auto", "Hello English world."), ("Samantha" if sys.platform == "darwin" else "en"))
        self.assertEqual(resolve_local_voice("auto", "你好，这是一段中文朗读。"), ("Tingting" if sys.platform == "darwin" else "zh"))
        p_en = resolve_effective_params({"provider": "local", "localVoice": "auto", "rate": 1.0}, text="Quantum state.")
        p_zh = resolve_effective_params({"provider": "local", "localVoice": "auto", "rate": 1.0}, text="量子态演化。")
        self.assertEqual(p_en["voice"], ("Samantha" if sys.platform == "darwin" else "en"))
        self.assertEqual(p_zh["voice"], "Tingting" if sys.platform == "darwin" else local_engine_voice("zh")[1])

    def test_openai_realtime_ws_and_legacy_migration(self) -> None:
        import struct
        from providers.openai_compat import (
            _resolve_realtime_ws_endpoint,
            is_realtime_model,
            synthesize_openai_compat,
        )

        self.assertTrue(is_realtime_model("gpt-realtime-2.1-mini"))
        self.assertFalse(is_realtime_model("kokoro"))
        from providers.registry import get_catalogs
        cats = get_catalogs()
        openai_voice_ids = [v["id"] for v in cats.get("openaiVoices", [])]
        self.assertGreaterEqual(len(openai_voice_ids), 10)
        self.assertIn("marin", openai_voice_ids)
        self.assertIn("cedar", openai_voice_ids)
        self.assertEqual(
            _resolve_realtime_ws_endpoint("https://api.openai.com/v1", "gpt-realtime-2.1-mini"),
            "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini",
        )
        self.assertEqual(
            _resolve_realtime_ws_endpoint("http://127.0.0.1:8080/v1", "gpt-realtime-2.1"),
            "ws://127.0.0.1:8080/v1/realtime?model=gpt-realtime-2.1",
        )

        # Verify selective migration: official api.openai.com migrates; custom gateway keeps tts-1
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            (d / "config.json").write_text(
                json.dumps({
                    "openaiBaseUrl": "https://api.openai.com/v1",
                    "openaiModel": "gpt-4o-mini-tts",
                    "geminiModel": "gemini-2.5-flash-preview-tts",
                }),
                encoding="utf-8",
            )
            migrated = load_config(d)
            self.assertEqual(migrated["openaiModel"], "gpt-realtime-2.1-mini")
            self.assertEqual(migrated["geminiModel"], "gemini-3.8-flash-tts")

            (d / "config.json").write_text(
                json.dumps({
                    "openaiBaseUrl": "http://127.0.0.1:8880/v1",
                    "openaiModel": "tts-1",
                }),
                encoding="utf-8",
            )
            custom_cfg = load_config(d)
            self.assertEqual(custom_cfg["openaiModel"], "tts-1")

        # Verify pure-stdlib Realtime WS frame reassembly + WAV wrapping with mock socket
        def make_server_frame(payload: bytes, opcode: int = 1, fin: bool = True) -> bytes:
            b1 = (0x80 if fin else 0x00) | (opcode & 0x0F)
            n = len(payload)
            if n < 126:
                hdr = bytes([b1, n])
            elif n < 65536:
                hdr = bytes([b1, 126]) + struct.pack("!H", n)
            else:
                hdr = bytes([b1, 127]) + struct.pack("!Q", n)
            return hdr + payload

        pcm = b"\x02\x00" * 600
        delta_ev = json.dumps({
            "type": "response.output_audio.delta",
            "delta": base64.b64encode(pcm).decode("ascii"),
        }).encode("utf-8")
        split_at = len(delta_ev) // 2
        server_stream = (
            b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"
            + make_server_frame(json.dumps({"type": "session.created"}).encode("utf-8"))
            + make_server_frame(delta_ev[:split_at], opcode=1, fin=False)
            + make_server_frame(delta_ev[split_at:], opcode=0, fin=True)
            + make_server_frame(json.dumps({"type": "response.done", "response": {"status": "completed"}}).encode("utf-8"))
        )

        class _FakeWSSock:
            def __init__(self, data: bytes) -> None:
                self._buf = bytearray(data)
                self.sent = bytearray()

            def settimeout(self, t: float) -> None:
                pass

            def sendall(self, b: bytes) -> None:
                self.sent.extend(b)

            def recv(self, n: int) -> bytes:
                if not self._buf:
                    return b""
                out = bytes(self._buf[:n])
                del self._buf[:n]
                return out

            def close(self) -> None:
                pass

        fake_sock = _FakeWSSock(server_stream)
        with mock.patch("socket.create_connection", return_value=fake_sock):
            out = synthesize_openai_compat(
                "Realtime test.",
                api_key="sk-test-fake",
                base_url="http://127.0.0.1:9999/v1",
                model="gpt-realtime-2.1-mini",
                voice="marin",
            )
        self.assertEqual(out.audio_format, "wav")
        self.assertTrue(out.audio_bytes.startswith(b"RIFF"))
        with wave.open(io.BytesIO(out.audio_bytes), "rb") as wf:
            self.assertEqual((wf.getnchannels(), wf.getsampwidth(), wf.getframerate(), wf.getnframes()), (1, 2, 24000, 600))
        self.assertIn(b"Authorization: Bearer sk-test-fake", bytes(fake_sock.sent))


if __name__ == "__main__":
    unittest.main()
