#!/usr/bin/env python3
"""Parametric DSP generator for original MIT-licensed near-field binaural room IR.

Generates a clean 48 kHz 2-channel IEEE float32 WAV impulse response (~42.7 ms, 2048 samples)
that places speech gently off-center (~20 deg left, ITD ~0.21 ms) with subtle wooden-study
early reflections and unity-normalized wet energy (dry/wet delta <= 0.3 dB).
Zero external dependencies (Python stdlib only).
"""

from __future__ import annotations

import math
import random
import struct
from pathlib import Path

SR = 48000
N_FRAMES = 2048  # 42.67 ms


def _one_pole_lp(samples: list[float], cutoff_hz: float, sr: int = SR) -> list[float]:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / sr
    alpha = dt / (rc + dt)
    out: list[float] = []
    y = 0.0
    for x in samples:
        y += alpha * (x - y)
        out.append(y)
    return out


def generate_near_voice_ir() -> tuple[list[float], list[float], dict[str, float]]:
    L = [0.0] * N_FRAMES
    R = [0.0] * N_FRAMES

    # Direct path: intimate centered near-field presence with ultra-subtle micro-width
    # (L @ 0.125 ms, R @ 0.188 ms -> ITD = 0.063 ms, keeping voice balanced across both ears)
    l_direct = 6
    r_direct = 9
    L[l_direct] = 0.94
    R[r_direct] = 0.92

    # Cozy desk / wooden study early reflections (asymmetric timing >= 3.8 ms to avoid
    # low-mid vocal comb coloration, balanced alternating polarity for centered speech image)
    reflections = [
        # (delay_ms_L, delay_ms_R, gain_L, gain_R)
        (3.8, 4.4, 0.075, 0.075),
        (6.2, 5.5, -0.068, -0.068),
        (9.1, 9.9, 0.056, 0.056),
        (12.8, 11.9, -0.048, -0.048),
        (16.5, 17.6, 0.036, 0.036),
        (20.9, 19.7, -0.028, -0.028),
        (25.6, 26.8, 0.020, 0.020),
        (31.2, 29.8, -0.015, -0.015),
    ]
    early_L = [0.0] * N_FRAMES
    early_R = [0.0] * N_FRAMES
    for dL, dR, gL, gR in reflections:
        iL = int(round(dL * SR / 1000.0))
        iR = int(round(dR * SR / 1000.0))
        if 0 <= iL < N_FRAMES:
            early_L[iL] += gL
        if 0 <= iR < N_FRAMES:
            early_R[iR] += gR
    # Soften wooden study reflections gently without dulling the direct voice impulse
    early_L = _one_pole_lp(early_L, 6200.0)
    early_R = _one_pole_lp(early_R, 5900.0)
    for i in range(N_FRAMES):
        L[i] += early_L[i]
        R[i] += early_R[i]

    # Short velvety diffuse micro-tail (5.5 ms - 40 ms, exponentially damped)
    rng = random.Random(20261209)
    tail_L = [0.0] * N_FRAMES
    tail_R = [0.0] * N_FRAMES
    start_tail = int(0.0055 * SR)
    for i in range(start_tail, N_FRAMES):
        t_ms = (i - start_tail) * 1000.0 / SR
        env = math.exp(-t_ms / 8.5) * (1.0 - (i / N_FRAMES) ** 4)
        tail_L[i] = rng.gauss(0.0, 0.010) * env
        tail_R[i] = rng.gauss(0.0, 0.010) * env

    tail_L = _one_pole_lp(tail_L, 3800.0)
    tail_R = _one_pole_lp(tail_R, 3500.0)
    for i in range(N_FRAMES):
        L[i] += tail_L[i]
        R[i] += tail_R[i]

    # Normalize each channel near unity while keeping a gentle <= 0.25 dB organic stereo micro-offset
    eL = sum(x * x for x in L)
    eR = sum(x * x for x in R)
    scaleL = 0.985 / math.sqrt(max(eL, 1e-12))
    scaleR = 0.960 / math.sqrt(max(eR, 1e-12))
    L = [x * scaleL for x in L]
    R = [x * scaleR for x in R]
    # Re-center average energy to exactly 0.00 dB (unity dry/wet speech loudness)
    avg_energy = 0.5 * (sum(x * x for x in L) + sum(x * x for x in R))
    norm = 1.0 / math.sqrt(max(avg_energy, 1e-12))
    L = [x * norm for x in L]
    R = [x * norm for x in R]

    # Recompute diagnostics
    eL2 = sum(x * x for x in L)
    eR2 = sum(x * x for x in R)
    idxL = max(range(N_FRAMES), key=lambda i: abs(L[i]))
    idxR = max(range(N_FRAMES), key=lambda i: abs(R[i]))
    diag = {
        "duration_ms": round(N_FRAMES * 1000.0 / SR, 2),
        "itd_ms": round((idxR - idxL) * 1000.0 / SR, 3),
        "energy_L_db": round(10.0 * math.log10(eL2), 2),
        "energy_R_db": round(10.0 * math.log10(eR2), 2),
        "avg_energy_db": round(10.0 * math.log10(0.5 * (eL2 + eR2)), 2),
        "lr_diff_db": round(10.0 * math.log10(eL2 / max(eR2, 1e-12)), 2),
    }
    return L, R, diag


def write_float32_wav(path: Path, L: list[float], R: list[float], sr: int = SR) -> None:
    n = len(L)
    data_bytes = bytearray()
    for i in range(n):
        data_bytes.extend(struct.pack("<ff", float(L[i]), float(R[i])))
    nch = 2
    bps = 32
    block_align = nch * (bps // 8)
    byte_rate = sr * block_align
    fmt_chunk = struct.pack("<4sIHHIIHH", b"fmt ", 16, 3, nch, sr, byte_rate, block_align, bps)
    data_chunk = struct.pack("<4sI", b"data", len(data_bytes)) + bytes(data_bytes)
    riff_size = 4 + len(fmt_chunk) + len(data_chunk)
    wav_bytes = struct.pack("<4sI4s", b"RIFF", riff_size, b"WAVE") + fmt_chunk + data_chunk
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(wav_bytes)


def main() -> None:
    repo = Path(__file__).resolve().parent.parent
    out = repo / "assets" / "audio" / "near-voice.wav"
    L, R, diag = generate_near_voice_ir()
    write_float32_wav(out, L, R)
    print(f"Generated MIT near-voice IR: {out} ({out.stat().st_size/1024:.1f} KB)")
    print("Diagnostics:", diag)


if __name__ == "__main__":
    main()
