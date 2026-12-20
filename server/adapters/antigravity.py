"""Antigravity local host adapter with incremental JSONL indexing and infinite pagination.

Solves:
- Legacy 25-conversation & 40-reply hard caps (now supports full search + infinite paging).
- Legacy 350-450ms synchronous polling lag (incremental offset tail-reading drops steady-state polls to <5ms).
- Legacy 1 MiB trajectory truncation risk (lightweight list rows + on-demand full message fetch).
"""

from __future__ import annotations

import datetime
import hashlib
import json
import os
import re
import sqlite3
import time
from collections import OrderedDict
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.storage import CacheIndex, atomic_write_text, read_latest_session, resolve_brain_dir
from core.text_clean import clean_text_for_speech, count_speech_units, split_text_chunks
from providers.registry import cache_key_for_text


def _extract_user_request(raw: str) -> str:
    m = re.search(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", raw or "")
    return m.group(1).strip() if m else ""


def _is_reader_reply(step: dict[str, Any], *, include_progress: bool = False) -> bool:
    if (
        step.get("type") != "PLANNER_RESPONSE"
        or step.get("source") != "MODEL"
        or not isinstance(step.get("content"), str)
    ):
        return False
    text = step["content"].strip()
    if not text:
        return False
    if include_progress or not step.get("tool_calls"):
        return True
    return len(text) >= 120


def _pick_transcript_file(logs_dir: Path) -> Path | None:
    full = logs_dir / "transcript_full.jsonl"
    comp = logs_dir / "transcript.jsonl"
    full_st = comp_st = None
    try:
        st = full.stat()
        if st.st_size > 0:
            full_st = st
    except OSError:
        pass
    try:
        st = comp.stat()
        if st.st_size > 0:
            comp_st = st
    except OSError:
        pass
    if full_st is not None and comp_st is not None:
        # Prefer full transcript unless compact is meaningfully newer (>2s)
        if comp_st.st_mtime > full_st.st_mtime + 2.0:
            return comp
        return full
    if full_st is not None:
        return full
    if comp_st is not None:
        return comp
    return None


def _format_time_label(created: str) -> str:
    if not isinstance(created, str) or "T" not in created:
        return ""
    try:
        dt = datetime.datetime.fromisoformat(created[:19]).replace(tzinfo=datetime.timezone.utc)
        return dt.astimezone().strftime("%H:%M")
    except Exception:
        return created[11:16]


def _reading_title(text: str) -> str:
    source = (text or "").strip()
    if not source:
        return ""
    m = re.match(
        r"^第[零〇一二两三四五六七八九十百千万\d]+[章节回卷篇][ \t　·：:—-]*[《「【][^\n》」】]{1,70}[》」】]",
        source,
    )
    if m:
        first = m.group(0).strip()
    else:
        first = re.split(r"(?<=[。！？!?])|\n", source, maxsplit=1)[0].strip()
    if len(first) <= 44:
        return first
    title = first[:44]
    rest = first[44:]
    if title and title[-1].isascii() and title[-1].isalnum() and rest and rest[0].isascii() and rest[0].isalnum():
        ext = re.match(r"^[A-Za-z0-9]+", rest)
        if ext:
            title += ext.group(0)
    return title


@dataclass
class _RawReply:
    id: str
    step_index: int
    chrono_index: int
    created_at: str
    time_label: str
    prompt_preview: str
    raw_content: str
    is_interim: bool


@dataclass
class _ConvCacheEntry:
    conv_id: str
    path: Path
    inode: int = 0
    mtime_ns: int = 0
    size: int = 0
    read_offset: int = 0
    first_user_prompt: str = ""
    last_prompt: str = ""
    has_user_request: bool = False
    replies: list[_RawReply] = field(default_factory=list)
    seen_steps: set[int] = field(default_factory=set)
    clean_cache: dict[tuple[str, bool, bool], str] = field(default_factory=dict)
    chunks_cache: dict[tuple[str, bool, bool], list[str]] = field(default_factory=dict)
    metrics_cache: dict[tuple[str, bool, bool], dict[str, Any]] = field(default_factory=dict)


@dataclass
class _ConvMetaEntry:
    conv_id: str
    path: Path
    inode: int = 0
    mtime_ns: int = 0
    size: int = 0
    has_user_request: bool = False
    first_user_prompt: str = ""
    reply_count: int = 0


class AntigravityAdapter:
    """Stateful incremental index for Antigravity local conversations."""

    MAX_LOADED_CONVS = 8
    _META_SAVE_INTERVAL_SEC = 12.0

    def __init__(self, brain_dir: Path | None = None) -> None:
        self._explicit_brain_dir = brain_dir
        self._convs: OrderedDict[str, _ConvCacheEntry] = OrderedDict()
        self._meta_cache: dict[str, _ConvMetaEntry] = {}
        self._meta_loaded_dir: Path | None = None
        self._summary_titles: dict[str, str] = {}
        self._summary_db_sig: tuple[int, int, int] = (-1, -1, -1)
        self._last_scan_at: float = 0.0
        self._last_scan_brain_dir: Path | None = None
        self._last_scan_brain_mtime_ns: int = -1
        self._last_meta_save_at: float = 0.0

    def _touch_conv_lru(self, conv_id: str, entry: _ConvCacheEntry) -> None:
        self._convs[conv_id] = entry
        self._convs.move_to_end(conv_id)
        while len(self._convs) > self.MAX_LOADED_CONVS:
            self._convs.popitem(last=False)

    def _load_disk_meta(self, data_dir: Path) -> None:
        if self._meta_loaded_dir == data_dir:
            return
        self._meta_loaded_dir = data_dir
        self._meta_cache.clear()
        p = data_dir / "conv_index_cache.json"
        if not p.is_file():
            return
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                return
            for cid, item in raw.items():
                if not isinstance(item, dict):
                    continue
                self._meta_cache[str(cid)] = _ConvMetaEntry(
                    conv_id=str(cid),
                    path=Path(str(item.get("path") or "")),
                    inode=int(item.get("inode") or 0),
                    mtime_ns=int(item.get("mtime_ns") or 0),
                    size=int(item.get("size") or 0),
                    has_user_request=bool(item.get("has_user_request", False)),
                    first_user_prompt=str(item.get("first_user_prompt") or ""),
                    reply_count=int(item.get("reply_count") or 0),
                )
        except Exception:
            pass

    def _save_disk_meta(self, data_dir: Path, *, force: bool = False) -> None:
        if not data_dir or not data_dir.exists():
            return
        now = time.monotonic()
        if not force and self._last_meta_save_at > 0.0 and (now - self._last_meta_save_at) < self._META_SAVE_INTERVAL_SEC:
            return
        payload = {
            cid: {
                "path": str(m.path),
                "inode": m.inode,
                "mtime_ns": m.mtime_ns,
                "size": m.size,
                "has_user_request": m.has_user_request,
                "first_user_prompt": m.first_user_prompt,
                "reply_count": m.reply_count,
            }
            for cid, m in self._meta_cache.items()
        }
        try:
            atomic_write_text(
                data_dir / "conv_index_cache.json",
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            )
            self._last_meta_save_at = now
        except OSError:
            pass

    def _scan_meta_only(self, conv_id: str, tf: Path, st: os.stat_result) -> _ConvMetaEntry:
        """Fast lightweight metadata scan for conversation lists without retaining full replies in RAM."""
        has_user = False
        first_prompt = ""
        reply_count = 0
        try:
            with tf.open("rb") as f:
                for raw_line in f:
                    if not raw_line.endswith(b"\n"):
                        try:
                            json.loads(raw_line.decode("utf-8", errors="ignore"))
                        except Exception:
                            break
                    is_user = b'"USER_INPUT"' in raw_line
                    is_resp = b'"PLANNER_RESPONSE"' in raw_line
                    if not is_user and not is_resp:
                        continue
                    if is_user and has_user and first_prompt and not is_resp:
                        continue
                    try:
                        obj = json.loads(raw_line.decode("utf-8", errors="ignore"))
                    except Exception:
                        continue
                    if obj.get("type") == "USER_INPUT":
                        req = _extract_user_request(obj.get("content", ""))
                        if req:
                            has_user = True
                            if not first_prompt:
                                first_prompt = re.sub(r"\s+", " ", req).strip()[:120]
                    elif _is_reader_reply(obj, include_progress=False):
                        reply_count += 1
        except OSError:
            pass
        return _ConvMetaEntry(
            conv_id=conv_id,
            path=tf,
            inode=st.st_ino,
            mtime_ns=st.st_mtime_ns,
            size=st.st_size,
            has_user_request=has_user,
            first_user_prompt=first_prompt,
            reply_count=reply_count,
        )

    @property
    def brain_dir(self) -> Path:
        return self._explicit_brain_dir if self._explicit_brain_dir is not None else resolve_brain_dir()

    def _load_official_titles(self) -> dict[str, str]:
        db_path = self.brain_dir.parent / "conversation_summaries.db"
        if not db_path.is_file():
            return self._summary_titles
        try:
            st = db_path.stat()
            wal_path = db_path.with_name(db_path.name + "-wal")
            try:
                wal_st = wal_path.stat()
                wal_sig = (wal_st.st_mtime_ns, wal_st.st_size)
            except OSError:
                wal_sig = (0, 0)
            sig = (st.st_mtime_ns, wal_sig[0], wal_sig[1])
            if sig == self._summary_db_sig and self._summary_titles:
                return self._summary_titles
            rows = None
            try:
                with closing(
                    sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True, timeout=0.25)
                ) as db:
                    rows = db.execute(
                        "SELECT conversation_id, title FROM conversation_summaries WHERE title IS NOT NULL AND title != ''"
                    ).fetchall()
            except sqlite3.OperationalError:
                with closing(
                    sqlite3.connect(db_path.as_uri() + "?mode=ro&immutable=1", uri=True)
                ) as db:
                    rows = db.execute(
                        "SELECT conversation_id, title FROM conversation_summaries WHERE title IS NOT NULL AND title != ''"
                    ).fetchall()
            self._summary_titles = {str(cid): str(title) for cid, title in (rows or []) if cid and title}
            self._summary_db_sig = sig
        except (sqlite3.Error, OSError):
            pass
        return self._summary_titles

    def _sync_conv_entry(self, conv_id: str, tf: Path) -> _ConvCacheEntry | None:
        try:
            st = tf.stat()
        except OSError:
            return None

        entry = self._convs.get(conv_id)
        if (
            entry is not None
            and entry.path == tf
            and entry.inode == st.st_ino
            and entry.mtime_ns == st.st_mtime_ns
            and entry.size == st.st_size
        ):
            self._convs.move_to_end(conv_id)
            return entry

        # Reset if new file, replaced inode, or truncated
        if (
            entry is None
            or entry.path != tf
            or entry.inode != st.st_ino
            or st.st_size < entry.read_offset
        ):
            entry = _ConvCacheEntry(conv_id=conv_id, path=tf, inode=st.st_ino)
        self._touch_conv_lru(conv_id, entry)

        try:
            with tf.open("rb") as f:
                f.seek(entry.read_offset)
                while True:
                    line_start = f.tell()
                    raw_line = f.readline()
                    if not raw_line:
                        break
                    # Guard against partially flushed trailing JSON line during active streaming
                    if not raw_line.endswith(b"\n"):
                        try:
                            json.loads(raw_line.decode("utf-8", errors="ignore"))
                        except Exception:
                            f.seek(line_start)
                            break
                    entry.read_offset = f.tell()
                    if b'"USER_INPUT"' not in raw_line and b'"PLANNER_RESPONSE"' not in raw_line:
                        continue
                    try:
                        obj = json.loads(raw_line.decode("utf-8", errors="ignore"))
                    except Exception:
                        continue
                    step_type = obj.get("type")
                    if step_type == "USER_INPUT":
                        req = _extract_user_request(obj.get("content", ""))
                        if req:
                            entry.has_user_request = True
                            norm = re.sub(r"\s+", " ", req).strip()
                            entry.last_prompt = norm
                            if not entry.first_user_prompt:
                                entry.first_user_prompt = norm
                    elif _is_reader_reply(obj, include_progress=False):
                        raw_text = obj["content"].strip()
                        raw_idx = obj.get("step_index")
                        step_idx = raw_idx if isinstance(raw_idx, int) and not isinstance(raw_idx, bool) else len(entry.replies)
                        chrono_idx = len(entry.replies) + 1
                        msg_id = f"{conv_id}:{step_idx}"
                        # Mixed or repeated step indices can alias an earlier reply.
                        # Leave legacy IDs unchanged unless there is a collision.
                        if step_idx in entry.seen_steps:
                            msg_id = f"{conv_id}:reply-{chrono_idx}"
                        entry.seen_steps.add(step_idx)
                        prompt_prev = (
                            entry.last_prompt[:40] + "…"
                            if len(entry.last_prompt) > 40
                            else entry.last_prompt
                        )
                        entry.replies.append(
                            _RawReply(
                                id=msg_id,
                                step_index=step_idx,
                                chrono_index=chrono_idx,
                                created_at=str(obj.get("created_at") or ""),
                                time_label=_format_time_label(str(obj.get("created_at") or "")),
                                prompt_preview=prompt_prev,
                                raw_content=raw_text,
                                is_interim=bool(obj.get("tool_calls")),
                            )
                        )
        except OSError:
            return entry

        entry.mtime_ns = st.st_mtime_ns
        entry.size = st.st_size
        self._meta_cache[conv_id] = _ConvMetaEntry(
            conv_id=conv_id,
            path=tf,
            inode=st.st_ino,
            mtime_ns=st.st_mtime_ns,
            size=st.st_size,
            has_user_request=entry.has_user_request,
            first_user_prompt=entry.first_user_prompt[:120],
            reply_count=len(entry.replies),
        )
        return entry

    def _scan_brain(self, data_dir: Path, *, pinned_id: str = "", allow_ttl: bool = False) -> list[_ConvMetaEntry]:
        self._load_disk_meta(data_dir)
        brain = self.brain_dir
        latest = read_latest_session(data_dir)
        latest_id = str(latest.get("conversationId") or "").strip()
        latest_tp = str(latest.get("transcriptPath") or "").strip()
        anchor_id = pinned_id.strip() or latest_id

        now = time.monotonic()
        try:
            brain_mtime_ns = brain.stat().st_mtime_ns if brain.exists() else -1
        except OSError:
            brain_mtime_ns = -1

        # Fast path for frequent polls: when brain dir hasn't added/removed folders and TTL (<12s)
        # is fresh, only re-stat the active & latest conversations (2 stats instead of 1,200+).
        if (
            allow_ttl
            and self._meta_cache
            and self._last_scan_brain_dir == brain
            and brain_mtime_ns == self._last_scan_brain_mtime_ns
            and (now - self._last_scan_at) < 12.0
        ):
            dirty = False
            for hot_id in {cid for cid in (anchor_id, latest_id) if cid}:
                tf: Path | None = None
                cached = self._meta_cache.get(hot_id)
                if cached is not None and cached.path.exists():
                    tf = cached.path
                elif hot_id == latest_id and latest_tp:
                    tp = Path(latest_tp)
                    tf = _pick_transcript_file(tp.parent) or (tp if tp.exists() else None)
                if tf is None:
                    tf = _pick_transcript_file(brain / hot_id / ".system_generated" / "logs")
                if tf is None:
                    continue
                try:
                    st = tf.stat()
                except OSError:
                    continue
                if cached is None or cached.path != tf or cached.inode != st.st_ino or cached.mtime_ns != st.st_mtime_ns or cached.size != st.st_size:
                    prev_rc = cached.reply_count if cached is not None else -1
                    entry = self._sync_conv_entry(hot_id, tf)
                    if entry is not None:
                        dirty = True
                        if len(entry.replies) != prev_rc:
                            self._save_disk_meta(data_dir, force=True)
                            dirty = False
            if dirty:
                self._save_disk_meta(data_dir)
            return list(self._meta_cache.values())

        found: dict[str, Path] = {}
        try:
            if brain.exists():
                with os.scandir(brain) as it:
                    for dirent in it:
                        if not dirent.is_dir():
                            continue
                        logs_dir = Path(dirent.path) / ".system_generated" / "logs"
                        if not logs_dir.is_dir():
                            continue
                        tf = _pick_transcript_file(logs_dir)
                        if tf is not None:
                            found[dirent.name] = tf
        except OSError:
            pass

        for extra_id in (anchor_id, latest_id):
            if extra_id and extra_id not in found:
                tf: Path | None = None
                if extra_id == latest_id and latest_tp:
                    tp = Path(latest_tp)
                    tf = _pick_transcript_file(tp.parent) or (tp if tp.exists() else None)
                if tf is None:
                    tf = _pick_transcript_file(brain / extra_id / ".system_generated" / "logs")
                if tf is not None and tf.exists():
                    found[extra_id] = tf

        metas: list[_ConvMetaEntry] = []
        dirty = False
        for cid, tf in found.items():
            try:
                st = tf.stat()
            except OSError:
                continue
            full = self._convs.get(cid)
            if (
                full is not None
                and full.path == tf
                and full.inode == st.st_ino
                and full.mtime_ns == st.st_mtime_ns
                and full.size == st.st_size
            ):
                m = _ConvMetaEntry(
                    conv_id=cid,
                    path=tf,
                    inode=st.st_ino,
                    mtime_ns=st.st_mtime_ns,
                    size=st.st_size,
                    has_user_request=full.has_user_request,
                    first_user_prompt=full.first_user_prompt[:120],
                    reply_count=len(full.replies),
                )
                prev = self._meta_cache.get(cid)
                if prev is None or prev.mtime_ns != m.mtime_ns or prev.size != m.size:
                    self._meta_cache[cid] = m
                    dirty = True
                metas.append(m)
                continue

            cached = self._meta_cache.get(cid)
            if (
                cached is not None
                and cached.path == tf
                and cached.inode == st.st_ino
                and cached.mtime_ns == st.st_mtime_ns
                and cached.size == st.st_size
            ):
                metas.append(cached)
                continue

            # Only full-sync active/already-loaded conversations; scan metadata only for cold others!
            if cid == anchor_id or full is not None:
                entry = self._sync_conv_entry(cid, tf)
                if entry is not None:
                    metas.append(self._meta_cache[cid])
                    dirty = True
            else:
                m = self._scan_meta_only(cid, tf, st)
                self._meta_cache[cid] = m
                metas.append(m)
                dirty = True

        # Prune deleted conversations from caches
        for stale in list(self._convs.keys()):
            if stale not in found:
                del self._convs[stale]
        for stale in list(self._meta_cache.keys()):
            if stale not in found:
                del self._meta_cache[stale]
                dirty = True
        if dirty:
            self._save_disk_meta(data_dir)
        self._last_scan_at = now
        self._last_scan_brain_dir = brain
        self._last_scan_brain_mtime_ns = brain_mtime_ns
        return metas

    def _clean_for(self, entry: _ConvCacheEntry, reply: _RawReply, *, clean_md: bool, skip_code: bool) -> str:
        key = (reply.id, clean_md, skip_code)
        cached = entry.clean_cache.get(key)
        if cached is not None:
            return cached
        cleaned = clean_text_for_speech(
            reply.raw_content,
            clean_markdown=clean_md,
            skip_code_blocks=skip_code,
        )
        entry.clean_cache[key] = cleaned
        return cleaned

    def _chunks_for(
        self,
        entry: _ConvCacheEntry,
        reply: _RawReply,
        clean_text: str,
        *,
        clean_md: bool,
        skip_code: bool,
    ) -> list[str]:
        key = (reply.id, clean_md, skip_code)
        cached = entry.chunks_cache.get(key)
        if cached is not None:
            return cached
        chunks = split_text_chunks(clean_text)
        entry.chunks_cache[key] = chunks
        return chunks

    def _metrics_for(
        self,
        entry: _ConvCacheEntry,
        reply: _RawReply,
        clean_text: str,
        *,
        clean_md: bool,
        skip_code: bool,
    ) -> dict[str, Any]:
        key = (reply.id, clean_md, skip_code)
        cached = entry.metrics_cache.get(key)
        if cached is not None:
            return cached
        metrics = count_speech_units(clean_text)
        entry.metrics_cache[key] = metrics
        return metrics

    def list_conversations_page(
        self,
        data_dir: Path,
        *,
        offset: int = 0,
        limit: int = 30,
        query: str = "",
        pinned_id: str = "",
        allow_ttl: bool = False,
    ) -> dict[str, Any]:
        entries = self._scan_brain(data_dir, pinned_id=pinned_id, allow_ttl=allow_ttl)
        official_titles = self._load_official_titles()
        latest = read_latest_session(data_dir)
        anchor_id = pinned_id.strip() or str(latest.get("conversationId") or "").strip()

        q = query.strip().lower()
        items: list[dict[str, Any]] = []
        found_anchor = False

        for e in entries:
            is_anchor = bool(anchor_id and e.conv_id == anchor_id)
            reply_count = e.reply_count
            if not is_anchor and (not e.has_user_request or reply_count == 0):
                continue
            if is_anchor:
                found_anchor = True

            title = official_titles.get(e.conv_id) or e.first_user_prompt
            title = re.sub(r"\s+", " ", title).strip()
            if not title:
                title = "Current Chat" if is_anchor else f"Chat {e.conv_id[:8]}"

            if q and q not in title.lower() and q not in e.conv_id.lower():
                continue

            mtime_sec = int(e.mtime_ns // 1_000_000_000) if e.mtime_ns else 0
            items.append(
                {
                    "conversationId": e.conv_id,
                    "title": title if len(title) <= 48 else title[:48] + "…",
                    "replyCount": reply_count,
                    "updatedAt": mtime_sec,
                    "updatedLabel": time.strftime("%m-%d %H:%M", time.localtime(mtime_sec)) if mtime_sec else "",
                    "isLatest": is_anchor,
                }
            )

        if anchor_id and not found_anchor and not q:
            items.insert(
                0,
                {
                    "conversationId": anchor_id,
                    "title": official_titles.get(anchor_id) or "Current Chat (waiting for replies…)",
                    "replyCount": 0,
                    "updatedAt": int(time.time()),
                    "updatedLabel": time.strftime("%H:%M"),
                    "isLatest": True,
                },
            )

        items.sort(key=lambda x: (0 if x["conversationId"] == anchor_id else 1, -x["updatedAt"]))
        total = len(items)
        safe_off = max(0, offset)
        safe_lim = max(1, min(200, limit))
        page = items[safe_off : safe_off + safe_lim]
        return {
            "items": page,
            "totalCount": total,
            "offset": safe_off,
            "limit": safe_lim,
            "hasMore": (safe_off + len(page)) < total,
        }

    def get_quick_conv_summary(
        self,
        data_dir: Path,
        *,
        pinned_id: str = "",
        allow_ttl: bool = True,
    ) -> tuple[int, str]:
        """Fast lightweight (visible_conv_count, newest_conv_id) for unchanged-poll short-circuit
        without allocating, formatting, or sorting all N conversation dicts."""
        entries = self._scan_brain(data_dir, pinned_id=pinned_id, allow_ttl=allow_ttl)
        latest = read_latest_session(data_dir)
        anchor_id = pinned_id.strip() or str(latest.get("conversationId") or "").strip()
        total = 0
        found_anchor = False
        newest_id = ""
        newest_mtime = -1
        for e in entries:
            is_anchor = bool(anchor_id and e.conv_id == anchor_id)
            if not is_anchor and (not e.has_user_request or e.reply_count == 0):
                continue
            total += 1
            if is_anchor:
                found_anchor = True
            if e.mtime_ns > newest_mtime:
                newest_mtime = e.mtime_ns
                newest_id = e.conv_id
        if anchor_id and not found_anchor:
            total += 1
        return total, (anchor_id or newest_id)

    def _get_entry(self, conv_id: str, data_dir: Path | None = None) -> _ConvCacheEntry | None:
        if not conv_id:
            return None
        logs_dir = self.brain_dir / conv_id / ".system_generated" / "logs"
        tf = _pick_transcript_file(logs_dir)
        if tf is None and data_dir is not None:
            latest = read_latest_session(data_dir)
            if latest.get("conversationId") == conv_id and latest.get("transcriptPath"):
                tp = Path(latest["transcriptPath"])
                tf = _pick_transcript_file(tp.parent) or (tp if tp.exists() else None)
        if tf is None or not tf.exists():
            return None
        return self._sync_conv_entry(conv_id, tf)

    def get_conversation_quick_rev(self, conversation_id: str, *, data_dir: Path | None = None) -> tuple[str, str]:
        """Return (top_msg_id, conv_revision) using a single stat() without formatting 30 items."""
        entry = self._get_entry(conversation_id, data_dir=data_dir)
        if entry is None:
            return "", ""
        total = len(entry.replies)
        top_id = entry.replies[-1].id if entry.replies else ""
        return top_id, f"{entry.mtime_ns}:{entry.size}:{total}"

    def _cache_state_for(
        self,
        clean_text: str,
        cfg: dict[str, Any] | None,
        available_stems: set[str] | None,
        *,
        precomputed_chunks: list[str] | None = None,
    ) -> tuple[bool, str]:
        if not cfg or available_stems is None:
            return False, "none"
        chunks = precomputed_chunks if precomputed_chunks is not None else split_text_chunks(clean_text)
        if not chunks:
            return False, "none"
        hits = sum(cache_key_for_text(cfg, c) in available_stems for c in chunks)
        if hits == len(chunks):
            return True, "full"
        if hits > 0:
            return False, "partial"
        return False, "none"

    def load_messages_page(
        self,
        conversation_id: str,
        *,
        offset: int = 0,
        limit: int = 30,
        clean_markdown: bool = True,
        skip_code_blocks: bool = True,
        cfg: dict[str, Any] | None = None,
        cache_index: CacheIndex | None = None,
        include_full_text_ids: set[str] | None = None,
        include_newest_text: bool = True,
        data_dir: Path | None = None,
    ) -> dict[str, Any]:
        entry = self._get_entry(conversation_id, data_dir=data_dir)
        if entry is None:
            return {
                "items": [],
                "totalCount": 0,
                "offset": 0,
                "limit": limit,
                "hasMore": False,
                "convRevision": "",
            }

        # Newest-first slice without dropping history beyond 40!
        all_newest_first = list(reversed(entry.replies))
        total = len(all_newest_first)
        safe_off = max(0, offset)
        safe_lim = max(1, min(100, limit))
        window = all_newest_first[safe_off : safe_off + safe_lim]

        available_stems = cache_index.available_stems() if cache_index is not None else None
        want_full = set(include_full_text_ids or ())
        if include_newest_text and safe_off == 0 and window:
            want_full.add(window[0].id)

        items: list[dict[str, Any]] = []
        for r in window:
            clean = self._clean_for(entry, r, clean_md=clean_markdown, skip_code=skip_code_blocks)
            if not clean:
                continue
            chunks = self._chunks_for(entry, r, clean, clean_md=clean_markdown, skip_code=skip_code_blocks)
            cached, cache_state = self._cache_state_for(clean, cfg, available_stems, precomputed_chunks=chunks)
            preview = re.sub(r"\s+", " ", clean)
            if len(preview) > 140:
                preview = preview[:140] + "…"
            metrics = self._metrics_for(entry, r, clean, clean_md=clean_markdown, skip_code=skip_code_blocks)
            item: dict[str, Any] = {
                "id": r.id,
                "stepIndex": r.step_index,
                "chronoIndex": r.chrono_index,
                "createdAt": r.created_at,
                "timeLabel": r.time_label,
                "promptPreview": r.prompt_preview,
                "title": _reading_title(clean),
                "preview": preview,
                "charCount": len(clean),
                "wordCount": metrics["wordCount"],
                "speechLang": metrics["lang"],
                "estSeconds": metrics["estSeconds"],
                "isInterim": r.is_interim,
                "cached": cached,
                "cacheState": cache_state,
                "hasFullText": r.id in want_full,
            }
            if r.id in want_full:
                item["cleanText"] = clean
                item["rawText"] = r.raw_content
            items.append(item)

        conv_rev = f"{entry.mtime_ns}:{entry.size}:{total}"
        return {
            "items": items,
            "totalCount": total,
            "offset": safe_off,
            "limit": safe_lim,
            "hasMore": (safe_off + len(window)) < total,
            "convRevision": conv_rev,
        }

    def get_message_detail(
        self,
        conversation_id: str,
        message_id: str,
        *,
        clean_markdown: bool = True,
        skip_code_blocks: bool = True,
        cfg: dict[str, Any] | None = None,
        cache_index: CacheIndex | None = None,
        data_dir: Path | None = None,
    ) -> dict[str, Any] | None:
        entry = self._get_entry(conversation_id, data_dir=data_dir)
        if entry is None:
            return None
        target = next((r for r in entry.replies if r.id == message_id), None)
        if target is None:
            return None
        clean = self._clean_for(entry, target, clean_md=clean_markdown, skip_code=skip_code_blocks)
        chunks = self._chunks_for(entry, target, clean, clean_md=clean_markdown, skip_code=skip_code_blocks)
        available_stems = cache_index.available_stems() if cache_index is not None else None
        cached, cache_state = self._cache_state_for(clean, cfg, available_stems, precomputed_chunks=chunks)
        metrics = self._metrics_for(entry, target, clean, clean_md=clean_markdown, skip_code=skip_code_blocks)
        return {
            "id": target.id,
            "stepIndex": target.step_index,
            "chronoIndex": target.chrono_index,
            "createdAt": target.created_at,
            "timeLabel": target.time_label,
            "title": _reading_title(clean),
            "cleanText": clean,
            "rawText": target.raw_content,
            "charCount": len(clean),
            "wordCount": metrics["wordCount"],
            "speechLang": metrics["lang"],
            "estSeconds": metrics["estSeconds"],
            "cached": cached,
            "cacheState": cache_state,
            "hasFullText": True,
        }

    def compute_revision(
        self,
        data_dir: Path,
        *,
        bound_id: str,
        selected_id: str,
        bg_state: dict[str, Any],
        conv_total: int,
        conv_top_id: str,
        conv_rev: str,
        cache_files: int,
        focus_token: str = "",
    ) -> str:
        cfg_file = data_dir / "config.json"
        try:
            cfg_m = cfg_file.stat().st_mtime_ns
        except OSError:
            cfg_m = 0
        try:
            st = (data_dir / "bookmarks.json").stat()
            bookmark_rev = (st.st_ino, st.st_mtime_ns, st.st_size)
        except OSError:
            bookmark_rev = ()
        raw = f"{bookmark_rev}|{bound_id}|{selected_id}|{conv_total}|{conv_top_id}|{conv_rev}|{bg_state.get('active')}|{bg_state.get('paused')}|{cache_files}|{cfg_m}|{focus_token}"
        return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]
