"""Zero-extra-cost full-reply audio exporter reusing local TTS cache chunks.

Pure Python (zero ffmpeg dependency):
- Homogeneous MP3: strips ID3v2/ID3v1/APE tags and Xing/Info VBR headers, concatenates raw MPEG frames cleanly.
- Homogeneous WAV: parses RIFF/WAVE PCM headers, verifies matching parameters, concatenates PCM frames into one WAV.
- Heterogeneous codecs/rates: gracefully falls back to an ordered uncompressed `.zip` archive with a manifest.
"""

from __future__ import annotations

import io
import hashlib
import json
import secrets
import re
import wave
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from core.storage import CacheIndex, load_config
from core.text_clean import clean_text_for_speech, split_text_chunks
from core.audio_formats import strip_mp3_tags_and_vbr_header, valid_audio
from providers.registry import cache_key_for_text, resolve_effective_params, synthesize_chunk

DEFAULT_EXPORT_DIR = Path.home() / "Downloads" / "SolisReaderExports"
CACHE_EXT_CANDIDATES = ("mp3", "wav", "ogg", "aac", "flac")


def _safe_filename_stem(title: str, *, fallback: str = "voice_reply") -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", (title or "").strip())
    cleaned = re.sub(r"\s+", "_", cleaned).strip("._ ")
    if not cleaned:
        return fallback
    return cleaned[:48]


def resolve_export_dir(cfg: dict[str, Any], override_dir: str = "") -> Path:
    raw = (override_dir or cfg.get("exportDir") or "").strip()
    if raw:
        target = Path(raw).expanduser().resolve()
    else:
        target = DEFAULT_EXPORT_DIR.resolve()
    target.mkdir(parents=True, exist_ok=True)
    if not target.is_dir():
        raise ValueError(f"Invalid export directory: {target}")
    return target


def stitch_mp3_chunks(chunks: list[bytes]) -> bytes:
    parts = [strip_mp3_tags_and_vbr_header(b) for b in chunks]
    return b"".join(p for p in parts if p)


def stitch_wav_chunks(chunks: list[bytes]) -> tuple[bytes | None, str]:
    """Concatenate PCM WAV chunks if all share identical channels, sample width, and sample rate."""
    params = None
    pcm_parts: list[bytes] = []
    for raw in chunks:
        try:
            with wave.open(io.BytesIO(raw), "rb") as wr:
                cur = (wr.getnchannels(), wr.getsampwidth(), wr.getframerate())
                if params is None:
                    params = cur
                elif cur != params:
                    return None, f"WAV parameters mismatch ({params} vs {cur})"
                pcm_parts.append(wr.readframes(wr.getnframes()))
        except Exception as exc:
            return None, f"Failed to parse WAV ({exc})"

    if params is None or not pcm_parts:
        return None, "No valid WAV audio data"

    buf = io.BytesIO()
    with wave.open(buf, "wb") as ww:
        ww.setnchannels(params[0])
        ww.setsampwidth(params[1])
        ww.setframerate(params[2])
        ww.writeframes(b"".join(pcm_parts))
    return buf.getvalue(), ""


def _build_zip_bundle(
    entries: list[tuple[int, str, bytes]],
    *,
    title: str,
    reason: str,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        lines = [
            f"Title: {title}",
            f"Note: Exported as ordered audio archive ({reason}).",
            f"Segments: {len(entries)}",
            "",
        ]
        for idx, ext, data in entries:
            fname = f"{idx + 1:03d}_segment.{ext}"
            zf.writestr(fname, data)
            lines.append(f"- {fname} ({len(data)} bytes)")
        zf.writestr("manifest.txt", "\n".join(lines) + "\n")
    return buf.getvalue()


def export_reply_audio(
    data_dir: Path,
    *,
    text: str,
    title: str = "",
    message_index: int = 0,
    already_clean: bool = True,
    synthesize_missing: bool = False,
    allow_partial: bool = False,
    export_dir: str = "",
    cache_index: CacheIndex | None = None,
    confirmation: str = "",
    config_snapshot: dict[str, Any] | None = None,
    cancelled: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    cfg = config_snapshot if config_snapshot is not None else load_config(data_dir)
    if already_clean:
        cleaned = (text or "").strip()
    else:
        cleaned = clean_text_for_speech(
            text or "",
            clean_markdown=bool(cfg.get("cleanMarkdown", True)),
            skip_code_blocks=bool(cfg.get("skipCodeBlocks", True)),
        )
    chunks = split_text_chunks(cleaned)
    if not chunks:
        raise ValueError("No exportable text segments in this reply.")

    params = resolve_effective_params(cfg)
    cdir = data_dir / "cache"
    ext_order = [params["fmt"]] + [e for e in CACHE_EXT_CANDIDATES if e != params["fmt"]]

    found: list[tuple[int, str, bytes] | None] = []
    missing_indices: list[int] = []
    for i, chunk_text in enumerate(chunks):
        ckey = cache_key_for_text(cfg, chunk_text)
        hit = None
        for ext in ext_order:
            cp = cdir / f"{ckey}.{ext}"
            if cp.is_file() and cp.stat().st_size > 0:
                payload = cp.read_bytes()
                if not valid_audio(payload, ext):
                    continue
                hit = (i, ext, payload)
                break
        if hit is None:
            missing_indices.append(i)
        found.append(hit)

    cached_count = len(chunks) - len(missing_indices)

    # Bind consent to the exact text, destination, effective voice and missing set.
    plan = [text, title, message_index, already_clean, export_dir or cfg.get("exportDir"),
            params["provider"], missing_indices, [cache_key_for_text(cfg, chunk) for chunk in chunks]]
    digest = hashlib.sha256(json.dumps(plan, ensure_ascii=False).encode()).hexdigest()
    if (synthesize_missing or allow_partial) and not secrets.compare_digest(confirmation, digest):
        raise ValueError("Export details changed. Review the text and voice again before exporting.")
    # Zero surprise spend: if chunks are missing and user hasn't authorized synthesis or partial export, return preview
    if missing_indices and not synthesize_missing and not allow_partial:
        return {
            "ok": False,
            "needsConfirm": True,
            "confirmation": digest,
            "voice": params["voice"],
            "totalChunks": len(chunks),
            "cachedChunks": cached_count,
            "missingChunks": len(missing_indices),
            "provider": params["provider"],
            "message": (
                f"{len(chunks)} total segments: {cached_count} cached, {len(missing_indices)} not yet synthesized."
            ),
        }

    synthesized_count = 0
    if missing_indices and synthesize_missing:
        for i in missing_indices:
            if cancelled and cancelled():
                raise InterruptedError("Export cancelled.")
            res = synthesize_chunk(
                data_dir,
                chunks[i],
                cache_index=cache_index,
                use_cache=True,
                config_snapshot=cfg,
            )
            fmt, raw = str(res["format"]).lower(), bytes(res["audioBytes"])
            if not valid_audio(raw, fmt):
                raise ValueError("A synthesized segment contains no playable audio.")
            found[i] = (i, fmt, raw)
            synthesized_count += 1

    ready: list[tuple[int, str, bytes]] = [item for item in found if item is not None]
    if not ready:
        return {
            "ok": False,
            "needsConfirm": True,
            "confirmation": digest,
            "voice": params["voice"],
            "totalChunks": len(chunks),
            "cachedChunks": 0,
            "missingChunks": len(chunks),
            "provider": params["provider"],
            "message": "No local cached audio for this reply yet. Play it first or choose Fill Missing & Export.",
        }

    formats = {ext for _, ext, _ in ready}
    out_bytes: bytes
    out_ext: str
    fallback_note = ""

    if formats == {"mp3"}:
        out_bytes = stitch_mp3_chunks([b for _, _, b in ready])
        out_ext = "mp3"
    elif formats == {"wav"}:
        stitched, err = stitch_wav_chunks([b for _, _, b in ready])
        if stitched is not None:
            out_bytes = stitched
            out_ext = "wav"
        else:
            out_bytes = _build_zip_bundle(ready, title=title or "VoiceReply", reason=err)
            out_ext = "zip"
            fallback_note = err
    else:
        reason = f"Mixed audio formats: {', '.join(sorted(formats))}"
        out_bytes = _build_zip_bundle(ready, title=title or "VoiceReply", reason=reason)
        out_ext = "zip"
        fallback_note = reason

    if not out_bytes or (out_ext != "zip" and not valid_audio(out_bytes, out_ext)):
        raise ValueError("No playable audio to export.")
    if cancelled and cancelled():
        raise InterruptedError("Export cancelled.")
    dest_root = resolve_export_dir(cfg, export_dir)
    stem = _safe_filename_stem(title, fallback="voice_reply")
    idx_tag = f"_r{message_index}" if message_index > 0 else ""
    ts_tag = datetime.now().strftime("%Y%m%d_%H%M%S")
    for suffix in range(10000):
        tag = f"_{suffix}" if suffix else ""
        filename = f"{stem}{idx_tag}_{ts_tag}{tag}.{out_ext}"
        dest = dest_root / filename
        try:
            stream = dest.open("xb")
        except FileExistsError:
            continue
        try:
            with stream:
                stream.write(out_bytes)
        except BaseException:
            dest.unlink(missing_ok=True)
            raise
        break
    else:
        raise FileExistsError("Choose a different export name.")

    return {
        "ok": True,
        "needsConfirm": False,
        "filePath": str(dest),
        "filename": filename,
        "exportDir": str(dest_root),
        "format": out_ext,
        "bytes": len(out_bytes),
        "sizeMb": round(len(out_bytes) / (1024 * 1024), 2),
        "totalChunks": len(chunks),
        "exportedChunks": len(ready),
        "cachedChunks": cached_count,
        "synthesizedChunks": synthesized_count,
        "partial": len(ready) < len(chunks),
        "fallbackNote": fallback_note,
    }
