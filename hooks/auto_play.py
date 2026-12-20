#!/usr/bin/env python3
"""Detached background player launched by stop_hook.py when autoRead is explicitly enabled."""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

HOOK_DIR = Path(__file__).resolve().parent
SERVER_DIR = HOOK_DIR.parent / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from adapters.antigravity import AntigravityAdapter  # noqa: E402
from core.background_player import play_file, stop_background_player, update_player, wait_until_ready
from core.audio_focus import has_live_ui_panel, is_panel_globally_closed
from core.storage import CacheIndex, load_config, log_hook_event, resolve_data_dir  # noqa: E402
from core.text_clean import split_text_chunks  # noqa: E402
from providers.registry import synthesize_chunk  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--session", required=True)
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--conversation-id", required=True)
    parser.add_argument("--transcript-path", default="")
    args = parser.parse_args()

    data_dir = resolve_data_dir(args.data_dir)
    token = args.session
    my_pid = os.getpid()
    try:
        time.sleep(0.35)
        if (not wait_until_ready(data_dir, token) or is_panel_globally_closed(data_dir)
                or has_live_ui_panel(data_dir)):
            return
        cfg = load_config(data_dir)
        adapter = AntigravityAdapter()
        page = adapter.load_messages_page(
            args.conversation_id,
            offset=0,
            limit=3,
            clean_markdown=bool(cfg.get("cleanMarkdown", True)),
            skip_code_blocks=bool(cfg.get("skipCodeBlocks", True)),
            cfg=cfg,
            include_newest_text=True,
            data_dir=data_dir,
        )
        items = page.get("items") or []
        if not items:
            return
        latest_msg = items[0]
        chunks = split_text_chunks(latest_msg.get("cleanText") or "")
        rate = max(0.5, min(2.0, float(cfg.get("rate") or 1.0)))
        cache_idx = CacheIndex(data_dir)
        total = len(chunks)

        for idx, chunk in enumerate(chunks):
            if not wait_until_ready(data_dir, token) or is_panel_globally_closed(data_dir):
                return
            current = load_config(data_dir)
            if not (current.get("autoRead") or current.get("listenMode") == "chat"):
                return
            if not update_player(data_dir, token, pid=my_pid, chunkIndex=idx, totalChunks=total,
                                 snippet=chunk[:120]):
                return
            res = synthesize_chunk(data_dir, chunk, cache_index=cache_idx, use_cache=True,
                                   config_snapshot=cfg)
            path = res.get("audioPath")
            if path and os.path.isfile(path):
                play_file(data_dir, token, path, 1.0 if res.get("provider") == "local" else rate)
    except Exception as exc:
        log_hook_event(data_dir, f"auto_play error: {exc}")
    finally:
        stop_background_player(data_dir, token)


if __name__ == "__main__":
    main()
