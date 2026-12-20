"""Step 2 automated tests: acoustic calibration gate, local music security, and lazy scene art."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))
sys.path.insert(0, str(REPO / "tools"))

from reader_test_env import link_fixture
from core.local_music import list_local_tracks, load_local_track  # noqa: E402
from core.storage import load_config, save_config  # noqa: E402


class Step2AcousticAndMusicTests(unittest.TestCase):
    def test_calibration_profile_within_1_0db_and_no_clipping(self) -> None:
        cal_path = REPO / "assets" / "audio" / "calibration.json"
        self.assertTrue(cal_path.is_file(), "calibration.json must exist")
        cal = json.loads(cal_path.read_text(encoding="utf-8"))
        all_keys = ("rain", "fireplace", "vinyl", "train", "salt", "gemini", "study", "pad")
        for key in all_keys:
            self.assertIn(key, cal)
            self.assertLessEqual(cal[key]["maxPeak100Dbfs"], -0.45, f"{key} exceeds brickwall limiter ceiling")
            self.assertGreater(cal[key]["trimLinear"], 0.5)
            self.assertAlmostEqual(cal[key]["companion50Dbfs"], -22.0, delta=0.5)
            self.assertAlmostEqual(cal[key]["pure100Dbfs"], -14.0, delta=0.5)

        all_seven = [cal[k]["reading50Dbfs"] for k in all_keys]
        spread = max(all_seven) - min(all_seven)
        self.assertLessEqual(spread, 1.0, f"Soundscape loudness spread too wide: {spread:.2f} dB")

        # Verify standalone focus companion is +8.0 dB above speech-ducked reading level
        for k in all_keys:
            delta = cal[k]["companion50Dbfs"] - cal[k]["reading50Dbfs"]
            self.assertAlmostEqual(delta, 8.0, delta=0.25)

    def test_local_music_whitelist_and_traversal_defense(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            music_dir = root / "study_music"
            outside_dir = root / "secret"
            music_dir.mkdir()
            outside_dir.mkdir()

            # Valid audio + disallowed non-audio + symlink escape
            (music_dir / "01_nocturne.mp3").write_bytes(b"ID3" + b"\x00" * 128)
            (music_dir / "notes.txt").write_text("not audio", encoding="utf-8")
            (outside_dir / "escape.mp3").write_bytes(b"ID3" + b"\x00" * 128)
            link_fixture(music_dir / "link_escape.mp3", outside_dir / "escape.mp3")

            listing = list_local_tracks(str(music_dir))
            self.assertTrue(listing["valid"])
            self.assertEqual(listing["totalCount"], 1)
            self.assertEqual(listing["tracks"][0]["name"], "01_nocturne.mp3")

            # Valid load works
            loaded = load_local_track(str(music_dir), "01_nocturne.mp3")
            self.assertTrue(loaded["audioDataUri"].startswith("data:audio/mpeg;base64,"))

            # Traversal & symlink escape blocked
            for bad in ("../secret/escape.mp3", "link_escape.mp3", "notes.txt", "/etc/passwd"):
                with self.assertRaises(ValueError):
                    load_local_track(str(music_dir), bad)

    def test_companion_and_visual_settings_persist(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            save_config(
                d,
                {
                    "companionActive": True,
                    "scene": "rain",
                    "layerScene": "fireplace",
                    "layerVolume": 40,
                    "visualMode": "scene",
                    "sceneMotion": False,
                    "musicDir": "/tmp",
                    "musicVolume": 55,
                },
            )
            cfg = load_config(d)
            self.assertTrue(cfg["companionActive"])
            self.assertEqual(cfg["layerScene"], "fireplace")
            self.assertEqual(cfg["layerVolume"], 40)
            self.assertEqual(cfg["visualMode"], "scene")
            self.assertFalse(cfg["sceneMotion"])
            self.assertEqual(cfg["musicVolume"], 55)

            save_config(d, {"scene": "study", "artwork": "study_gemini", "layerScene": "rain"})
            cfg2 = load_config(d)
            self.assertEqual(cfg2["scene"], "study")
            self.assertEqual(cfg2["artwork"], "study_gemini")
            self.assertEqual(cfg2["layerScene"], "rain")

    def test_scene_artwork_lazy_load_and_size_budget(self) -> None:
        import mcp_server  # noqa: E402

        available = mcp_server._available_scene_arts()
        for name in (
            "pixel", "train", "rain", "koi", "fireplace", "vinyl", "mirror",
            "salt", "salt_helm", "salt_anchor",
            "rose", "blue", "daydragon", "daycat", "bailong", "gemini",
        ):
            self.assertIn(name, available)
            art = mcp_server._load_scene_art(name)
            self.assertEqual(art["scene"], name)
            self.assertTrue(art["imageDataUri"].startswith("data:image/jpeg;base64,"))
            self.assertGreater(art["bytes"], 10_000)
            self.assertLessEqual(art["bytes"], 450 * 1024, f"{name} artwork exceeds 450 KB Retina budget")

        # Verify lazy-loaded audio tracks for all 7 recorded scenes (rain, fireplace, vinyl, train, gemini, study, pad)
        for scene_id in ("rain", "fireplace", "vinyl", "train", "gemini", "study", "pad"):
            aud = mcp_server._load_scene_audio(scene_id)
            self.assertEqual(aud["scene"], scene_id)
            self.assertGreater(aud["bytes"], 20_000)
            self.assertTrue(len(aud["audioBase64"]) > 20_000)

        # Verify 21 micro-thumbnails stay compact and built HTML stays lean (<1.80 MB; lazy-loaded art/audio excluded)
        thumbs_path = REPO / "assets" / "scenes" / "thumbs.json"
        self.assertTrue(thumbs_path.is_file(), "thumbs.json must exist")
        thumbs = json.loads(thumbs_path.read_text(encoding="utf-8"))
        self.assertEqual(len(thumbs), 21)
        self.assertLessEqual(thumbs_path.stat().st_size, 220 * 1024)

        dist_html = REPO / "dist" / "app.html"
        if dist_html.is_file():
            text = dist_html.read_text(encoding="utf-8")
            self.assertIn("CALIBRATED_SCENES", text)
            self.assertIn("SCENE_THUMBS", text)
            # Heavy ambient recordings are lazy-loaded via vr_get_scene_audio (never bloated in HTML)
            for heavy_id in ("recording-rain", "recording-fireplace", "recording-train", "recording-vinyl", "recording-study", "recording-pad"):
                self.assertNotIn(heavy_id, text)
            self.assertLess(len(text.encode("utf-8")), 1800 * 1024)

    def test_near_field_ir_is_balanced_and_unity(self) -> None:
        from generate_dsp_assets import generate_near_voice_ir  # noqa: E402

        _, _, diag = generate_near_voice_ir()
        self.assertLessEqual(abs(diag["avg_energy_db"]), 0.15)
        self.assertLessEqual(abs(diag["lr_diff_db"]), 0.40)


if __name__ == "__main__":
    unittest.main()
