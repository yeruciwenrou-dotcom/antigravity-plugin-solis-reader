"""Audio-anchored reading notes with triple-redundant anchors & Markdown mirror export.

Zero external dependencies.
Each note stores:
- Triple-redundant anchor: `chunkHash` (FNV-1a 32-bit over whitespace-normalized text,
  computed identically in Python and JS), `quote` excerpt, and `ratio` fallback.
- Optional `prevContext` ("include previous sentence" gesture) so late highlights never lose context.
- Automatic standard Markdown mirror in `data_dir/notes_markdown/` plus optional user-configured
  external mirror directory (validated strictly against path traversal and symlink escapes).
"""

from __future__ import annotations

import hashlib
import json
import re
import secrets
import time
from functools import lru_cache
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.transactions import serialized

from core.storage import atomic_write_bytes, atomic_write_text, load_config
from core.sketches import read_sketch, read_sketch_bytes, save_sketch, sketch_path

VALID_INTENTS = ("", "rewrite", "cut", "expand", "verify", "keep")
INTENT_LABELS = {
    "rewrite": "改写",
    "cut": "删减",
    "expand": "展开",
    "verify": "核实",
    "keep": "保留",
}
INTENT_LABELS_EN = {
    "rewrite": "Rewrite",
    "cut": "Cut",
    "expand": "Expand",
    "verify": "Verify",
    "keep": "Keep",
}
VALID_STATUSES = ("open", "resolved")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")


def _resolve_notes_lang(
    data_dir: Path,
    notes: list[dict[str, Any]],
    fallback_title: str = "",
) -> str:
    """Choose 'zh' or 'en' for Markdown mirrors and MCP summaries from language setting or content."""
    try:
        cfg = load_config(data_dir)
        ui_lang = str(cfg.get("language") or "auto").strip().lower()
    except Exception:
        ui_lang = "auto"
    if ui_lang in ("en", "zh"):
        return ui_lang
    samples = [fallback_title]
    for n in notes[:6]:
        samples.append(str(n.get("conversationTitle") or ""))
        samples.append(str(n.get("quote") or ""))
        samples.append(str(n.get("comment") or ""))
    return "zh" if _CJK_RE.search(" ".join(samples)) else "en"


def _clean_intent(val: Any) -> str:
    s = str(val or "").strip().lower()
    return s if s in VALID_INTENTS else ""


def _clean_status(val: Any) -> str:
    s = str(val or "").strip().lower()
    return "resolved" if s == "resolved" else "open"


def _normalize_note(n: dict[str, Any]) -> dict[str, Any]:
    if "intent" not in n or n.get("intent") not in VALID_INTENTS:
        n["intent"] = _clean_intent(n.get("intent"))
    if n.get("status") not in VALID_STATUSES:
        n["status"] = _clean_status(n.get("status"))
    return n


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def compute_chunk_hash(text: str) -> str:
    """Deterministic FNV-1a 32-bit hex hash over whitespace-normalized text (bit-exact with JS)."""
    norm = re.sub(r"\s+", " ", (text or "").strip())
    h = 0x811C9DC5
    for ch in norm:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def _safe_conv_slug(conversation_id: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (conversation_id or "default").strip())
    cleaned = cleaned.strip("._") or "default"
    if re.fullmatch(r"(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])", cleaned.split(".")[0]):
        cleaned = "_" + cleaned
    return cleaned[:96]


def _id_digest(conversation_id: str) -> str:
    return hashlib.sha256(conversation_id.encode("utf-8")).hexdigest()[:16]


def _safe_md_stem(title: str, conversation_id: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", (title or "").strip())
    cleaned = re.sub(r"\s+", "_", cleaned).strip("._ ")
    slug = _safe_conv_slug(conversation_id)
    short_id = slug
    if len(slug) > 10 or slug != conversation_id or slug.lower() != slug:
        short_id = slug[:10] + "_" + _id_digest(conversation_id)
    # Bound the filename by UTF-8 bytes as well as characters for emoji-heavy titles.
    cleaned = cleaned[:44].encode("utf-8")[:150].decode("utf-8", errors="ignore")
    if cleaned:
        return f"{cleaned[:44]}_{short_id}"
    return f"notes_{short_id}"


def _notes_dir(data_dir: Path) -> Path:
    d = data_dir / "notes"
    d.mkdir(parents=True, exist_ok=True)
    return d


@lru_cache(maxsize=256)
def _notebook_owner(path: Path, revision: tuple[int, int, int]) -> str | None:
    # Cache only the ID, never the text. The revision invalidates on replacement.
    raw = json.loads(path.read_text(encoding="utf-8"))
    return raw.get("conversationId") if isinstance(raw, dict) else None


def _conv_notes_path(data_dir: Path, conversation_id: str) -> Path:
    directory = _notes_dir(data_dir)
    slug = _safe_conv_slug(conversation_id)
    legacy = directory / f"{slug}.json"
    # Keep existing notebooks in place. Distinct IDs can collapse onto the same
    # filename after punctuation removal, truncation or filesystem case folding.
    distinct = directory / f"{slug[:64]}-{_id_digest(conversation_id)}.json"
    if distinct.is_file():
        return distinct
    if legacy.is_file():
        try:
            st = legacy.stat()
            owner = _notebook_owner(legacy, (st.st_ino, st.st_mtime_ns, st.st_size))
        except (ValueError, OSError):
            return legacy  # The loader reports the corrupt file and blocks writes.
        if owner not in (None, conversation_id):
            return distinct
        return legacy
    return legacy if slug == conversation_id and len(slug) <= 64 else distinct


def note_revision(data_dir: Path, conversation_id: str) -> str:
    if not conversation_id:
        return ""
    try:
        st = _conv_notes_path(data_dir, conversation_id).stat()
        return f"{st.st_ino}:{st.st_mtime_ns}:{st.st_size}"
    except FileNotFoundError:
        return ""


def _fmt_time(sec: float) -> str:
    s = max(0, int(round(float(sec or 0.0))))
    return f"{s // 60}:{s % 60:02d}"


def load_conversation_notes(data_dir: Path, conversation_id: str) -> list[dict[str, Any]]:
    p = _conv_notes_path(data_dir, conversation_id)
    if not p.is_file():
        return []
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            notes = raw.get("notes") if isinstance(raw, dict) else None
            if isinstance(notes, list):
                if raw.get("conversationId") not in (None, conversation_id) or any(
                    not isinstance(n, dict) or n.get("conversationId") not in (None, conversation_id)
                    for n in notes
                ):
                    raise ValueError("Mixed or invalid notebook. The original file has been preserved.")
                return [_normalize_note(n) for n in notes]
            raise ValueError("Invalid notes file. The original file has been preserved.")
        except PermissionError as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.02)
                continue
            raise ValueError("Could not read notes. The original file has been preserved.") from exc
        except (OSError, ValueError) as exc:
            raise ValueError("Could not read notes. The original file has been preserved.") from exc
    raise ValueError("Could not read notes. The original file has been preserved.") from last_exc


def _render_markdown(
    conversation_id: str,
    conversation_title: str,
    notes: list[dict[str, Any]],
    *,
    lang: str = "zh",
    include_sketches: bool = False,
) -> str:
    is_en = (lang == "en")
    title = (conversation_title or conversation_id or ("Reading Notes" if is_en else "Solis Reader 笔记")).strip()
    if is_en:
        lines = [
            f"# Reading Notes: {title}",
            "",
            f"- Source chat: `{conversation_id}`",
            f"- Notes: {len(notes)}",
            f"- Last updated: {_now_iso()}",
            "",
            "---",
            "",
        ]
    else:
        lines = [
            f"# 听读笔记：{title}",
            "",
            f"- 来源对话：`{conversation_id}`",
            f"- 笔记条目：{len(notes)}",
            f"- 最近更新：{_now_iso()}",
            "",
            "---",
            "",
        ]
    intent_map = INTENT_LABELS_EN if is_en else INTENT_LABELS
    for n in notes:
        idx = n.get("messageIndex") or 0
        anchor = n.get("anchor") or {}
        t_str = _fmt_time(anchor.get("offsetSec") or 0.0)
        created = str(n.get("createdAt") or "")[:19].replace("T", " ")
        if is_en:
            header_parts = [f"Reply #{idx}" if idx else "Excerpt", f"@ {t_str}"]
        else:
            header_parts = [f"回复 #{idx}" if idx else "摘录", f"@ {t_str}"]
        intent_lbl = intent_map.get(str(n.get("intent") or ""), "")
        if intent_lbl:
            header_parts.append(f"[{intent_lbl}]")
        if n.get("status") == "resolved":
            header_parts.append("✓ Resolved" if is_en else "✓ 已解决")
        if created:
            header_parts.append(created)
        lines.append(f"## {' · '.join(header_parts)}")
        lines.append("")
        if n.get("includePrev") and (n.get("prevContext") or "").strip():
            prev_q = str(n["prevContext"]).strip().replace("\n", "\n> ")
            lines.append(f"> *[Prev]* {prev_q}" if is_en else f"> *[前文]* {prev_q}")
            lines.append(">")
        display_quote = str(n.get("rawExcerpt") or n.get("quote") or "").strip().replace("\n", "\n> ")
        if display_quote:
            lines.append(f"> {display_quote}")
            lines.append("")
        comment = str(n.get("comment") or "").strip()
        if comment:
            lines.append(f"**Note**: {comment}" if is_en else f"**批注**：{comment}")
            lines.append("")
        if n.get("hasSketch"):
            nid = str(n.get("id") or "")
            if include_sketches and re.fullmatch(r"n_\d{14}_[0-9a-f]{6}", nid):
                label = "Sketch" if is_en else "手绘"
                lines.extend([f"![{label}](sketches/{nid}.png)", ""])
            else:
                lines.extend(["[Sketch saved in Solis Reader]" if is_en else "[手绘保存在 Solis Reader 本机笔记中]", ""])
        tags = [str(t).strip() for t in (n.get("tags") or []) if str(t).strip()]
        if tags:
            prefix = "Tags: " if is_en else "标签："
            lines.append(prefix + " ".join(f"`#{t}`" for t in tags))
            lines.append("")
        lines.append(
            f"<!-- anchor: msg={n.get('messageId','')} chunk={anchor.get('chunkIndex',0)} "
            f"hash={anchor.get('chunkHash','')} ratio={anchor.get('ratio',0):.4f} -->"
        )
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def _resolve_safe_mirror_dir(mirror_dir: str) -> Path | None:
    raw = (mirror_dir or "").strip()
    if not raw:
        return None
    p = Path(raw).expanduser()
    try:
        resolved = p.resolve(strict=True)
    except OSError:
        return None
    if not resolved.is_dir():
        return None
    return resolved


def sync_markdown_mirror(
    data_dir: Path,
    *,
    conversation_id: str,
    conversation_title: str,
    notes: list[dict[str, Any]],
) -> dict[str, str]:
    lang = _resolve_notes_lang(data_dir, notes, fallback_title=conversation_title)
    md_text = _render_markdown(conversation_id, conversation_title, notes, lang=lang, include_sketches=True)
    stem = _safe_md_stem(conversation_title, conversation_id)

    internal_dir = data_dir / "notes_markdown"
    internal_dir.mkdir(parents=True, exist_ok=True)
    internal_path = (internal_dir / f"{stem}.md").resolve()
    internal_path.relative_to(internal_dir.resolve())
    atomic_write_text(internal_path, md_text)

    external_written = ""
    cfg = load_config(data_dir)
    ext_dir = _resolve_safe_mirror_dir(str(cfg.get("notesMirrorDir") or ""))
    if ext_dir is not None:
        ext_path = (ext_dir / f"SolisReader_{stem}.md").resolve()
        try:
            ext_path.relative_to(ext_dir)
            atomic_write_text(ext_path, _render_markdown(conversation_id, conversation_title, notes, lang=lang)
                              if any(n.get("hasSketch") for n in notes) else md_text)
            external_written = str(ext_path)
        except (OSError, ValueError):
            external_written = ""

    return {"internalMarkdownPath": str(internal_path), "externalMirrorPath": external_written}


def _commit_notebook(
    data_dir: Path,
    *,
    conversation_id: str,
    conversation_title: str,
    notes: list[dict[str, Any]],
) -> None:
    payload = {
        "version": 1,
        "conversationId": conversation_id,
        "conversationTitle": conversation_title,
        "updatedAt": _now_iso(),
        "notes": notes,
    }
    atomic_write_text(
        _conv_notes_path(data_dir, conversation_id),
        json.dumps(payload, ensure_ascii=False, indent=2),
        mode=0o600,
    )


def _save_conversation_notes(
    data_dir: Path,
    *,
    conversation_id: str,
    conversation_title: str,
    notes: list[dict[str, Any]],
) -> dict[str, str]:
    _commit_notebook(data_dir, conversation_id=conversation_id, conversation_title=conversation_title, notes=notes)
    return sync_markdown_mirror(
        data_dir,
        conversation_id=conversation_id,
        conversation_title=conversation_title,
        notes=notes,
    )


@serialized("notes")
def add_note(
    data_dir: Path,
    *,
    conversation_id: str,
    conversation_title: str = "",
    message_id: str,
    message_index: int = 0,
    quote: str,
    raw_excerpt: str = "",
    prev_context: str = "",
    include_prev: bool = False,
    comment: str = "",
    intent: str = "",
    status: str = "open",
    tags: list[str] | None = None,
    chunk_index: int = 0,
    chunk_text: str = "",
    chunk_hash: str = "",
    offset_sec: float = 0.0,
    char_start: int = 0,
    char_end: int = 0,
    ratio: float = 0.0,
    sketch_png: str = "",
) -> dict[str, Any]:
    cid = (conversation_id or "").strip() or "__paste__"
    q = (quote or "").strip()
    if not q:
        raise ValueError("Note excerpt cannot be empty.")

    notes = load_conversation_notes(data_dir, cid)
    now = _now_iso()
    note_id = f"n_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}_{secrets.token_hex(3)}"
    eff_hash = (chunk_hash or "").strip() or compute_chunk_hash(chunk_text or q)
    clean_tags = [str(t).strip()[:32] for t in (tags or []) if str(t).strip()][:8]

    note: dict[str, Any] = {
        "id": note_id,
        "conversationId": cid,
        "conversationTitle": (conversation_title or "").strip(),
        "messageId": (message_id or "").strip(),
        "messageIndex": max(0, int(message_index or 0)),
        "quote": q,
        "rawExcerpt": (raw_excerpt or "").strip(),
        "prevContext": (prev_context or "").strip(),
        "includePrev": bool(include_prev and (prev_context or "").strip()),
        "comment": (comment or "").strip(),
        "intent": _clean_intent(intent),
        "status": _clean_status(status),
        "tags": clean_tags,
        "anchor": {
            "chunkIndex": max(0, int(chunk_index or 0)),
            "chunkHash": eff_hash[:24],
            "offsetSec": round(max(0.0, float(offset_sec or 0.0)), 2),
            "charStart": max(0, int(char_start or 0)),
            "charEnd": max(0, int(char_end or 0)),
            "ratio": round(max(0.0, min(1.0, float(ratio or 0.0))), 4),
        },
        "createdAt": now,
        "updatedAt": now,
    }
    path = None
    if sketch_png:
        path = save_sketch(data_dir, note_id, sketch_png)
        note["hasSketch"] = True
    notes.insert(0, note)
    try:
        mirrors = _save_conversation_notes(
            data_dir, conversation_id=cid, conversation_title=note["conversationTitle"], notes=notes,
        )
    except Exception:
        if path and not any(n.get("id") == note_id for n in load_conversation_notes(data_dir, cid)):
            path.unlink(missing_ok=True)
        raise
    return {"note": note, "totalCount": len(notes), **mirrors}


@serialized("notes")
def update_note(
    data_dir: Path,
    *,
    conversation_id: str,
    note_id: str,
    comment: str | None = None,
    include_prev: bool | None = None,
    intent: str | None = None,
    status: str | None = None,
    tags: list[str] | None = None,
    sketch_png: str | None = None,
) -> dict[str, Any]:
    cid = (conversation_id or "").strip() or "__paste__"
    nid = (note_id or "").strip()
    notes = load_conversation_notes(data_dir, cid)
    target = None
    conv_title = ""
    new_sketch_path = None
    backup = None
    had_sketch = False
    should_clear_sketch = False
    for n in notes:
        if not conv_title and n.get("conversationTitle"):
            conv_title = str(n["conversationTitle"])
        if n.get("id") == nid:
            had_sketch = bool(n.get("hasSketch"))
            if comment is not None:
                n["comment"] = str(comment).strip()
            if include_prev is not None:
                n["includePrev"] = bool(include_prev and (n.get("prevContext") or "").strip())
            if intent is not None:
                n["intent"] = _clean_intent(intent)
            if status is not None:
                n["status"] = _clean_status(status)
            if tags is not None:
                n["tags"] = [str(t).strip()[:32] for t in tags if str(t).strip()][:8]
            if sketch_png is not None:
                if sketch_png:
                    path = sketch_path(data_dir, nid)
                    if had_sketch and path.is_file():
                        # Reserve the rollback copy before changing the live PNG. A full
                        # disk must not force us to allocate another PNG during rollback.
                        backup = path.with_name(f".{nid}.{secrets.token_hex(8)}.tmp")
                        atomic_write_bytes(backup, read_sketch_bytes(data_dir, nid), mode=0o600)
                    try:
                        new_sketch_path = save_sketch(data_dir, nid, sketch_png)
                    except Exception:
                        if backup is not None:
                            backup.unlink(missing_ok=True)
                        raise
                    n["hasSketch"] = True
                else:
                    should_clear_sketch = had_sketch
                    n.pop("hasSketch", None)
            n["updatedAt"] = _now_iso()
            target = n
            break
    if target is None:
        raise ValueError(f"Note not found: {nid}")

    title = conv_title or str(target.get("conversationTitle") or "")
    try:
        _commit_notebook(data_dir, conversation_id=cid, conversation_title=title, notes=notes)
    except Exception:
        if new_sketch_path is not None:
            if backup is not None:
                for attempt in range(3):
                    try:
                        backup.replace(new_sketch_path)
                        break
                    except PermissionError:
                        if attempt == 2:
                            raise
                        time.sleep(0.02)
            else:
                new_sketch_path.unlink(missing_ok=True)
        raise
    if backup is not None:
        backup.unlink(missing_ok=True)
    if should_clear_sketch:
        sketch_path(data_dir, nid).unlink(missing_ok=True)
    # A mirror error after the JSON commit must not roll back the committed sketch.
    mirrors = sync_markdown_mirror(data_dir, conversation_id=cid, conversation_title=title, notes=notes)
    return {"note": target, "totalCount": len(notes), **mirrors}


@serialized("notes")
def delete_note(data_dir: Path, *, conversation_id: str, note_id: str) -> dict[str, Any]:
    cid = (conversation_id or "").strip() or "__paste__"
    nid = (note_id or "").strip()
    notes = load_conversation_notes(data_dir, cid)
    conv_title = str(notes[0].get("conversationTitle") or "") if notes else ""
    next_notes = [n for n in notes if n.get("id") != nid]
    if len(next_notes) == len(notes):
        return {"deleted": False, "totalCount": len(notes)}
    mirrors = _save_conversation_notes(
        data_dir,
        conversation_id=cid,
        conversation_title=conv_title,
        notes=next_notes,
    )
    if any(n.get("id") == nid and n.get("hasSketch") for n in notes):
        sketch_path(data_dir, nid).unlink(missing_ok=True)
    return {"deleted": True, "totalCount": len(next_notes), **mirrors}


@serialized("notes")
def load_note_sketch(data_dir: Path, conversation_id: str, note_id: str) -> dict[str, str]:
    cid = (conversation_id or "").strip() or "__paste__"
    nid = (note_id or "").strip()
    notes = load_conversation_notes(data_dir, cid)
    if not any(n.get("id") == nid and n.get("hasSketch") for n in notes):
        raise ValueError("This note has no sketch")
    return read_sketch(data_dir, nid)


def resolve_anchor_chunk(chunks: list[str], note: dict[str, Any]) -> int:
    """Triple-redundant anchor resolver: 1) exact chunkHash, 2) quote substring, 3) ratio fallback."""
    if not chunks:
        return 0
    anchor = note.get("anchor") or {}
    origin = int(anchor.get("chunkIndex", 0))
    order = sorted(range(len(chunks)), key=lambda i: abs(i - origin))
    target_hash = str(anchor.get("chunkHash") or "").strip()
    if target_hash:
        for i in order:
            c = chunks[i]
            if compute_chunk_hash(c) == target_hash:
                return i

    quote_norm = re.sub(r"\s+", " ", str(note.get("quote") or "").strip())
    if quote_norm:
        probe = quote_norm[:28]
        for i in order:
            c = chunks[i]
            c_norm = re.sub(r"\s+", " ", c.strip())
            if probe in c_norm or (len(c_norm) >= 12 and c_norm[:24] in quote_norm):
                return i

    ratio = max(0.0, min(1.0, float(anchor.get("ratio") or 0.0)))
    idx = int(round(ratio * max(0, len(chunks) - 1)))
    return max(0, min(len(chunks) - 1, idx))


def query_reading_notes(
    data_dir: Path,
    *,
    conversation_id: str = "",
    message_id: str = "",
    status: str = "",
    sort_order: str = "newest",
    query: str = "",
    limit: int = 30,
    offset: int = 0,
) -> dict[str, Any]:
    cid = (conversation_id or "").strip()
    mid = (message_id or "").strip()
    st_filter = str(status or "").strip().lower()
    order = "document" if str(sort_order or "").strip().lower() == "document" else "newest"
    q = (query or "").strip().lower()
    cap = max(1, min(100, int(limit or 30)))

    all_notes: list[dict[str, Any]] = []
    if cid:
        all_notes.extend(load_conversation_notes(data_dir, cid))
    else:
        ndir = _notes_dir(data_dir)
        for fp in ndir.glob("*.json"):
            try:
                raw = json.loads(fp.read_text(encoding="utf-8"))
                items = raw.get("notes") if isinstance(raw, dict) else None
                if isinstance(items, list):
                    all_notes.extend(_normalize_note(n) for n in items if isinstance(n, dict))
            except Exception:
                continue

    if mid:
        all_notes = [n for n in all_notes if str(n.get("messageId") or "") == mid]
    if st_filter in VALID_STATUSES:
        all_notes = [n for n in all_notes if str(n.get("status") or "open") == st_filter]

    if q:
        filtered: list[dict[str, Any]] = []
        for n in all_notes:
            intent_key = str(n.get("intent") or "")
            intent_lbl = INTENT_LABELS.get(intent_key, "")
            intent_en = INTENT_LABELS_EN.get(intent_key, "")
            hay = " ".join(
                [
                    str(n.get("quote") or ""),
                    str(n.get("rawExcerpt") or ""),
                    str(n.get("prevContext") or ""),
                    str(n.get("comment") or ""),
                    str(n.get("conversationTitle") or ""),
                    intent_lbl,
                    intent_en,
                    " ".join(str(t) for t in (n.get("tags") or [])),
                ]
            ).lower()
            if q in hay:
                filtered.append(n)
        all_notes = filtered

    if order == "document":
        all_notes.sort(
            key=lambda x: (
                int((x.get("anchor") or {}).get("chunkIndex") or 0),
                int((x.get("anchor") or {}).get("charStart") or 0),
                float((x.get("anchor") or {}).get("offsetSec") or 0.0),
                str(x.get("createdAt") or ""),
            )
        )
    else:
        all_notes.sort(key=lambda x: str(x.get("updatedAt") or x.get("createdAt") or ""), reverse=True)

    total = len(all_notes)
    start = max(0, offset)
    page = all_notes[start:start + cap]
    for note in page:
        anchor = note.get("anchor") or {}
        if int(anchor.get("charEnd") or 0) > int(anchor.get("charStart") or 0):
            note["rawExcerpt"] = note.get("quote", "")

    # Build concise Markdown summary (structured revision list when ordered by document)
    lang = _resolve_notes_lang(data_dir, page or all_notes)
    is_en = (lang == "en")
    if not page:
        summary = "No matching reading notes found." if is_en else "当前没有匹配的听读笔记。"
    elif is_en:
        note_unit = "note" if total == 1 else "notes"
        hdr = (
            f"{total} revision {note_unit} (ordered top-to-bottom by paragraph, showing {len(page)}):"
            if order == "document"
            else f"Found {total} reading {note_unit} (showing latest {len(page)}):"
        )
        lines = [hdr, ""]
        for i, n in enumerate(page, 1):
            anchor = n.get("anchor") or {}
            t_str = _fmt_time(anchor.get("offsetSec") or 0.0)
            src = n.get("conversationTitle") or n.get("conversationId") or "Unknown chat"
            idx = n.get("messageIndex") or 0
            seg_no = int(anchor.get("chunkIndex") or 0) + 1
            intent_lbl = INTENT_LABELS_EN.get(str(n.get("intent") or ""), "")
            st_lbl = "Resolved" if n.get("status") == "resolved" else "Open"
            badge = f" · {intent_lbl}" if intent_lbl else ""
            lines.append(f"{i}. **[{src} · Reply #{idx} · Seg {seg_no}{badge} · {st_lbl} @ {t_str}]**")
            if n.get("includePrev") and n.get("prevContext"):
                lines.append(f"   - Prev: {n['prevContext']}")
            lines.append(f"   - Excerpt: {n.get('rawExcerpt') or n.get('quote', '')}")
            if n.get("comment"):
                lines.append(f"   - Note: {n['comment']}")
        summary = "\n".join(lines)
    else:
        hdr = (
            f"共 {total} 处文稿批注（按文稿段落从头到尾排序，展示 {len(page)} 处）："
            if order == "document"
            else f"共找到 {total} 条听读笔记（展示最新 {len(page)} 条）："
        )
        lines = [hdr, ""]
        for i, n in enumerate(page, 1):
            anchor = n.get("anchor") or {}
            t_str = _fmt_time(anchor.get("offsetSec") or 0.0)
            src = n.get("conversationTitle") or n.get("conversationId") or "未知对话"
            idx = n.get("messageIndex") or 0
            seg_no = int(anchor.get("chunkIndex") or 0) + 1
            intent_lbl = INTENT_LABELS.get(str(n.get("intent") or ""), "")
            st_lbl = "已解决" if n.get("status") == "resolved" else "待改"
            badge = f" · {intent_lbl}" if intent_lbl else ""
            lines.append(f"{i}. **[{src} · 回复 #{idx} · 第 {seg_no} 段{badge} · {st_lbl} @ {t_str}]**")
            if n.get("includePrev") and n.get("prevContext"):
                lines.append(f"   - 前文：{n['prevContext']}")
            lines.append(f"   - 原句：{n.get('rawExcerpt') or n.get('quote', '')}")
            if n.get("comment"):
                lines.append(f"   - 批注：{n['comment']}")
        summary = "\n".join(lines)

    return {
        "notes": page,
        "hasMore": start + len(page) < total,
        "nextOffset": start + len(page),
        "totalCount": total,
        "markdownSummary": summary,
    }


def count_conversation_notes(data_dir: Path, conversation_id: str) -> int:
    if not (conversation_id or "").strip():
        return 0
    return len(load_conversation_notes(data_dir, conversation_id))
