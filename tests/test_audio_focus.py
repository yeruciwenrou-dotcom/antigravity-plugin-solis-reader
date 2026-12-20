"""Tests for Global Single-Owner Audio Focus across multiple windows/tabs."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader_test_env import isolated_environment

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from core.audio_focus import (  # noqa: E402
    LEASE_TTL_SEC,
    focus_revision_token,
    get_audio_focus,
    handle_focus_action,
    heartbeat_focus,
)
from core.storage import load_config, save_config  # noqa: E402


class AudioFocusLeaseTests(unittest.TestCase):
    def test_hidden_owner_is_safe_while_another_reader_is_visible(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=1000)
            for action in ("claim_voice", "claim_ambient"):
                handle_focus_action(d, action, "side", now=1000)
            for t in range(1001, 1016):
                heartbeat_focus(d, "full", ui_visible=True, track_presence=True, now=t)
                result = heartbeat_focus(d, "side", voice_active=True, ambient_active=True,
                                         track_presence=True, now=t)
                self.assertEqual(result["voice"]["ownerId"], "side")
                self.assertEqual(result["ambient"]["ownerId"], "side")
            for t in range(1016, 1025):
                result = heartbeat_focus(d, "side", voice_active=True, ambient_active=True,
                                         track_presence=True, now=t)
            self.assertFalse(result["panel"]["open"])
            self.assertFalse(result["voice"]["playing"])
            self.assertFalse(result["ambient"]["active"])
            shown = heartbeat_focus(d, "full", ui_visible=True, track_presence=True, now=1025)
            self.assertFalse(shown["panel"]["open"])
            self.assertEqual(shown["remoteCommands"]["stopAllSeq"], 1)

    def test_reopening_does_not_revive_a_late_request(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            handle_focus_action(d, "set_panel_open", "full", panel_open=False)
            def action(name, seq=1, **args):
                return handle_focus_action(d, name, "side", expected_stop_seq=seq, **args)["granted"]
            self.assertFalse(action("set_panel_open", 0, panel_open=True))
            self.assertFalse(action("claim_voice"))
            self.assertTrue(action("set_panel_open", panel_open=True))
            self.assertFalse(action("claim_voice", 0))
            self.assertFalse(action("claim_ambient", 0))
            self.assertFalse(action("claim_ambient", if_unclaimed_only=True))
            self.assertTrue(action("claim_ambient"))
            self.assertTrue(action("claim_voice"))

    def test_passive_sleep_resumes_ambient_while_explicit_stop_stays_quiet(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # 1. Passive tab-switch timeout closes the session (zero zombie audio) without userStopped.
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=1000)
            handle_focus_action(d, "claim_ambient", "side", now=1000)
            for t in range(1002, 1012):
                res = heartbeat_focus(d, "side", ambient_active=True, ui_visible=False,
                                      track_presence=True, now=t)
            self.assertFalse(res["panel"]["open"])
            self.assertFalse(res["panel"]["userStopped"])
            self.assertFalse(res["ambient"]["active"])
            # Reopening after passive sleep clears quiet so ambient auto-resumes.
            reopened = handle_focus_action(d, "set_panel_open", "side2", panel_open=True, now=1020)
            self.assertTrue(reopened["panel"]["open"])
            self.assertFalse(reopened["panel"]["quiet"])
            claimed = handle_focus_action(d, "claim_ambient", "side2", if_unclaimed_only=True, now=1020)
            self.assertTrue(claimed["granted"])
            # 2. Explicit user "Stop everywhere" sets userStopped and keeps reopened panel quiet.
            stopped = handle_focus_action(d, "set_panel_open", "side2", panel_open=False, now=1030)
            self.assertFalse(stopped["panel"]["open"])
            self.assertTrue(stopped["panel"]["userStopped"])
            self.assertTrue(stopped["panel"]["quiet"])
            reopened2 = handle_focus_action(d, "set_panel_open", "side2", panel_open=True, now=1035)
            self.assertTrue(reopened2["panel"]["open"])
            self.assertTrue(reopened2["panel"]["quiet"])
            blocked = handle_focus_action(d, "claim_ambient", "side2", if_unclaimed_only=True, now=1035)
            self.assertFalse(blocked["granted"])

    def test_pagehide_only_closes_the_session_for_a_current_owner(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True)
            handle_focus_action(d, "claim_voice", "side")
            handle_focus_action(d, "claim_voice", "full")
            old = handle_focus_action(d, "release_all", "side")
            self.assertTrue(old["panel"]["open"])
            self.assertEqual(old["voice"]["ownerId"], "full")
            closed = handle_focus_action(d, "release_all", "full")
            self.assertFalse(closed["panel"]["open"])
            self.assertFalse(closed["voice"]["playing"])

    def test_disappearing_owner_cannot_transfer_sound_by_timeout(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=100)
            handle_focus_action(d, "claim_ambient", "side", now=100)
            expired = heartbeat_focus(d, "full", ui_visible=True, track_presence=True,
                                      now=101 + LEASE_TTL_SEC)
            self.assertFalse(expired["panel"]["open"])
            self.assertFalse(expired["ambient"]["active"])

    def test_visible_owner_is_not_killed_by_own_delayed_heartbeat_or_idle_poll(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # 1. A visible owner checking back in after a CPU stall (> LEASE_TTL_SEC) must NOT kill itself.
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=100.0)
            handle_focus_action(d, "claim_ambient", "side", now=100.0)
            survived = heartbeat_focus(
                d, "side", ambient_active=True, ui_visible=True, track_presence=True,
                now=100.0 + LEASE_TTL_SEC + 2.5,
            )
            self.assertTrue(survived["panel"]["open"])
            self.assertTrue(survived["ambient"]["active"])
            self.assertEqual(survived["ambient"]["ownerId"], "side")
            # 2. Idle visible polling every 2.4s alongside a hidden polling tab stays safely alive.
            t = 200.0
            heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=t)
            for step in range(1, 10):
                # Hidden tab polls frequently while visible tab polls at idle 2.4s cadence
                for sub in (0.6, 1.2, 1.8):
                    hb_h = heartbeat_focus(d, "bg", ui_visible=False, track_presence=True, now=t + sub)
                    self.assertTrue(hb_h["panel"]["open"])
                t += 2.4
                hb_v = heartbeat_focus(d, "side", ui_visible=True, track_presence=True, now=t)
                self.assertTrue(hb_v["panel"]["open"])

    def test_stop_also_invalidates_the_detached_player(self) -> None:
        from types import SimpleNamespace
        from core.background_player import playback_mode, reserve_player
        from handlers import _handle_vr_audio_focus
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            token = reserve_player(d, "synthetic")
            ctx = SimpleNamespace(data_dir=d, host_conversation_id="")
            _handle_vr_audio_focus(ctx, {"action": "set_panel_open", "panelOpen": False, "instanceId": "full"})
            self.assertEqual(playback_mode(d, token), "stop")

    def test_single_owner_ambient_non_overlap_and_handoff(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            t0 = 1000.0
            # Window A claims ambient rain
            res_a = handle_focus_action(
                d, "claim_ambient", "win-A",
                conversation_id="c1", conversation_title="图书馆窗口", scene="rain", now=t0
            )
            self.assertTrue(res_a["granted"])
            self.assertEqual(res_a["ambient"]["ownerId"], "win-A")
            self.assertTrue(res_a["ambient"]["active"])

            # Window B boots and tries conditional auto-claim -> MUST BE DENIED (zero overlap!)
            res_b_auto = handle_focus_action(
                d, "claim_ambient", "win-B",
                conversation_id="c2", conversation_title="随笔窗口", scene="rain",
                if_unclaimed_only=True, now=t0 + 2.0
            )
            self.assertFalse(res_b_auto["granted"])
            self.assertEqual(res_b_auto["ambient"]["ownerId"], "win-A")

            # Window B explicitly switches scene to fireplace -> clean handoff A -> B
            res_b_take = handle_focus_action(
                d, "claim_ambient", "win-B",
                conversation_id="c2", conversation_title="随笔窗口", scene="fireplace",
                if_unclaimed_only=False, now=t0 + 3.0
            )
            self.assertTrue(res_b_take["granted"])
            self.assertEqual(res_b_take["ambient"]["ownerId"], "win-B")
            self.assertEqual(res_b_take["ambient"]["scene"], "fireplace")
            self.assertGreater(res_b_take["seq"], res_a["seq"])

    def test_single_owner_voice_preemption_and_remote_pause(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            t0 = 2000.0
            v_a = handle_focus_action(
                d, "claim_voice", "win-A",
                conversation_id="c1", conversation_title="阅读主窗", now=t0
            )
            self.assertEqual(v_a["voice"]["ownerId"], "win-A")
            self.assertTrue(v_a["voice"]["playing"])

            # Window B presses remote Pause -> clears A and bumps pauseVoiceSeq
            paused = handle_focus_action(d, "pause_voice", "win-B", now=t0 + 1.0)
            self.assertFalse(paused["voice"]["playing"])
            self.assertEqual(paused["voice"]["ownerId"], "")
            self.assertEqual(paused["remoteCommands"]["pauseVoiceSeq"], 1)

            # A resumes, then B starts speaking -> B cleanly preempts A
            handle_focus_action(d, "claim_voice", "win-A", conversation_id="c1", now=t0 + 2.0)
            v_b = handle_focus_action(d, "claim_voice", "win-B", conversation_id="c2", now=t0 + 3.0)
            self.assertEqual(v_b["voice"]["ownerId"], "win-B")
            self.assertTrue(v_b["voice"]["playing"])

    def test_ttl_expiration_clears_crashed_ghost_owner(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            t0 = 3000.0
            handle_focus_action(d, "claim_ambient", "ghost-A", scene="train", now=t0)
            # Heartbeat keeps owner alive within TTL
            hb = heartbeat_focus(d, "ghost-A", ambient_active=True, scene="train", now=t0 + 5.0)
            self.assertTrue(hb["ambient"]["active"])
            self.assertEqual(hb["ambient"]["ownerId"], "ghost-A")

            # Past TTL without heartbeat -> ghost lease auto-expires and B can claim conditionally!
            expired = get_audio_focus(d, now=t0 + 5.0 + LEASE_TTL_SEC + 1.0)
            self.assertFalse(expired["ambient"]["active"])
            self.assertEqual(expired["ambient"]["ownerId"], "")

            res_b = handle_focus_action(
                d, "claim_ambient", "win-B", scene="rain",
                if_unclaimed_only=True, now=t0 + 5.0 + LEASE_TTL_SEC + 1.5
            )
            self.assertTrue(res_b["granted"])
            self.assertEqual(res_b["ambient"]["ownerId"], "win-B")

    def test_concurrent_conditional_claims_allow_strictly_one_winner(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            winners: list[str] = []
            lock = threading.Lock()
            barrier = threading.Barrier(8)

            def worker(idx: int) -> None:
                iid = f"win-{idx}"
                barrier.wait()
                res = handle_focus_action(
                    d, "claim_ambient", iid, scene="rain", if_unclaimed_only=True
                )
                if res["granted"]:
                    with lock:
                        winners.append(iid)

            threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()

            self.assertEqual(len(winners), 1, f"Expected strictly 1 winner, got {winners}")
            snap = get_audio_focus(d)
            self.assertEqual(snap["ambient"]["ownerId"], winners[0])

    def test_mcp_stdio_audio_focus_roundtrip_and_revision_invalidation(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            save_config(d, {"companionActive": True, "scene": "rain", "crossWindowAmbient": True})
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
                rpc(1, "initialize", {"protocolVersion": "2025-03-26"})
                # Window A claims ambient & fetches state
                r_claim = rpc(2, "tools/call", {
                    "name": "vr_audio_focus",
                    "arguments": {
                        "action": "claim_ambient",
                        "instanceId": "win-A",
                        "conversationTitle": "主研究窗",
                        "scene": "rain",
                    },
                })
                self.assertTrue(r_claim["result"]["structuredContent"]["granted"])
                r_st1 = rpc(3, "tools/call", {
                    "name": "vr_get_state",
                    "arguments": {"instanceId": "win-A", "localAmbientActive": True, "localScene": "rain"},
                })
                rev1 = r_st1["result"]["structuredContent"]["revision"]

                # Window B invokes global mute -> MUST persist companionActive=False AND change revision!
                r_mute = rpc(4, "tools/call", {
                    "name": "vr_audio_focus",
                    "arguments": {"action": "mute_ambient", "instanceId": "win-B"},
                })
                af_m = r_mute["result"]["structuredContent"]["audioFocus"]
                self.assertFalse(af_m["ambient"]["active"])
                self.assertEqual(af_m["remoteCommands"]["muteAmbientSeq"], 1)
                self.assertFalse(load_config(d)["companionActive"])

                # Window A polls with knownRevision=rev1 -> MUST NOT return unchanged!
                r_st2 = rpc(5, "tools/call", {
                    "name": "vr_get_state",
                    "arguments": {"instanceId": "win-A", "knownRevision": rev1, "localAmbientActive": True},
                })
                st2 = r_st2["result"]["structuredContent"]
                self.assertFalse(st2["unchanged"])
                self.assertNotEqual(st2["revision"], rev1)
                self.assertEqual(st2["audioFocus"]["remoteCommands"]["muteAmbientSeq"], 1)

                # Test crossWindowAmbient persistence
                r_cfg = rpc(6, "tools/call", {
                    "name": "vr_save_settings",
                    "arguments": {"crossWindowAmbient": False},
                })
                self.assertFalse(r_cfg["result"]["structuredContent"]["config"]["crossWindowAmbient"])
            finally:
                assert proc.stdin and proc.stdout and proc.stderr
                proc.stdin.close()
                proc.stdout.close()
                proc.stderr.close()
                proc.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()
