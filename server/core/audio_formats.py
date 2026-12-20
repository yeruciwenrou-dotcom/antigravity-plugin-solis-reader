"""Offline structural checks for provider output, cache hits and exported audio."""
from __future__ import annotations

import io
import struct
import wave


def strip_mp3_tags_and_vbr_header(raw: bytes) -> bytes:
    """Strip leading ID3v2, trailing ID3v1/APE, and leading Xing/Info/VBRI header frame."""
    data = raw
    # 1. Strip one or more leading ID3v2 headers
    while len(data) >= 10 and data[:3] == b"ID3":
        flags = data[5]
        size_bytes = data[6:10]
        if any(b & 0x80 for b in size_bytes):
            break
        tag_size = (
            ((size_bytes[0] & 0x7F) << 21)
            | ((size_bytes[1] & 0x7F) << 14)
            | ((size_bytes[2] & 0x7F) << 7)
            | (size_bytes[3] & 0x7F)
        )
        total = 10 + tag_size + (10 if (data[3] == 4 and flags & 0x10) else 0)
        if total > len(data):
            break
        data = data[total:]

    # 2. Strip trailing ID3v1 (128 bytes starting with 'TAG')
    if len(data) >= 128 and data[-128:-125] == b"TAG":
        data = data[:-128]

    # 3. Strip trailing APEv2 tag if present
    if len(data) >= 32 and data[-32:-24] == b"APETAGEX":
        ape_size = struct.unpack("<I", data[-20:-16])[0]
        ape_flags = struct.unpack("<I", data[-12:-8])[0]
        has_header = bool(ape_flags & (1 << 31))
        total_ape = ape_size + (32 if has_header else 0)
        if 32 <= total_ape <= len(data):
            data = data[:-total_ape]

    # Xing/Info follows the side information, VBRI has a fixed offset.
    # Do not scan arbitrary junk for sync bytes or search inside the music.
    length = _mp3_frame_length(data[:4])
    if length and length <= len(data):
        mono = data[3] >> 6 == 3
        side = (17 if mono else 32) if (data[1] & 0x18) == 0x18 else (9 if mono else 17)
        start = 4 + side + (0 if data[1] & 1 else 2)
        if data[start:start + 4] in (b"Xing", b"Info") or data[36:40] == b"VBRI":
            data = data[length:]

    return data


def _mp3_frame_length(header: bytes) -> int:
    """Compute MPEG-1/2/2.5 Layer III frame byte length from 4-byte header (0 if unparseable)."""
    if len(header) < 4 or header[0] != 0xFF or (header[1] & 0xE0) != 0xE0:
        return 0
    ver_bits = (header[1] >> 3) & 0x03
    layer_bits = (header[1] >> 1) & 0x03
    br_idx = (header[2] >> 4) & 0x0F
    sr_idx = (header[2] >> 2) & 0x03
    pad = (header[2] >> 1) & 0x01
    if header[3] & 3 == 2 or ver_bits == 1 or layer_bits != 1 or br_idx in (0, 15) or sr_idx == 3:
        return 0

    if ver_bits == 3:  # MPEG 1 Layer III
        bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
        srs = [44100, 48000, 32000]
        coeff = 144000
    else:  # MPEG 2 / 2.5 Layer III
        bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
        srs = [22050, 24000, 16000] if ver_bits == 2 else [11025, 12000, 8000]
        coeff = 72000
    br = bitrates[br_idx]
    sr = srs[sr_idx]
    if br <= 0 or sr <= 0:
        return 0
    return int((coeff * br) // sr + pad)


def _whole_mp3(data: bytes) -> bool:
    frames = strip_mp3_tags_and_vbr_header(data)
    pos = 0
    while pos < len(frames):
        length = _mp3_frame_length(frames[pos:pos + 4])
        if not length or pos + length > len(frames):
            return False
        pos += length
    return pos > 0


def _whole_adts(data: bytes) -> bool:
    pos = 0
    while pos < len(data):
        header = data[pos:pos + 7]
        if len(header) != 7 or header[0] != 255 or header[1] & 0xf6 != 0xf0:
            return False
        length = ((header[3] & 3) << 11) | (header[4] << 3) | (header[5] >> 5)
        if length <= (7 if header[1] & 1 else 9) or pos + length > len(data):
            return False
        pos += length
    return pos > 0


def _ogg_audio(data: bytes) -> bool:
    pos = 0
    audio = False
    while pos < len(data):
        if data[pos:pos + 5] != b"OggS\x00" or pos + 27 > len(data):
            return False
        start = pos + 27 + data[pos + 26]
        end = start + sum(data[pos + 27:start])
        if end <= pos or end > len(data):
            return False
        if not pos and not data.startswith((b"OpusHead", b"\x01vorbis", b"\x7fFLAC"), start):
            return False
        samples = int.from_bytes(data[pos + 6:pos + 14], "little", signed=True)
        audio |= end > start and samples > 0
        pos = end
    return audio


def _flac_audio(data: bytes) -> bool:
    if len(data) < 44 or data[:4] != b"fLaC" or data[4] & 127 or data[5:8] != b"\x00\x00\x22":
        return False
    pos = 4
    while pos + 4 <= len(data):
        final = data[pos] & 128
        pos += 4 + int.from_bytes(data[pos + 1:pos + 4], "big")
        if final:
            return pos + 6 < len(data) and data[pos:pos + 2] in (b"\xff\xf8", b"\xff\xf9")
    return False


def valid_audio(data: bytes, fmt: str) -> bool:
    """Reject empty, mislabeled or structurally incomplete streams before reuse."""
    if not data:
        return False
    fmt = fmt.lower()
    if fmt == "mp3":
        return _whole_mp3(data)
    if fmt == "aac":
        return _whole_adts(data)
    if fmt in ("ogg", "opus"):
        return _ogg_audio(data)
    if fmt == "flac":
        return _flac_audio(data)
    if fmt != "wav":
        return False
    try:
        with wave.open(io.BytesIO(data), "rb") as audio:
            frames = audio.getnframes()
            size = frames * audio.getnchannels() * audio.getsampwidth()
            return (0 < size <= len(data) and audio.getframerate() > 0
                    and len(audio.readframes(frames)) == size)
    except (wave.Error, EOFError, ValueError, OSError, OverflowError):
        return False
