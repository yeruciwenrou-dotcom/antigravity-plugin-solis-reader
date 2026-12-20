#!/usr/bin/env python3
"""One-command release hygiene, build-chain integrity & version-source gate.

Checks:
1. Single version source of truth (`plugin.json` -> `mcp_server.SERVER_VERSION`,
   `dist/app.html` `APP_VERSION`, zero stray hardcoded version literals).
2. Build-chain non-destruction (`letter_motion.js` retains `GeminiLive` hooks,
   `calibration.json` holds all 8 calibrated scenes with <= 1.50 dB spread,
   `dist/app.html` matches fresh `build_app.build_html_string()`).
3. Artwork & notice completeness (19 artworks, responsive variants and thumbnails, notices).
4. Repo-wide privacy & hygiene regex scan (including `tests/`).
5. Local manifest and package checks. Run the host CLI separately.
6. Full unittest suite with `-W error::ResourceWarning`.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
import tempfile
from uuid import UUID
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "server"))
sys.path.insert(0, str(REPO / "tools"))

EXPECTED_ARTWORKS = (
    "pixel", "train", "rain", "koi", "fireplace", "fireplace_camp", "vinyl", "mirror",
    "salt", "salt_helm", "salt_anchor",
    "rose", "blue", "daydragon", "daycat", "bailong", "gemini",
    "study_bailong", "study_gemini",
)
EXPECTED_EXTRA_SCENE_ASSETS = (
    "study_gemini_crunch", "study_gemini_glance",
    "fireplace_camp_side", "bailong_side", "study_bailong_side",
    "study_gemini_side", "study_gemini_crunch_side", "study_gemini_glance_side",
)

FORBIDDEN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    # Use obvious fixture UUIDs in examples, never a real conversation identifier.
    ("session_uuid", re.compile(
        r"\b(?!11111111-2222-(?:3333-4444|4333-8444)-555555555555\b)"
        r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b", re.I,
    )),
    ("abs_home_path", re.compile(r"/(?:Users|home)/(?!you\b|yourname\b|username\b|example\b)[a-z][a-z0-9._-]{1,20}/")),
    ("ephemeral_subdomain", re.compile(r"https?://(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}\.[a-z0-9.-]+")),
]
DEV_LABEL_RE = re.compile(r"Voice Reader \(Dev\)")
LEGACY_BRAND_RE = re.compile(r"Antigravity Voice Reader")
ALLOWED_MANIFEST_KEYS = frozenset({
    "$schema", "name", "displayName", "description", "version", "disabled",
    "logo", "suggestedPrompts", "skills", "author", "homepage", "repository",
    "license", "keywords", "extensions",
})
FORBIDDEN_BRAND_PREFIXES = ("antigravity", "gemini", "claude", "cursor")


def _fail(msg: str) -> None:
    print(f"[FAIL] {msg}", file=sys.stderr)
    sys.exit(1)


def _ok(msg: str) -> None:
    print(f"[OK] {msg}")


def check_version_source() -> str:
    manifest = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))
    version = str(manifest.get("version") or "").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        _fail(f"Invalid version in plugin.json: {version!r}")

    import mcp_server  # type: ignore

    if mcp_server.SERVER_VERSION != version:
        _fail(f"mcp_server.SERVER_VERSION={mcp_server.SERVER_VERSION!r} != plugin.json {version!r}")

    if not (REPO / "dist" / "app.html").is_file():
        _fail("Build the panel first with python3 tools/build_app.py")
    dist_html = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
    expected_js = f'const APP_VERSION = "{version}";'
    if expected_js not in dist_html:
        _fail(f"dist/app.html missing {expected_js}")

    ver_re = re.compile(rf'(?<![\d.]){re.escape(version)}(?![\d.])')
    for root_name in ("server", "ui", "tools", "scripts"):
        root = REPO / root_name
        if not root.exists():
            continue
        for p in root.rglob("*"):
            if not p.is_file() or "__pycache__" in p.parts or p.suffix in (".pyc", ".jpg", ".png", ".m4a", ".ogg", ".wav"):
                continue
            txt = p.read_text(encoding="utf-8", errors="ignore")
            if ver_re.search(txt):
                _fail(f"Hardcoded version literal {version!r} found in {p.relative_to(REPO)}; read plugin.json instead")

    _ok(f"Single version source of truth verified: v{version}")
    return version


def check_build_chain_and_calibration() -> None:
    nm = (REPO / "ui" / "js" / "night_motion.js").read_text(encoding="utf-8")
    for tok in ("heavyScale", "options.beforeFrame", "options.afterFrame", "setPosition(position)"):
        if tok not in nm:
            _fail(f"ui/js/night_motion.js missing required hook {tok!r}")

    lm = (REPO / "ui" / "js" / "letter_motion.js").read_text(encoding="utf-8")
    for tok in ("options.beforeFrame", "options.afterFrame", "setPosition(position)"):
        if tok not in lm:
            _fail(f"ui/js/letter_motion.js missing required hook {tok!r}")

    sm = (REPO / "ui" / "js" / "supplement_motion.js").read_text(encoding="utf-8")
    for tok in ("options.beforeFrame", "options.afterFrame", "setPosition(position)"):
        if tok not in sm:
            _fail(f"ui/js/supplement_motion.js missing required hook {tok!r}")

    fm = (REPO / "ui" / "js" / "finale_motion.js").read_text(encoding="utf-8")
    for tok in ("options.beforeFrame", "options.afterFrame", "FinaleMotion=Object.freeze"):
        if tok not in fm:
            _fail(f"ui/js/finale_motion.js missing required hook {tok!r}")

    cal = json.loads((REPO / "assets" / "audio" / "calibration.json").read_text(encoding="utf-8"))
    for key in ("rain", "fireplace", "vinyl", "train", "gemini", "study", "pad", "salt"):
        if key not in cal:
            _fail(f"assets/audio/calibration.json missing scene {key!r}")
        if cal[key]["maxPeak100Dbfs"] > -0.45:
            _fail(f"Scene {key!r} exceeds -0.45 dBFS post-limiter ceiling: {cal[key]['maxPeak100Dbfs']}")
    all_eight = [cal[k]["reading50Dbfs"] for k in ("rain", "fireplace", "vinyl", "train", "salt", "gemini", "study", "pad")]
    spread = max(all_eight) - min(all_eight)
    if spread > 1.00:
        _fail(f"8-scene loudness spread {spread:.2f} dB > 1.00 dB")

    import build_app  # type: ignore

    expected_html = build_app.build_html_string(REPO)
    actual_html = (REPO / "dist" / "app.html").read_text(encoding="utf-8")
    if actual_html != expected_html:
        _fail("dist/app.html is stale; run `python3 tools/build_app.py`")
    for token in ("/*__APP_SCRIPTS__*/", "/*__EXT_APPS_SDK__*/", "/*__APP_STYLES__*/"):
        if token in actual_html:
            _fail(f"Unreplaced template token {token} in dist/app.html")

    _ok(f"Build chain fresh, letter_motion hooks intact, 8/8 scenes calibrated (spread {spread:.2f} dB)")


def check_assets_and_notices() -> None:
    scenes_dir = REPO / "assets" / "scenes"
    thumbs = json.loads((scenes_dir / "thumbs.json").read_text(encoding="utf-8"))
    for art_id in (*EXPECTED_ARTWORKS, *EXPECTED_EXTRA_SCENE_ASSETS):
        ext = ".webp" if art_id.startswith("study_") else ".jpg"
        original = scenes_dir / (art_id + ext)
        if not original.is_file():
            _fail(f"Missing scene artwork: {original.relative_to(REPO)}")
        sz = original.stat().st_size
        if sz <= 0 or sz > 520 * 1024:
            _fail(f"Artwork {original.name} out of size budget: {sz} bytes")
        if art_id in EXPECTED_ARTWORKS and not thumbs.get(art_id, "").startswith("data:image/jpeg;base64,"):
            _fail(f"Missing thumbnail for {art_id!r} in thumbs.json")
    for extra_thumb in ("study_gemini_crunch", "study_gemini_glance"):
        if extra_thumb not in thumbs or not thumbs[extra_thumb].startswith("data:image/jpeg;base64,"):
            _fail(f"Missing variant thumbnail for {extra_thumb!r} in thumbs.json")

    for language in ("en", "zh"):
        sample = REPO / "assets" / "audio" / f"sample-{language}.mp3"
        if not sample.is_file() or not 16000 < sample.stat().st_size < 100 * 1024:
            _fail(f"Missing or oversized demo {sample.name}")
    logo_svg = REPO / "assets" / "logo.svg"
    logo_png = REPO / "assets" / "logo.png"
    if not logo_svg.is_file() or 'viewBox="0 0 512 512"' not in logo_svg.read_text(encoding="utf-8"):
        _fail("Missing or invalid 512x512 assets/logo.svg")
    if not logo_png.is_file() or logo_png.stat().st_size < 5000:
        _fail("Missing or invalid assets/logo.png")

    manifest = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))
    if manifest.get("license") != "MIT AND LicenseRef-Solis-Reader-Assets":
        _fail("Manifest must distinguish project code from the bundled creative work.")
    for name, terms in {
        "LICENSE": ("MIT License", "docs/ASSETS_LICENSE.md"),
        "docs/ASSETS_LICENSE.md": (
            "LicenseRef-Solis-Reader-Assets", "ZipZipPipe", "148186519",
            "ApprenTice", "lshhhhhhh", "noncommercial", "限非商业使用",
        ),
        "README.md": ("docs/ASSETS_LICENSE.md", "ZipZipPipe"),
        "README.zh-CN.md": ("docs/ASSETS_LICENSE.md", "ZipZipPipe"),
        "ui/js/i18n_core.js": ("docs/ASSETS_LICENSE.md", "ZipZipPipe", "限非商业使用"),
        "ui/index.html": ("docs/ASSETS_LICENSE.md", "ZipZipPipe"),
    }.items():
        content = (REPO / name).read_text(encoding="utf-8")
        for term in terms:
            if term not in content:
                _fail(f"{name} missing licensing notice for {term!r}")

    # Match the SDK and license files to the published package digests.
    pinned = {
        "vendor/ext-apps.js": "d24b6ae50dbc989539db8287e217f41f0833f2b0a81ac4c6dbde444715ef5cd0",
        "docs/licenses/content-type.txt": "257aed98914108e91a337912727b6a802eef218248507f74b76faffaff517a38",
        "docs/licenses/eventsource-parser.txt": "0ed3f0dbbe73375664ee877b4cf571ce3e4b2e22ebf1a9dfb352643cba41df63",
        "docs/licenses/mcp.txt": "0382b0057770ca05e9c350a50aa3b1c1fea84da0bc81d723bf00b9aa841be58a",
        "docs/licenses/standard-schema.txt": "653b779005a3a4d64a7288c940f7b9a0e8f0b1e0375f6aa6af9473caf131e564",
        "docs/licenses/zod.txt": "3f1189b28e3866e0d979968d466b78f813f76827cfdca1fbb124cc0a5c8841f8",
    }
    for name, digest in pinned.items():
        path = REPO / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            _fail(f"Missing or changed {name}. Check upstream distribution and notices.")
    notices = (REPO / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    for tok in (
        *pinned,
        "docs/ASSETS_LICENSE.md",
        "ZipZipPipe",
        "@modelcontextprotocol/ext-apps 2.0.4",
        "matthewcwright.com/iwt10",
        "matthewcwright.com/5ojgy",
        "matthewcwright.com/2uogn",
        "SOUNDS_LICENSING.md",
        "rain.ogg",
        "fireplace.m4a",
        "vinyl.m4a",
        "train.m4a",
        "gemini-study.m4a",
        "study.m4a",
        "pad.m4a",
        "ui/js/night_motion.js",
        "ui/js/letter_motion.js",
        "ui/js/supplement_motion.js",
        "ui/js/finale_motion.js",
        "ui/js/finale_layout.js",
        "ui/js/finale_clock.js",
        "ui/js/gemini_live.js",
        "ui/js/scene_live.js",
        "ui/js/custom_motion.js",
        "assets/logo.svg",
    ):
        if tok not in notices:
            _fail(f"THIRD_PARTY_NOTICES.md missing attribution for {tok!r}")

    _ok("19/19 artworks + 8 responsive/variant assets, 21 thumbs & brand logos verified; required attribution names present")


# GitHub attachment IDs share the format of private conversation IDs.
# Keep reviewed links scoped to the pages that use them.
DEMO_URLS = tuple(
    f"https://github.com/user-attachments/assets/{UUID(hex=asset)}"
    for asset in ("f3b658f7d2734b5da13457ed6967363c", "1f70bbb91dd542fa9e63fd291a6f92f8")
)
MEDIA_BY_PAGE = {
    "README.md": DEMO_URLS[:1],
    "README.zh-CN.md": DEMO_URLS[1:],
}
PLAYER_BASE = "https://yeruciwenrou-dotcom.github.io/antigravity-plugin-solis-reader/"
PLAYERS_BY_PAGE = {
    "README.md": ("demo-en",),
    "README.zh-CN.md": ("demo-zh",),
    "docs/FILMS.md": ("demo-en", "demo-zh"),
    "docs/VOICES.md": ("voice-en", "voice-zh"),
    "docs/VOICES.zh-CN.md": ("voice-zh", "voice-en"),
}


def check_public_players() -> None:
    for page, players in PLAYERS_BY_PAGE.items():
        markup = (REPO / page).read_text(encoding="utf-8")
        for player in players:
            if markup.count(f"{PLAYER_BASE}{player}.html") != 1:
                _fail(f"Check the {player} playback link in {page}")
        for url in MEDIA_BY_PAGE.get(page, ()):
            if markup.splitlines().count(url) != 1:
                _fail(f"Check the embedded demo in {page}")
    _ok("Bilingual demo embeds and public player links verified")


def check_repo_hygiene() -> None:
    # Additional literal exclusions stay local, outside the release tree.
    exclusions = REPO / ".git" / "info" / "release-excludes"
    terms = ()
    if exclusions.is_file():
        terms = tuple(line.strip() for line in exclusions.read_text(encoding="utf-8").splitlines() if line.strip())
    scanned = 0
    for p in REPO.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(REPO)
        if ".git" in rel.parts or "__pycache__" in rel.parts:
            continue
        if p.suffix in (".mp3", ".ogg", ".m4a", ".wav", ".png", ".jpg", ".webp", ".pyc"):
            continue
        scanned += 1
        content = p.read_text(encoding="utf-8", errors="ignore")
        if any(term in content or term in rel.as_posix() for term in terms):
            _fail(f"Local exclusion matched in {rel}")
        for label, pat in FORBIDDEN_PATTERNS:
            target = content
            if label == "session_uuid":
                for url in MEDIA_BY_PAGE.get(rel.as_posix(), ()):
                    target = re.sub('^' + re.escape(url) + '$', ' ', target, flags=re.MULTILINE)
            m = pat.search(target)
            if m:
                _fail(f"Hygiene rule {label!r} matched in {rel}")
        if rel.parts[0] in ("ui", "server", "skills") or rel.name in ("plugin.json", "mcp_config.json", "hooks.json"):
            m_dev = DEV_LABEL_RE.search(content)
            if m_dev:
                _fail(f"Dev channel label leaked into runtime file {rel}")
            m_legacy = LEGACY_BRAND_RE.search(content)
            if m_legacy:
                _fail(f"Legacy host-prefixed brand leaked into runtime file {rel}")
    _ok(f"Repo-wide hygiene scan clean ({scanned} text files including tests/)")


def check_marketplace_strict() -> None:
    """Strict local replica of `agy plugin validate --strict` + pure-native zero-permission gate."""
    import os

    manifest = json.loads((REPO / "plugin.json").read_text(encoding="utf-8"))
    extra_keys = set(manifest.keys()) - ALLOWED_MANIFEST_KEYS
    if extra_keys:
        _fail(f"plugin.json contains non-schema keys: {sorted(extra_keys)}")
    if manifest.get("$schema") != "https://antigravity.google/schemas/v1/plugin.json":
        _fail("plugin.json missing official $schema URL")

    name = str(manifest.get("name") or "")
    display_name = str(manifest.get("displayName") or "")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", name):
        _fail(f"plugin.json name must be lowercase kebab-case: {name!r}")
    for pref in FORBIDDEN_BRAND_PREFIXES:
        if name.lower().startswith(pref) or display_name.lower().startswith(pref):
            _fail(f"plugin.json name/displayName must not start with forbidden prefix {pref!r}")

    desc = str(manifest.get("description") or "").strip()
    if len(desc) < 40 or len(desc) > 220:
        _fail(f"plugin.json description length out of Marketplace bounds: {len(desc)}")

    logo = str(manifest.get("logo") or "")
    if not logo or not (REPO / logo).is_file():
        _fail(f"plugin.json logo missing on disk: {logo!r}")

    prompts = manifest.get("suggestedPrompts")
    if not isinstance(prompts, list) or not (1 <= len(prompts) <= 3):
        _fail("plugin.json suggestedPrompts must contain 1..3 items")
    for item in prompts:
        if not isinstance(item, str) or not item.strip():
            _fail(f"plugin.json invalid suggestedPrompt: {item!r}")

    author = manifest.get("author")
    if isinstance(author, dict):
        if not str(author.get("name") or "").strip() or not str(author.get("url") or "").startswith("https://"):
            _fail("plugin.json author object requires non-empty name and https:// url")
    elif not isinstance(author, str) or not author.strip():
        _fail("plugin.json requires author")

    for url_field in ("homepage", "repository"):
        val = manifest.get(url_field)
        if val is not None and not str(val).startswith("https://"):
            _fail(f"plugin.json {url_field} must be https:// URL: {val!r}")

    # Validate mcp_config.json & executable scripts/
    mcp_cfg = json.loads((REPO / "mcp_config.json").read_text(encoding="utf-8"))
    servers = mcp_cfg.get("mcpServers")
    if not isinstance(servers, dict) or not servers:
        _fail("mcp_config.json missing non-empty mcpServers")
    for sname, scfg in servers.items():
        cmd_bin = str(scfg.get("command") or "")
        if "/" in cmd_bin or "\\" in cmd_bin:
            _fail(f"mcp_config.json server {sname!r} must use portable command name, not absolute path: {cmd_bin!r}")
        env_map = scfg.get("env") or {}
        for reserved in ("PLUGIN_ROOT", "PLUGIN_DATA"):
            if reserved in env_map:
                _fail(f"mcp_config.json server {sname!r} must not duplicate reserved env {reserved}")
    if not (REPO / "scripts" / "run_python.py").is_file():
        _fail("Missing portable Python launcher")

    # Validate hooks.json structure & relative paths
    hooks_cfg = json.loads((REPO / "hooks.json").read_text(encoding="utf-8"))
    if not isinstance(hooks_cfg, dict) or not hooks_cfg:
        _fail("hooks.json must contain a named hook group object")
    for gname, gval in hooks_cfg.items():
        for evt in ("SessionStart", "PreInvocation", "Stop"):
            arr = gval.get(evt)
            if not isinstance(arr, list) or not arr:
                _fail(f"hooks.json group {gname!r} missing flat array for {evt}")
            for h in arr:
                cmd = str(h.get("command") or "")
                if "${PLUGIN_ROOT}" in cmd:
                    _fail(f"hooks.json command must use relative paths, not ${{PLUGIN_ROOT}}: {cmd!r}")
                first_tok = cmd.strip().split()[0] if cmd.strip() else ""
                if first_tok.startswith("/") or first_tok.startswith('"') or ":" in first_tok:
                    _fail(f"hooks.json command must use portable launcher, not machine-specific path: {cmd!r}")

    # Validate skills/<name>/SKILL.md frontmatter matches directory name
    skills_dir = REPO / "skills"
    skill_dirs = [p for p in skills_dir.iterdir() if p.is_dir()]
    if not skill_dirs:
        _fail("skills/ contains no skill directory")
    for sd in skill_dirs:
        sm = sd / "SKILL.md"
        if not sm.is_file():
            _fail(f"Missing SKILL.md in {sd.relative_to(REPO)}")
        txt = sm.read_text(encoding="utf-8")
        m_name = re.search(r"^name:\s*(\S+)\s*$", txt, re.M)
        if not m_name or m_name.group(1) != sd.name:
            _fail(f"{sm.relative_to(REPO)} frontmatter name must match folder {sd.name!r}")

    # Enforce zero-permission pure-native Marketplace package (no companion binaries or accessibility code)
    if (REPO / "companion").exists() or (REPO / "server" / "companion_bridge.py").exists():
        _fail("Public Marketplace package must not contain companion/ or server/companion_bridge.py")

    _ok(f"Local manifest checks passed ({name!r} / {display_name!r}, no companion component)")


def check_unit_tests() -> None:
    with tempfile.TemporaryDirectory(prefix="reader-tests-") as root:
        sys.path.insert(0, str(REPO / "tests"))
        from reader_test_env import isolated_environment
        res = subprocess.run(
            [sys.executable, "-B", "-W", "error::ResourceWarning", "-m", "unittest", "discover", "-s", "tests", "-q"],
            cwd=str(REPO),
            env=isolated_environment(root),
            capture_output=True,
            encoding="utf-8", errors="replace",
        )
    if res.returncode != 0:
        sys.stderr.write(res.stdout + res.stderr)
        _fail("Unit test suite failed")
    summary = [line.strip() for line in (res.stderr + res.stdout).splitlines() if line.strip()]
    _ok("Unit tests passed: " + " | ".join(summary[-2:]))


def main() -> None:
    check_version_source()
    check_build_chain_and_calibration()
    check_assets_and_notices()
    check_public_players()
    check_repo_hygiene()
    check_marketplace_strict()
    check_unit_tests()
    print("\nAll local checks passed. Also run the host validator and the UI regression tests.")


if __name__ == "__main__":
    main()
