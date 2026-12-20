#!/usr/bin/env python3
"""Build, test and install the current user’s local Solis Reader plugin."""

from __future__ import annotations

import argparse
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PLUGIN_DIR = Path.home() / ".gemini" / "config" / "plugins" / "solis-reader"
DATA_DIR = Path.home() / ".gemini" / "antigravity" / "plugin_data" / "solis-reader"
LEGACY_DATA_DIR = Path.home() / ".gemini" / "antigravity" / "plugin_data" / "antigravity-voice-reader"


def migrate_legacy_data_if_needed() -> bool:
    """Copy missing legacy categories once without replacing newer user data."""
    marker = DATA_DIR / ".legacy-imported"
    if marker.exists() or not LEGACY_DATA_DIR.is_dir():
        return False
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        DATA_DIR.chmod(0o700)
    except OSError:
        pass
    copied = 0
    for name in ("config.json", "bookmarks.json", "notes", "notes_markdown", "cache"):
        src = LEGACY_DATA_DIR / name
        dst = DATA_DIR / name
        if not src.exists() or dst.exists():
            continue
        if src.is_dir():
            shutil.copytree(src, dst, ignore=shutil.ignore_patterns(".DS_Store"))
        else:
            shutil.copy2(src, dst)
            if name == "config.json":
                try:
                    dst.chmod(0o600)
                except OSError:
                    pass
        copied += 1
    marker.touch(mode=0o600, exist_ok=True)
    if copied:
        print(f"Migrated {copied} legacy data item(s) -> {DATA_DIR}")
    return copied > 0


def configure_runtime(directory: Path, python: str, *, windows: bool) -> None:
    """Pin the actual interpreter only in the installed copy, never in release files."""
    if windows:
        if any(c in python for c in '%"\r\n'):
            raise ValueError("Use a Python installation path without percent signs or quotes.")
        command = f'"{python}"'
    else:
        command = shlex.quote(python)
    mcp = directory / "mcp_config.json"
    manifest = json.loads(mcp.read_text(encoding="utf-8"))
    server = manifest["mcpServers"]["reader"]
    server["command"] = python
    server["args"] = [item for item in server["args"] if not item.endswith("/scripts/run_python.py")]
    hooks = directory / "hooks.json"
    group = json.loads(hooks.read_text(encoding="utf-8"))
    for event in ("SessionStart", "PreInvocation", "Stop"):
        for hook in group["solis-reader-hooks"][event]:
            raw_cmd = str(hook.get("command") or "")
            if "scripts/run_python.py " in raw_cmd:
                extra = raw_cmd.split("scripts/run_python.py ", 1)[1]
            elif " -X utf8 -B " in raw_cmd:
                extra = raw_cmd.split(" -X utf8 -B ", 1)[1]
            else:
                raise ValueError(f"Unexpected {event} hook format")
            hook["command"] = f"{command} -X utf8 -B {extra}"
    for path, obj in ((mcp, manifest), (hooks, group)):
        path.write_text(json.dumps(obj, ensure_ascii=True, indent=2) + "\n", encoding="utf-8")


FOLDERS = ("scripts", "server", "hooks", "assets", "skills", "docs")
FILES = ("plugin.json", "mcp_config.json", "hooks.json", "README.md", "README.zh-CN.md",
         "THIRD_PARTY_NOTICES.md", "LICENSE", "CONTRIBUTING.md", "SECURITY.md")


def preflight() -> None:
    if sys.version_info < (3, 10):
        raise SystemExit("Python 3.10+ required. / 需要 Python 3.10 或更高版本。")
    print(f"Python {sys.version.split()[0]} · {sys.executable}")
    cli = shutil.which("agy")
    print(f"agy · {cli}" if cli else "agy not on PATH. Source install works without it. / 可直接从源码安装。")
    if any(not (REPO / item).exists() for item in (*FILES, *FOLDERS, "ui", "vendor",
            "assets/audio/sample-zh.mp3", "assets/audio/sample-en.mp3")):
        raise SystemExit("Incomplete source. Extract the full archive. / 请完整解压源码包。")
    if PLUGIN_DIR.is_symlink() or getattr(PLUGIN_DIR, "is_junction", lambda: False)():
        raise SystemExit("Linked program folder. Check it first. / 请先核对安装目录的链接。")
    if PLUGIN_DIR.exists():
        try:
            manifest = json.loads((PLUGIN_DIR / "plugin.json").read_text(encoding="utf-8"))
            known = manifest.get("name") == "solis-reader"
        except (OSError, ValueError, AttributeError):
            known = False
        if not known or (PLUGIN_DIR / ".git").exists() or REPO.is_relative_to(PLUGIN_DIR.resolve()):
            raise SystemExit("Existing folder protected. Check its contents. / 请先核对已有目录，未作覆盖。")
        print("Existing copy detected. A program backup will be kept. / 更新时会保留旧程序。")
    print("Source ready. / 源码检查通过。")


def verify_install(root: Path) -> None:
    """Probe only the known reader command in a fresh home, never a live user profile."""
    spec = json.loads((root / "mcp_config.json").read_text(encoding="utf-8"))["mcpServers"]["reader"]
    launch = "${PLUGIN_ROOT}/scripts/run_python.py"
    server = "${PLUGIN_ROOT}/server/mcp_server.py"
    data_flag = "--data-dir=${PLUGIN_DATA}"
    tail = [server, data_flag]
    prefix = ["-X", "utf8", "-B"]
    cmd = spec["command"]
    args = spec["args"]
    if cmd == "python3" and args == prefix + [launch, *tail]:
        if not shutil.which(cmd):
            raise SystemExit("python3 is missing from PATH. / 找不到 python3，请检查环境或从源码安装。")
    elif args != prefix + tail or not os.path.isabs(cmd) or not os.path.samefile(cmd, sys.executable):
        raise SystemExit("Check the installed Python path and version. / 请使用安装时的 Python 复验。")
    if cmd != "python3":
        cmd = sys.executable
    version = json.loads((root / "plugin.json").read_text(encoding="utf-8"))["version"]
    with tempfile.TemporaryDirectory(prefix="solis-check-") as temp:
        space = Path(temp)
        env = {k: os.environ[k] for k in ("PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT",
                                         "LANG", "LC_CTYPE") if k in os.environ}
        env.update(HOME=temp, USERPROFILE=temp, TMPDIR=temp, TEMP=temp, TMP=temp,
                   PLUGIN_ROOT=str(root), PLUGIN_DATA=str(space / "data"),
                   VOICE_READER_DATA_DIR=str(space / "data"), ANTIGRAVITY_APP_DATA_DIR=str(space / "host"),
                   PYTHONNOUSERSITE="1", PYTHONDONTWRITEBYTECODE="1")
        commands = [("initialize", {}), ("tools/list", {}),
                    ("resources/read", {"uri":"ui://solis-reader/app.html"})]
        commands.extend(("tools/call", {"name":"vr_get_scene_audio","arguments":{"scene":key}})
                        for key in ("sample-zh", "sample-en"))
        req = "".join(json.dumps(dict(jsonrpc="2.0", id=i, method=m, params=p)) + "\n"
                      for i,(m,p) in enumerate(commands))
        argv = [a.replace("${PLUGIN_ROOT}", str(root)).replace("${PLUGIN_DATA}",env["PLUGIN_DATA"]) for a in args]
        try:
            r = subprocess.run([cmd, *argv], cwd=root, env=env, input=req, encoding="utf-8",
                               capture_output=True, check=True, timeout=25)
            parsed = [json.loads(line) for line in r.stdout.split("\n") if line.strip()]
            out = {i["id"]: i["result"] for i in parsed}
            ok = (out[0]["serverInfo"]["version"] == version and
                  any(t["name"] == "open_voice_reader" for t in out[1]["tools"]) and
                  'id="voiceWelcome"' in out[2]["contents"][0]["text"] and
                  all(out[i]["structuredContent"]["bytes"] > 16000 for i in (3,4)))
        except (OSError, ValueError, TypeError, IndexError, KeyError, subprocess.SubprocessError):
            ok = False
        if not ok:
            raise SystemExit("Startup check failed. Check Python and the extracted files. / 启动检查失败，请检查 Python 和解压后的文件。")
    print(f"Solis Reader {version} · service, panel and both recordings OK. / 服务、面板和两段录音均已就绪。")


def install_plugin(*, migrate: bool = True) -> Path:
    preflight()
    if str(REPO / "tools") not in sys.path:
        sys.path.insert(0, str(REPO / "tools"))
    import build_app

    html = build_app.build_html_string(REPO)
    PLUGIN_DIR.parent.mkdir(parents=True, exist_ok=True)
    outside = PLUGIN_DIR.parent.parent
    with tempfile.TemporaryDirectory(prefix=".solis-stage-", dir=outside) as temp:
        stage = Path(temp) / PLUGIN_DIR.name
        stage.mkdir()
        for sub in FOLDERS:
            shutil.copytree(REPO / sub, stage / sub,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
        (stage / "dist").mkdir()
        (stage / "dist/app.html").write_bytes(html.encode("utf-8"))
        (stage / "scripts" / "run_python.sh").chmod(0o755)
        for name in FILES:
            shutil.copy2(REPO / name, stage / name)
        configure_runtime(stage, sys.executable, windows=os.name == "nt")
        verify_install(stage)
        old = None
        if PLUGIN_DIR.exists():
            old = Path(tempfile.mkdtemp(prefix="solis-backup-", dir=outside)) / PLUGIN_DIR.name
            print(f"Previous program / 旧程序备份 · {old}")
            PLUGIN_DIR.rename(old)
        try:
            stage.rename(PLUGIN_DIR)
            verify_install(PLUGIN_DIR)
        except BaseException:
            if not stage.exists() and PLUGIN_DIR.exists():
                PLUGIN_DIR.rename(stage)
            if old is not None and not PLUGIN_DIR.exists():
                old.rename(PLUGIN_DIR)
            raise
    if migrate:
        migrate_legacy_data_if_needed()
    print(f"Installed / 已安装 · {PLUGIN_DIR}")
    print("Reopen Antigravity → Plugins → Solis Reader. / 重新打开 Antigravity → 插件 → Solis Reader。")
    return PLUGIN_DIR


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    if sys.version_info < (3, 10):
        # Reuse the same bounded interpreter discovery as the host launcher.
        import runpy
        launcher = str(REPO / "scripts" / "run_python.py")
        sys.argv.insert(0, launcher)
        runpy.run_path(launcher, run_name="__main__")
        return
    parser = argparse.ArgumentParser(description="Build and install Solis Reader locally")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--check", action="store_true", help="Inspect prerequisites without installing")
    modes.add_argument("--verify", action="store_true", help="Test an installed reader using sample data")
    modes.add_argument("--no-migrate", action="store_true", help="Skip one-time legacy data migration")
    args = parser.parse_args()
    try:
        if args.check:
            preflight()
        elif args.verify:
            if not (PLUGIN_DIR / "plugin.json").is_file():
                raise SystemExit("No user installation found. / 尚未发现当前用户的安装。")
            verify_install(PLUGIN_DIR)
        else:
            install_plugin(migrate=not args.no_migrate)
    except (OSError, ValueError, KeyError) as exc:
        raise SystemExit(f"Check the installation folder and permissions. / 请检查安装目录和权限。 {exc}") from None


if __name__ == "__main__":
    main()
