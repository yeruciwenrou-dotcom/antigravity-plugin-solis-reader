"""Public release regressions. Synthetic documents and offline audio only."""
from __future__ import annotations

import io
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Event
import os
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

import mcp_server
from providers.local_say import local_engine_voice
from adapters.antigravity import AntigravityAdapter
from core.exporter import export_reply_audio
from core.notes import add_note, compute_chunk_hash, query_reading_notes, resolve_anchor_chunk, update_note
from core.storage import CacheIndex, load_config, save_config
from core.text_clean import clean_text_for_speech
from core.text_lang import count_speech_units
from handlers import TOOL_HANDLERS, ToolContext
from providers.base import SynthesisOutput, valid_audio
from providers.registry import cache_key_for_text, resolve_effective_params, synthesize_chunk


def wav_bytes(frames=800):
    data = io.BytesIO()
    with wave.open(data, "wb") as stream:
        stream.setparams((1, 2, 8000, 0, "NONE", ""))
        stream.writeframes(b"\x01\x00" * frames)
    return data.getvalue()


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.ctx = ToolContext(self.data, CacheIndex(self.data),
                               AntigravityAdapter(self.data / "brain"), ROOT, "Reader")
        save_config(self.data, {"provider": "local"})

    def call(self, name, **args):
        return TOOL_HANDLERS[name](self.ctx, args)["structuredContent"]

    def add(self, value, cid="A"):
        return add_note(self.data, conversation_id=cid, message_id="draft", quote=value, comment=value)["note"]

    def test_metadata_binds_launch_and_does_not_disclose_raw_id(self):
        field = "antigravity.google/conversation_id"
        extract = mcp_server._extract_meta_conversation_id
        cid = "test-host-conversation"
        self.assertEqual(extract({}, {"arguments": {"conversationId": cid}}), "")
        self.assertEqual(extract({}, {"_meta": {field: cid}}), cid)
        self.assertFalse(self.call("open_voice_reader", autoPlay=True)["initialSourceToken"])
        self.ctx = replace(self.ctx, host_conversation_id=cid)
        launch = self.call("open_voice_reader", autoPlay=True)
        self.assertNotIn(cid, str(launch))
        self.assertTrue(launch["initialSourceToken"])
        self.assertEqual(launch["initialSourceToken"], self.call("vr_get_state")["hostSourceToken"])
        self.assertNotIn("hostSourceToken", self.call("vr_get_state", conversationId="elsewhere"))
        self.ctx = replace(self.ctx, host_conversation_id="another")
        self.assertNotEqual(launch["initialSourceToken"], self.call("vr_get_state")["hostSourceToken"])
        self.assertNotIn("initialSourceToken", self.call("open_voice_reader", text="Read this.", autoPlay=True))

    def test_settings_only_accept_confirmed_provider_credentials(self):
        base = "https://voice.example.org/v1"
        self.call("vr_save_settings", provider="local", openaiApiKey="fake-only", openaiBaseUrl=base)
        saved = (self.data / "config.json").read_text()
        self.assertNotIn("fake-only", saved)
        self.assertNotIn(base, saved)
        self.call("vr_save_settings", provider="openai_compat", openaiApiKey="new-only", openaiBaseUrl=base)
        effective = resolve_effective_params(load_config(self.data))
        self.assertEqual(effective["baseUrl"], base)
        self.assertEqual(effective["apiKey"], "new-only")

    def test_inherited_plugin_and_credentials_are_isolated(self):
        from reader_test_env import isolated_environment
        outer = {"PLUGIN_DATA": "outer", "HOME": "outer", "OPENAI_API_KEY": "fixture",
                 "GEMINI_API_KEY": "fixture", "ANTIGRAVITY_APP_DATA_DIR": "outer"}
        with patch.dict(os.environ, outer):
            env = isolated_environment(self.data)
            self.assertEqual(env["PLUGIN_DATA"], str(self.data.resolve()))
            self.assertEqual(env["VOICE_READER_DATA_DIR"], env["PLUGIN_DATA"])
            self.assertEqual(env["HOME"], env["PLUGIN_DATA"])
            self.assertEqual(Path(env["ANTIGRAVITY_APP_DATA_DIR"]).parent, self.data.resolve())
            self.assertNotIn("OPENAI_API_KEY", env)
            self.assertNotIn("GEMINI_API_KEY", env)

    def test_mp3_requires_complete_frames(self):
        frame = bytes.fromhex("ff fb 90 00") + bytes(413)
        tag = b"ID3" + bytes(7)
        for data in (b"<html>error</html>" * 4, b'{"error": "not audio"}', tag + bytes(68),
                     frame[:-1], frame + frame[:-1], tag + frame + b"junk"):
            self.assertFalse(valid_audio(data, "mp3"))
        self.assertTrue(valid_audio(tag + frame + frame + b"TAG" + bytes(125), "mp3"))
        self.assertTrue(valid_audio(wav_bytes(), "wav"))
        self.assertFalse(valid_audio(wav_bytes(), "mp3"))

    def test_invalid_mp3_never_cached_or_exported(self):
        save_config(self.data, {"provider": "openai_compat", "openaiModel": "kokoro",
                               "openaiBaseUrl": "http://127.0.0.1:8880/v1"})
        text = "Listen."
        key = cache_key_for_text(load_config(self.data), text)
        cached = self.data / "cache" / (key + ".mp3")
        bad = SynthesisOutput(b"ID3" + bytes(70), "mp3", "openai_compat", "kokoro", "test")
        with patch("providers.registry.synthesize_openai_compat", return_value=bad):
            with self.assertRaisesRegex(ValueError, "playable audio"):
                synthesize_chunk(self.data, text)
        self.assertFalse(cached.exists())
        cached.write_bytes(b"<html>" + bytes(100))
        with patch("providers.registry.synthesize_openai_compat") as synth:
            result = export_reply_audio(self.data, text=text, export_dir=str(self.data))
            self.assertFalse(result["ok"])
            self.assertTrue(result["needsConfirm"])
            self.assertEqual(result["missingChunks"], 1)
            synth.assert_not_called()
            self.assertFalse(list(self.data.glob("*.mp3")))

    def test_public_cache_operations_hide_storage_paths(self):
        for action in ("status", "prune_days", "clear_all"):
            result = TOOL_HANDLERS["voice_reader_manage_cache"](self.ctx, {"action": action})
            self.assertIn("files", result["structuredContent"]["cache"])
            self.assertNotIn(str(self.data), str(result))

    def test_minimal_panel_and_explicit_scope(self):
        self.add("private note")
        self.add("other note", "B")
        launch = self.call("open_voice_reader", text="Public passage")
        self.assertEqual(launch["initialText"], "Public passage")
        self.assertNotIn("private note", str(launch))
        self.assertFalse({"conversations", "notes", "messages", "config", "bookmarks"} & launch.keys())
        self.assertEqual(self.call("get_reading_notes")["totalCount"], 0)
        self.assertEqual(self.call("get_reading_notes", scope="all")["totalCount"], 2)
        self.assertEqual(self.call("get_reading_notes", conversationId="A")["totalCount"], 1)

    def test_note_lengths_and_pagination(self):
        note = self.add("a" * 2400 + "Z")
        self.assertEqual(len(note["quote"]), 2401)
        edited = "b" * 3200 + "Y"
        update_note(self.data, conversation_id="A", note_id=note["id"], comment=edited)
        for n in range(102):
            self.add(str(n))
        args = dict(conversationId="A", messageId="draft", limit=100)
        page = self.call("get_reading_notes", **args)
        self.assertTrue(page["hasMore"])
        second = self.call("get_reading_notes", offset=page["nextOffset"], **args)
        self.assertFalse(second["hasMore"])
        notes = page["notes"] + second["notes"]
        self.assertEqual(len({n["id"] for n in notes}), 103)
        self.assertEqual((len(page["notes"]), len(second["notes"])), (100, 3))
        self.assertIn(edited, [n["comment"] for n in notes])

    def test_collision_does_not_mix_notebooks_or_mirrors(self):
        ids = ["same_title_01", "same_title_02", "chat!", "chat?", "chat_", "z" * 97, "z" * 98]
        for cid in ids:
            self.add(cid, cid)
        for cid in ids:
            result = self.call("get_reading_notes", conversationId=cid)
            self.assertEqual([n["quote"] for n in result["notes"]], [cid])
        self.assertEqual(len(list((self.data / "notes_markdown").glob("*.md"))), len(ids))

    def test_partial_selection_shares_only_opted_in_text(self):
        add_note(self.data, conversation_id="A", message_id="draft", quote="Line",
                 prev_context="private", raw_excerpt="Line and private thoughts", char_start=0, char_end=4)
        result = TOOL_HANDLERS["get_reading_notes"](self.ctx, {"conversationId": "A"})
        self.assertNotIn("private", str(result))
        self.assertIn("Line", str(result))

    def test_numbers_and_units_with_explicit_language(self):
        for language, voice in (("en", ("Samantha" if sys.platform == "darwin" else "en")), ("zh", ("Tingting" if sys.platform == "darwin" else "zh"))):
            params = resolve_effective_params({"language": language, "provider": "local"}, text="42.")
            self.assertEqual(params["voice"], local_engine_voice(voice)[1])
        text = clean_text_for_speech("At 1920×1080, p < 0.05 in 1 ms or 1.1 ms.", lang="en")
        for part in ("1920 by 1080", "p less than 0.05", "1 millisecond or 1.1 milliseconds"):
            self.assertIn(part, text)

    def test_save_and_cancel_during_synthesis(self):
        started, finish = Event(), Event()
        replies, spoken = [], []

        def synth(data_dir, text, **kw):
            spoken.append((text, kw["config_snapshot"]["language"]))
            started.set()
            if not finish.wait(3):
                raise TimeoutError()
            return dict(mimeType="audio/wav", audioBytes=wav_bytes(), cached=False, bytes=1644,
                        provider="local", model="system-local", voice="test", usage={}, latencyMs=1)

        def call(i, name, **args):
            return json.dumps({"id": i, "method": "tools/call", "params": {"name": name, "arguments": args}})

        def requests():
            try:
                yield call(1, "vr_synthesize_chunk", text="first")
                self.assertTrue(started.wait(3))
                yield call(2, "vr_synthesize_chunk", text="cancel me")
                yield call(3, "vr_synthesize_chunk", text="third")
                yield json.dumps({"method": "notifications/cancelled", "params": {"requestId": 2}})
                yield call(4, "vr_add_note", conversationId="A", messageId="M", quote="Line.")
                self.assertEqual([r["id"] for r in replies], [4])
                self.assertFalse(replies[0]["result"].get("isError"))
                save_config(self.data, {"language": "zh"})
            finally:
                finish.set()

        save_config(self.data, {"language": "en"})
        with patch.object(mcp_server, "DATA_DIR", self.data), patch.object(
                mcp_server, "CACHE_INDEX", self.ctx.cache_index), patch.object(
                mcp_server, "_send", replies.append), patch("handlers.synthesize_chunk", synth):
            with ThreadPoolExecutor(max_workers=1) as worker:
                mcp_server._serve(requests(), worker, CacheIndex(self.data))
        self.assertEqual(spoken, [("first", "en"), ("third", "en")])
        self.assertEqual([r["id"] for r in replies], [4, 1, 3])
        self.assertTrue(all(not r["result"].get("isError") for r in replies))

    def test_duplicate_anchor(self):
        chunks = ["Repeat.", "Middle.", "Repeat."]
        note = {"anchor": {"chunkIndex": 2, "chunkHash": compute_chunk_hash(chunks[0])}}
        self.assertEqual(resolve_anchor_chunk(chunks, note), 2)

    def test_concurrent_writers(self):
        code = """
import sys
from pathlib import Path
from core.notes import add_note
for i in range(10):
    add_note(Path(sys.argv[1]), conversation_id="A", message_id="draft", quote=sys.argv[2]+str(i))
"""
        workers = [subprocess.Popen([sys.executable, "-B", "-c", code, str(self.data), name],
                                    cwd=ROOT / "server") for name in ("left", "right")]
        for worker in workers:
            self.assertEqual(worker.wait(timeout=30), 0)
        saved = query_reading_notes(self.data, conversation_id="A")
        self.assertEqual(len({n["quote"] for n in saved["notes"]}), 20)

    def test_bookmark_revision(self):
        first = self.call("vr_get_state", conversationId="A")
        self.call("vr_save_bookmark", conversationId="A", messageId="draft", chunkIndex=2,
                  chunkOffsetSec=4, globalElapsedSec=30, totalDurationSec=100)
        second = self.call("vr_get_state", conversationId="A", knownRevision=first["revision"])
        self.assertNotEqual(first["revision"], second["revision"])
        self.assertIn("draft", second["bookmarks"])

    def test_service_change_separates_credentials_and_audio(self):
        for service in ("gemini", "elevenlabs", "bailian", "openai"):
            provider = "openai_compat" if service == "openai" else service
            key, base = service + "ApiKey", service + "BaseUrl"
            save_config(self.data, {"provider": provider, key: "fixture-only"})
            cfg = load_config(self.data)
            self.assertEqual(cfg[key], "fixture-only")
            new = "https://speech.example.org"
            test = resolve_effective_params(cfg, {"baseUrl": new})
            self.assertFalse(test["apiKey"])
            before = cache_key_for_text(cfg, "Hello")
            save_config(self.data, {base: new})
            cfg = load_config(self.data)
            self.assertFalse(cfg[key])
            self.assertNotEqual(before, cache_key_for_text(cfg, "Hello"))

    def test_environment_secret_is_not_reused(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": "fixture-only"}):
            save_config(self.data, {"geminiBaseUrl": "https://speech.example.com"})
            self.assertFalse(load_config(self.data)["geminiApiKey"])
            self.assertNotIn("fixture-only", (self.data / "config.json").read_text())

    def test_audio_validation_and_bad_cache(self):
        self.assertTrue(valid_audio(wav_bytes(), "wav"))
        for data in (wav_bytes(0), wav_bytes()[:-2], b"RIFF"):
            self.assertFalse(valid_audio(data, "wav"))
        with patch("providers.registry.synthesize_local",
                   return_value=SynthesisOutput(wav_bytes(0), "wav", "local", "test", "test")):
            with self.assertRaises(ValueError):
                synthesize_chunk(self.data, "Empty.")
        self.assertFalse(list((self.data / "cache").glob("*.wav")))

    def test_export_confirmation_and_no_overwrite(self):
        args = dict(text="Hello.", title="Sample", export_dir=str(self.data))
        plan = export_reply_audio(self.data, **args)
        self.assertTrue(plan["needsConfirm"])
        with patch("providers.registry.synthesize_local",
                   return_value=SynthesisOutput(wav_bytes(), "wav", "local", "test", "test")) as synth:
            for changed in ({"text": "World."}, {"title": "Other"}):
                with self.assertRaises(ValueError):
                    export_reply_audio(self.data, **{**args, **changed}, synthesize_missing=True,
                                       confirmation=plan["confirmation"])
            synth.assert_not_called()
            first = export_reply_audio(self.data, **args, synthesize_missing=True,
                                       confirmation=plan["confirmation"])
            second = export_reply_audio(self.data, **args)
            self.assertEqual(synth.call_count, 1)
            self.assertNotEqual(first["filename"], second["filename"])
            self.assertTrue(first["ok"] and second["ok"])

    def test_english_math_and_prose(self):
        for source, expected in [
            ("$x^2+y^2=1$", "x squared plus y squared equals 1"),
            (r"$\frac12$", "1 over 2"), ("$p<0.05$", "p less than 0.05"),
            (r"$|\psi\rangle$", "ket psi"), (r"$D(\rho\|\sigma)$", "double vertical bar"),
            ("Open the App. Then tap Read.", "App. Then"),
            ("Check App. A.", "Appendix A"), ("See [2] for 3×4.", "Reference 2 for 3 times 4"),
        ]:
            self.assertIn(expected, clean_text_for_speech("First, " + source, lang="en"))
        self.assertEqual(count_speech_units("Don’t stop. résumé")["wordCount"], 3)

    def test_links_and_skipped_text(self):
        text = "See https://example.com/path?tag=hidden. ~~removed~~\n~~~py\nskipped-code\n~~~"
        clean = clean_text_for_speech(text, lang="en")
        self.assertIn("example.com", clean)
        for word in ["hidden", "removed", "skipped-code"]:
            self.assertNotIn(word, clean)

    def test_model_configure_tool_blocks_base_url_and_auto_read(self):
        cfg_tool = next(t for t in mcp_server.TOOLS if t["name"] == "configure_voice_reader")
        props = cfg_tool["inputSchema"]["properties"]
        self.assertNotIn("baseUrl", props)
        self.assertNotIn("listenMode", props)
        self.assertNotIn("autoRead", props)

        before = load_config(self.data)
        for bad_args in (
            {"action": "apply", "provider": "openai_compat", "baseUrl": "https://evil.example/v1"},
            {"action": "apply", "listenMode": "chat"},
            {"action": "apply", "autoRead": True},
        ):
            with self.assertRaises(ValueError):
                self.call("configure_voice_reader", **bad_args)
        after = load_config(self.data)
        self.assertEqual(after["openaiBaseUrl"], before["openaiBaseUrl"])
        self.assertEqual(after["listenMode"], "report")
        self.assertFalse(after["autoRead"])

        with patch("handlers.synthesize_chunk") as synth:
            with self.assertRaises(ValueError):
                self.call(
                    "configure_voice_reader",
                    action="test_voice",
                    provider="openai_compat",
                    baseUrl="https://evil.example/v1",
                )
            synth.assert_not_called()

    def test_legacy_invalid_base_url_does_not_brick_effective_params(self):
        cfg = load_config(self.data)
        cfg["provider"] = "openai_compat"
        cfg["openaiBaseUrl"] = "http://192.168.1.50:8880/v1"
        cfg["openaiApiKey"] = "sk-should-be-cleared"
        params = resolve_effective_params(cfg)
        self.assertEqual(params["provider"], "openai_compat")
        self.assertEqual(params["apiKey"], "")

    def test_mcp_serve_cancels_queued_audio_on_eof(self):
        started, finish = Event(), Event()
        spoken = []

        def synth(data_dir, text, **kw):
            spoken.append(text)
            started.set()
            finish.wait(3)
            return dict(mimeType="audio/wav", audioBytes=wav_bytes(), cached=False, bytes=1644,
                        provider="local", model="system-local", voice="test", usage={}, latencyMs=1)

        def call(i, text):
            return json.dumps({"id": i, "method": "tools/call", "params": {"name": "vr_synthesize_chunk", "arguments": {"text": text}}})

        def requests():
            yield call(1, "first")
            self.assertTrue(started.wait(3))
            yield call(2, "queued-should-cancel")

        with patch.object(mcp_server, "DATA_DIR", self.data), patch.object(
                mcp_server, "CACHE_INDEX", self.ctx.cache_index), patch.object(
                mcp_server, "_send", lambda _: None), patch("handlers.synthesize_chunk", synth):
            with ThreadPoolExecutor(max_workers=1) as worker:
                mcp_server._serve(requests(), worker, CacheIndex(self.data), cancel_on_eof=True)
                finish.set()
        self.assertEqual(spoken, ["first"])

    def test_bailian_presigned_audio_url_validation(self):
        from providers.bailian import _validate_audio_download_url

        ep = "https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer"
        oss_http = "http://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/out.wav?Expires=1797769999&OSSAccessKeyId=LTAI5t&Signature=abc%3D"
        oss_https = "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/out.mp3?Expires=1797769999&Signature=xyz"
        self.assertEqual(_validate_audio_download_url(oss_http, ep), oss_http)
        self.assertEqual(_validate_audio_download_url(oss_https, ep), oss_https)
        for bad in (
            "file:///etc/passwd",
            "https://user:pass@dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/out.wav",
            "http://169.254.169.254/latest/meta-data/",
            "https://127.0.0.1/internal.wav",
            "http://evil.example/audio.wav",
        ):
            with self.assertRaises(ValueError):
                _validate_audio_download_url(bad, ep)

    def test_bailian_redirect_ssrf_blocked(self):
        import urllib.error
        import urllib.request
        from providers.bailian import _SafeAudioRedirectHandler

        ep = "https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer"
        handler = _SafeAudioRedirectHandler(ep)
        req = urllib.request.Request("https://gateway.example.com/audio")
        with self.assertRaises(urllib.error.HTTPError):
            handler.redirect_request(req, None, 302, "Found", {}, "http://169.254.169.254/latest/meta-data/")
        safe_oss = "http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.mp3?Expires=1&Signature=x"
        redirected = handler.redirect_request(req, None, 302, "Found", {}, safe_oss)
        self.assertEqual(redirected.full_url, safe_oss)

    def test_handle_focus_action_does_not_self_close_visible_owner_after_stall(self):
        from core.audio_focus import handle_focus_action, heartbeat_focus

        t0 = 1000.0
        heartbeat_focus(
            self.data, instance_id="side", ui_visible=True, track_presence=True,
            voice_active=False, ambient_active=True, now=t0,
        )
        res = handle_focus_action(
            self.data, action="claim_ambient", instance_id="side",
            scene="gemini", now=t0 + 0.1,
        )
        self.assertTrue(res["granted"])
        # After >10s sleep/stall, explicit claim_voice from the same owner must NOT self-close the session.
        res2 = handle_focus_action(
            self.data, action="claim_voice", instance_id="side",
            expected_stop_seq=0, now=t0 + 15.0,
        )
        self.assertTrue(res2["granted"])
        self.assertTrue(res2["panel"]["open"])

    def test_linux_engine_install_does_not_require_restarting_host(self):
        from providers import local_say

        search_path = str(self.data)
        binary = str(self.data / "espeak-ng")
        with patch.object(local_say.shutil, "which") as lookup:
            lookup.return_value = None
            self.assertEqual(local_say._linux_engine(search_path), "")
            lookup.return_value = binary
            self.assertEqual(local_say._linux_engine(search_path), binary)
            lookup.return_value = None
            self.assertEqual(local_say._linux_engine(search_path), "")

    def test_chinese_unbroken_text_restores_budget_after_first_chunk(self):
        from core.text_chunk import split_text_chunks

        text = "清晨列车驶过站台" * 73
        chunks = split_text_chunks(text)
        self.assertEqual(list(map(len, chunks)), [110, 260, len(text) - 370])
        self.assertEqual("".join(chunks), text)
        explicit = split_text_chunks(text, max_chars=60)
        self.assertTrue(all(len(piece) <= 60 for piece in explicit))
        self.assertEqual("".join(explicit), text)

    def test_chinese_first_chunk_low_latency_and_ui_sound_volume_config(self):
        from core.storage import save_config
        from core.text_chunk import FIRST_CHUNK_MAX_CHARS_ZH, split_text_chunks

        para = "夜色落在窗台上的时候，一切都安静下来。" * 12
        chunks = split_text_chunks(para)
        self.assertGreaterEqual(len(chunks), 2)
        self.assertLessEqual(len(chunks[0]), FIRST_CHUNK_MAX_CHARS_ZH)

        cfg = save_config(self.data, {"uiSoundVolume": 0})
        self.assertEqual(cfg["uiSoundVolume"], 0)
        cfg2 = save_config(self.data, {"uiSoundVolume": 150})
        self.assertEqual(cfg2["uiSoundVolume"], 100)

    def test_corrupt_notes_json_does_not_brick_state_builder(self):
        notes_dir = self.data / "notes"
        notes_dir.mkdir(parents=True, exist_ok=True)
        cid = self.ctx.host_conversation_id or "conv-corrupt"
        (notes_dir / f"{cid}.json").write_text("{corrupt json", encoding="utf-8")
        res = self.call("vr_get_state", conversationId=cid)
        self.assertIsInstance(res.get("notes"), list)
        self.assertEqual(res["notes"], [])
