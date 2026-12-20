"""Extra regressions for conversation IDs and sketch rollback. No external services."""
from pathlib import Path
from unittest.mock import patch
import base64
import json
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
from adapters.antigravity import AntigravityAdapter
from core import notes


def canvas(red):
    def part(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    row = b"\0" + bytes((red, 20, 30, 255)) * 960
    raw = b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", 960, 540, 8, 6, 0, 0, 0))
    raw += part(b"IDAT", zlib.compress(row * 540)) + part(b"IEND", b"")
    return base64.b64encode(raw).decode("ascii")


class PocketBookTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_incremental_and_cold_reply_ids(self):
        for i, steps in enumerate(((1, None), (2, 3, None), (None, 0), (None, None),
                                   (1, 1, 1), (1, False), (1, "2"), (1, 2, 3))):
            cid = f"test{i}"
            path = self.root / cid / ".system_generated" / "logs" / "transcript.jsonl"
            path.parent.mkdir(parents=True)
            adapter = AntigravityAdapter(self.root)
            ids = []
            for position, idx in enumerate(steps):
                text = f"Reply {position}"
                row = dict(type="PLANNER_RESPONSE", source="MODEL", step_index=idx, content=text)
                with path.open("a", encoding="utf-8") as f:
                    f.write(json.dumps(row) + "\n")
                page = adapter.load_messages_page(cid)["items"]
                latest = page[0]["id"]
                self.assertNotIn(latest, ids, steps)
                self.assertEqual(adapter.get_message_detail(cid, latest)["rawText"], text)
                self.assertEqual(page[0]["cleanText"], text)
                ids.append(latest)
            cold = AntigravityAdapter(self.root).load_messages_page(cid)["items"]
            self.assertEqual([m["id"] for m in reversed(cold)], ids)
            if steps == (1, 2, 3):
                self.assertEqual(ids, [f"{cid}:{x}" for x in steps])

    def make_note(self):
        self.note = notes.add_note(self.root, conversation_id="test", message_id="m",
                                   quote="sample", comment="before", sketch_png=canvas(15))["note"]["id"]

    def replace(self, value):
        notes.update_note(self.root, conversation_id="test", note_id=self.note,
                          comment="after", sketch_png=value)

    def verify_pair(self, comment, color):
        self.assertEqual(notes.load_conversation_notes(self.root, "test")[0]["comment"], comment)
        image = notes.load_note_sketch(self.root, "test", self.note)["imageDataUri"]
        self.assertEqual(image.split(",")[1], canvas(color))
        self.assertFalse(list(self.root.rglob("*.tmp")))

    def test_redraw_failed_notebook_commit(self):
        self.make_note()
        with patch.object(notes, "atomic_write_text", side_effect=OSError("write denied")):
            with self.assertRaises(OSError):
                self.replace(canvas(200))
        self.verify_pair("before", 15)

    def test_failed_clear_or_malformed_redraw(self):
        self.make_note()
        with patch.object(notes, "atomic_write_text", side_effect=OSError("write denied")):
            with self.assertRaises(OSError):
                self.replace("")
        self.verify_pair("before", 15)
        with self.assertRaises(ValueError):
            self.replace("abcd")
        self.verify_pair("before", 15)

    def test_mirror_failure_after_commit(self):
        self.make_note()
        with patch.object(notes, "sync_markdown_mirror", side_effect=OSError("mirror unavailable")):
            with self.assertRaises(OSError):
                self.replace(canvas(200))
        self.verify_pair("after", 200)


if __name__ == "__main__":
    unittest.main()
