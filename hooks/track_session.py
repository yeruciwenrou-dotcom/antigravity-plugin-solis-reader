#!/usr/bin/env python3
"""Lightweight SessionStart / PreInvocation hook for Solis Reader."""

from __future__ import annotations

import json
import sys
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from core.storage import log_hook_event, resolve_data_dir, write_latest_session  # noqa: E402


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
    if conv_id:
        try:
            write_latest_session(data_dir, conv_id, transcript_path)
        except Exception as exc:
            log_hook_event(data_dir, f"track_session error: {exc}")

    sys.stdout.write("{}\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
