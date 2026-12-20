"""Local, note-owned pencil sketches. Keep bitmaps out of chat history polling."""
from __future__ import annotations

import base64
import re
import struct
import zlib
from pathlib import Path

from core.storage import atomic_write_bytes

_LIMIT = 384 * 1024
_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def sketch_path(data_dir: Path, note_id: str) -> Path:
    if not re.fullmatch(r"n_\d{14}_[0-9a-f]{6}", note_id):
        raise ValueError("Invalid sketch ID")
    folder = data_dir / "notes_markdown" / "sketches"
    path = folder / (note_id + ".png")
    if any(part.is_symlink() for part in (folder.parent, folder, path)):
        raise ValueError("Cannot use a linked sketch file")
    path.resolve().relative_to(data_dir.resolve())
    return path


def _canvas_png(encoded: str) -> bytes:
    """Keep only the fixed-size canvas pixels. Drop profiles and text metadata."""
    if not isinstance(encoded, str) or not 0 < len(encoded) <= _LIMIT * 4 // 3:
        raise ValueError("Sketch is too large")
    data = base64.b64decode(encoded, validate=True)
    if not data.startswith(_SIGNATURE):
        raise ValueError("Invalid sketch")
    pos = 8
    clean = bytearray(_SIGNATURE)
    channels = 0
    pixels = bytearray()
    while pos + 12 <= len(data):
        size, key = struct.unpack_from(">I4s", data, pos)
        end = pos + 12 + size
        if end > len(data) or zlib.crc32(data[pos+4:end-4]) != int.from_bytes(data[end-4:end], "big"):
            raise ValueError("Corrupt sketch")
        body = data[pos+8:end-4]
        if key == b"IHDR" and pos == 8 and size == 13:
            w, h, depth, color, compression, filt, interlace = struct.unpack(">IIBBBBB", body)
            if (w, h, depth, compression, filt, interlace) != (960, 540, 8, 0, 0, 0) or color not in (2, 6):
                raise ValueError("Unsupported canvas")
            channels = 4 if color == 6 else 3
        elif key == b"IDAT" and channels:
            pixels.extend(body)
        elif key == b"IEND" and not size and end == len(data) and pixels:
            expected = (960 * channels + 1) * 540
            inflater = zlib.decompressobj()
            if (len(inflater.decompress(pixels, expected + 1)) != expected
                    or not inflater.eof or inflater.unused_data):
                raise ValueError("Invalid sketch pixels")
            return bytes(clean) + data[pos:end]
        elif key[0] & 32 and channels:
            pos = end
            continue
        else:
            raise ValueError("Invalid sketch block")
        clean.extend(data[pos:end])
        pos = end
    raise ValueError("Incomplete sketch")


def save_sketch(data_dir: Path, note_id: str, encoded: str) -> Path:
    path = sketch_path(data_dir, note_id)
    atomic_write_bytes(path, _canvas_png(encoded), mode=0o600)
    return path


def read_sketch_bytes(data_dir: Path, note_id: str) -> bytes:
    path = sketch_path(data_dir, note_id)
    if not path.is_file() or path.stat().st_size > _LIMIT:
        raise ValueError("Sketch unavailable")
    with path.open("rb") as stream:
        data = stream.read(_LIMIT + 1)
    if len(data) > _LIMIT:
        raise ValueError("Sketch unavailable")
    return data


def read_sketch(data_dir: Path, note_id: str) -> dict[str, str]:
    path = sketch_path(data_dir, note_id)
    encoded = base64.b64encode(read_sketch_bytes(data_dir, note_id)).decode("ascii")
    _canvas_png(encoded)
    return {"imageDataUri": "data:image/png;base64," + encoded, "path": str(path.resolve())}
