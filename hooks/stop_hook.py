#!/usr/bin/env python3
"""Antigravity Stop lifecycle hook for Solis Reader.

Concurrency-safe, isolated to this plugin's own data dir, and strictly respects autoRead=False by default.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

HOOK_DIR = Path(__file__).resolve().parent
SERVER_DIR = HOOK_DIR.parent / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from core.audio_focus import has_live_ui_panel, is_panel_globally_closed  # noqa: E402
from core.background_player import can_play_background, reserve_player, stop_background_player  # noqa: E402
from core.storage import (  # noqa: E402
    load_config,
    log_hook_event,
    resolve_data_dir,
    write_latest_session,
)


def main() -> None:
    # MCP and hook pipes carry UTF-8 even with a legacy Windows code page.
    for stream in (sys.stdin, sys.stdout):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", newline="\n")
    data_dir = resolve_data_dir()
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        payload = {}

    conv_id = str(payload.get("conversationId") or "").strip()
    transcript_path = str(payload.get("transcriptPath") or "").strip()
    reason = str(payload.get("terminationReason") or "").strip()

    if conv_id:
        try:
            write_latest_session(data_dir, conv_id, transcript_path)
        except Exception as exc:
            log_hook_event(data_dir, f"write_latest_session error: {exc}")

    token = None
    try:
        cfg = load_config(data_dir)
        should_auto = bool(cfg.get("autoRead", False) or cfg.get("listenMode") == "chat")
        # Respect global symmetric close ("关了就是全关了") and avoid double-play when a live UI panel is active!
        if is_panel_globally_closed(data_dir) or has_live_ui_panel(data_dir):
            should_auto = False
        provider = cfg.get("provider", "local")
        openai_base = str(cfg.get("openaiBaseUrl") or "").lower()
        openai_local = any(h in openai_base for h in ("//localhost", "//127.0.0.1", "//[::1]"))
        can_speak = (
            provider == "local"
            or (provider == "gemini" and bool(cfg.get("geminiApiKey")))
            or (provider == "elevenlabs" and bool(cfg.get("elevenlabsApiKey")))
            or (provider == "bailian" and bool(cfg.get("bailianApiKey")))
            or (provider == "openai_compat" and (bool(cfg.get("openaiApiKey")) or openai_local))
        )
        if should_auto and can_speak and reason == "NO_TOOL_CALL" and conv_id:
            outputs_wav = provider in ("local", "gemini") or (
                provider == "openai_compat" and str(cfg.get("openaiModel") or "").startswith("gpt-realtime")
            )
            if not can_play_background(outputs_wav):
                stop_background_player(data_dir)
                raise RuntimeError("No background player. Install mpv or ffplay, or keep the panel open.")
            token = reserve_player(data_dir, conv_id)
            cmd = [
                sys.executable, "-X", "utf8", "-B",
                str(HOOK_DIR / "auto_play.py"),
                "--session", token,
                "--data-dir",
                str(data_dir),
                "--conversation-id",
                conv_id,
            ]
            if transcript_path:
                cmd.extend(["--transcript-path", transcript_path])
            env = dict(os.environ)
            env["PLUGIN_DATA"] = str(data_dir)
            nt_flags = (
                (getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
                if os.name == "nt" else 0
            )
            subprocess.Popen(
                cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=(os.name != "nt"),
                creationflags=nt_flags,
                close_fds=True,
                env=env,
            )
    except Exception as exc:
        if token:
            stop_background_player(data_dir, token)
        log_hook_event(data_dir, f"stop_hook spawn error: {exc}")

    sys.stdout.write(json.dumps({"decision": "stop"}) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
