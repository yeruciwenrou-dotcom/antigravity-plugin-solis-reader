"""Step 1 automated test suite: cleaning, concurrency, pagination, providers, hygiene, and MCP stdio."""

from __future__ import annotations

import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader_test_env import isolated_environment

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from adapters.antigravity import AntigravityAdapter  # noqa: E402
from core.storage import CacheIndex, load_config, read_latest_session, save_config, write_latest_session  # noqa: E402
from core.text_clean import clean_text_for_speech, split_text_chunks  # noqa: E402
from providers.registry import cache_key_for_text, synthesize_chunk  # noqa: E402


class TextCleaningTests(unittest.TestCase):
    def test_physics_latex_clean(self) -> None:
        raw = (
            r"我们证明了对于任意状态 $\rho \in \mathcal{H}_A \otimes \mathcal{H}_B$，"
            r"满足 $\mathbb{E}[\Delta S] = \sum_{i=1}^N \frac{a_i + b_i}{c_i} "
            r"\ge \langle \psi | H^\dagger H | \psi \rangle$，从而 $A \to B$ 且 $10^{-5} \ll \epsilon$。"
        )
        cleaned = clean_text_for_speech(raw)
        self.assertNotIn("\\", cleaned, f"Stray backslash in: {cleaned}")
        self.assertNotIn("{", cleaned)
        self.assertNotIn("}", cleaned)
        self.assertIn("属于", cleaned)
        self.assertIn("张量积", cleaned)
        self.assertIn("求和", cleaned)
        self.assertIn("分之", cleaned)
        self.assertIn("厄米共轭", cleaned)
        self.assertIn("10的负5次方", cleaned)
        self.assertIn("远小于", cleaned)

    def test_english_chunking_no_gluing_and_sentence_boundary(self) -> None:
        raw = (
            "In a large public library, reference librarians help readers distinguish "
            "between online books (see Sec. II, e.g. 3.14 and v0.5.0) and items from the reading "
            "room collection. When scanning old maps, the team works to control background "
            "noise, this time using a dedicated room for the largest maps. Consequently, "
            "visitors can examine fragile manuscripts and maps from their home computers "
            "without requesting access to the original documents."
        )
        cleaned = clean_text_for_speech(raw)
        chunks = split_text_chunks(cleaned, max_chars=220)
        self.assertGreaterEqual(len(chunks), 2)
        joined = " ".join(chunks)
        self.assertNotIn("library,reference", joined)
        self.assertNotIn(",this", joined)
        self.assertNotIn("noise,this", joined)
        self.assertIn("Section II, for example, 3.14 and v0.5.0", joined)
        for c in chunks:
            self.assertLessEqual(len(c), 220)

    def test_short_bilingual_lines_and_sentences_keep_their_voices(self) -> None:
        from providers.local_say import resolve_local_voice

        for raw in (
            "One more thing.\n\n谢谢你。\n\nSee you tomorrow.",
            "One more thing. 谢谢你。See you tomorrow.",
            "Hi.谢谢你。See you soon.",
            "🚂 The Last Train\n第一站。\nDon't leave without me.",
            "Please sit down.\n谢谢。\nCome back soon.",
        ):
            cleaned = clean_text_for_speech(raw)
            chunks = split_text_chunks(cleaned)
            self.assertEqual([resolve_local_voice("auto", c) for c in chunks],
                             [("Samantha" if sys.platform == "darwin" else "en"), ("Tingting" if sys.platform == "darwin" else "zh"), ("Samantha" if sys.platform == "darwin" else "en")], chunks)
            self.assertEqual("".join("".join(chunks).split()), "".join(cleaned.split()))
        reply = "我们已经出发了。 Wait! 下一站到了。"
        self.assertEqual(split_text_chunks(reply), ["我们已经出发了。", "Wait!", "下一站到了。"])

    def test_names_and_equations_do_not_interrupt_the_current_voice(self) -> None:
        from providers.local_say import resolve_local_voice

        self.assertEqual(resolve_local_voice("auto", "We will introduce Chen (陈伟明)."), ("Samantha" if sys.platform == "darwin" else "en"))
        self.assertEqual(resolve_local_voice("auto", "请提交（草稿）到 GitHub。"), ("Tingting" if sys.platform == "darwin" else "zh"))
        for raw in (
            "Wei Chen (陈伟明) collected the samples. The group published the results.",
            "英文标识用 HTML。\nAPI\n请继续阅读。",
            "We will introduce Chen (陈伟明).\n196,608\nLet x = 2.",
        ):
            self.assertEqual(split_text_chunks(raw), [raw])

    def test_v3_english_customization_and_bilingual_isolation(self) -> None:
        from core.text_clean import CLEAN_VERSION, count_speech_units, detect_speech_language
        from providers.local_say import resolve_local_voice

        self.assertEqual(CLEAN_VERSION, "v3")

        # 1. English paper mentioning a 3-char Chinese name MUST stay 'en' (no false CJK flip)
        paper = (
            r"### 2. Operational Reference Bound" "\n\n"
            r"As argued by J. S. Bell and Wei Chen (陈伟明) [12], any finite-precision measurement "
            r"satisfies Eq. (3) in Sec. II (cf. Fig. 2 and Refs. [1–4]). Specifically, w.r.t. $\rho \in \mathcal{H}_A \otimes \mathcal{H}_B$:" "\n\n"
            r"\begin{align}" "\n"
            r"\mathbb{E}[\Delta S] &= \sum_{i=1}^{N} \frac{a_i + b_i}{c_i} \ge \langle \psi | H^\dagger H | \psi \rangle \label{eq:example-bound} \\" "\n"
            r"\Tr(\rho^2) &\le 1 - \binom{n}{k} \cdot 10^{-5} \nonumber" "\n"
            r"\end{align}" "\n\n"
            r"Here $(U^\dagger U)^{-1} = I$, and datasets from 2015–2026 at ~50ms and 24kHz confirm a 3.5× gain."
        )
        self.assertEqual(detect_speech_language(paper), "en")
        self.assertEqual(resolve_local_voice("auto", paper), ("Samantha" if sys.platform == "darwin" else "en"))
        cleaned = clean_text_for_speech(paper)
        for forbidden in ("label", "nonumber", "begin", "align", "[12]", "分之", "阿尔法", "\\"):
            self.assertNotIn(forbidden, cleaned, f"Unexpected token {forbidden!r} in: {cleaned}")
        for expected in (
            "Equation 3",
            "Section II",
            "Figure 2",
            "References 1 to 4",
            "with respect to",
            "sum from i equals 1 to N",
            "expectation value of H dagger H in state psi",
            "trace of (rho squared)",
            "n choose k times 10 to the minus 5",
            "(U dagger U) inverse equals I",
            "2015 to 2026",
            "approximately 50 milliseconds",
            "24 kilohertz",
            "3.5 times",
        ):
            self.assertIn(expected, cleaned)

        # 2. Engineering reply: preserve currency ($20, $200/month), calm paths/SHAs/UUIDs, protect 1,000,000 & 12:30
        eng = (
            "## Release Audit\n\n"
            "Updated `/opt/workspace/solis-reader/server/core/text_clean.py` "
            "in commit `a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4` (session `11111111-2222-4333-8444-555555555555`).\n\n"
            "- Latency dropped ~120ms -> ~35ms with _zero warnings_ (>= 1,000,000 rows at 12:30 p.m., -4°C)\n"
            "- Plans cost $20 to $200/month ($19.99 starter, \\$100 pro)"
        )
        eng_clean = clean_text_for_speech(eng)
        self.assertNotIn("/opt/workspace/", eng_clean)
        self.assertNotIn("a1b2c3d4a1b2c3d4", eng_clean)
        self.assertNotIn("11111111-2222", eng_clean)
        self.assertIn("in that commit", eng_clean)
        self.assertIn("zero warnings", eng_clean)
        self.assertNotIn("_zero", eng_clean)
        self.assertIn("$20 to $200 per month", eng_clean)
        self.assertIn("$19.99 starter, $100 pro", eng_clean)
        self.assertIn("1,000,000", eng_clean)
        self.assertIn("12:30 p.m.", eng_clean)
        self.assertIn("-4 degrees Celsius", eng_clean)

        # Protect 1,000,000 and 12:30 across forced tight splitting too
        tight_chunks = split_text_chunks(
            "In the U.S. at 12:30 p.m., Dr. K. Vance processed 1,000,000 records across three clusters without a single retry or dropout.",
            max_chars=75,
        )
        for c in tight_chunks:
            self.assertNotRegex(c, r"\b1,$")
            self.assertNotRegex(c, r"\b12:$")
        self.assertTrue(any("1,000,000" in c for c in tight_chunks))
        self.assertTrue(any("12:30 p.m." in c for c in tight_chunks))

        # 3. Bilingual mixed paragraphs stay cleanly isolated per paragraph & per chunk
        mixed = (
            "我们这次把预算控制在 $200 以内，并验证 $\\frac{1}{2} \\hbar \\omega \\le 10^{-5}$。\n\n"
            "In contrast, English paragraphs with $\\frac{1}{2} \\hbar \\omega \\le 10^{-5}$ keep $200 pricing and natural English phrasing."
        )
        mixed_clean = clean_text_for_speech(mixed)
        mixed_chunks = split_text_chunks(mixed_clean)
        self.assertEqual(len(mixed_chunks), 2)
        self.assertIn("200美元", mixed_chunks[0])
        self.assertIn("2分之1", mixed_chunks[0])
        self.assertIn("$200 pricing", mixed_chunks[1])
        self.assertIn("1 over 2 h-bar omega", mixed_chunks[1])

        # 4. Adaptive English chunking uses ~400/660 budget (far fewer shards than 260) & accurate word metrics
        long_en = " ".join([
            "Quantum thermodynamics connects microscopic reversibility with operational heat and entropy bounds across finite-size systems."
            for _ in range(10)
        ])
        adaptive_chunks = split_text_chunks(long_en)
        self.assertLessEqual(len(adaptive_chunks), 3)
        self.assertLessEqual(len(adaptive_chunks[0]), 400)
        m = count_speech_units(long_en)
        self.assertEqual(m["lang"], "en")
        self.assertGreaterEqual(m["latinWords"], 140)
        self.assertLess(m["estSeconds"], 90.0)


class StorageAndConcurrencyTests(unittest.TestCase):
    def test_concurrent_atomic_latest_session(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)

            def worker(idx: int) -> None:
                for n in range(25):
                    write_latest_session(d, f"conv-{idx}", f"/tmp/t-{idx}-{n}.jsonl")
                    data = read_latest_session(d)
                    self.assertIn("conversationId", data)

            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
                futs = [ex.submit(worker, i) for i in range(8)]
                for f in futs:
                    f.result()

            leftover_tmps = list(d.glob("*.tmp"))
            self.assertEqual(leftover_tmps, [])

    def test_theme_persists_and_config_is_0600(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            save_config(d, {"theme": "dark", "provider": "openai_compat", "openaiApiKey": "sk-test-1234567890"})
            cfg = load_config(d)
            self.assertEqual(cfg["theme"], "dark")
            self.assertEqual(cfg["provider"], "openai_compat")
            mode = (d / "config.json").stat().st_mode & 0o777
            if sys.platform == "win32":
                self.assertTrue(mode & 0o200)  # Windows permissions are controlled by ACLs.
            else:
                self.assertEqual(mode, 0o600)


class IncrementalPaginationTests(unittest.TestCase):
    def test_no_25_or_40_caps_and_incremental_tail(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            brain = root / "brain"
            data_dir = root / "data"
            data_dir.mkdir(parents=True)

            # Create 35 conversations (exceeding legacy 25 cap)
            for i in range(35):
                logs = brain / f"conv-{i:02d}" / ".system_generated" / "logs"
                logs.mkdir(parents=True)
                lines = [
                    json.dumps({"type": "USER_INPUT", "content": f"<USER_REQUEST>Topic {i:02d} quantum note</USER_REQUEST>"}),
                    json.dumps({"type": "PLANNER_RESPONSE", "source": "MODEL", "step_index": 1, "content": f"Reply body for conversation {i:02d}."}),
                ]
                (logs / "transcript_full.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")

            # Add 120 replies to conv-00 (exceeding legacy 40 cap)
            big_tf = brain / "conv-00" / ".system_generated" / "logs" / "transcript_full.jsonl"
            big_lines = [json.dumps({"type": "USER_INPUT", "content": "<USER_REQUEST>Big Physics Session</USER_REQUEST>"})]
            for s in range(1, 121):
                big_lines.append(
                    json.dumps({
                        "type": "PLANNER_RESPONSE",
                        "source": "MODEL",
                        "step_index": s,
                        "content": f"Detailed reply number {s} about quantum complexity and reference frames.",
                    })
                )
            big_tf.write_text("\n".join(big_lines) + "\n", encoding="utf-8")

            adapter = AntigravityAdapter(brain_dir=brain)
            p1 = adapter.list_conversations_page(data_dir, offset=0, limit=20)
            self.assertEqual(p1["totalCount"], 35)
            self.assertEqual(len(p1["items"]), 20)
            self.assertTrue(p1["hasMore"])

            p2 = adapter.list_conversations_page(data_dir, offset=20, limit=20)
            self.assertEqual(len(p2["items"]), 15)
            self.assertFalse(p2["hasMore"])

            q = adapter.list_conversations_page(data_dir, query="Big Physics")
            self.assertEqual(q["totalCount"], 1)
            self.assertEqual(q["items"][0]["conversationId"], "conv-00")

            # Paginate all 120 messages cleanly
            collected = []
            off = 0
            while True:
                mp = adapter.load_messages_page("conv-00", offset=off, limit=30)
                collected.extend(mp["items"])
                self.assertEqual(mp["totalCount"], 120)
                if not mp["hasMore"]:
                    break
                off += 30
            self.assertEqual(len(collected), 120)
            self.assertEqual(collected[0]["chronoIndex"], 120)
            self.assertEqual(collected[-1]["chronoIndex"], 1)
            # Only newest item in page 0 carries full text; older rows are lightweight
            self.assertTrue(collected[0]["hasFullText"])
            self.assertFalse(collected[5]["hasFullText"])

            # On-demand fetch for old message #1
            detail = adapter.get_message_detail("conv-00", collected[-1]["id"])
            self.assertIsNotNone(detail)
            self.assertIn("reply number 1", detail["cleanText"])

            # Simulate partial trailing JSON line during active streaming, then complete it
            with big_tf.open("ab") as f:
                f.write(b'{"type":"PLANNER_RESPONSE","source":"MODEL","step_index":121,"content":"Stream')
            mp_partial = adapter.load_messages_page("conv-00", offset=0, limit=5)
            self.assertEqual(mp_partial["totalCount"], 120)

            with big_tf.open("ab") as f:
                f.write(b'ing reply 121 complete."}\n')
            mp_done = adapter.load_messages_page("conv-00", offset=0, limit=5)
            self.assertEqual(mp_done["totalCount"], 121)
            self.assertEqual(mp_done["items"][0]["chronoIndex"], 121)


class ProviderAndHygieneTests(unittest.TestCase):
    def test_local_rate_changes_cache_key(self) -> None:
        cfg1 = {"provider": "local", "localVoice": ("Tingting" if sys.platform == "darwin" else "zh"), "rate": 1.0}
        cfg2 = {"provider": "local", "localVoice": ("Tingting" if sys.platform == "darwin" else "zh"), "rate": 1.5}
        self.assertNotEqual(cache_key_for_text(cfg1, "hello"), cache_key_for_text(cfg2, "hello"))

    def test_openai_compat_mock_synthesis_and_cache(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            save_config(
                d,
                {
                    "provider": "openai_compat",
                    "openaiBaseUrl": "http://127.0.0.1:8880/v1",
                    "openaiModel": "kokoro",
                    "openaiVoice": "af_heart",
                },
            )
            fake_mp3 = b"\xff\xfb\x90\x00" + bytes(413)  # One complete 128 kb/s MPEG-1 Layer III frame.

            class FakeResp:
                headers = {"Content-Type": "audio/mpeg"}

                def read(self) -> bytes:
                    return fake_mp3

                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

            cidx = CacheIndex(d)
            with mock.patch("urllib.request.urlopen", return_value=FakeResp()) as m_open:
                r1 = synthesize_chunk(d, "Hello Kokoro", cache_index=cidx)
                self.assertFalse(r1["cached"])
                self.assertEqual(r1["format"], "mp3")
                self.assertEqual(m_open.call_count, 1)

                r2 = synthesize_chunk(d, "Hello Kokoro", cache_index=cidx)
                self.assertTrue(r2["cached"])
                self.assertEqual(m_open.call_count, 1)

    def test_repo_sanitization_and_hygiene(self) -> None:
        import io
        from contextlib import redirect_stderr, redirect_stdout

        with mock.patch.object(sys, "path", [str(REPO / "tools"), *sys.path]):
            import verify_release

        with redirect_stdout(io.StringIO()):
            verify_release.check_repo_hygiene()

        with tempfile.TemporaryDirectory() as tmp, redirect_stderr(io.StringIO()), redirect_stdout(io.StringIO()):
            root = Path(tmp)
            sample = root / "guide.md"
            with mock.patch.object(verify_release, "REPO", root):
                sample.write_text("A made-up example.", encoding="utf-8")
                verify_release.check_repo_hygiene()
                exclusions = root / ".git" / "info" / "release-excludes"
                exclusions.parent.mkdir(parents=True)
                exclusions.write_text("example.\n", encoding="utf-8")
                with self.assertRaises(SystemExit):
                    verify_release.check_repo_hygiene()
                sample.write_text("A made-up example!", encoding="utf-8")
                verify_release.check_repo_hygiene()
                sample.write_text("/home/" + "testuser/file.txt", encoding="utf-8")
                with self.assertRaises(SystemExit):
                    verify_release.check_repo_hygiene()

    def test_mcp_stdio_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            reqs = [
                {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}},
                {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
                {"jsonrpc": "2.0", "id": 3, "method": "resources/read", "params": {"uri": "ui://solis-reader/app.html"}},
                {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "vr_save_settings", "arguments": {"theme": "dark"}}},
                {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "vr_prepare_text", "arguments": {"text": "Hello $x^2 + \\alpha$ world."}}},
            ]
            stdin_payload = "\n".join(json.dumps(r) for r in reqs) + "\n"
            proc = subprocess.run(
                [sys.executable, "-X", "utf8", "-B", str(REPO / "scripts" / "run_python.py"), str(REPO / "server" / "mcp_server.py"), f"--data-dir={td}"],
                env=isolated_environment(td),
                input=stdin_payload,
                capture_output=True,
                encoding="utf-8",
                timeout=15,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            lines = [json.loads(line) for line in proc.stdout.strip().splitlines() if line.strip()]
            self.assertEqual(len(lines), 5)
            # Check aux_pane & global entrypoints declared
            tools = lines[1]["result"]["tools"]
            open_tool = next(t for t in tools if t["name"] == "open_voice_reader")
            eps = open_tool["_meta"]["com.google.antigravity/ui"]["entrypoints"]
            self.assertEqual({e["type"] for e in eps}, {"aux_pane", "global"})
            # Check built UI has no unreplaced tokens
            html = lines[2]["result"]["contents"][0]["text"]
            self.assertGreater(len(html), 50_000)
            self.assertNotIn("/*__APP_SCRIPTS__*/", html)
            self.assertNotIn("/*__EXT_APPS_SDK__*/", html)
            # Check saved theme
            self.assertEqual(lines[3]["result"]["structuredContent"]["config"]["theme"], "dark")
            # Check prepared physics text (English text now speaks English physics operators!)
            prep = lines[4]["result"]["structuredContent"]
            self.assertIn("x squared", prep["cleanText"])
            self.assertIn("alpha", prep["cleanText"])


if __name__ == "__main__":
    unittest.main()
