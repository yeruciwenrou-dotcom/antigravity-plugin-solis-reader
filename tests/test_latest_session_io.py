"""Read a coherent recent-session record, including during transient sharing conflicts."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
from core import storage


class LatestSessionIOTests(unittest.TestCase):
    def test_single_transient_open_denial(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            storage.write_latest_session(root, "tea", "tea.jsonl")
            original = Path.open
            attempts = []

            def briefly_busy(path, *args, **kwargs):
                if path.name == "latest_session.json":
                    attempts.append(1)
                    if len(attempts) == 1:
                        raise PermissionError("transient sharing conflict")
                return original(path, *args, **kwargs)

            with mock.patch.object(Path, "open", briefly_busy):
                record = storage.read_latest_session(root)
            self.assertEqual(record.get("conversationId"), "tea")
            self.assertEqual(record.get("transcriptPath"), "tea.jsonl")
            self.assertEqual(len(attempts), 2)

    def test_missing_broken_and_deleted_do_not_reuse_previous_session(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            self.assertEqual(storage.read_latest_session(root / "missing"), {})
            self.assertFalse((root / "missing").exists())
            storage.write_latest_session(root, "tea", "tea.jsonl")
            self.assertEqual(storage.read_latest_session(root)["conversationId"], "tea")
            path = root / "latest_session.json"
            for bad in (b"{", b"[]", b"\xff"):
                path.write_bytes(bad)
                self.assertEqual(storage.read_latest_session(root), {})
            path.unlink()
            self.assertEqual(storage.read_latest_session(root), {})

    def test_persistent_denial_is_bounded(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            storage.write_latest_session(root, "tea", "tea.jsonl")
            original = Path.open
            attempts = []

            def blocked(path, *args, **kwargs):
                if path.name == "latest_session.json":
                    attempts.append(1)
                    raise PermissionError("persistent denial")
                return original(path, *args, **kwargs)

            with mock.patch.object(Path, "open", blocked):
                self.assertEqual(storage.read_latest_session(root), {})
            self.assertIn(len(attempts), range(1, 6))
