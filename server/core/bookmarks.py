"""Per-reply second-level resume bookmarks for Solis Reader.

Zero external dependencies. Persisted atomically in `data_dir/bookmarks.json` (mode 0600)
so resume positions survive iframe reloads, conversation switches, and app restarts.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.transactions import serialized

from core.storage import atomic_write_text

MAX_BOOKMARKS = 500
COMPLETION_CLEAR_RATIO = 0.96


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _bookmarks_path(data_dir: Path) -> Path:
    return data_dir / "bookmarks.json"


def _make_key(conversation_id: str, message_id: str) -> str:
    return f"{conversation_id.strip()}::{message_id.strip()}"


def load_all_bookmarks(data_dir: Path) -> dict[str, dict[str, Any]]:
    p = _bookmarks_path(data_dir)
    if not p.is_file():
        return {}
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
        items = raw.get("items") if isinstance(raw, dict) else None
        if isinstance(items, dict):
            return {str(k): v for k, v in items.items() if isinstance(v, dict)}
    except Exception:
        pass
    return {}


def _write_all_bookmarks(data_dir: Path, items: dict[str, dict[str, Any]]) -> None:
    # Retain only the newest MAX_BOOKMARKS records
    if len(items) > MAX_BOOKMARKS:
        ordered = sorted(
            items.items(),
            key=lambda kv: str(kv[1].get("updatedAt") or ""),
            reverse=True,
        )[:MAX_BOOKMARKS]
        items = dict(ordered)
    payload = {"version": 1, "items": items}
    atomic_write_text(
        _bookmarks_path(data_dir),
        json.dumps(payload, ensure_ascii=False, indent=2),
        mode=0o600,
    )


@serialized("bookmarks")
def save_bookmark(
    data_dir: Path,
    *,
    conversation_id: str,
    message_id: str,
    chunk_index: int,
    chunk_offset_sec: float,
    global_elapsed_sec: float,
    total_duration_sec: float,
    chunk_hash: str = "",
    finished: bool = False,
) -> dict[str, Any]:
    cid = (conversation_id or "").strip()
    mid = (message_id or "").strip()
    if not cid or not mid or mid == "__paste__":
        return {"saved": False, "cleared": False}

    items = load_all_bookmarks(data_dir)
    key = _make_key(cid, mid)

    total = max(0.0, float(total_duration_sec or 0.0))
    elapsed = max(0.0, float(global_elapsed_sec or 0.0))
    ratio = (elapsed / total) if total > 0.5 else 0.0

    # Auto-clear when finished or within final 4% of a normal reply
    if finished or (total > 4.0 and ratio >= COMPLETION_CLEAR_RATIO):
        existed = key in items
        if existed:
            items.pop(key, None)
            _write_all_bookmarks(data_dir, items)
        return {"saved": False, "cleared": True, "key": key}

    # Ignore tiny < 1.2s starts on chunk 0 so opening without listening doesn't clutter bookmarks
    if int(chunk_index) == 0 and elapsed < 1.2:
        return {"saved": False, "cleared": False, "key": key}

    rec = {
        "conversationId": cid,
        "messageId": mid,
        "chunkIndex": max(0, int(chunk_index)),
        "chunkOffsetSec": round(max(0.0, float(chunk_offset_sec or 0.0)), 2),
        "globalElapsedSec": round(elapsed, 2),
        "totalDurationSec": round(total, 2),
        "chunkHash": str(chunk_hash or "").strip()[:24],
        "updatedAt": _now_iso(),
    }
    items[key] = rec
    _write_all_bookmarks(data_dir, items)
    return {"saved": True, "cleared": False, "bookmark": rec}


@serialized("bookmarks")
def clear_bookmark(data_dir: Path, *, conversation_id: str, message_id: str) -> dict[str, Any]:
    cid = (conversation_id or "").strip()
    mid = (message_id or "").strip()
    if not cid or not mid:
        return {"cleared": False}
    items = load_all_bookmarks(data_dir)
    key = _make_key(cid, mid)
    if key in items:
        items.pop(key, None)
        _write_all_bookmarks(data_dir, items)
        return {"cleared": True}
    return {"cleared": False}


def get_conversation_bookmarks(data_dir: Path, conversation_id: str) -> dict[str, dict[str, Any]]:
    cid = (conversation_id or "").strip()
    if not cid:
        return {}
    items = load_all_bookmarks(data_dir)
    out: dict[str, dict[str, Any]] = {}
    prefix = f"{cid}::"
    for k, rec in items.items():
        if k.startswith(prefix):
            mid = str(rec.get("messageId") or k[len(prefix):])
            out[mid] = rec
    return out
