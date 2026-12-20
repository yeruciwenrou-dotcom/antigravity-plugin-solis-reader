"""Safe local custom gallery scanner & image loader for Solis Reader.

Reads only images inside the configured directory. The panel receives either
a compressed copy or bounded chunks of the original, without altering the file.
"""

from __future__ import annotations

import base64
import json
import io
import hashlib
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from core.storage import resolve_safe_dir

ALLOWED_IMAGE_EXTS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}

ALLOWED_AUDIO_EXTS = {
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".aac": "audio/aac",
}

MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024  # 20 MiB source safety ceiling
MAX_RAW_AUDIO_BYTES = 2 * 1024 * 1024   # 2 MiB ceiling for custom ambient audio loops
TRANSPORT_SOFT_BYTES = 540 * 1024       # Downscale temp copy if above 540 KB so base64 stays < 1 MiB
MAX_MANIFEST_BYTES = 64 * 1024          # 64 KiB cap for optional collection.json manifest
ALLOWED_SCENE_AUDIOS = {"", "rain", "train", "fireplace", "vinyl", "salt", "gemini", "study", "pad"}
ALLOWED_MOTION_TYPES = {
    "snow", "rain", "steam", "glow", "water", "petals",
    "fireworks", "sparkle", "motes", "trainGlint", "blink",
    "fireflies", "ripples",
}


def _clean_float(val: Any, lo: float, hi: float, default: float) -> float:
    try:
        return round(max(lo, min(hi, float(val))), 4)
    except (TypeError, ValueError):
        return default


def _clean_motion_layers(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw[:16]:
        if not isinstance(item, dict):
            continue
        mtype = _clean_str(item.get("type"), 20)
        if mtype not in ALLOWED_MOTION_TYPES:
            continue
        layer: dict[str, Any] = {"type": mtype}
        if "alpha" in item:
            layer["alpha"] = _clean_float(item.get("alpha"), 0.05, 1.0, 0.85)
        if "count" in item:
            try:
                layer["count"] = max(1, min(90, int(item.get("count"))))
            except (TypeError, ValueError):
                pass
        if "color" in item:
            col = _clean_str(item.get("color"), 20)
            parts = [p.strip() for p in col.split(",")]
            if len(parts) == 3 and all(p.isdigit() and 0 <= int(p) <= 255 for p in parts):
                layer["color"] = ",".join(parts)
        if "lidColor" in item:
            col = _clean_str(item.get("lidColor"), 20)
            parts = [p.strip() for p in col.split(",")]
            if len(parts) == 3 and all(p.isdigit() and 0 <= int(p) <= 255 for p in parts):
                layer["lidColor"] = ",".join(parts)
        if isinstance(item.get("rect"), (list, tuple)) and len(item["rect"]) == 4:
            r = [_clean_float(v, 0.0, 1.0, 0.0) for v in item["rect"]]
            if r[2] > r[0] and r[3] > r[1]:
                layer["rect"] = r
        for k, lo, hi, df in (
            ("cx", 0.0, 1.0, 0.5),
            ("cy", 0.0, 1.0, 0.5),
            ("r", 0.01, 0.6, 0.12),
            ("rx", 0.01, 0.35, 0.08),
            ("ry", 0.005, 0.15, 0.024),
            ("vx", -1.5, 1.5, 0.0),
            ("height", 0.02, 0.5, 0.12),
            ("speed", 0.05, 4.0, 0.35),
            ("period", 1.5, 20.0, 4.8),
            ("phase", 0.0, 20.0, 0.0),
            ("x1", 0.0, 1.0, 0.1),
            ("y1", 0.0, 1.0, 0.2),
            ("x2", 0.0, 1.0, 0.3),
            ("y2", 0.0, 1.0, 0.2),
        ):
            if k in item:
                layer[k] = _clean_float(item.get(k), lo, hi, df)
        if isinstance(item.get("hover"), bool):
            layer["hover"] = item["hover"]
        if mtype == "blink" and isinstance(item.get("eyes"), list):
            eyes: list[dict[str, float]] = []
            for e in item["eyes"][:4]:
                if not isinstance(e, dict):
                    continue
                eyes.append(
                    {
                        "cx": _clean_float(e.get("cx"), 0.02, 0.98, 0.5),
                        "cy": _clean_float(e.get("cy"), 0.02, 0.98, 0.2),
                        "rx": _clean_float(e.get("rx"), 0.008, 0.12, 0.032),
                        "ry": _clean_float(e.get("ry"), 0.005, 0.08, 0.015),
                        "angle": _clean_float(e.get("angle"), -1.2, 1.2, 0.0),
                    }
                )
            if eyes:
                layer["eyes"] = eyes
        out.append(layer)
    return out


def _clean_str(val: Any, max_len: int) -> str:
    if not isinstance(val, str):
        return ""
    return val.strip()[:max_len]


def _clean_pos(val: Any) -> list[float] | None:
    if isinstance(val, (list, tuple)) and len(val) == 2:
        try:
            x = max(0.0, min(1.0, float(val[0])))
            y = max(0.0, min(1.0, float(val[1])))
            return [round(x, 4), round(y, 4)]
        except (TypeError, ValueError):
            return None
    return None


def _clean_story_manifest(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    title = _clean_str(raw.get("title"), 60)
    if not title:
        return None
    raw_paras = raw.get("paragraphs")
    paragraphs = [
        _clean_str(p, 1200)
        for p in (raw_paras if isinstance(raw_paras, list) else [])[:60]
        if _clean_str(p, 1200)
    ]
    raw_pages = raw.get("pages")
    pages: list[list[str]] = []
    if isinstance(raw_pages, list):
        for pg in raw_pages[:20]:
            if isinstance(pg, list):
                cleaned_pg = [_clean_str(p, 1200) for p in pg[:24] if _clean_str(p, 1200)]
                if cleaned_pg:
                    pages.append(cleaned_pg)
    if not paragraphs and pages:
        paragraphs = [p for pg in pages for p in pg]
    if not paragraphs:
        return None

    page_meta: list[dict[str, str]] = []
    raw_pm = raw.get("pageMeta")
    if isinstance(raw_pm, list):
        for pm in raw_pm[:20]:
            if isinstance(pm, dict):
                page_meta.append(
                    {
                        "headerLeft": _clean_str(pm.get("headerLeft"), 40),
                        "headerRight": _clean_str(pm.get("headerRight"), 40),
                        "title": _clean_str(pm.get("title"), 60),
                        "byline": _clean_str(pm.get("byline"), 40),
                        "signature": _clean_str(pm.get("signature"), 32),
                        "footerNote": _clean_str(pm.get("footerNote"), 60),
                    }
                )
            else:
                page_meta.append({})

    audio = _clean_str(raw.get("audio"), 24)
    if audio not in ALLOWED_SCENE_AUDIOS:
        audio = ""
    return {
        "id": _clean_str(raw.get("id"), 32) or "custom_booklet",
        "title": title,
        "subtitle": _clean_str(raw.get("subtitle"), 48),
        "byline": _clean_str(raw.get("byline"), 40),
        "colophon": _clean_str(raw.get("colophon"), 48),
        "dateLabel": _clean_str(raw.get("dateLabel"), 32),
        "footerQuote": _clean_str(raw.get("footerQuote"), 80),
        "highlightLines": [
            _clean_str(x, 240)
            for x in (raw.get("highlightLines") if isinstance(raw.get("highlightLines"), list) else [])[:12]
            if _clean_str(x, 240)
        ],
        "ticketLines": [
            _clean_str(x, 240)
            for x in (raw.get("ticketLines") if isinstance(raw.get("ticketLines"), list) else [])[:8]
            if _clean_str(x, 240)
        ],
        "audio": audio,
        "pages": pages,
        "pageMeta": page_meta,
        "paragraphs": paragraphs,
    }


def _load_collection_manifest(root: Path, valid_names: set[str], valid_audio_names: set[str]) -> dict[str, Any] | None:
    candidate = root / "collection.json"
    try:
        real = candidate.resolve(strict=True)
        real.relative_to(root)
        if not real.is_file():
            return None
        sz = real.stat().st_size
        if sz <= 0 or sz > MAX_MANIFEST_BYTES:
            return None
        raw = json.loads(real.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if not isinstance(raw, dict):
        return None

    default_audio = _clean_str(raw.get("defaultAudio"), 24)
    if default_audio not in ALLOWED_SCENE_AUDIOS:
        default_audio = ""
    default_audio_file = _clean_str(raw.get("defaultAudioFile"), 200)
    if default_audio_file not in valid_audio_names:
        default_audio_file = ""

    items_out: dict[str, dict[str, Any]] = {}
    raw_items = raw.get("items")
    if isinstance(raw_items, dict):
        for fname, meta in raw_items.items():
            if not isinstance(fname, str) or fname not in valid_names or not isinstance(meta, dict):
                continue
            item_audio = _clean_str(meta.get("audio"), 24)
            if item_audio not in ALLOWED_SCENE_AUDIOS:
                item_audio = ""
            item_audio_file = _clean_str(meta.get("audioFile"), 200)
            if item_audio_file not in valid_audio_names:
                item_audio_file = ""
            entry: dict[str, Any] = {}
            for key, max_len in (
                ("title", 40),
                ("artistRole", 28),
                ("medium", 48),
                ("story", 240),
                ("stage", 180),
                ("audioLabel", 18),
            ):
                val = _clean_str(meta.get(key), max_len)
                if val:
                    entry[key] = val
            pos = _clean_pos(meta.get("position"))
            if pos is not None:
                entry["position"] = pos
            if item_audio:
                entry["audio"] = item_audio
            if item_audio_file:
                entry["audioFile"] = item_audio_file
            if isinstance(meta.get("bright"), bool):
                entry["bright"] = meta["bright"]
            fit = _clean_str(meta.get("fit"), 12)
            if fit in ("cover", "contain"):
                entry["fit"] = fit
            if "minAspect" in meta:
                entry["minAspect"] = _clean_float(meta.get("minAspect"), 0.3, 1.0, 0.5)
            if "topRatio" in meta:
                entry["topRatio"] = _clean_float(meta.get("topRatio"), 0.0, 1.0, 0.38)
            motion = _clean_motion_layers(meta.get("motion"))
            if motion:
                entry["motion"] = motion
            items_out[fname] = entry

    pairs_out: list[dict[str, Any]] = []
    raw_pairs = raw.get("pairs")
    if isinstance(raw_pairs, list):
        for idx, pair in enumerate(raw_pairs[:12]):
            if not isinstance(pair, dict):
                continue
            left = _clean_str(pair.get("left"), 200)
            right = _clean_str(pair.get("right"), 200)
            if left not in valid_names or right not in valid_names:
                continue
            pair_audio = _clean_str(pair.get("audio"), 24)
            if pair_audio not in ALLOWED_SCENE_AUDIOS:
                pair_audio = ""
            pair_audio_file = _clean_str(pair.get("audioFile"), 200)
            if pair_audio_file not in valid_audio_names:
                pair_audio_file = ""
            pair_fit = _clean_str(pair.get("fit"), 12)
            pair_entry: dict[str, Any] = {
                "id": _clean_str(pair.get("id"), 32) or f"pair_{idx + 1}",
                "label": _clean_str(pair.get("label"), 16) or f"Diptych {idx + 1}",
                "left": left,
                "right": right,
                "title": _clean_str(pair.get("title"), 48),
                "caption": _clean_str(pair.get("caption"), 240),
                "audio": pair_audio,
                "audioFile": pair_audio_file,
                "audioLabel": _clean_str(pair.get("audioLabel"), 18),
            }
            if pair_fit in ("cover", "contain"):
                pair_entry["fit"] = pair_fit
            if "topRatio" in pair:
                pair_entry["topRatio"] = _clean_float(pair.get("topRatio"), 0.0, 1.0, 0.38)
            lp = _clean_pos(pair.get("leftPosition"))
            if lp is not None:
                pair_entry["leftPosition"] = lp
            rp = _clean_pos(pair.get("rightPosition"))
            if rp is not None:
                pair_entry["rightPosition"] = rp
            pairs_out.append(pair_entry)

    audio_loops_out: dict[str, dict[str, float]] = {}
    raw_loops = raw.get("audioLoops")
    if isinstance(raw_loops, dict):
        for afname, bounds in raw_loops.items():
            if not isinstance(afname, str) or afname not in valid_audio_names or not isinstance(bounds, dict):
                continue
            try:
                ls = float(bounds.get("loopStart"))
                le = float(bounds.get("loopEnd"))
            except (TypeError, ValueError):
                continue
            if 0.0 <= ls < le <= 600.0 and (le - ls) >= 0.5:
                audio_loops_out[afname] = {"loopStart": round(ls, 6), "loopEnd": round(le, 6)}

    story_out = _clean_story_manifest(raw.get("story"))

    return {
        "pillLabel": _clean_str(raw.get("pillLabel"), 6),
        "collection": _clean_str(raw.get("collection"), 36),
        "defaultAudio": default_audio,
        "defaultAudioFile": default_audio_file,
        "defaultAudioLabel": _clean_str(raw.get("defaultAudioLabel"), 18),
        "audioLoops": audio_loops_out,
        "items": items_out,
        "pairs": pairs_out,
        "story": story_out,
    }


_ARTWORKS_LIST_CACHE: dict[tuple[str, int, int, int, int], dict[str, Any]] = {}


def _resolve_art_root(dir_path: str) -> Path | None:
    return resolve_safe_dir(dir_path)


def list_local_artworks(dir_path: str, *, limit: int = 120) -> dict[str, Any]:
    root = _resolve_art_root(dir_path)
    if root is None:
        return {
            "configured": bool((dir_path or "").strip()),
            "valid": False,
            "directory": (dir_path or "").strip(),
            "artworks": [],
            "totalCount": 0,
            "manifest": None,
        }

    try:
        root_mtime_ns = root.stat().st_mtime_ns
    except OSError:
        root_mtime_ns = -1
    mf_mtime_ns = -1
    mf_size = -1
    try:
        mf_st = (root / "collection.json").stat()
        mf_mtime_ns = mf_st.st_mtime_ns
        mf_size = mf_st.st_size
    except OSError:
        pass
    ckey = (str(root), root_mtime_ns, mf_mtime_ns, mf_size, limit)
    cached = _ARTWORKS_LIST_CACHE.get(ckey)
    if cached is not None:
        return {**cached, "artworks": list(cached["artworks"])}

    artworks: list[dict[str, Any]] = []
    try:
        candidates = sorted(root.iterdir(), key=lambda x: x.name.lower())
    except OSError:
        candidates = []

    valid_audio_names: set[str] = set()
    for entry in candidates:
        if entry.name.startswith("."):
            continue
        try:
            real = entry.resolve(strict=True)
            real.relative_to(root)
            if not real.is_file():
                continue
            ext = real.suffix.lower()
            if ext in ALLOWED_AUDIO_EXTS:
                sz = real.stat().st_size
                if 0 < sz <= MAX_RAW_AUDIO_BYTES:
                    valid_audio_names.add(real.name)
                continue
            if len(artworks) >= limit:
                continue
            mime = ALLOWED_IMAGE_EXTS.get(ext)
            if not mime:
                continue
            sz = real.stat().st_size
            if sz <= 0 or sz > MAX_RAW_IMAGE_BYTES:
                continue
            artworks.append(
                {
                    "name": real.name,
                    "title": real.stem,
                    "ext": ext.lstrip("."),
                    "mimeType": mime,
                    "sizeKb": round(sz / 1024, 1),
                }
            )
        except (OSError, ValueError):
            continue

    valid_names = {a["name"] for a in artworks}
    manifest = _load_collection_manifest(root, valid_names, valid_audio_names)
    if manifest and manifest.get("items"):
        item_map = manifest["items"]
        for art in artworks:
            meta = item_map.get(art["name"])
            if not meta:
                continue
            if meta.get("title"):
                art["title"] = meta["title"]
            for k in (
                "artistRole", "medium", "position", "audio", "audioFile", "audioLabel",
                "bright", "story", "stage", "motion", "fit", "minAspect", "topRatio",
            ):
                if k in meta:
                    art[k] = meta[k]

    res = {
        "configured": True,
        "valid": True,
        "directory": str(root),
        "artworks": artworks,
        "totalCount": len(artworks),
        "manifest": manifest,
    }
    if root_mtime_ns >= 0:
        if len(_ARTWORKS_LIST_CACHE) > 8:
            _ARTWORKS_LIST_CACHE.clear()
        _ARTWORKS_LIST_CACHE[ckey] = res
    return {**res, "artworks": list(artworks)}


def _find_sips() -> str | None:
    return shutil.which("sips") or ("/usr/bin/sips" if Path("/usr/bin/sips").is_file() else None)


def _portable_jpeg(src: Path, thumb: bool = False) -> bytes | None:
    """Optional Pillow fallback for desktops without sips. Never modify the artwork."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return None
    try:
        with Image.open(src, formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > 40_000_000:
                raise ValueError("Custom image exceeds 40 megapixels.")
            steps = [(220, 72)] if thumb else [(1280, 82), (1088, 76), (960, 68), (800, 58), (640, 50)]
            for dim, quality in steps:
                image.thumbnail((dim, dim))
                out = io.BytesIO()
                ImageOps.exif_transpose(image).convert("RGB").save(out, format="JPEG", quality=quality)
                if out.tell() <= TRANSPORT_SOFT_BYTES:
                    return out.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Cannot resize this image with Pillow. Check the image or use sips on macOS.") from exc
    return None


def _downscale_for_transport(src: Path, mime: str) -> tuple[bytes, str]:
    """Return a Retina-sharp JPEG copy <= TRANSPORT_SOFT_BYTES without modifying `src`."""
    raw = src.read_bytes()
    if len(raw) <= TRANSPORT_SOFT_BYTES or mime == "image/gif":
        return raw, mime

    sips = _find_sips()
    if not sips:
        resized = _portable_jpeg(src)
        if resized:
            return resized, "image/jpeg"
        # The app can decode and scale complete PNGs/JPEGs/WebPs in a canvas.
        if mime == "image/png" and (raw[12:16] != b"IHDR" or raw[-8:-4] != b"IEND"):
            raise ValueError("Malformed PNG. Check the file before resizing with Pillow or sips.")
        return raw, mime

    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / "thumb.jpg"
        steps = ((1280, 82), (1088, 76), (960, 68), (800, 58), (640, 50))
        last_data: bytes | None = None
        for max_dim, qual in steps:
            try:
                subprocess.run(
                    [
                        sips,
                        "-s",
                        "format",
                        "jpeg",
                        "-s",
                        "formatOptions",
                        str(qual),
                        "-Z",
                        str(max_dim),
                        str(src),
                        "--out",
                        str(out),
                    ],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=10,
                )
                if out.is_file():
                    data = out.read_bytes()
                    if data:
                        last_data = data
                        if len(data) <= TRANSPORT_SOFT_BYTES:
                            return data, "image/jpeg"
            except (OSError, subprocess.SubprocessError):
                break
        if last_data is not None:
            return last_data, "image/jpeg"
    return raw, mime


def _make_thumb_for_transport(src: Path, mime: str) -> tuple[bytes, str]:
    """Generate a compact <=220px JPEG thumbnail for the blooming miniature scene-tree."""
    sips = _find_sips()
    if mime == "image/gif":
        return _downscale_for_transport(src, mime)
    if not sips:
        resized = _portable_jpeg(src, thumb=True)
        return (resized, "image/jpeg") if resized else _downscale_for_transport(src, mime)
    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / "micro.jpg"
        try:
            subprocess.run(
                [
                    sips,
                    "-s",
                    "format",
                    "jpeg",
                    "-s",
                    "formatOptions",
                    "60",
                    "-Z",
                    "220",
                    str(src),
                    "--out",
                    str(out),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=8,
            )
            if out.is_file():
                data = out.read_bytes()
                if data:
                    return data, "image/jpeg"
        except (OSError, subprocess.SubprocessError):
            pass
    return _downscale_for_transport(src, mime)


def load_local_artwork(dir_path: str, filename: str, *, thumb: bool = False,
                       part: int | None = None, revision: str = "") -> dict[str, Any]:
    root = _resolve_art_root(dir_path)
    if root is None:
        raise ValueError("No valid custom local gallery folder is configured.")
    clean_name = (filename or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in (".", ".."):
        raise ValueError("Invalid image filename.")

    candidate = root / clean_name
    try:
        real = candidate.resolve(strict=True)
        real.relative_to(root)
    except (OSError, ValueError) as exc:
        raise ValueError("Selected image does not exist or is outside the allowed folder.") from exc

    if not real.is_file():
        raise ValueError("Selected path is not a valid file.")

    mime = ALLOWED_IMAGE_EXTS.get(real.suffix.lower())
    if not mime:
        raise ValueError("Unsupported image format (supported: JPG / PNG / WebP / GIF).")

    stat = real.stat()
    sz = stat.st_size
    if sz <= 0 or sz > MAX_RAW_IMAGE_BYTES:
        raise ValueError("Image exceeds the 20 MB limit or is empty.")

    # Internal Python callers get the whole file. Keep each panel RPC below 1 MiB.
    block = 480 * 1024
    fingerprint = hashlib.sha256(
        f"{real}:{stat.st_ino}:{stat.st_mtime_ns}:{sz}".encode("utf-8")
    ).hexdigest()
    if part is not None and (type(part) is not int or part < 0 or part * block >= sz):
        raise ValueError("Invalid artwork part.")
    if part:
        if revision != fingerprint:
            raise ValueError("Artwork changed while loading. Open it again.")
        with real.open("rb") as fp:
            fp.seek(part * block)
            payload_bytes = fp.read(block)
        out_mime = mime
    else:
        payload_bytes, out_mime = (
            _make_thumb_for_transport(real, mime) if thumb else _downscale_for_transport(real, mime)
        )
    if part is not None and (part or len(payload_bytes) > TRANSPORT_SOFT_BYTES):
        # If even the resized copy is too large, split the original (stable byte offsets).
        if not part:
            with real.open("rb") as fp:
                payload_bytes = fp.read(block)
        check = real.stat()
        if (check.st_ino, check.st_mtime_ns, check.st_size) != (stat.st_ino, stat.st_mtime_ns, sz):
            raise ValueError("Artwork changed while loading. Open it again.")
        return {"part": part, "parts": (sz + block - 1) // block, "revision": fingerprint,
                "mimeType": mime, "bytes": sz, "partBase64": base64.b64encode(payload_bytes).decode("ascii")}
    b64 = base64.b64encode(payload_bytes).decode("ascii")
    return {
        "name": real.name,
        "title": real.stem,
        "mimeType": out_mime,
        "bytes": len(payload_bytes),
        "thumb": bool(thumb),
        "imageDataUri": f"data:{out_mime};base64,{b64}",
    }


def load_local_art_audio(dir_path: str, filename: str) -> dict[str, Any]:
    """Load a validated ambient audio loop from inside the configured custom artwork directory."""
    root = _resolve_art_root(dir_path)
    if root is None:
        raise ValueError("No valid custom local gallery folder is configured.")
    clean_name = (filename or "").strip()
    if not clean_name or "/" in clean_name or "\\" in clean_name or clean_name in (".", ".."):
        raise ValueError("Invalid audio filename.")

    candidate = root / clean_name
    try:
        real = candidate.resolve(strict=True)
        real.relative_to(root)
    except (OSError, ValueError) as exc:
        raise ValueError("Selected audio file does not exist or is outside the allowed folder.") from exc

    if not real.is_file():
        raise ValueError("Selected path is not a valid file.")

    mime = ALLOWED_AUDIO_EXTS.get(real.suffix.lower())
    if not mime:
        raise ValueError("Unsupported audio format (supported: M4A / MP3 / WAV / OGG / AAC).")

    sz = real.stat().st_size
    if sz <= 0 or sz > MAX_RAW_AUDIO_BYTES:
        raise ValueError("Audio file exceeds the 2 MB limit or is empty.")

    raw = real.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    return {
        "name": real.name,
        "mimeType": mime,
        "bytes": len(raw),
        "audioBase64": b64,
    }
