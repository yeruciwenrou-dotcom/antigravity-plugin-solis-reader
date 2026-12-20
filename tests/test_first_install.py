"""Exercise first installation and recovery with a disposable program and profile."""
from pathlib import Path
from contextlib import redirect_stdout
import io
import json
import sys
import tempfile
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "tools"))
import install


class FirstInstall(unittest.TestCase):
    def setUp(self):
        output = redirect_stdout(io.StringIO())
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.root = self.home / "config/plugins/solis-reader"
        self.data = self.home / "data"
        for key, value in [("PLUGIN_DIR", self.root), ("DATA_DIR", self.data),
                           ("LEGACY_DATA_DIR", self.home / "legacy")]:
            override = patch.object(install, key, value)
            override.start()
            self.addCleanup(override.stop)

    def seed(self):
        self.root.mkdir(parents=True)
        (self.root / "plugin.json").write_text(json.dumps({"name":"solis-reader"}))
        (self.root / "keep.txt").write_text("previous")
        self.data.mkdir()
        (self.data / "notes.txt").write_text("private")

    def test_check_writes_nothing(self):
        install.preflight()
        self.assertFalse(list(self.home.iterdir()))

    def test_unrecognized_directory_protected(self):
        self.root.mkdir(parents=True)
        (self.root / "local.txt").write_text("safe")
        with self.assertRaises(SystemExit):
            install.install_plugin(migrate=False)
        self.assertEqual((self.root / "local.txt").read_text(), "safe")

    def test_failed_final_start_reinstates_previous_program(self):
        self.seed()
        probe = install.verify_install
        calls = []
        def fail_after_rename(root):
            calls.append(root)
            if root == self.root:
                self.assertTrue((root / "dist/app.html").is_file())
                raise SystemExit("simulated startup failure")
            probe(root)
        with patch.object(install, "verify_install", fail_after_rename):
            with self.assertRaisesRegex(SystemExit, "simulated startup failure"):
                install.install_plugin(migrate=False)
        self.assertEqual(len(calls), 2)
        self.assertEqual((self.root / "keep.txt").read_text(), "previous")
        self.assertEqual((self.data / "notes.txt").read_text(), "private")
        self.assertFalse((self.root / "dist/app.html").exists())

    def test_successful_upgrade_backs_up_extras_and_leaves_notes(self):
        self.seed()
        install.install_plugin(migrate=False)
        self.assertTrue((self.root / "dist/app.html").is_file())
        backups = list(self.home.glob("config/solis-backup-*/solis-reader/keep.txt"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_text(), "previous")
        self.assertEqual((self.data / "notes.txt").read_text(), "private")
        self.assertFalse((self.root / "keep.txt").exists())

    def test_reconfigure_preserves_hook_arguments_and_installed_guides(self):
        install.install_plugin(migrate=False)
        before = [(self.root / f).read_bytes() for f in ("mcp_config.json", "hooks.json")]
        install.configure_runtime(self.root, sys.executable, windows=sys.platform == "win32")
        after = [(self.root / f).read_bytes() for f in ("mcp_config.json", "hooks.json")]
        self.assertEqual(before, after)
        for rel in ("skills/solis-reader/SKILL.md", "docs/INSTALL.md", "docs/INSTALL.zh-CN.md",
                    "CONTRIBUTING.md", "SECURITY.md"):
            self.assertEqual((self.root / rel).read_bytes(), (REPO / rel).read_bytes())

    def test_reject_unrelated_startup_command(self):
        self.seed()
        (self.root / "mcp_config.json").write_text(json.dumps({"mcpServers":{"reader":{
            "command":"echo","args":["wrong"]}}}))
        with patch.object(install.subprocess, "run") as run:
            with self.assertRaises(SystemExit):
                install.verify_install(self.root)
            run.assert_not_called()
