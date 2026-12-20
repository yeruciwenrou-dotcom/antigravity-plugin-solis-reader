"""Regression tests for backend performance invariants, LRU bounds, and hook bugfixes."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from adapters.antigravity import AntigravityAdapter  # noqa: E402
from core.audio_focus import (  # noqa: E402
    HEARTBEAT_WRITE_INTERVAL_SEC,
    handle_focus_action,
    heartbeat_focus,
)
from core.text_clean import clean_text_for_speech  # noqa: E402


class TestBackendPerfAndInvariants(unittest.TestCase):
    def test_heartbeat_focus_throttles_pure_timestamp_writes(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            t0 = 1000.0
            handle_focus_action(d, "claim_ambient", "win-1", scene="gemini", now=t0)
            # First heartbeat sets activeInstanceId -> writes once
            heartbeat_focus(d, "win-1", ambient_active=True, ui_visible=True, scene="gemini", now=t0 + 0.1)
            fp = d / "audio_focus.json"
            prev_ino = fp.stat().st_ino
            writes = 0
            # 10 rapid polls over 4.0s should flush at most twice (every >= HEARTBEAT_WRITE_INTERVAL_SEC)
            for i in range(1, 11):
                heartbeat_focus(
                    d,
                    "win-1",
                    ambient_active=True,
                    ui_visible=True,
                    scene="gemini",
                    now=t0 + 0.1 + i * 0.4,
                )
                ino = fp.stat().st_ino
                if ino != prev_ino:
                    writes += 1
                    prev_ino = ino
            self.assertLessEqual(writes, 2, f"Expected <=2 SSD writes over 4s, got {writes}")

            # Metadata change (scene change) must flush IMMEDIATELY regardless of interval
            heartbeat_focus(
                d,
                "win-1",
                ambient_active=True,
                ui_visible=True,
                scene="rain",
                now=t0 + 4.15,
            )
            self.assertNotEqual(fp.stat().st_ino, prev_ino)
            doc = json.loads(fp.read_text(encoding="utf-8"))
            self.assertEqual(doc["ambient"]["scene"], "rain")
            self.assertGreaterEqual(HEARTBEAT_WRITE_INTERVAL_SEC, 2.0)

    def test_adapter_convs_lru_evicts_past_cap(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            brain = Path(td) / "brain"
            adapter = AntigravityAdapter(brain_dir=brain)
            total = adapter.MAX_LOADED_CONVS + 4
            for i in range(total):
                cid = f"conv-{i:02d}"
                logs = brain / cid / ".system_generated" / "logs"
                logs.mkdir(parents=True, exist_ok=True)
                tf = logs / "transcript.jsonl"
                tf.write_text(
                    json.dumps({"type": "USER_INPUT", "content": f"<USER_REQUEST>Q {i}</USER_REQUEST>"}) + "\n"
                    + json.dumps({"type": "PLANNER_RESPONSE", "source": "MODEL", "step_index": 1, "content": f"Answer {i}"}) + "\n",
                    encoding="utf-8",
                )
                adapter.get_conversation_quick_rev(cid)
            self.assertEqual(len(adapter._convs), adapter.MAX_LOADED_CONVS)
            # Oldest conversations evicted, newest retained
            self.assertNotIn("conv-00", adapter._convs)
            self.assertIn(f"conv-{total - 1:02d}", adapter._convs)

    def test_compiled_latex_cleaner_matches_physics_equations(self) -> None:
        en_expr = r"We prove $\sum_{k=0}^{n} \binom{n}{k} \alpha^k \le \infty$ and $\nabla \cdot \mathbf{E} = \frac{\rho}{\varepsilon_0}$."
        out_en = clean_text_for_speech(en_expr, lang="en")
        self.assertIn("sum from k equals 0 to n", out_en)
        self.assertIn("n choose k", out_en)
        self.assertIn("alpha to the power of k", out_en)
        self.assertIn("less than or equal to", out_en)
        self.assertIn("infinity", out_en)
        self.assertIn("rho over epsilon 0", out_en)

        zh_expr = r"当 $\alpha \le \beta$ 且 $x \notin \emptyset$ 时，$\frac{1}{2} \hbar \omega$ 恒成立。"
        out_zh = clean_text_for_speech(zh_expr, lang="zh")
        self.assertIn("阿尔法", out_zh)
        self.assertIn("小于等于", out_zh)
        self.assertIn("不属于", out_zh)
        self.assertIn("空集", out_zh)
        self.assertIn("2分之1", out_zh)
        self.assertIn("约化普朗克常数", out_zh)

    def test_stop_hook_and_auto_play_static_bugfixes(self) -> None:
        stop_src = (REPO / "hooks" / "stop_hook.py").read_text(encoding="utf-8")
        self.assertIn('provider == "gemini"', stop_src)
        self.assertIn('provider == "elevenlabs"', stop_src)

        auto_src = (REPO / "hooks" / "auto_play.py").read_text(encoding="utf-8")
        self.assertNotIn("max_chars=260", auto_src)
        self.assertIn('res.get("provider") == "local"', auto_src)

        inst_src = (REPO / "tools" / "install.py").read_text(encoding="utf-8")
        self.assertIn("solis-reader", inst_src)
        self.assertIn("run_python.sh", inst_src)
        self.assertNotIn("ReaderCorner", inst_src)


if __name__ == "__main__":
    unittest.main()
