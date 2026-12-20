"""Unit tests for v0.4.0 unified sanctuary state, symmetric global close,
dual listening modes (chat/report), stop_hook anti-double-play guards,
and hardware MediaSession / remote media command hooks.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader_test_env import isolated_environment

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from core.audio_focus import (  # noqa: E402
    focus_revision_token,
    get_audio_focus,
    handle_focus_action,
    has_live_ui_panel,
    heartbeat_focus,
    is_panel_globally_closed,
)
from core.storage import get_public_config, load_config, save_config  # noqa: E402


class V040UnifiedSanctuaryTests(unittest.TestCase):
    def test_v040_config_defaults_and_bidirectional_listen_mode_sync(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            cfg = load_config(d)
            # Scenic-first default with Neon Gemini-chan
            self.assertEqual(cfg["activeSpace"], "scenic")
            self.assertEqual(cfg["scene"], "gemini")
            self.assertEqual(cfg["listenMode"], "report")
            self.assertFalse(cfg["autoRead"])
            self.assertEqual(cfg["stepControlMode"], "reply")
            self.assertFalse(cfg["scenicSubtitles"])
            self.assertFalse(cfg["reportAutoAdvance"])
            self.assertFalse(cfg["scenicMuted"])
            self.assertTrue(cfg["stickyPanelAcrossConvs"])

            # Switching listenMode="chat" automatically sets autoRead=True
            cfg2 = save_config(d, {"listenMode": "chat"})
            self.assertEqual(cfg2["listenMode"], "chat")
            self.assertTrue(cfg2["autoRead"])

            # Switching autoRead=False automatically sets listenMode="report"
            cfg3 = save_config(d, {"autoRead": False})
            self.assertEqual(cfg3["listenMode"], "report")
            self.assertFalse(cfg3["autoRead"])

            # Switching autoRead=True automatically sets listenMode="chat"
            cfg4 = save_config(d, {"autoRead": True})
            self.assertEqual(cfg4["listenMode"], "chat")
            self.assertTrue(cfg4["autoRead"])

            # Invalid enum values sanitize cleanly
            cfg5 = save_config(
                d,
                {
                    "activeSpace": "invalid_space",
                    "stepControlMode": "bogus",
                    "scenicSubtitles": True,
                    "reportAutoAdvance": True,
                    "scenicMuted": True,
                    "stickyPanelAcrossConvs": False,
                },
            )
            self.assertEqual(cfg5["activeSpace"], "scenic")
            self.assertEqual(cfg5["stepControlMode"], "reply")
            self.assertTrue(cfg5["scenicSubtitles"])
            self.assertTrue(cfg5["reportAutoAdvance"])
            self.assertTrue(cfg5["scenicMuted"])
            self.assertFalse(cfg5["stickyPanelAcrossConvs"])
            pub = get_public_config(d)
            self.assertIn("activeSpace", pub)
            self.assertIn("listenMode", pub)
            self.assertIn("stepControlMode", pub)
            self.assertIn("scenicSubtitles", pub)

    def test_global_symmetric_panel_open_close_and_media_remote_commands(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            t0 = 5000.0
            self.assertFalse(is_panel_globally_closed(d))
            self.assertFalse(has_live_ui_panel(d, now=t0))

            # Panel boots and heartbeats with ui_visible=True
            heartbeat_focus(d, "win-1", ui_visible=True, now=t0)
            self.assertTrue(has_live_ui_panel(d, max_age_sec=6.0, now=t0 + 2.0))
            self.assertFalse(has_live_ui_panel(d, max_age_sec=6.0, now=t0 + 8.5))

            # Window claims both voice and ambient
            handle_focus_action(d, "claim_voice", "win-1", conversation_id="c1", now=t0 + 1.0)
            handle_focus_action(d, "claim_ambient", "win-1", conversation_id="c1", scene="gemini", now=t0 + 1.0)

            # Media next/prev/toggle bump independent remote command counters
            r1 = handle_focus_action(d, "media_next", "corner", now=t0 + 1.5)
            r2 = handle_focus_action(d, "media_prev", "corner", now=t0 + 1.6)
            r3 = handle_focus_action(d, "media_toggle", "corner", now=t0 + 1.7)
            self.assertEqual(r1["remoteCommands"]["nextTrackSeq"], 1)
            self.assertEqual(r2["remoteCommands"]["prevTrackSeq"], 1)
            self.assertEqual(r3["remoteCommands"]["toggleVoiceSeq"], 1)
            self.assertNotEqual(focus_revision_token(r1), focus_revision_token(r2))

            # Symmetric global close: clears voice & ambient leases, bumps stopAllSeq, marks globally closed!
            closed = handle_focus_action(d, "set_panel_open", "corner", panel_open=False, now=t0 + 2.0)
            self.assertFalse(closed["panel"]["open"])
            self.assertTrue(is_panel_globally_closed(d))
            self.assertFalse(has_live_ui_panel(d, now=t0 + 2.1))
            self.assertFalse(closed["voice"]["playing"])
            self.assertFalse(closed["ambient"]["active"])
            self.assertEqual(closed["remoteCommands"]["stopAllSeq"], 1)
            self.assertEqual(closed["remoteCommands"]["pauseVoiceSeq"], 1)
            self.assertEqual(closed["remoteCommands"]["muteAmbientSeq"], 1)

            # While globally closed, stray heartbeat must NOT reopen panel!
            hb_closed = heartbeat_focus(d, "win-1", ui_visible=True, now=t0 + 2.5)
            self.assertFalse(hb_closed["panel"]["open"])
            self.assertFalse(has_live_ui_panel(d, now=t0 + 2.5))

            # Explicit reopen restores panel.open = True
            reopened = handle_focus_action(d, "set_panel_open", "win-2", panel_open=True, now=t0 + 3.0)
            self.assertTrue(reopened["panel"]["open"])
            self.assertFalse(is_panel_globally_closed(d))
            self.assertTrue(has_live_ui_panel(d, now=t0 + 3.5))

    def test_stop_hook_respects_global_close_and_live_ui_panel(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            save_config(d, {"listenMode": "chat", "autoRead": True, "provider": "local"})
            hook_payload = json.dumps({
                "conversationId": "conv-hook-test",
                "transcriptPath": str(d / "fake_transcript.jsonl"),
                "terminationReason": "NO_TOOL_CALL",
            })

            def run_hook() -> dict:
                env = isolated_environment(td)
                res = subprocess.run(
                    [sys.executable, str(REPO / "hooks" / "stop_hook.py")],
                    input=hook_payload,
                    capture_output=True,
                    encoding="utf-8",
                    env=env,
                    timeout=5,
                )
                self.assertEqual(res.returncode, 0, res.stderr)
                return json.loads(res.stdout.strip())

            # Case 1: Globally closed -> stop_hook MUST NOT spawn background player
            handle_focus_action(d, "set_panel_open", "corner", panel_open=False)
            out1 = run_hook()
            self.assertEqual(out1["decision"], "stop")
            self.assertFalse((d / "player.pid").exists())
            self.assertFalse((d / "player_state.json").exists())

            # Case 2: Reopened + live UI panel active -> stop_hook MUST NOT double-play!
            handle_focus_action(d, "set_panel_open", "win-live", panel_open=True)
            out2 = run_hook()
            self.assertEqual(out2["decision"], "stop")
            self.assertFalse((d / "player.pid").exists())
            self.assertFalse((d / "player_state.json").exists())

    def test_mcp_stdio_v040_settings_and_open_reopens_panel(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # Pre-close panel globally
            handle_focus_action(d, "set_panel_open", "corner", panel_open=False)
            self.assertTrue(is_panel_globally_closed(d))

            env = isolated_environment(td)
            proc = subprocess.Popen(
                [sys.executable, str(REPO / "server" / "mcp_server.py"), "--data-dir", td],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                encoding="utf-8",
                env=env,
            )

            def rpc(rid: int, method: str, params: dict | None = None) -> dict:
                assert proc.stdin and proc.stdout
                msg = {"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}
                proc.stdin.write(json.dumps(msg) + "\n")
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())

            try:
                expected_ver = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))["version"]
                init = rpc(1, "initialize", {"protocolVersion": "2025-03-26"})
                self.assertEqual(init["result"]["serverInfo"]["version"], expected_ver)

                # Calling open_voice_reader MUST reopen global panel.open = True!
                r_open = rpc(2, "tools/call", {"name": "open_voice_reader", "arguments": {}})
                self.assertFalse(r_open["result"].get("isError", False))
                self.assertFalse(is_panel_globally_closed(d))
                self.assertTrue(get_audio_focus(d)["panel"]["open"])

                # Save v0.4.0 unified sanctuary fields & verify config revision changes
                r_st1 = rpc(3, "tools/call", {
                    "name": "vr_get_state",
                    "arguments": {"instanceId": "win-A", "uiVisible": True},
                })
                rev1 = r_st1["result"]["structuredContent"]["revision"]

                r_save = rpc(4, "tools/call", {
                    "name": "vr_save_settings",
                    "arguments": {
                        "activeSpace": "read",
                        "listenMode": "chat",
                        "stepControlMode": "seek",
                        "scenicSubtitles": True,
                        "reportAutoAdvance": True,
                        "scenicMuted": True,
                        "stickyPanelAcrossConvs": False,
                    },
                })
                saved = r_save["result"]["structuredContent"]["config"]
                self.assertEqual(saved["activeSpace"], "read")
                self.assertEqual(saved["listenMode"], "chat")
                self.assertTrue(saved["autoRead"])
                self.assertEqual(saved["stepControlMode"], "seek")
                self.assertTrue(saved["scenicSubtitles"])
                self.assertTrue(saved["reportAutoAdvance"])
                self.assertTrue(saved["scenicMuted"])
                self.assertFalse(saved["stickyPanelAcrossConvs"])

                # Sibling window polling with knownRevision=rev1 sees updated config immediately
                r_st2 = rpc(5, "tools/call", {
                    "name": "vr_get_state",
                    "arguments": {"instanceId": "win-B", "knownRevision": rev1, "uiVisible": True},
                })
                st2 = r_st2["result"]["structuredContent"]
                self.assertFalse(st2["unchanged"])
                self.assertEqual(st2["config"]["activeSpace"], "read")
                self.assertEqual(st2["config"]["listenMode"], "chat")

                # Global panel close via vr_audio_focus
                r_close = rpc(6, "tools/call", {
                    "name": "vr_audio_focus",
                    "arguments": {"action": "set_panel_open", "instanceId": "win-B", "panelOpen": False},
                })
                self.assertFalse(r_close["result"]["structuredContent"]["audioFocus"]["panel"]["open"])
                self.assertTrue(is_panel_globally_closed(d))
            finally:
                assert proc.stdin and proc.stdout and proc.stderr
                proc.stdin.close()
                proc.stdout.close()
                proc.stderr.close()
                proc.wait(timeout=5)

    def test_dev_channel_tool_suffix_isolation_avoids_stable_collision(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            env = isolated_environment(td)
            env["VOICE_READER_DISPLAY_NAME"] = "Solis Reader (Test)"
            env["VOICE_READER_APP_URI"] = "ui://solis-reader-test/app.html"
            env["VOICE_READER_TOOL_SUFFIX"] = "_dev"
            proc = subprocess.Popen(
                [sys.executable, str(REPO / "server" / "mcp_server.py"), "--data-dir", td],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                encoding="utf-8",
                env=env,
            )

            def rpc(rid: int, method: str, params: dict | None = None) -> dict:
                assert proc.stdin and proc.stdout
                msg = {"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}
                proc.stdin.write(json.dumps(msg) + "\n")
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())

            try:
                rpc(1, "initialize", {"protocolVersion": "2025-03-26"})
                tl = rpc(2, "tools/list", {})
                names = [t["name"] for t in tl["result"]["tools"]]
                self.assertIn("open_voice_reader_dev", names)
                self.assertIn("get_reading_notes_dev", names)
                self.assertIn("voice_reader_manage_cache_dev", names)
                self.assertNotIn("open_voice_reader", names)

                res = rpc(3, "tools/call", {"name": "open_voice_reader_dev", "arguments": {}})
                self.assertFalse(res["result"].get("isError", False))
                self.assertEqual(res["result"]["structuredContent"]["displayName"], "Solis Reader (Test)")
            finally:
                assert proc.stdin and proc.stdout and proc.stderr
                proc.stdin.close()
                proc.stdout.close()
                proc.stderr.close()
                proc.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()
