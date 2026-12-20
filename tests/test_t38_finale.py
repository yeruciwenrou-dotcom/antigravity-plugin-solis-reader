"""Unit tests for T3.8② Finale 19-artwork integration, responsive assets, and generic custom framing."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from assets_loader import EXTRA_SCENE_ART_ASSETS, available_scene_arts, load_scene_art  # noqa: E402
from core.local_art import list_local_artworks  # noqa: E402
from core.storage import (  # noqa: E402
    VALID_ARTWORKS,
    VALID_DIPTYCH_LEFT,
    VALID_DIPTYCH_RIGHT,
    VALID_STUDY_VARIANTS,
    load_config,
    save_config,
)


class TestT38FinaleIntegration(unittest.TestCase):
    def test_19_artworks_and_8_responsive_variants_load_cleanly(self) -> None:
        self.assertEqual(len(VALID_ARTWORKS), 19)
        self.assertIn("fireplace_camp", VALID_ARTWORKS)
        self.assertIn("study_bailong", VALID_ARTWORKS)
        self.assertIn("study_gemini", VALID_ARTWORKS)
        self.assertIn("study_bailong", VALID_DIPTYCH_LEFT)
        self.assertIn("study_gemini", VALID_DIPTYCH_RIGHT)
        self.assertEqual(VALID_STUDY_VARIANTS, ("game", "crunch", "glance"))

        avail = available_scene_arts(REPO)
        self.assertEqual(len(avail), 19)
        for key in (*VALID_ARTWORKS, *EXTRA_SCENE_ART_ASSETS):
            loaded = load_scene_art(REPO, key)
            mime = "image/webp" if key.startswith("study_") else "image/jpeg"
            self.assertEqual(loaded["mimeType"], mime)
            if key.startswith("study_"):
                raw = (REPO / "assets" / "scenes" / (key + ".webp")).read_bytes()
                self.assertEqual(raw[8:16], b"WEBPVP8 ")
                size = tuple(int.from_bytes(raw[p:p+2], "little") & 0x3fff for p in (26, 28))
                expected = (1086, 1448)
                if key.endswith("_side"):
                    expected = {"study_bailong_side": (1024, 1536), "study_gemini_side": (941, 1672)}.get(key, (942, 1670))
                self.assertEqual(size, expected)
                self.assertLessEqual(loaded["bytes"], 450 * 1024)
            self.assertTrue(loaded["imageDataUri"].startswith(f"data:{mime};base64,"), f"Bad URI for {key}")
            self.assertGreater(loaded["bytes"], 20_000, f"Too small: {key}")
            self.assertLessEqual(loaded["bytes"], 520 * 1024, f"Too big: {key}")

    def test_folios_are_loadable_but_not_a_twentieth_scene(self) -> None:
        result = load_scene_art(REPO, "folios")
        self.assertTrue(result["imageDataUri"].startswith("data:image/webp;base64,"))
        self.assertLess(result["bytes"], 200 * 1024)
        self.assertNotIn("folios", available_scene_arts(REPO))

    def test_wide_layout_choice_survives_scene_updates(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            cfg = load_config(d)
            self.assertFalse(cfg["wideDiptych"])
            self.assertTrue(cfg["wideCustomDiptych"])
            save_config(d, {"wideDiptych": True, "wideCustomDiptych": False})
            save_config(d, {"sceneVolume": 0, "wideDiptych": "false"})
            cfg = load_config(d)
            self.assertIs(cfg["wideDiptych"], True)
            self.assertIs(cfg["wideCustomDiptych"], False)

    def test_study_gemini_variant_config_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            cfg0 = load_config(d)
            self.assertEqual(cfg0["studyGeminiVariant"], "game")

            for v in ("crunch", "glance", "game"):
                saved = save_config(d, {"studyGeminiVariant": v, "artwork": "study_gemini", "diptychLeft": "study_bailong", "diptychRight": "study_gemini"})
                self.assertEqual(saved["studyGeminiVariant"], v)
                self.assertEqual(saved["artwork"], "study_gemini")
                self.assertEqual(load_config(d)["studyGeminiVariant"], v)

            # Invalid variant must be ignored
            save_config(d, {"studyGeminiVariant": "invalid_xyz"})
            self.assertEqual(load_config(d)["studyGeminiVariant"], "game")

    def test_local_art_generic_framing_and_motion_sanitization(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "a.jpg").write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 64)
            (root / "b.jpg").write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 64)
            manifest = {
                "pillLabel": "Deck",
                "items": {
                    "a.jpg": {
                        "title": "Plate A",
                        "fit": "contain",
                        "minAspect": 0.52,
                        "topRatio": 0.38,
                        "motion": [
                            {"type": "snow", "rect": [0.5, 0.0, 1.0, 0.3], "vx": -0.15, "count": 20},
                            {"type": "fireflies", "hover": True, "cx": 0.12, "cy": 0.24, "r": 0.03},
                            {"type": "ripples", "cx": 0.66, "cy": 0.97, "rx": 0.14, "ry": 0.024, "count": 4},
                        ],
                    },
                    "b.jpg": {
                        "title": "Plate B",
                        "fit": "invalid_fit",
                        "minAspect": 99.0,
                    },
                },
                "pairs": [
                    {"id": "p1", "label": "Pair 1", "left": "a.jpg", "right": "b.jpg", "fit": "contain", "topRatio": 0.38}
                ],
            }
            (root / "collection.json").write_text(json.dumps(manifest), encoding="utf-8")
            listed = list_local_artworks(str(root))
            self.assertTrue(listed["valid"])
            by_name = {a["name"]: a for a in listed["artworks"]}
            self.assertEqual(by_name["a.jpg"]["fit"], "contain")
            self.assertAlmostEqual(by_name["a.jpg"]["minAspect"], 0.52)
            self.assertAlmostEqual(by_name["a.jpg"]["topRatio"], 0.38)
            types = [m["type"] for m in by_name["a.jpg"]["motion"]]
            self.assertEqual(types, ["snow", "fireflies", "ripples"])
            self.assertAlmostEqual(by_name["a.jpg"]["motion"][0]["vx"], -0.15)
            self.assertTrue(by_name["a.jpg"]["motion"][1]["hover"])
            self.assertAlmostEqual(by_name["a.jpg"]["motion"][2]["rx"], 0.14)
            self.assertNotIn("fit", by_name["b.jpg"])
            self.assertEqual(by_name["b.jpg"]["minAspect"], 1.0)
            self.assertEqual(listed["manifest"]["pairs"][0]["fit"], "contain")

    def test_brand_logo_svg_and_png_exist(self) -> None:
        svg = (REPO / "assets" / "logo.svg").read_text(encoding="utf-8")
        self.assertIn('viewBox="0 0 512 512"', svg)
        png = REPO / "assets" / "logo.png"
        self.assertTrue(png.is_file())
        self.assertEqual(png.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")

    def test_custom_relayout_non_reentrant_guard(self) -> None:
        aura = (REPO / "ui" / "js" / "aura.js").read_text(encoding="utf-8")
        stage = (REPO / "ui" / "js" / "scenic_stage.js").read_text(encoding="utf-8")
        self.assertIn("function resizeMotionEngines({ skipRelayout = false }", aura)
        self.assertIn("resizeMotionEngines({ skipRelayout: true })", stage)

    def test_hidden_tab_preserves_finale_stage_and_select_artwork_syncs_pair(self) -> None:
        aura = (REPO / "ui" / "js" / "aura.js").read_text(encoding="utf-8")
        stage = (REPO / "ui" / "js" / "scenic_stage.js").read_text(encoding="utf-8")
        self.assertIn("const shouldExist =", aura)
        self.assertIn("const canRun = Boolean(shouldExist && !document.hidden);", aura)
        self.assertIn("const canonPair = DIPTYCH_PAIRS.find", stage)


if __name__ == "__main__":
    unittest.main()
