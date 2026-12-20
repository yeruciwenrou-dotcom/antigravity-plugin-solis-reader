"""Offline desktop tests. Host and OS checks are separate from simulated adapters."""
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / name) for name in ("server", "hooks", "tools", "tests")]
from core import background_player as player, local_art, transactions
from core.audio_formats import valid_audio
from core.storage import save_config
from providers import local_say as local
from providers.registry import cache_key_for_text, synthesize_chunk
from test_v050 import _make_large_png
from reader_test_env import isolated_environment
import install
import stop_hook


def wav():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as f:
        f.setparams((1, 2, 8000, 0, "NONE", ""))
        f.writeframes(b"\x01\x00" * 2400)
    return buffer.getvalue()


class DesktopTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="Solis 读者 ' ")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_live_python_pipe_legacy_encodings_no_shell(self):
        args = [sys.executable, "-B", str(ROOT / "server/mcp_server.py")]
        requests = [
            ("tools/list", {}),
            ("resources/read", {"uri": "ui://solis-reader/app.html"}),
            ("tools/call", {"name": "vr_prepare_text", "arguments": {"text": "温度为何变化？ Hello!"}}),
        ]
        payload = "".join(json.dumps({"method": m, "id": i, "params": p}, ensure_ascii=False)
                          + "\n" for i, (m, p) in enumerate(requests))
        for encoding in ["cp1252", "gbk"]:
            env = dict(isolated_environment(self.root), PYTHONIOENCODING=encoding, PATH=str(self.root))
            run = subprocess.run(args, input=payload, capture_output=True, encoding="utf-8",
                                 env=env, timeout=20, check=True)
            responses = [json.loads(line)["result"] for line in run.stdout.split("\n") if line]
            self.assertEqual(len(responses[0]["tools"]), 31)
            self.assertIn("✦", responses[1]["contents"][0]["text"])
            self.assertIn("温度", str(responses[2]["structuredContent"]))

    def test_windows_install_paths(self):
        for name in ("mcp_config.json", "hooks.json"):
            shutil.copy(ROOT / name, self.root)
        python = r"C:\Program Files\语言 & 文字\python.exe"
        install.configure_runtime(self.root, python, windows=True)
        entry = json.loads((self.root / "mcp_config.json").read_text())["mcpServers"]["reader"]
        self.assertEqual(entry["command"], python)
        self.assertEqual(entry["args"][:3], ["-X", "utf8", "-B"])
        hooks = json.loads((self.root / "hooks.json").read_text())["solis-reader-hooks"]
        for event in ("SessionStart", "PreInvocation", "Stop"):
            self.assertTrue(hooks[event][0]["command"].startswith(f'"{python}" -X utf8 -B hooks/'))

    def test_macos_signed_quantities_leave_ranges_dates_and_identifiers_intact(self):
        with patch.object(sys, "platform", "darwin"):
            spoken = local.local_speech_text
            self.assertEqual(spoken("-30 degrees. Now −2.5.", "Samantha"), "minus 30 degrees. Now minus 2.5.")
            self.assertEqual(spoken("室外-30度，室内−1度。", "Tingting"), "室外负30度，室内负1度。")
            unchanged = "5-15 kg, 2026-12-19, T-30, 1e-3, --verbose, - item"
            self.assertEqual(spoken(unchanged, "Daniel"), unchanged)
            cfg = {"provider": "local", "localVoice": "Samantha"}
            self.assertEqual(cache_key_for_text(cfg, "-30 degrees"), cache_key_for_text(cfg, "minus 30 degrees"))
            self.assertNotEqual(cache_key_for_text(cfg, "-30 degrees"), cache_key_for_text(cfg, "30 degrees"))
        with patch.object(sys, "platform", "win32"):
            self.assertEqual(local.local_speech_text("-30 degrees", "en"), "-30 degrees")

    def test_realtime_speaks_negative_quantities_and_caches_the_spoken_text(self):
        cfg = {"provider": "openai_compat", "openaiModel": "gpt-realtime-2.1", "openaiVoice": "shimmer"}
        result = local.SynthesisOutput(wav(), "wav", "openai_compat", "gpt-realtime-2.1", "shimmer")
        with patch("providers.registry.synthesize_openai_compat", return_value=result) as say:
            for text, spoken in [("-30 degrees outside.", "minus 30 degrees outside."),
                                 ("室外−30度。", "室外负30度。")]:
                out = synthesize_chunk(self.root, text, config_snapshot=cfg)
                self.assertEqual(say.call_args.args[0], spoken)
                self.assertEqual(out["cacheKey"], cache_key_for_text(cfg, spoken))
                self.assertTrue(synthesize_chunk(self.root, text, config_snapshot=cfg)["cached"])
            self.assertEqual(say.call_count, 2)

    def test_macos_reads_negative_numbers_as_prose_even_on_voice_retry(self):
        spoken = "-30 degrees outside. 室内很暖和。"
        voices = []

        def run(cmd, **kw):
            if cmd[0] == "/usr/bin/say":
                self.assertNotIn(spoken, cmd)
                self.assertEqual(kw["input"], "minus 30 degrees outside. 室内很暖和。".encode("utf-8"))
                self.assertEqual(cmd[cmd.index("-f") + 1], "-")
                voices.append(cmd[cmd.index("-v") + 1] if "-v" in cmd else "")
                return subprocess.CompletedProcess(cmd, int("-v" in cmd), stderr=b"")
            self.assertEqual(cmd[0], "/usr/bin/afconvert")
            Path(cmd[-1]).write_bytes(wav())
            return subprocess.CompletedProcess(cmd, 0)

        with patch.object(sys, "platform", "darwin"), patch.object(Path, "exists", return_value=True), \
                patch.object(subprocess, "run", side_effect=run):
            output = local.synthesize_local(spoken, voice="Daniel")
        self.assertEqual(voices, ["Daniel", ""])
        self.assertEqual(output.voice, "system")
        self.assertTrue(valid_audio(output.audio_bytes, "wav"))

    def test_macos_fallback_cannot_poison_a_named_voice_cache(self):
        cfg = {"provider": "local", "localVoice": "Daniel"}
        text = "Cold outside."
        fallback = local.SynthesisOutput(wav(), "wav", "local", "macos-say", "system")
        with patch.object(sys, "platform", "darwin"), \
                patch("providers.registry.synthesize_local", return_value=fallback) as say:
            out = synthesize_chunk(self.root, text, config_snapshot=cfg)
            self.assertNotEqual(out["cacheKey"], cache_key_for_text(cfg, text))
            default = synthesize_chunk(self.root, text, config_snapshot=cfg, overrides={"voice": ""})
            self.assertTrue(default["cached"])
            self.assertEqual(default["cacheKey"], out["cacheKey"])
            self.assertEqual(say.call_count, 1)

    def test_local_voice_ids_from_other_desktops_on_macos(self):
        with patch.object(sys, "platform", "darwin"):
            for key, expected in [("zh", "Tingting"), ("cmn", "Tingting"), ("en", "Samantha"),
                                  ("system", ""), ("default", ""), ("Daniel", "Daniel"), ("", "")]:
                self.assertEqual(local.resolve_local_voice(key, "Hello."), expected)

    def test_windows_voice_and_paths_are_data(self):
        spoken = "I'm a reader. 你好。"
        def run(cmd, **kw):
            self.assertNotIn(spoken, cmd[-1])
            self.assertNotIn(str(self.root), cmd[-1])
            self.assertEqual(kw["env"]["SOLIS_LANG"], "zh")
            self.assertEqual(Path(kw["env"]["SOLIS_INPUT"]).read_text(encoding="utf-8"), spoken)
            Path(kw["env"]["SOLIS_OUTPUT"]).write_bytes(wav())
            return subprocess.CompletedProcess(cmd, 0)
        with patch.object(sys, "platform", "win32"), patch.object(shutil, "which", return_value="ps"), \
                patch.object(subprocess, "run", side_effect=run):
            output = local.synthesize_local(spoken, voice="zh")
            self.assertEqual(output.model, "windows-sapi")
            self.assertTrue(valid_audio(output.audio_bytes, "wav"))

    def test_linux_mandarin_engine_cache_and_language_failure(self):
        text = "为什么热茶会慢慢变凉？"
        def run(cmd, **kw):
            self.assertEqual(kw["input"], text.encode())
            self.assertEqual(cmd[cmd.index("-v") + 1], "cmn")
            self.assertIn("--stdin", cmd)
            Path(cmd[cmd.index("-w") + 1]).write_bytes(wav())
            return subprocess.CompletedProcess(cmd, 0)
        with patch.object(sys, "platform", "linux"), patch.object(local, "_linux_engine", return_value="espeak-ng"), \
                patch.object(subprocess, "run", side_effect=run) as invoke:
            with patch.object(local, "_languages", return_value={"en-us"}):
                with self.assertRaisesRegex(RuntimeError, "Mandarin"):
                    local.synthesize_local(text)
            with patch.object(local, "_languages", return_value={"cmn", "en-us"}):
                for cached in [False, True]:
                    out = synthesize_chunk(self.root, text, config_snapshot={"provider":"local"})
                    self.assertEqual((out["model"], out["voice"], out["cached"]), ("espeak-ng", "cmn", cached))
                self.assertEqual(invoke.call_count, 1)

    def test_linux_voice_listing(self):
        result = subprocess.CompletedProcess([], 0, b"Pty Language Age/Gender\n 5 cmn --/M Chinese\n 5 en-us --/M US\n")
        with patch.object(subprocess, "run", return_value=result):
            self.assertEqual(local._languages("fixture-only"), {"cmn", "en-us"})

    def test_cross_platform_stop_hook_gates(self):
        payload = {"conversationId":"hook-check", "terminationReason":"NO_TOOL_CALL"}
        for platform in ["linux", "win32", "darwin"]:
            for enabled in [False, True]:
                save_config(self.root, {"listenMode":"chat" if enabled else "report", "autoRead":enabled})
                with patch.dict(os.environ, isolated_environment(self.root), clear=True), \
                        patch.object(sys, "platform", platform), patch.object(sys, "stdin", io.StringIO(json.dumps(payload))), \
                        patch.object(sys, "stdout", io.StringIO()), patch.object(stop_hook, "can_play_background", return_value=True), \
                        patch.object(subprocess, "Popen") as spawn:
                    stop_hook.main()
                    self.assertEqual(spawn.call_count, int(enabled))
                    if enabled:
                        self.assertIn("--session", spawn.call_args.args[0])
                        player.stop_background_player(self.root)

    def test_new_session_revokes_old_after_synthesis(self):
        one = player.reserve_player(self.root, "one")
        self.assertTrue(player.toggle_pause_background_player(self.root)["paused"])
        self.assertEqual(player.playback_mode(self.root, one), "pause")
        two = player.reserve_player(self.root, "two")
        self.assertFalse(player.update_player(self.root, one, chunkIndex=1))
        self.assertFalse(player.stop_background_player(self.root, one))
        with patch.object(subprocess, "Popen") as spawn, patch.object(player, "_mci") as mci:
            player.play_file(self.root, one, "old.wav", 1.0)
            spawn.assert_not_called()
            mci.assert_not_called()
        self.assertEqual(player.playback_mode(self.root, two), "play")
        self.assertTrue(player.stop_background_player(self.root, two))
        self.assertEqual(player.playback_mode(self.root, two), "stop")

    def test_windows_player_commands(self):
        modes = iter(("play", "pause", "play", "stop"))
        with patch.object(player, "_mci", return_value="playing") as send, patch.object(player.time, "sleep"):
            player._play_windows("A 你好.mp3", 1.2, lambda: next(modes))
        cmds = [c.args[0] for c in send.call_args_list]
        self.assertIn("set solis speed 1200", cmds)
        self.assertIn("pause solis", cmds)
        self.assertIn("resume solis", cmds)
        self.assertEqual(cmds[-1], "close solis")

    def test_linux_player_selection(self):
        with patch.object(sys, "platform", "linux"):
            for name in ("mpv", "ffplay", "paplay", "aplay"):
                with patch.object(shutil, "which", side_effect=lambda x: x if x == name else None):
                    self.assertEqual(player.player_command("x.wav", 1)[0], name)
                    self.assertEqual(player.can_play_background(False), name in ("mpv", "ffplay"))

    def test_linux_wav_player_buffers_and_fallback_order(self):
        path = "/tmp/原声 01.wav"
        with patch.object(sys, "platform", "linux"):
            for tools, expected in [
                ({"paplay", "aplay"}, ["paplay", "--latency-msec=80", path]),
                ({"aplay"}, ["aplay", "--buffer-time=80000", path]),
            ]:
                with patch.object(shutil, "which", side_effect=lambda x: x if x in tools else None):
                    self.assertEqual(player.player_command(path, 1), expected)
                    self.assertIsNone(player.player_command(path, 1.5))
                    self.assertIsNone(player.player_command("voice.mp3", 1))
            with patch.object(shutil, "which", side_effect=lambda x: x):
                self.assertEqual(player.player_command(path, 1)[0], "mpv")
            with patch.object(shutil, "which", side_effect=lambda x: None if x == "mpv" else x):
                self.assertEqual(player.player_command(path, 1)[0], "ffplay")

    def test_windows_lock_is_released_after_error(self):
        from types import SimpleNamespace
        calls = []
        win = SimpleNamespace(LK_NBLCK=2, LK_UNLCK=0, locking=lambda fd,k,n: calls.append((k,n)))
        path = self.root / "fixture.lock"
        with patch.dict(sys.modules, {"msvcrt": win}), patch.object(transactions, "os", SimpleNamespace(name="nt")):
            with self.assertRaisesRegex(ValueError, "probe"):
                with transactions.file_lock(path):
                    raise ValueError("probe")
        self.assertEqual(calls, [(2,1),(0,1)])

    def test_no_sips_thumbnail_and_big_image(self):
        src = self.root / "large.png"
        original = _make_large_png(720, 720)
        src.write_bytes(original)
        with patch.object(local_art, "_find_sips", return_value=None):
            for thumb in (True, False):
                result = local_art.load_local_artwork(str(self.root), src.name, part=0, thumb=thumb)
                self.assertLess(len(json.dumps(result)), 1024**2)
                if "imageDataUri" in result:
                    from PIL import Image
                    decoded = base64.b64decode(result["imageDataUri"].split(",")[1])
                    with Image.open(io.BytesIO(decoded)) as preview:
                        self.assertLessEqual(max(preview.size), 220 if thumb else 1280)
                        preview.verify()
                else:
                    self.assertGreater(result["parts"], 1)
            self.assertEqual(src.read_bytes(), original)

    def test_gallery_without_sips_or_pillow(self):
        src = self.root / "雪.png"
        original = _make_large_png(720, 720)
        src.write_bytes(original)
        with patch.object(local_art, "_find_sips", return_value=None), \
                patch.object(local_art, "_portable_jpeg", return_value=None):
            for thumb in (True, False):
                def load(i, rev=""):
                    return local_art.load_local_artwork(str(self.root), src.name, thumb=thumb, part=i, revision=rev)
                first = load(0)
                self.assertGreater(first["parts"], 1)
                parts = [first] + [load(i, first["revision"]) for i in range(1, first["parts"])]
                self.assertTrue(all(len(json.dumps(p)) < 1024**2 for p in parts))
                self.assertEqual(base64.b64decode("".join(p["partBase64"] for p in parts)), original)
                with self.assertRaisesRegex(ValueError, "changed"):
                    load(1, "old")
                with self.assertRaises(ValueError):
                    load(-1)
            self.assertEqual(src.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
