#!/usr/bin/env python3
"""Zero-dependency SEP-1865 MCP App stdio server entrypoint for Solis Reader.

Thin JSON-RPC transport delegating schemas (`schemas.py`), asset loading
(`assets_loader.py`), state hydration (`state_builder.py`), and tool dispatch (`handlers.py`).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock
from pathlib import Path
from typing import Any

SERVER_DIR = Path(__file__).resolve().parent
PLUGIN_ROOT = SERVER_DIR.parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from adapters.antigravity import AntigravityAdapter  # noqa: E402
from assets_loader import (  # noqa: E402
    available_scene_arts,
    load_app_html,
    load_scene_art,
    load_scene_audio,
)
from core.storage import CacheIndex, load_config, resolve_data_dir  # noqa: E402
from handlers import ToolContext, dispatch_tool_call  # noqa: E402
from schemas import build_tools  # noqa: E402
from state_builder import build_state_payload  # noqa: E402

APP_URI = os.environ.get("VOICE_READER_APP_URI", "ui://solis-reader/app.html").strip() or "ui://solis-reader/app.html"
APP_MIME = "text/html;profile=mcp-app"
SERVER_NAME = os.environ.get("VOICE_READER_SERVER_NAME", "reader").strip() or "reader"
DISPLAY_NAME = os.environ.get("VOICE_READER_DISPLAY_NAME", "Solis Reader").strip() or "Solis Reader"
TOOL_SUFFIX = os.environ.get("VOICE_READER_TOOL_SUFFIX", "").strip()


def _load_plugin_version() -> str:
    manifest_path = PLUGIN_ROOT / "plugin.json"
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        ver = str(data.get("version") or "").strip()
        if ver:
            return ver
    except (OSError, json.JSONDecodeError, ValueError):
        pass
    return "0.0.0"


SERVER_VERSION = _load_plugin_version()
TOOLS = build_tools(display_name=DISPLAY_NAME, app_uri=APP_URI, tool_suffix=TOOL_SUFFIX)

# Live process state (also patched directly by unit tests)
DATA_DIR: Path = Path()
CACHE_INDEX: CacheIndex | None = None
ADAPTER: AntigravityAdapter = AntigravityAdapter()


# Test & internal compatibility wrappers forwarding live module globals
def _load_app_html() -> str:
    return load_app_html(PLUGIN_ROOT)


def _available_scene_arts() -> list[str]:
    return available_scene_arts(PLUGIN_ROOT)


def _load_scene_art(scene: str) -> dict[str, Any]:
    return load_scene_art(PLUGIN_ROOT, scene)


def _load_scene_audio(scene: str) -> dict[str, Any]:
    return load_scene_audio(PLUGIN_ROOT, scene)


def _build_state_payload(**kwargs: Any) -> dict[str, Any]:
    assert CACHE_INDEX is not None
    return build_state_payload(
        data_dir=DATA_DIR,
        cache_index=CACHE_INDEX,
        adapter=ADAPTER,
        plugin_root=PLUGIN_ROOT,
        display_name=DISPLAY_NAME,
        **kwargs,
    )


def _handle_tool_call(
    name: str, args: dict[str, Any], *, host_conversation_id: str = "",
    audio_config: dict[str, Any] | None = None, cancel: Event | None = None,
    audio_index: CacheIndex | None = None,
) -> dict[str, Any]:
    assert CACHE_INDEX is not None
    ctx = ToolContext(
        data_dir=DATA_DIR,
        cache_index=audio_index if audio_index is not None else CACHE_INDEX,
        adapter=ADAPTER,
        plugin_root=PLUGIN_ROOT,
        display_name=DISPLAY_NAME,
        host_conversation_id=host_conversation_id,
        audio_config=audio_config,
        cancelled=cancel.is_set if cancel is not None else None,
    )
    return dispatch_tool_call(name, args, ctx=ctx, tool_suffix=TOOL_SUFFIX)


def _extract_meta_conversation_id(req: dict[str, Any], params: dict[str, Any]) -> str:
    for container in (params.get("_meta"), req.get("_meta")):
        if not isinstance(container, dict):
            continue
        for key in (
            "antigravity.google/conversation_id",
            "com.google.antigravity/conversation_id",
            "antigravity.google/conversationId",
            "conversationId",
            "conversation_id",
        ):
            val = container.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return ""


_stdout_lock = Lock()


def _send(msg: dict[str, Any]) -> None:
    line = json.dumps(msg, ensure_ascii=False) + "\n"
    with _stdout_lock:
        sys.stdout.write(line)
        sys.stdout.flush()


def _send_error(req_id: Any, code: int, message: str) -> None:
    _send({"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}})


def _handle_request(
    req: dict[str, Any], *, audio_config: dict[str, Any] | None = None,
    cancel: Event | None = None, audio_index: CacheIndex | None = None,
) -> None:
    method = req.get("method", "")
    req_id = req.get("id")
    params = req.get("params") or {}
    if req_id is None:
        return

    try:
        if method == "initialize":
            client_proto = params.get("protocolVersion") or "2025-03-26"
            _send({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": client_proto,
                    "capabilities": {
                        "tools": {"listChanged": False},
                        "resources": {"subscribe": False, "listChanged": False},
                    },
                    "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                },
            })
            return

        if method == "ping":
            _send({"jsonrpc": "2.0", "id": req_id, "result": {}})
            return

        if method == "tools/list":
            _send({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}})
            return

        if method == "tools/call":
            tname = params.get("name", "")
            targs = params.get("arguments") or {}
            host_conv_id = _extract_meta_conversation_id(req, params)
            try:
                if cancel is not None and cancel.is_set():
                    return
                result = _handle_tool_call(tname, targs, host_conversation_id=host_conv_id,
                                           audio_config=audio_config, cancel=cancel, audio_index=audio_index)
                if cancel is not None and cancel.is_set():
                    return
                _send({"jsonrpc": "2.0", "id": req_id, "result": result})
            except Exception as exc:
                if cancel is not None and cancel.is_set():
                    return
                _send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "isError": True,
                        "content": [{"type": "text", "text": str(exc)}],
                        "structuredContent": {"error": str(exc)},
                    },
                })
            return

        if method == "resources/list":
            _send({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "resources": [{
                        "uri": APP_URI,
                        "name": DISPLAY_NAME,
                        "description": "Voice-first active reader and focus companion UI",
                        "mimeType": APP_MIME,
                        "_meta": {"ui": {"prefersBorder": False}},
                    }]
                },
            })
            return

        if method == "resources/read":
            uri = params.get("uri", "")
            if uri != APP_URI:
                _send_error(req_id, -32002, f"Resource not found: {uri}")
                return
            html = _load_app_html()
            _send({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "contents": [{
                        "uri": APP_URI,
                        "mimeType": APP_MIME,
                        "text": html,
                        "_meta": {"ui": {"prefersBorder": False}},
                    }]
                },
            })
            return

        if method == "prompts/list":
            _send({"jsonrpc": "2.0", "id": req_id, "result": {"prompts": []}})
            return

        _send_error(req_id, -32601, f"Method not found: {method}")
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        _send_error(req_id, -32603, f"Internal error: {exc}")


def main() -> None:
    # MCP and hook pipes carry UTF-8 even with a legacy Windows code page.
    for stream in (sys.stdin, sys.stdout):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", newline="\n")
    global DATA_DIR, CACHE_INDEX
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", dest="data_dir", default=None)
    ns, _ = parser.parse_known_args()
    DATA_DIR = resolve_data_dir(ns.data_dir)
    CACHE_INDEX = CacheIndex(DATA_DIR)

    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="reader-audio") as worker:
        _serve(sys.stdin, worker, CacheIndex(DATA_DIR), cancel_on_eof=True)


def _uses_audio_worker(req: dict[str, Any]) -> bool:
    if req.get("method") != "tools/call":
        return False
    params = req.get("params") or {}
    if not isinstance(params, dict):
        return False
    name = params.get("name")
    args = params.get("arguments") or {}
    if name in ("vr_synthesize_chunk", "vr_test_connection", "vr_export_audio", "vr_clear_cache"):
        return True
    if not isinstance(args, dict):
        return False
    # Cache deletion must be ordered after earlier writes.
    if TOOL_SUFFIX and isinstance(name, str):
        name = name.removesuffix(TOOL_SUFFIX)
    action = str(args.get("action") or "").strip().lower()
    return ((name == "voice_reader_manage_cache" and action in ("prune_days", "clear_all"))
            or (name == "configure_voice_reader" and action == "test_voice"))


def _serve(lines, worker: ThreadPoolExecutor, audio_index: CacheIndex, *, cancel_on_eof: bool = False) -> None:
    # Only this thread touches pending. The audio worker has its own directory index.
    # Capture settings at submission so a later change cannot reroute queued text.
    pending = {}
    try:
        for line in lines:
            try:
                req = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not isinstance(req, dict):
                continue
            pending = {key: pair for key, pair in pending.items() if not pair[0].done()}
            if req.get("method") == "notifications/cancelled":
                params = req.get("params")
                target = params.get("requestId") if isinstance(params, dict) else None
                if isinstance(target, (str, int)) and target in pending:
                    future, event = pending[target]
                    event.set()
                    future.cancel()
                continue
            request_id = req.get("id")
            if not isinstance(request_id, (str, int)) or not _uses_audio_worker(req):
                _handle_request(req)
                continue
            if request_id in pending or len(pending) >= 8:
                _send_error(request_id, -32000, "The audio queue is busy. Try again in a moment.")
                continue
            event = Event()
            try:
                config = load_config(DATA_DIR)
                future = worker.submit(_handle_request, req, audio_config=config, cancel=event, audio_index=audio_index)
                pending[request_id] = (future, event)
            except (OSError, ValueError, RuntimeError) as exc:
                _send_error(request_id, -32603, str(exc))
    finally:
        if cancel_on_eof:
            for future, event in pending.values():
                event.set()
                future.cancel()


if __name__ == "__main__":
    main()
