"""Automated tests for T5A native Chinese/English localization."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT / "server") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "server"))

from core import notes as notes_mod
from core import storage, text_clean
from handlers import _pick_test_sample_text
from providers import local_say
from providers.registry import get_catalogs


class TestT5ALocalization(unittest.TestCase):
    def test_language_config_persistence_and_validation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            cfg0 = storage.load_config(data_dir)
            self.assertEqual(cfg0["language"], "auto")

            cfg_en = storage.save_config(data_dir, {"language": "en"})
            self.assertEqual(cfg_en["language"], "en")
            self.assertEqual(storage.load_config(data_dir)["language"], "en")

            cfg_zh = storage.save_config(data_dir, {"language": "zh"})
            self.assertEqual(cfg_zh["language"], "zh")

            # Invalid patch values are ignored so user config is never clobbered
            cfg_bad = storage.save_config(data_dir, {"language": "fr-FR"})
            self.assertEqual(cfg_bad["language"], "zh")

            # Reset to auto cleanly
            cfg_auto = storage.save_config(data_dir, {"language": "auto"})
            self.assertEqual(cfg_auto["language"], "auto")

    def test_all_provider_catalogs_have_english_labels(self) -> None:
        catalogs = get_catalogs()
        required_keys = [
            "providers",
            "geminiModels",
            "geminiVoices",
            "geminiStyles",
            "openaiPresets",
            "openaiVoices",
            "elevenlabsModels",
            "elevenlabsVoices",
            "bailianModels",
            "bailianVoices",
            "bailianLanguages",
            "localVoices",
        ]
        for key in required_keys:
            items = catalogs.get(key) or []
            self.assertGreater(len(items), 0, f"Catalog {key} should not be empty")
            for item in items:
                self.assertTrue(
                    bool(item.get("labelEn")),
                    f"Missing labelEn on {key} item {item.get('id')!r}",
                )

    def test_bundle_contains_i18n_catalog_and_stories(self) -> None:
        bundle_path = REPO_ROOT / "dist" / "app.html"
        self.assertTrue(bundle_path.exists(), "dist/app.html must be built")
        html = bundle_path.read_text(encoding="utf-8")

        self.assertIn(':root[lang^="en"]', html)
        self.assertIn("uiLanguageSelect", html)
        self.assertIn("applyStaticI18n", html)
        self.assertIn("refreshLocalizedUI", html)
        self.assertIn("setHostLocaleHint", html)
        self.assertIn("Night Voyage Across the Salt Sea", html)
        self.assertIn("The Next Train", html)
        self.assertIn("Winter Moonflower", html)
        self.assertIn("Gemina", html)
        self.assertNotIn("Geminai", html)
        self.assertIn("Bailong", html)
        # Verify restored synesthesia & UI polish strings
        self.assertIn("could hear which ship was hers", html)
        self.assertIn("grew hot in my clenched palm", html)
        self.assertIn("cold, pale shaft of moonlight", html)
        self.assertIn("A train and a bus passing in opposite directions", html)
        self.assertIn("my eyes brimming with warmth", html)
        self.assertIn("Pause in Background", html)
        self.assertNotIn("Pause on Blur", html)
        self.assertIn("入夜八景 · 雪夜短篇", html)
        self.assertNotIn("入夜七景", html)

        # Verify all 19 artworks have English metadata entries
        for art_id in (
            "pixel", "train", "rain", "koi", "fireplace", "fireplace_camp", "vinyl", "mirror",
            "salt", "salt_helm", "salt_anchor",
            "rose", "blue", "daydragon", "daycat", "bailong", "gemini",
            "study_bailong", "study_gemini",
        ):
            self.assertIn(f"  {art_id}: {{", html, f"Missing EN_ARTWORKS entry for {art_id}")

        self.assertIn("EN_STUDY_GEMINI_VARIANTS", html)
        self.assertIn("Hold On, Almost Cleared", html)
        self.assertIn("Want One Too?", html)

        size_kb = len(html.encode("utf-8")) / 1024.0
        self.assertLess(size_kb, 1800.0, f"dist/app.html grew to {size_kb:.1f} KB")

    def test_english_curly_quote_spacing_preserved(self) -> None:
        sample = (
            "The Next Train.\n\n"
            "Only two iron rails remained on the ocean floor. "
            "“I’m taking the next train. Same old place—don’t forget to meet me.” "
            "She never looked back."
        )
        chunks = text_clean.split_text_chunks(text_clean.clean_text_for_speech(sample))
        joined = " ".join(chunks)
        self.assertIn("floor. “I’m", joined)
        self.assertIn("me.” She", joined)

    def test_voice_preview_sample_respects_language(self) -> None:
        en_sample = _pick_test_sample_text({"language": "en", "localVoice": "auto"}, "local")
        self.assertTrue(en_sample.startswith("Hello"))

        zh_sample = _pick_test_sample_text({"language": "zh", "localVoice": "auto"}, "local")
        self.assertIn("你好", zh_sample)

        for voice, sample in [("zh", zh_sample), ("cmn", zh_sample), ("en", en_sample)]:
            lang = "zh" if voice == "en" else "en"
            self.assertEqual(_pick_test_sample_text({"language": lang, "localVoice": voice}, "local"), sample)

        # Explicit live UI override wins even before settings are saved
        en_live = _pick_test_sample_text(
            {"language": "zh", "localVoice": "auto"},
            "local",
            {"voice": "auto", "uiLanguage": "en"},
        )
        self.assertTrue(en_live.startswith("Hello"))

        # Explicit voice wins over UI language
        self.assertIn("你好", _pick_test_sample_text({"language": "en"}, "local", {"voice": "Tingting"}))
        self.assertTrue(_pick_test_sample_text({"language": "zh"}, "local", {"voice": "Samantha"}).startswith("Hello"))

        # Cloud engines & Bailian languageHint
        self.assertTrue(_pick_test_sample_text({"language": "zh"}, "gemini").startswith("Hello"))
        self.assertTrue(_pick_test_sample_text({"language": "zh"}, "bailian", {"languageHint": "en"}).startswith("Hello"))
        self.assertIn("你好", _pick_test_sample_text({"language": "en"}, "bailian", {"languageHint": ""}))

    def test_notes_markdown_and_query_localize_to_english(self) -> None:
        cjk = re.compile(r"[\u4e00-\u9fff]")
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            storage.save_config(d, {"language": "en"})
            res = notes_mod.add_note(
                d,
                conversation_id="conv_en_1",
                conversation_title="Quantum Entropy Draft",
                message_id="m1",
                message_index=3,
                quote="Entropy bounds constrain finite-precision readouts.",
                prev_context="Prior work considered ideal projective measurements.",
                include_prev=True,
                comment="Tighten notation before submission.",
                intent="rewrite",
                chunk_index=1,
            )
            md_txt = Path(res["internalMarkdownPath"]).read_text(encoding="utf-8")
            self.assertIn("# Reading Notes: Quantum Entropy Draft", md_txt)
            self.assertIn("[Rewrite]", md_txt)
            self.assertIn("*[Prev]*", md_txt)
            self.assertIsNone(cjk.search(md_txt), f"Unexpected CJK in EN markdown mirror:\n{md_txt}")

            qres = notes_mod.query_reading_notes(d, query="rewrite", sort_order="document")
            self.assertEqual(qres["totalCount"], 1)
            self.assertIn("Reply #3", qres["markdownSummary"])
            self.assertIn("Rewrite", qres["markdownSummary"])
            self.assertIsNone(cjk.search(qres["markdownSummary"]), f"Unexpected CJK in EN summary:\n{qres['markdownSummary']}")

    def test_non_macos_local_voices_hide_macos_labels(self) -> None:
        with mock.patch.object(local_say.sys, "platform", "win32"):
            voices = local_say.get_local_voices()
        self.assertGreaterEqual(len(voices), 2)
        for v in voices:
            self.assertNotIn("macOS", v.get("labelEn", ""))
            self.assertNotIn("macOS", v.get("label", ""))

    def test_backend_runtime_errors_are_english_first(self) -> None:
        cjk = re.compile(r"[\u4e00-\u9fff]")
        targets = [
            REPO_ROOT / "server/assets_loader.py",
            REPO_ROOT / "server/core/exporter.py",
            REPO_ROOT / "server/core/local_art.py",
            REPO_ROOT / "server/core/local_music.py",
            REPO_ROOT / "server/providers/bailian.py",
            REPO_ROOT / "server/providers/elevenlabs.py",
            REPO_ROOT / "server/providers/gemini_tts.py",
            REPO_ROOT / "server/providers/local_say.py",
            REPO_ROOT / "server/providers/openai_compat.py",
            REPO_ROOT / "server/providers/registry.py",
        ]
        for path in targets:
            for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                s = line.strip()
                if s.startswith("raise ") and cjk.search(s):
                    self.fail(f"CJK leaked in backend exception {path.name}:{lineno}: {s}")

    def test_first_use_voice_guide_flags(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            pub0 = storage.get_public_config(d)
            self.assertFalse(pub0["hasSavedConfig"])
            self.assertFalse(pub0["voiceGuideDismissed"])

            storage.save_config(d, {"voiceGuideDismissed": True})
            pub1 = storage.get_public_config(d)
            self.assertTrue(pub1["hasSavedConfig"])
            self.assertTrue(pub1["voiceGuideDismissed"])

    def test_cold_start_language_sync_and_compact_english_short_titles(self) -> None:
        conv_js = (REPO_ROOT / "ui/js/conversations.js").read_text(encoding="utf-8")
        studio_js = (REPO_ROOT / "ui/js/settings_studio.js").read_text(encoding="utf-8")
        dict_js = (REPO_ROOT / "ui/js/i18n_dict.js").read_text(encoding="utf-8")
        # Pre-hydration language sync must refresh static DOM and still allow applyConfigToUI to run full localization
        self.assertIn("applyStaticI18n()", conv_js)
        self.assertIn("needsFullI18nRefresh()", studio_js)
        self.assertIn("markFullI18nApplied()", studio_js)
        # All English diptych half-card short titles must fit comfortably without ellipsis
        for m in re.finditer(r'shortTitle:\s*"([^"]+)"', dict_js):
            self.assertLessEqual(len(m.group(1)), 8, f"EN shortTitle too wide for half-card: {m.group(1)!r}")


if __name__ == "__main__":
    unittest.main()
