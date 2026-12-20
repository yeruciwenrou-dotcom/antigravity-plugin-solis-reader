"""Step 3 automated tests: resume bookmarks, zero-cost cache export, audio-anchored notes, and MCP stdio round-trip."""

from __future__ import annotations

import io
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader_test_env import isolated_environment

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from adapters.antigravity import AntigravityAdapter  # noqa: E402
from core.bookmarks import (  # noqa: E402
    clear_bookmark,
    get_conversation_bookmarks,
    save_bookmark,
)
from core.exporter import (  # noqa: E402
    export_reply_audio,
    stitch_mp3_chunks,
    stitch_wav_chunks,
)
from core.notes import (  # noqa: E402
    add_note,
    compute_chunk_hash,
    delete_note,
    query_reading_notes,
    resolve_anchor_chunk,
    update_note,
)
from core.storage import load_config, save_config  # noqa: E402
from core.text_clean import split_text_chunks  # noqa: E402
from providers.registry import cache_key_for_text  # noqa: E402


def _make_pcm_wav(num_frames: int = 800, sr: int = 24000, ch: int = 1) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(struct.pack("<" + "h" * (num_frames * ch), *([1200] * (num_frames * ch))))
    return buf.getvalue()


def _make_mpeg1_l3_frame(fill: int = 0x55) -> bytes:
    # MPEG-1 (ver=3), Layer III (layer=1), 128 kbps (br_idx=9), 44100 Hz (sr_idx=0), no pad -> 417 bytes
    hdr = bytes([0xFF, 0xFB, 0x90, 0x00])
    return hdr + bytes([fill]) * (417 - 4)


class Step3BookmarksExporterNotesTests(unittest.TestCase):
    def test_sketch_lifecycle_and_long_reply(self) -> None:
        import base64
        import zlib
        from core.notes import load_conversation_notes, load_note_sketch

        def chunk(name: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))

        def png(width: int) -> str:
            raw = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, 540, 8, 6, 0, 0, 0))
            raw += chunk(b"IDAT", zlib.compress(b"\0" * (width * 4 + 1) * 540)) + chunk(b"IEND", b"")
            return base64.b64encode(raw).decode("ascii")

        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            export = d / "mirror"
            export.mkdir()
            save_config(d, {"notesMirrorDir": str(export)})
            image = png(960)
            for bad in (png(40), "abcd", image[:-4], "x" * 524289):
                with self.assertRaises(ValueError):
                    add_note(d, conversation_id="A", message_id="a", quote="q", sketch_png=bad)
            for i in reversed(range(128)):
                res = add_note(d, conversation_id="A", message_id="a", quote=f"句子 {i}",
                               chunk_index=i, sketch_png=image if i in (0, 111) else "")
            self.assertEqual(res["totalCount"], 128)
            nid = res["note"]["id"]
            result = load_note_sketch(d, "A", nid)
            self.assertEqual(result["imageDataUri"], "data:image/png;base64," + image)
            self.assertNotIn("imageDataUri", str(load_conversation_notes(d, "A")))
            self.assertEqual(Path(res["internalMarkdownPath"]).read_text(encoding="utf-8").count("](sketches/"), 2)
            self.assertNotIn("sketches/", Path(res["externalMirrorPath"]).read_text(encoding="utf-8"))
            with self.assertRaises(ValueError):
                load_note_sketch(d, "other", nid)
            with self.assertRaises(ValueError):
                load_note_sketch(d, "A", "../bogus")
            update_note(d, conversation_id="A", note_id=nid, comment="Keep this sketch.")
            self.assertEqual(load_note_sketch(d, "A", nid), result)
            delete_note(d, conversation_id="A", note_id=nid)
            self.assertFalse(Path(result["path"]).exists())
            self.assertEqual(len(list((d / "notes_markdown" / "sketches").glob("*.png"))), 1)
            self.assertEqual(len(load_conversation_notes(d, "A")), 127)

    def test_bookmark_save_restore_and_auto_clear_at_96_percent(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # Tiny <1.2s start on chunk 0 should not clutter bookmarks
            r0 = save_bookmark(
                d,
                conversation_id="conv-1",
                message_id="msg-1",
                chunk_index=0,
                chunk_offset_sec=0.5,
                global_elapsed_sec=0.5,
                total_duration_sec=60.0,
            )
            self.assertFalse(r0["saved"])

            # Mid-reply bookmark persists cleanly
            r1 = save_bookmark(
                d,
                conversation_id="conv-1",
                message_id="msg-1",
                chunk_index=2,
                chunk_offset_sec=4.25,
                global_elapsed_sec=28.5,
                total_duration_sec=60.0,
                chunk_hash="abcd1234",
            )
            self.assertTrue(r1["saved"])
            bms = get_conversation_bookmarks(d, "conv-1")
            self.assertIn("msg-1", bms)
            self.assertEqual(bms["msg-1"]["chunkIndex"], 2)
            self.assertAlmostEqual(bms["msg-1"]["chunkOffsetSec"], 4.25, places=2)

            # Reaching >= 96% auto-clears bookmark
            r2 = save_bookmark(
                d,
                conversation_id="conv-1",
                message_id="msg-1",
                chunk_index=5,
                chunk_offset_sec=9.0,
                global_elapsed_sec=58.0,
                total_duration_sec=60.0,
            )
            self.assertTrue(r2["cleared"])
            self.assertEqual(get_conversation_bookmarks(d, "conv-1"), {})

            # Explicit clear works
            save_bookmark(
                d,
                conversation_id="conv-1",
                message_id="msg-2",
                chunk_index=1,
                chunk_offset_sec=2.0,
                global_elapsed_sec=10.0,
                total_duration_sec=50.0,
            )
            self.assertTrue(clear_bookmark(d, conversation_id="conv-1", message_id="msg-2")["cleared"])
            self.assertEqual(get_conversation_bookmarks(d, "conv-1"), {})

    def test_mp3_id3_vbr_strip_and_frame_stitching(self) -> None:
        id3v2 = b"ID3\x03\x00\x00\x00\x00\x00\x0a" + b"0123456789"
        xing_frame = bytes([0xFF, 0xFB, 0x90, 0x00]) + b"\x00" * 32 + b"Xing" + b"\x00" * (417 - 40)
        audio1 = _make_mpeg1_l3_frame(0x33)
        audio2 = _make_mpeg1_l3_frame(0x77)
        id3v1 = b"TAG" + b"\x00" * 125

        chunk1 = id3v2 + xing_frame + audio1 + id3v1
        chunk2 = id3v2 + audio2 + id3v1
        stitched = stitch_mp3_chunks([chunk1, chunk2])

        self.assertEqual(stitched, audio1 + audio2)
        self.assertNotIn(b"ID3", stitched)
        self.assertNotIn(b"Xing", stitched)
        self.assertNotIn(b"TAG", stitched)

    def test_wav_cache_reuse_export_zero_cost_and_mixed_zip_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            out_dir = d / "exports"
            save_config(d, {"provider": "local", "localVoice": "Tingting", "rate": 1.0, "exportDir": str(out_dir)})
            cfg = load_config(d)

            text = "第一段介绍图书馆的新书推荐。\n\n" + "第二段测试本地缓存零费用导出。" * 20
            chunks = split_text_chunks(text)
            self.assertGreaterEqual(len(chunks), 2)

            # Populate only first chunk -> must prompt confirmation (never auto-spend)
            cdir = d / "cache"
            cdir.mkdir(parents=True, exist_ok=True)
            k0 = cache_key_for_text(cfg, chunks[0])
            (cdir / f"{k0}.wav").write_bytes(_make_pcm_wav(600))

            preview = export_reply_audio(d, text=text, title="Library_Report", message_index=404, already_clean=True)
            self.assertFalse(preview["ok"])
            self.assertTrue(preview["needsConfirm"])
            self.assertEqual(preview["cachedChunks"], 1)
            self.assertEqual(preview["missingChunks"], len(chunks) - 1)

            # Populate remaining chunks -> full WAV stitched at 0 cost
            for ch in chunks[1:]:
                k = cache_key_for_text(cfg, ch)
                (cdir / f"{k}.wav").write_bytes(_make_pcm_wav(800))

            res = export_reply_audio(d, text=text, title="Library_Report", message_index=404, already_clean=True)
            self.assertTrue(res["ok"])
            self.assertEqual(res["format"], "wav")
            self.assertEqual(res["synthesizedChunks"], 0)
            exported_path = Path(res["filePath"])
            self.assertTrue(exported_path.is_file())
            with wave.open(str(exported_path), "rb") as w:
                self.assertEqual(w.getnframes(), 600 + 800 * (len(chunks) - 1))

            # Mixed codec (chunk 0 wav + chunk 1 mp3) -> graceful ZIP archive fallback
            k1 = cache_key_for_text(cfg, chunks[1])
            (cdir / f"{k1}.wav").unlink()
            (cdir / f"{k1}.mp3").write_bytes(_make_mpeg1_l3_frame(0x44))

            res_zip = export_reply_audio(d, text=text, title="Mixed_Report", message_index=405, already_clean=True)
            self.assertTrue(res_zip["ok"])
            self.assertEqual(res_zip["format"], "zip")
            with zipfile.ZipFile(res_zip["filePath"], "r") as zf:
                names = zf.namelist()
                self.assertIn("manifest.txt", names)
                self.assertIn("001_segment.wav", names)
                self.assertIn("002_segment.mp3", names)

    def test_notes_crud_triple_anchor_and_markdown_mirror(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            mirror_dir = d / "obsidian_mirror"
            mirror_dir.mkdir()
            save_config(d, {"notesMirrorDir": str(mirror_dir)})

            chunks_orig = [
                "读者来到首页，通常有两种需求。",
                "有些读者知道书名，想直接搜书。",
                "也有人想先看看本周有哪些新书值得读。",
                "页面底部列出开馆时间。",
            ]
            target_idx = 2
            res = add_note(
                d,
                conversation_id="conv-library",
                conversation_title="图书馆首页方案",
                message_id="m-404",
                message_index=404,
                quote="也有人想先看看本周有哪些新书值得读。",
                prev_context=chunks_orig[1],
                include_prev=False,
                comment="推荐三本新书",
                chunk_index=target_idx,
                chunk_text=chunks_orig[target_idx],
                offset_sec=42.5,
                ratio=target_idx / (len(chunks_orig) - 1),
            )
            note = res["note"]
            self.assertEqual(note["anchor"]["chunkHash"], compute_chunk_hash(chunks_orig[target_idx]))
            self.assertTrue(Path(res["internalMarkdownPath"]).is_file())
            self.assertTrue(Path(res["externalMirrorPath"]).is_file())

            # Toggle "include previous sentence" and edit comment -> mirrors update
            upd = update_note(
                d,
                conversation_id="conv-library",
                note_id=note["id"],
                include_prev=True,
                comment="核对搜索框与新书推荐的位置",
            )
            self.assertTrue(upd["note"]["includePrev"])
            md_content = Path(upd["externalMirrorPath"]).read_text(encoding="utf-8")
            self.assertIn("[前文]", md_content)
            self.assertIn("有些读者知道书名", md_content)
            self.assertIn("核对搜索框", md_content)

            # Tier 1: Exact hash match survives chunk index shift!
            shifted = ["新增引言段。"] + chunks_orig
            self.assertEqual(resolve_anchor_chunk(shifted, upd["note"]), 3)

            # Tier 2: Substring match survives minor cleaning-rule change breaking hash!
            tweaked = list(chunks_orig)
            tweaked[2] = "（修订）也有人想先看看本周有哪些新书值得读！"
            self.assertEqual(resolve_anchor_chunk(tweaked, upd["note"]), 2)

            # Tier 3: Ratio fallback when text is completely different
            rewritten = ["完全不同甲", "完全不同乙", "完全不同丙", "完全不同丁"]
            self.assertEqual(resolve_anchor_chunk(rewritten, upd["note"]), 2)

            # Query & delete
            qres = query_reading_notes(d, query="新书推荐")
            self.assertEqual(qres["totalCount"], 1)
            self.assertIn("回复 #404", qres["markdownSummary"])

            dres = delete_note(d, conversation_id="conv-library", note_id=note["id"])
            self.assertTrue(dres["deleted"])
            self.assertEqual(query_reading_notes(d, conversation_id="conv-library")["totalCount"], 0)

    def test_dual_space_read_backdrop_and_raw_latex_note_preservation(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # 1. readBackdrop persistence (defaults to warm cotton book-paper)
            self.assertEqual(load_config(d)["readBackdrop"], "paper")
            save_config(d, {"readBackdrop": "bokeh"})
            self.assertEqual(load_config(d)["readBackdrop"], "bokeh")
            save_config(d, {"readBackdrop": "paper"})
            self.assertEqual(load_config(d)["readBackdrop"], "paper")

            # 2. rawExcerpt preserves original physics LaTeX/Markdown in notes & mirror while keeping spoken anchor
            raw_eq = r"边界规范项满足 $\langle \psi | H^\dagger H | \psi \rangle \ge 0$。"
            spoken = "边界规范项满足 psi 与 H dagger H 的期望值非负。"
            res = add_note(
                d,
                conversation_id="conv-phys",
                conversation_title="规范对称笔记",
                message_id="m-7",
                message_index=7,
                quote=spoken,
                raw_excerpt=raw_eq,
                comment="核对 Hermitian 边界条件",
                chunk_index=1,
                chunk_text=spoken,
                offset_sec=18.2,
                ratio=0.5,
            )
            note = res["note"]
            self.assertEqual(note["rawExcerpt"], raw_eq)
            self.assertEqual(note["anchor"]["chunkHash"], compute_chunk_hash(spoken))
            md_txt = Path(res["internalMarkdownPath"]).read_text(encoding="utf-8")
            self.assertIn(r"\langle \psi | H^\dagger H | \psi \rangle", md_txt)
            q_latex = query_reading_notes(d, query="H^\\dagger")
            self.assertEqual(q_latex["totalCount"], 1)
            self.assertIn(r"\langle \psi | H^\dagger H | \psi \rangle", q_latex["markdownSummary"])

            # 3. AntigravityAdapter returns rawText alongside cleanText on active reply & get_message_detail
            brain = d / "brain"
            cid = "11111111-2222-3333-4444-555555555555"
            log_dir = brain / cid / ".system_generated" / "logs"
            log_dir.mkdir(parents=True)
            tx = log_dir / "transcript.jsonl"
            entry = {
                "timestamp": "2026-12-10T01:00:00Z",
                "type": "PLANNER_RESPONSE",
                "source": "MODEL",
                "content": f"推导核心：\n\n{raw_eq}",
            }
            tx.write_text(json.dumps(entry, ensure_ascii=False) + "\n", encoding="utf-8")

            adapter = AntigravityAdapter(brain_dir=brain)
            page = adapter.load_messages_page(cid, offset=0, limit=10)
            self.assertEqual(len(page["items"]), 1)
            item = page["items"][0]
            self.assertIn(r"\langle \psi | H^\dagger H | \psi \rangle", item["rawText"])
            self.assertNotIn("\\langle", item["cleanText"])

            detail = adapter.get_message_detail(cid, item["id"])
            self.assertIsNotNone(detail)
            assert detail is not None
            self.assertIn(r"\langle \psi | H^\dagger H | \psi \rangle", detail["rawText"])

    def test_editorial_pdf_annotations_intent_status_and_document_order(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # Add out-of-order annotations on draft m-10 (chunk 3 first, then chunk 0, then chunk 1 resolved)
            n_late = add_note(
                d,
                conversation_id="conv-essay",
                conversation_title="随笔二稿",
                message_id="m-10",
                message_index=10,
                quote="众所周知，在很多情况下",
                comment="套话删掉",
                intent="cut",
                chunk_index=3,
                char_start=5,
                offset_sec=40.0,
            )["note"]
            n_early = add_note(
                d,
                conversation_id="conv-essay",
                conversation_title="随笔二稿",
                message_id="m-10",
                message_index=10,
                quote="开篇节奏有点急",
                comment="补两句过渡",
                intent="rewrite",
                chunk_index=0,
                char_start=2,
                offset_sec=3.0,
            )["note"]
            n_done = add_note(
                d,
                conversation_id="conv-essay",
                conversation_title="随笔二稿",
                message_id="m-10",
                message_index=10,
                quote="这一段物理直觉很准",
                comment="保留即可",
                intent="keep",
                chunk_index=1,
                char_start=0,
                offset_sec=12.0,
            )["note"]
            # Mark n_done resolved and add an unrelated draft m-09 note
            upd = update_note(d, conversation_id="conv-essay", note_id=n_done["id"], status="resolved")
            self.assertEqual(upd["note"]["status"], "resolved")
            add_note(
                d,
                conversation_id="conv-essay",
                conversation_title="随笔二稿",
                message_id="m-09",
                message_index=9,
                quote="旧初稿里的旧批注",
                intent="verify",
                chunk_index=0,
            )

            # Query ONLY m-10 open notes in document order -> MUST be [n_early (chunk 0), n_late (chunk 3)]!
            q_doc = query_reading_notes(
                d,
                conversation_id="conv-essay",
                message_id="m-10",
                status="open",
                sort_order="document",
            )
            self.assertEqual(q_doc["totalCount"], 2)
            self.assertEqual([x["id"] for x in q_doc["notes"]], [n_early["id"], n_late["id"]])
            self.assertIn("改写", q_doc["markdownSummary"])
            self.assertIn("删减", q_doc["markdownSummary"])
            self.assertNotIn("旧初稿", q_doc["markdownSummary"])

            md_txt = Path(upd["internalMarkdownPath"]).read_text(encoding="utf-8")
            self.assertIn("[改写]", md_txt)
            self.assertIn("✓ 已解决", md_txt)

    def test_mcp_stdio_get_reading_notes_and_bookmarks_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            env = isolated_environment(td)
            proc = subprocess.Popen(
                [sys.executable, str(REPO / "server" / "mcp_server.py"), "--data-dir", td],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                encoding="utf-8",
                env=env,
            )
            assert proc.stdin and proc.stdout

            def rpc(req: dict) -> dict:
                proc.stdin.write(json.dumps(req) + "\n")
                proc.stdin.flush()
                line = proc.stdout.readline()
                return json.loads(line)

            try:
                rpc({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}})
                tools_resp = rpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
                tools = {t["name"]: t for t in tools_resp["result"]["tools"]}
                self.assertIn("get_reading_notes", tools)
                self.assertIn("model", tools["get_reading_notes"]["_meta"]["ui"]["visibility"])
                self.assertIn("vr_export_audio", tools)
                self.assertIn("vr_save_bookmark", tools)

                # Add a reading note via app tool, then retrieve via model-visible get_reading_notes
                add_resp = rpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 3,
                        "method": "tools/call",
                        "params": {
                            "name": "vr_add_note",
                            "arguments": {
                                "conversationId": "conv-stdio",
                                "conversationTitle": "图书馆年报",
                                "messageId": "m-9",
                                "messageIndex": 9,
                                "quote": "今年的借阅量增加了 18%。",
                                "comment": "今晚复核数据表",
                                "offsetSec": 65.0,
                            },
                        },
                    }
                )
                self.assertFalse(add_resp["result"].get("isError", False))

                model_resp = rpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 4,
                        "method": "tools/call",
                        "params": {"name": "get_reading_notes", "arguments": {"conversationId": "conv-stdio", "query": "借阅量"}},
                    }
                )
                sc = model_resp["result"]["structuredContent"]
                self.assertEqual(sc["totalCount"], 1)
                self.assertIn("今晚复核数据表", model_resp["result"]["content"][0]["text"])
            finally:
                proc.terminate()
                proc.wait(timeout=5)
                for stream in (proc.stdin, proc.stdout, proc.stderr):
                    if stream:
                        stream.close()

    def test_update_note_can_attach_and_clear_sketch(self) -> None:
        import base64
        import struct
        import zlib
        from core.notes import add_note, load_note_sketch, update_note

        def chunk(tag: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

        raw = b"\x00" + b"\xff\xfa\xf0" * 960
        png = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 960, 540, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw * 540, 1))
            + chunk(b"IEND", b"")
        )
        encoded = base64.b64encode(png).decode("ascii")

        with tempfile.TemporaryDirectory() as td:
            data_dir = Path(td)
            created = add_note(data_dir, conversation_id="conv-sk", message_id="m-1", quote="逆熵")
            nid = created["note"]["id"]
            self.assertFalse(created["note"].get("hasSketch"))

            upd = update_note(data_dir, conversation_id="conv-sk", note_id=nid, sketch_png=encoded)
            self.assertTrue(upd["note"]["hasSketch"])
            loaded = load_note_sketch(data_dir, "conv-sk", nid)
            self.assertTrue(loaded["imageDataUri"].startswith("data:image/png;base64,"))

            cleared = update_note(data_dir, conversation_id="conv-sk", note_id=nid, sketch_png="")
            self.assertFalse(cleared["note"].get("hasSketch"))
            with self.assertRaises(ValueError):
                load_note_sketch(data_dir, "conv-sk", nid)


if __name__ == "__main__":
    unittest.main()
