"""Unit tests for v0.5.0 《入夜以后》 14-artwork gallery, decoupled sound/art config,
custom local gallery sandbox security & transport downscaling, and v0.4.0 bug regressions.
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader_test_env import isolated_environment, link_fixture

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))

from core.local_art import TRANSPORT_SOFT_BYTES, list_local_artworks, load_local_artwork  # noqa: E402
from core.storage import VALID_ARTWORKS, load_config, save_config  # noqa: E402


def _make_large_png(width: int, height: int) -> bytes:
    """Create a valid high-entropy RGBA PNG > 600 KB using Python stdlib only."""
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    rows = bytearray()
    seed = 1234567
    for y in range(height):
        rows.append(0)
        for x in range(width):
            seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
            rows.append((seed >> 16) & 0xFF)
            rows.append((seed >> 8) & 0xFF)
            rows.append(seed & 0xFF)
    compressed = zlib.compress(bytes(rows), level=1)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", compressed) + chunk(b"IEND", b"")


class V050AfterNightAndCustomGalleryTests(unittest.TestCase):
    def test_v040_to_v050_config_migration_and_decoupling(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            # Legacy v0.4.0 config without `artwork` key
            (d / "config.json").write_text(
                json.dumps({"scene": "rain", "sceneVolume": 45, "scenicMuted": True}),
                encoding="utf-8",
            )
            migrated = load_config(d)
            self.assertEqual(migrated["scene"], "rain")
            self.assertEqual(migrated["artwork"], "rain")
            self.assertEqual(migrated["snowAmount"], 2.6)
            self.assertEqual(migrated["diptychLeft"], "bailong")
            self.assertEqual(migrated["diptychRight"], "gemini")
            self.assertEqual(migrated["customArtDir"], "")
            self.assertEqual(migrated["customArtFile"], "")

            # Decoupled artwork vs audio track + snowAmount snapping + diptych persistence
            saved = save_config(
                d,
                {
                    "scene": "train",
                    "artwork": "pixel",
                    "snowAmount": 1.38,
                    "diptychLeft": "rose",
                    "diptychRight": "daycat",
                    "customArtFile": "favorite.jpg",
                },
            )
            self.assertEqual(saved["scene"], "train")
            self.assertEqual(saved["artwork"], "pixel")
            self.assertEqual(saved["snowAmount"], 2.6)
            self.assertEqual(saved["diptychLeft"], "rose")
            self.assertEqual(saved["diptychRight"], "daycat")
            self.assertEqual(saved["customArtFile"], "favorite.jpg")

            # Salt scene accepted cleanly
            saved_salt = save_config(d, {"scene": "salt", "artwork": "salt", "snowAmount": 0.4})
            self.assertEqual(saved_salt["scene"], "salt")
            self.assertEqual(saved_salt["artwork"], "salt")
            self.assertEqual(saved_salt["snowAmount"], 0.45)

    def test_local_art_whitelist_traversal_defense_and_transport_downscale(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            art_dir = root / "my_gallery"
            outside_dir = root / "secret"
            art_dir.mkdir()
            outside_dir.mkdir()

            big_png = _make_large_png(720, 720)
            self.assertGreater(len(big_png), TRANSPORT_SOFT_BYTES)
            big_path = art_dir / "big_artwork.png"
            big_path.write_bytes(big_png)
            orig_bytes = big_path.read_bytes()

            (art_dir / "notes.txt").write_text("not an image", encoding="utf-8")
            (outside_dir / "secret.jpg").write_bytes(b"\xff\xd8\xff\xd9")
            link_fixture(art_dir / "escape.jpg", outside_dir / "secret.jpg")

            listing = list_local_artworks(str(art_dir))
            self.assertTrue(listing["valid"])
            self.assertEqual(listing["totalCount"], 1)
            self.assertEqual(listing["artworks"][0]["name"], "big_artwork.png")

            loaded = load_local_artwork(str(art_dir), "big_artwork.png")
            self.assertTrue(loaded["imageDataUri"].startswith("data:image/"))
            # Original file MUST remain byte-for-byte untouched!
            self.assertEqual(big_path.read_bytes(), orig_bytes)
            if sys.platform == "darwin":
                self.assertLessEqual(loaded["bytes"], TRANSPORT_SOFT_BYTES)

            for bad in ("../secret/secret.jpg", "escape.jpg", "notes.txt", "/etc/passwd", ""):
                with self.assertRaises(ValueError):
                    load_local_artwork(str(art_dir), bad)

    def test_all_19_artworks_aspect_ratio_and_mcp_stdio_roundtrip(self) -> None:
        scenes_dir = REPO / "assets" / "scenes"
        self.assertEqual(len(VALID_ARTWORKS), 19)
        for art_id in VALID_ARTWORKS:
            study = art_id.startswith("study_")
            p = scenes_dir / (art_id + (".webp" if study else ".jpg"))
            self.assertTrue(p.is_file(), f"Missing Retina artwork: {p}")
            if sys.platform == "darwin":
                info = subprocess.check_output(
                    ["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", str(p)],
                    encoding="utf-8",
                )
                self.assertIn("pixelWidth: 1086" if study else "pixelWidth: 816", info)
                self.assertIn("pixelHeight: 1448" if study else "pixelHeight: 1088", info)

        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            custom_dir = d / "custom_pics"
            custom_dir.mkdir()
            (custom_dir / "sample.png").write_bytes(_make_large_png(64, 64))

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
                expected_ver = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))["version"]
                init = rpc(1, "initialize", {"protocolVersion": "2025-03-26"})
                self.assertEqual(init["result"]["serverInfo"]["version"], expected_ver)

                r_save = rpc(2, "tools/call", {
                    "name": "vr_save_settings",
                    "arguments": {
                        "scene": "salt",
                        "artwork": "salt",
                        "snowAmount": 1.4,
                        "customArtDir": str(custom_dir),
                    },
                })
                sc = r_save["result"]["structuredContent"]
                self.assertEqual(sc["config"]["scene"], "salt")
                self.assertEqual(sc["config"]["artwork"], "salt")
                self.assertTrue(sc["localArt"]["valid"])
                self.assertEqual(sc["localArt"]["totalCount"], 1)

                r_art = rpc(3, "tools/call", {"name": "vr_get_scene_art", "arguments": {"scene": "salt_anchor"}})
                self.assertFalse(r_art["result"].get("isError", False))
                self.assertTrue(r_art["result"]["structuredContent"]["imageDataUri"].startswith("data:image/jpeg;base64,"))

                for sc_audio in ("vinyl", "train", "fireplace", "gemini", "study", "pad"):
                    r_aud = rpc(30, "tools/call", {"name": "vr_get_scene_audio", "arguments": {"scene": sc_audio}})
                    self.assertFalse(r_aud["result"].get("isError", False))
                    self.assertGreater(r_aud["result"]["structuredContent"]["bytes"], 100000)

                r_custom = rpc(4, "tools/call", {"name": "vr_load_local_art", "arguments": {"filename": "sample.png"}})
                self.assertFalse(r_custom["result"].get("isError", False))
                self.assertTrue(r_custom["result"]["structuredContent"]["imageDataUri"].startswith("data:image/png;base64,"))
            finally:
                assert proc.stdin and proc.stdout and proc.stderr
                proc.stdin.close()
                proc.stdout.close()
                proc.stderr.close()
                proc.wait(timeout=5)

    def test_dist_bundle_contains_dual_motion_engines_and_fixes(self) -> None:
        dist_html = REPO / "dist" / "app.html"
        self.assertTrue(dist_html.is_file())
        text = dist_html.read_text(encoding="utf-8")
        for token in (
            "root.NightMotion=",
            "root.LetterMotion=",
            "root.SupplementMotion=",
            "root.SceneLive =",
            "createSaltGorgeBuffer",
            "sliderToBaseGain",
            "computeBufferAutoTrim",
            "salt_helm",
            "salt_anchor",
            "ARTWORK_ORDER",
            "STORIES",
            "settings-footer",
            "vr_load_local_art",
            "SCENE_THUMBS",
            "scene-tree-pop",
            "paintInstantBootLqip",
            "root.GeminiLive =",
        ):
            self.assertIn(token, text, f"Missing expected symbol in dist/app.html: {token}")
        # Scenic tab must appear before Read tab in topbar; 七千年 pill must be first; snow room defaults to cat station ("pixel")
        self.assertLess(text.index('id="spaceScenicBtn"'), text.index('id="spaceReadBtn"'))
        self.assertLess(text.index('data-room="gemini"'), text.index('data-room="train"'))
        self.assertIn('defaultArtwork: "pixel"', text)

    def test_v051_snow_cat_default_local_thumb_and_disk_meta_cache(self) -> None:
        from adapters.antigravity import AntigravityAdapter

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            # Legacy v0.4.0 train config migrates directly to cat station ("pixel")
            d_cfg = root / "cfg"
            d_cfg.mkdir()
            (d_cfg / "config.json").write_text(json.dumps({"scene": "train"}), encoding="utf-8")
            migrated = load_config(d_cfg)
            self.assertEqual(migrated["artwork"], "pixel")

            # Custom gallery compact thumbnail works without touching original
            art_dir = root / "pics"
            art_dir.mkdir()
            img_path = art_dir / "cat_night.png"
            img_path.write_bytes(_make_large_png(512, 512))
            orig = img_path.read_bytes()
            th = load_local_artwork(str(art_dir), "cat_night.png", thumb=True)
            self.assertTrue(th["thumb"])
            self.assertTrue(th["imageDataUri"].startswith("data:image/"))
            self.assertEqual(img_path.read_bytes(), orig)

            # Persistent conv_index_cache.json accelerates cold restarts and updates on transcript append
            brain = root / "brain"
            data_dir = root / "data"
            data_dir.mkdir()
            logs = brain / "conv-fast" / ".system_generated" / "logs"
            logs.mkdir(parents=True)
            tf = logs / "transcript_full.jsonl"
            tf.write_text(
                "\n".join([
                    json.dumps({"type": "USER_INPUT", "content": "<USER_REQUEST>Snow cat check</USER_REQUEST>"}),
                    json.dumps({"type": "PLANNER_RESPONSE", "source": "MODEL", "step_index": 1, "content": "First reply."}),
                ]) + "\n",
                encoding="utf-8",
            )
            a1 = AntigravityAdapter(brain_dir=brain)
            p1 = a1.list_conversations_page(data_dir)
            self.assertEqual(p1["totalCount"], 1)
            self.assertEqual(p1["items"][0]["replyCount"], 1)
            self.assertTrue((data_dir / "conv_index_cache.json").is_file())

            # Fresh adapter reads disk cache cleanly
            a2 = AntigravityAdapter(brain_dir=brain)
            p2 = a2.list_conversations_page(data_dir)
            self.assertEqual(p2["items"][0]["replyCount"], 1)

            # Appending a new reply invalidates stale mtime/size and updates count to 2
            with tf.open("a", encoding="utf-8") as f:
                f.write(json.dumps({"type": "PLANNER_RESPONSE", "source": "MODEL", "step_index": 2, "content": "Second reply."}) + "\n")
            p3 = a2.list_conversations_page(data_dir)
            self.assertEqual(p3["items"][0]["replyCount"], 2)

    def test_v051_zero_jump_scene_tree_and_nondestructive_test_connection(self) -> None:
        from providers.registry import resolve_effective_params

        # Transient apiKey override works without mutating persisted config
        cfg = {"provider": "bailian", "bailianApiKey": "saved-bailian", "openaiApiKey": ""}
        p = resolve_effective_params(cfg, {"provider": "openai_compat", "apiKey": "temp-key", "model": "tts-1"})
        self.assertEqual(p["provider"], "openai_compat")
        self.assertEqual(p["apiKey"], "temp-key")
        self.assertEqual(cfg["provider"], "bailian")
        self.assertEqual(cfg["openaiApiKey"], "")

        # Built bundle carries zero-jump scene tree sync, auto-fade, outside-click guard & settings toast override
        html = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
        for token in (
            "function syncSceneTreeState(",
            "function scheduleSceneTreeAutoClose(",
            "sceneTreeDismissedAt",
            "#settingsPanel:not([hidden]) ~ .toast",
        ):
            self.assertIn(token, html)

    def test_all_ui_el_bindings_exist_in_state_and_html(self) -> None:
        import re

        index_html = (REPO / "ui" / "index.html").read_text(encoding="utf-8")
        state_js = (REPO / "ui" / "js" / "state.js").read_text(encoding="utf-8")
        html_ids = set(re.findall(r'\bid="([^"]+)"', index_html))
        el_block = re.search(r"const el = \{([\s\S]*?)\n\};", state_js)
        self.assertIsNotNone(el_block)
        el_map = {
            m.group(1): m.group(2)
            for m in re.finditer(r'(\w+)\s*:\s*document\.getElementById\("([^"]+)"\)', el_block.group(1))
        }
        self.assertIn("scenicVoiceNextBtn", el_map)
        missing_in_html = [(k, v) for k, v in el_map.items() if v not in html_ids]
        self.assertEqual(missing_in_html, [])

        missing_in_state = []
        for js_file in sorted((REPO / "ui" / "js").glob("*.js")):
            txt = js_file.read_text(encoding="utf-8")
            for m in re.finditer(r"\bel\.(\w+)\b", txt):
                if m.group(1) not in el_map:
                    missing_in_state.append((js_file.name, m.group(1)))
        self.assertEqual(missing_in_state, [])

    def test_t5b_marketplace_pure_native_manifest_and_zero_permissions(self) -> None:
        import os
        import mcp_server  # type: ignore

        manifest = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest.get("$schema"), "https://antigravity.google/schemas/v1/plugin.json")
        self.assertEqual(manifest.get("name"), "solis-reader")
        self.assertEqual(manifest.get("displayName"), "Solis Reader")
        self.assertEqual(manifest.get("logo"), "assets/logo.svg")
        self.assertEqual(manifest.get("license"), "MIT AND LicenseRef-Solis-Reader-Assets")
        self.assertTrue(1 <= len(manifest.get("suggestedPrompts") or []) <= 3)
        self.assertTrue((REPO / manifest["logo"]).is_file())

        # Pure-native zero-system-permission Marketplace package: no companion binary or bridge
        self.assertFalse((REPO / "companion").exists())
        self.assertFalse((REPO / "server" / "companion_bridge.py").exists())
        tool_names = {t["name"] for t in mcp_server.TOOLS}
        self.assertNotIn("vr_open_corner", tool_names)
        self.assertEqual(mcp_server.APP_URI, "ui://solis-reader/app.html")
        self.assertEqual(mcp_server.DISPLAY_NAME, "Solis Reader")

        # Scripts & skill layout match official Marketplace requirements
        launcher = REPO / "scripts" / "run_python.py"
        self.assertTrue(launcher.is_file())
        self.assertTrue(os.access(launcher, os.R_OK))
        skill_md = REPO / "skills" / "solis-reader" / "SKILL.md"
        self.assertTrue(skill_md.is_file())
        skill_txt = skill_md.read_text(encoding="utf-8")
        self.assertIn("name: solis-reader", skill_txt)
        self.assertIn("solis-reader_reader", skill_txt)

    def test_t15_zero_jump_paper_book_and_spread_storybook(self):
        html = (REPO / "ui" / "index.html").read_text(encoding="utf-8")
        css = "\n".join(p.read_text(encoding="utf-8") for p in sorted((REPO / "ui" / "css").glob("*.css")))
        scenic_js = "\n".join(
            (REPO / "ui" / "js" / fn).read_text(encoding="utf-8")
            for fn in ("audio_scene.js", "audio_focus.js", "scenic_stage.js", "scenic_tree_plaque.js", "story_subtitles.js")
        )
        gemini_js = (REPO / "ui" / "js" / "gemini_live.js").read_text(encoding="utf-8")
        catalog_js = (REPO / "ui" / "js" / "scenes_catalog.js").read_text(encoding="utf-8")

        # 1. [ 赏景 | 阅读 ] tab rename + decluttered topbar + book footer
        self.assertIn('>阅读</button>', html)
        self.assertNotIn('id="listToggleBtn"', html)
        self.assertNotIn('id="scenicVoiceModeBtn"', html)
        self.assertIn('id="bookFolioBar"', html)
        self.assertIn('id="scenicSubtitleText"', html)

        # 2. Zero-jump transitions (no LQIP scale snap, no ±18px slide offset, decode-first swap, smooth ear alpha)
        self.assertNotIn("transform: scale(1.03)", css)
        self.assertNotIn("translate3d(18px", css)
        self.assertNotIn("translate3d(-18px", css)
        self.assertIn("function decodeArtUri(", scenic_js)
        self.assertIn("const earBlend = smooth(", gemini_js)

        # 3. Padding-free inner scenic subtitle clamp + museum ornaments
        self.assertIn(".scenic-sub-text {", css)
        self.assertIn("text-wrap: balance;", css)
        self.assertIn("function splitSubtitleClauses(", scenic_js)

        # 4. Page-2 cotton-paper book Read space & full 28-paragraph 《下一班车》 open-book spread
        self.assertIn("--ink-accent: #b47441;", css)
        self.assertIn('--ui-read: "PingFang SC"', css)
        self.assertIn(".story-para.is-ticket", css)
        self.assertIn(".story-spread.is-two-page::before", css)
        self.assertIn("function paginateStory(", scenic_js)
        self.assertIn("我把手从袖口里拿出来，往白线前迈了半步。", catalog_js)
        self.assertIn("ticketLines:", catalog_js)
        self.assertIn("「十一点前说那句不算。手给我留着。」", catalog_js)
        self.assertNotIn(":root.has-scene-art .story-sheet", css)

    def test_custom_collection_manifest_pairs_and_booklet_security(self):
        from core.local_art import list_local_artworks, load_local_art_audio

        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "gallery"
            root.mkdir()
            (root / "left.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 64)
            (root / "right.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"1" * 64)
            (root / "loop.m4a").write_bytes(b"ftypM4A " + b"\x00" * 128)

            # Without collection.json -> manifest is None, artworks work normally
            res0 = list_local_artworks(str(root))
            self.assertTrue(res0["valid"])
            self.assertIsNone(res0["manifest"])
            self.assertEqual(res0["totalCount"], 2)

            # With valid collection.json -> enriches items, validates pairs, audioFile, motion & filters traversal
            manifest_data = {
                "pillLabel": "GalleryExtraLong",
                "collection": "My Custom Pair",
                "defaultAudio": "rain",
                "defaultAudioFile": "loop.m4a",
                "defaultAudioLabel": "Warm Nocturne",
                "items": {
                    "left.png": {
                        "title": "North Window",
                        "artistRole": "Left",
                        "position": [0.5, 0.2],
                        "audio": "train",
                        "audioFile": "loop.m4a",
                        "motion": [
                            {"type": "snow", "rect": [0, 0, 0.4, 0.4], "count": 20},
                            {"type": "evil_script", "count": 999},
                            {"type": "blink", "eyes": [{"cx": 0.5, "cy": 0.2, "rx": 0.03, "ry": 0.015}]},
                        ],
                    },
                    "right.png": {"title": "South Window", "artistRole": "Right", "audio": "invalid_audio", "audioFile": "../bad.m4a"},
                    "../escape.png": {"title": "Blocked"},
                },
                "pairs": [
                    {"id": "p1", "label": "Window", "left": "left.png", "right": "right.png", "caption": "Twin view", "audioFile": "loop.m4a", "audioLabel": "Nocturne"},
                    {"id": "bad", "label": "Missing", "left": "left.png", "right": "missing.png"},
                ],
                "story": {
                    "title": "Field Notes",
                    "pages": [["Line one."], ["## Section", "Line two."]],
                    "pageMeta": [{"headerLeft": "Notes"}, {"headerLeft": "Draft"}],
                },
            }
            (root / "collection.json").write_text(json.dumps(manifest_data), encoding="utf-8")
            res1 = list_local_artworks(str(root))
            m = res1["manifest"]
            self.assertIsNotNone(m)
            self.assertEqual(m["pillLabel"], "Galler")  # bounded to 6 chars
            self.assertEqual(m["defaultAudioFile"], "loop.m4a")
            self.assertEqual(len(m["pairs"]), 1)
            self.assertEqual(m["pairs"][0]["audioFile"], "loop.m4a")
            self.assertNotIn("../escape.png", m["items"])
            self.assertEqual(m["items"]["left.png"]["audio"], "train")
            self.assertNotIn("audio", m["items"]["right.png"])
            self.assertNotIn("audioFile", m["items"]["right.png"])
            self.assertEqual([x["type"] for x in m["items"]["left.png"]["motion"]], ["snow", "blink"])
            self.assertEqual(m["story"]["title"], "Field Notes")
            self.assertEqual(len(m["story"]["pages"]), 2)
            by_name = {a["name"]: a for a in res1["artworks"]}
            self.assertEqual(by_name["left.png"]["title"], "North Window")

            # Valid local audio loads safely; path traversal & non-audio extensions blocked
            aud = load_local_art_audio(str(root), "loop.m4a")
            self.assertEqual(aud["mimeType"], "audio/mp4")
            self.assertTrue(len(aud["audioBase64"]) > 10)
            with self.assertRaises(ValueError):
                load_local_art_audio(str(root), "../loop.m4a")
            with self.assertRaises(ValueError):
                load_local_art_audio(str(root), "left.png")

            # Symlinked collection.json outside root is rejected cleanly
            outside = Path(td) / "secret.json"
            outside.write_text('{"pillLabel":"BAD"}', encoding="utf-8")
            (root / "collection.json").unlink()
            link_fixture(root / "collection.json", outside)
            res2 = list_local_artworks(str(root))
            self.assertIsNone(res2["manifest"])

            # Existing vr_load_local_art tool also serves validated custom audio loops via { filename }
            import mcp_server  # type: ignore
            from core.storage import CacheIndex  # type: ignore
            old_data_dir = mcp_server.DATA_DIR
            old_cache = mcp_server.CACHE_INDEX
            try:
                tmp_data = Path(td) / "data"
                tmp_data.mkdir()
                mcp_server.DATA_DIR = tmp_data
                mcp_server.CACHE_INDEX = CacheIndex(tmp_data)
                (tmp_data / "config.json").write_text(
                    json.dumps({"customArtDir": str(root)}), encoding="utf-8"
                )
                rpc_aud = mcp_server._handle_tool_call("vr_load_local_art", {"filename": "loop.m4a"})
                self.assertEqual(rpc_aud["structuredContent"]["mimeType"], "audio/mp4")
                self.assertEqual(rpc_aud["structuredContent"]["audioBase64"], aud["audioBase64"])
                with self.assertRaises(ValueError):
                    mcp_server._handle_tool_call("vr_load_local_art", {"filename": "../loop.m4a"})
            finally:
                mcp_server.DATA_DIR = old_data_dir
                mcp_server.CACHE_INDEX = old_cache

            # Built bundle includes CustomMotion engine, vr_load_local_art audio routing & error fallback
            bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
            self.assertIn("window.CustomMotion", bundle)
            self.assertIn('callTool("vr_load_local_art", { filename })', bundle)
            self.assertIn("failedCustomAudios", bundle)

    def test_t2_build_chain_non_destruction_version_source_and_no_sips_hint(self):
        from unittest import mock
        import build_afternight_assets  # type: ignore
        import mcp_server  # type: ignore
        from core.local_art import load_local_artwork

        # 1) Single version source of truth (plugin.json -> SERVER_VERSION & dist/app.html APP_VERSION)
        ver = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))["version"]
        self.assertEqual(mcp_server.SERVER_VERSION, ver)
        bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
        self.assertIn(f'const APP_VERSION = "{ver}";', bundle)

        # 2) _patch_letter_motion_hooks is idempotent and injects beforeFrame/afterFrame/setPosition
        sample = (
            "      frame(key,clock,amount,paint)\n"
            "    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},\n"
        )
        once = build_afternight_assets._patch_letter_motion_hooks(sample)
        twice = build_afternight_assets._patch_letter_motion_hooks(once)
        self.assertEqual(once, twice)
        for tok in ("options.beforeFrame", "options.afterFrame", "setPosition(position)"):
            self.assertIn(tok, once)

        supp_sample = (
            "      frame(key,clock,amount,paint)\n"
            "    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},\n"
        )
        s_once = build_afternight_assets._patch_supplement_motion_hooks(supp_sample)
        s_twice = build_afternight_assets._patch_supplement_motion_hooks(s_once)
        self.assertEqual(s_once, s_twice)
        for tok in ("options.beforeFrame", "options.afterFrame", "setPosition(position)"):
            self.assertIn(tok, s_once)

        # Legacy Heavy Snow (1.4) smoothly upgrades to dense blizzard preset (2.6)
        from core.storage import _sanitize_snow_amount
        self.assertEqual(_sanitize_snow_amount(1.4), 2.6)
        self.assertEqual(_sanitize_snow_amount(2.6), 2.6)
        self.assertEqual(_sanitize_snow_amount(1.0), 1.0)
        self.assertEqual(_sanitize_snow_amount(0.45), 0.45)

        # 3) A malformed PNG should fail clearly even without a platform image decoder.
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            big = root / "huge.png"
            big.write_bytes(b"\x89PNG\r\n\x1a\n" + b"A" * (760 * 1024))
            with mock.patch("core.local_art._find_sips", return_value=None):
                with self.assertRaises(ValueError) as ctx:
                    load_local_artwork(str(root), "huge.png")
                self.assertIn("sips", str(ctx.exception))

    def test_unified_loudness_curve_limiter_and_auto_trim(self) -> None:
        audio_js = (REPO / "ui" / "js" / "audio_scene.js").read_text(encoding="utf-8")
        bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
        for tok in (
            "const DUCK_FACTOR = 0.3981072;",
            "const ANCHOR_50 = 0.40;",
            "function makeSoftLimiterCurve(",
            "function getAmbientDestination(",
            "tail.connect(gain).connect(getAmbientDestination()",
            "1681.974450955533",
            "38.13547087602444",
        ):
            self.assertIn(tok, audio_js, f"Missing loudness/limiter symbol in audio_scene.js: {tok}")
            self.assertIn(tok, bundle, f"Missing loudness/limiter symbol in dist/app.html: {tok}")

        # Verify soft-limiter math & ITU-R BS.1770 helpers via Python calibration module
        import calibrate_soundscapes  # type: ignore

        self.assertAlmostEqual(calibrate_soundscapes._soft_limit_peak(0.50), 0.50, places=6)
        self.assertAlmostEqual(calibrate_soundscapes._soft_limit_peak(0.68), 0.68, places=6)
        self.assertLessEqual(calibrate_soundscapes._soft_limit_peak(4.00), 0.8901)
        self.assertGreater(calibrate_soundscapes._soft_limit_peak(2.00), 0.86)
        self.assertIn("BUTTERWORTH_Q_DB = -3.0103", audio_js)

    def test_v055_self_audit_fixes_and_latex_rendering(self) -> None:
        timeline_js = (
            (REPO / "ui" / "js" / "markdown_math.js").read_text(encoding="utf-8")
            + "\n"
            + (REPO / "ui" / "js" / "timeline.js").read_text(encoding="utf-8")
        )
        notes_js = (REPO / "ui" / "js" / "notes.js").read_text(encoding="utf-8")
        scenic_js = "\n".join(
            (REPO / "ui" / "js" / fn).read_text(encoding="utf-8")
            for fn in ("audio_scene.js", "audio_focus.js", "scenic_stage.js", "scenic_tree_plaque.js", "story_subtitles.js")
        )
        app_js = "\n".join(
            (REPO / "ui" / "js" / fn).read_text(encoding="utf-8")
            for fn in ("app.js", "playback.js", "conversations.js", "settings_studio.js", "media_session.js")
        )
        catalog_js = (REPO / "ui" / "js" / "scenes_catalog.js").read_text(encoding="utf-8")
        index_html = (REPO / "ui" / "index.html").read_text(encoding="utf-8")
        styles_css = "\n".join(p.read_text(encoding="utf-8") for p in sorted((REPO / "ui" / "css").glob("*.css")))
        bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")

        # F1: Pin/selection during playback uses DOM block index + _blockToChunk / _chunkToBlock
        self.assertIn("el.lyricsStage._chunkToBlock = chunkToBlock;", timeline_js)
        self.assertIn("const blockToChunk = el.lyricsStage?._blockToChunk;", notes_js)
        self.assertIn("const chunkToBlock = el.lyricsStage?._chunkToBlock;", notes_js)

        # F2: LaTeX \(...\), \[...\], display mathblock, accent combining diacritics, scientific notation $...$
        for tok in (
            'kind: "mathblock"',
            "ACCENT_MAP",
            "wide(?:hat|tilde)|hat|bar|overline|tilde|vec|ddot|dot",
            "doc-mathblock",
        ):
            self.assertIn(tok, bundle, f"Missing LaTeX fix token in bundle: {tok}")
        self.assertIn(".lyric-seg.doc-mathblock", styles_css)

        # F3: Companion story playback supports both paragraphs & pages-only stories + Read-space tracking
        self.assertIn("function isStoryMessageId(", timeline_js)
        self.assertIn("state.activeStoryPlayback", scenic_js)
        self.assertIn("Array.isArray(st.pages) ? st.pages.flat()", scenic_js)
        self.assertIn("!isStoryMessageId(playback.activeMessageId)", app_js)

        # U1–U5 & S1–S2 polish checks
        self.assertIn("bottom: 222px;", styles_css)
        self.assertIn('gg: "≫"', timeline_js)
        self.assertIn('shortTitle: "寄信"', catalog_js)
        self.assertIn('shortTitle: "候车"', catalog_js)
        self.assertIn("卷一 · 盐谷三部曲", scenic_js)
        self.assertIn("19 幅", index_html)
        self.assertNotIn("14 幅", index_html)
        self.assertIn('id="scenicDiptychBtn"', index_html)
        self.assertIn("chunkBakedRates", app_js)
        self.assertIn("const hasLiveVoice = Boolean(", app_js)

    def test_v056_ambient_autoplay_probe_and_first_click_reliability(self) -> None:
        from core.storage import DEFAULT_CONFIG  # type: ignore

        self.assertTrue(DEFAULT_CONFIG["companionActive"])
        self.assertFalse(DEFAULT_CONFIG["scenicMuted"])
        audio_all = "\n".join(
            (REPO / "ui" / "js" / fn).read_text(encoding="utf-8")
            for fn in ("audio_scene.js", "audio_focus.js", "scenic_stage.js", "scenic_tree_plaque.js")
        )
        app_all = "\n".join(
            (REPO / "ui" / "js" / fn).read_text(encoding="utf-8")
            for fn in ("app.js", "conversations.js")
        )
        bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
        for tok in (
            "function tryAutoStartAmbient()",
            "function ensureSceneContext()",
            "function unlockScene({ force = false } = {})",
            "ambientBlockedByAutoplay",
            "is-awaiting-gesture",
            "needsAmbientWake",
            "prevOptAmbient",
        ):
            self.assertIn(tok, audio_all, f"Missing autoplay/first-click symbol in audio modules: {tok}")
            self.assertIn(tok, bundle, f"Missing autoplay/first-click symbol in dist/app.html: {tok}")
        self.assertIn("tryAutoStartAmbient();", app_all)

    def test_v059_custom_motion_zero_size_guard_and_resize_observer(self) -> None:
        custom_js = (REPO / "ui" / "js" / "custom_motion.js").read_text(encoding="utf-8")
        app_js = (REPO / "ui" / "js" / "app.js").read_text(encoding="utf-8")
        bundle = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
        # Never clamp a hidden 0x0 canvas to 1x1 (which stretches warm glints full-screen!)
        self.assertNotIn("rect.width || canvas.clientWidth || 1", custom_js)
        self.assertNotIn("rect.height || canvas.clientHeight || 1", custom_js)
        for tok in (
            "if (w < 8 || h < 8)",
            "if (liveW < 8 || liveH < 8) return;",
            "new ResizeObserver(onSurfaceResize)",
            "if (ro) ro.disconnect();",
            "clamp(scaleUnit * 0.011, 1.5, 16)",
        ):
            self.assertIn(tok, custom_js, f"Missing CustomMotion zero-size guard token: {tok}")
            self.assertIn(tok, bundle, f"Missing CustomMotion zero-size guard in bundle: {tok}")
        self.assertIn("resizeMotionEngines()", app_js)


if __name__ == "__main__":
    unittest.main()
