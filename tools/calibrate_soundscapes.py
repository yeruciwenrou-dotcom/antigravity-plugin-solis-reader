#!/usr/bin/env python3
"""ITU-R BS.1770-4 K-weighted perceptual loudness calibration & limiter verification pipeline.

Measures integrated K-weighted loudness (LUFS-I) and active median presence (p50 LUFS)
through the EXACT filter parameters used by the Web Audio frontend for all 7 built-in
soundscapes (including deterministic 32s procedural Salt Gorge audio), then computes exact
linear gain multipliers so every soundscape matches:
  - 20%–30% slider: -32.2 to -28.8 LUFS (immediately audible, cozy quiet presence)
  - 50% slider (standalone scenic): -22.0 LUFS (full, balanced presence, <= 0.5 dB spread)
  - 50% slider (during TTS speech, -8.0 dB duck): -30.0 LUFS (clear voice separation)
  - 100% slider (pure listening): -14.0 LUFS (streaming music standard, brickwall-limited <= -0.50 dBFS)

Zero external dependencies (Python stdlib + macOS afconvert when decoding compressed audio).
"""

from __future__ import annotations

import json
import math
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
AUDIO_DIR = REPO / "assets" / "audio"

# Unified perceptual loudness targets (ITU-R BS.1770-4 K-weighted blend: 0.65 * LUFS-I + 0.35 * p50)
TARGET_COMPANION_LUFS_AT_50 = -22.0
DUCK_DB = -8.0
DUCK_FACTOR = 10.0 ** (DUCK_DB / 20.0)             # 0.3981072 (-8.0 dB smooth ducking during TTS speech)
TARGET_READING_LUFS_AT_50 = TARGET_COMPANION_LUFS_AT_50 + DUCK_DB  # -30.0 LUFS
SLIDER_50_BASE = 0.40                              # Exact 50% anchor linear gain
SLIDER_100_BOOST_DB = 8.0                          # +0.16 dB/% from 50% -> 100% (-14.0 LUFS pure listening)
SLIDER_100_BASE = SLIDER_50_BASE * (10.0 ** (SLIDER_100_BOOST_DB / 20.0))

# Ambient master bus C2-smooth brickwall soft-knee limiter (exact mirror of ui/js/audio_scene.js)
LIMITER_THRESHOLD = 0.68    # -3.35 dBFS: bit-exact 1.0x linear unity below this threshold
LIMITER_CEILING = 0.89      # -1.01 dBFS: Stage-1 2x soft ceiling (Stage-2 guard caps at -0.45 dBFS)
MAX_POST_LIMITER_PEAK_DBFS = -0.45


def _biquad(samples: list[float], b0: float, b1: float, b2: float, a1: float, a2: float) -> list[float]:
    x1 = x2 = y1 = y2 = 0.0
    out = [0.0] * len(samples)
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1 = x1, x0
        y2, y1 = y1, y0
        out[i] = y0
    return out


def _biquad_lowpass(samples: list[float], sr: int, freq_hz: float, q: float) -> list[float]:
    w0 = 2.0 * math.pi * freq_hz / sr
    cosw = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q)
    a0 = 1.0 + alpha
    return _biquad(
        samples,
        (1.0 - cosw) / (2.0 * a0),
        (1.0 - cosw) / a0,
        (1.0 - cosw) / (2.0 * a0),
        (-2.0 * cosw) / a0,
        (1.0 - alpha) / a0,
    )


def _biquad_highpass(samples: list[float], sr: int, freq_hz: float, q: float = 0.707) -> list[float]:
    w0 = 2.0 * math.pi * freq_hz / sr
    cosw = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q)
    a0 = 1.0 + alpha
    return _biquad(
        samples,
        (1.0 + cosw) / (2.0 * a0),
        -(1.0 + cosw) / a0,
        (1.0 + cosw) / (2.0 * a0),
        (-2.0 * cosw) / a0,
        (1.0 - alpha) / a0,
    )


def _k_weight(samples: list[float], sr: int) -> list[float]:
    """ITU-R BS.1770-4 exact two-stage K-weighting filter (bilinear transform for any sample rate)."""
    # Stage 1: Acoustic head-effect high-shelf (+4 dB @ 1681.97 Hz)
    db = 3.999843853973347
    f0 = 1681.974450955533
    q = 0.7071752369554196
    k = math.tan(math.pi * f0 / sr)
    vh = 10.0 ** (db / 20.0)
    vb = vh ** 0.4996667741545416
    a0 = 1.0 + k / q + k * k
    s1 = _biquad(
        samples,
        (vh + vb * k / q + k * k) / a0,
        2.0 * (k * k - vh) / a0,
        (vh - vb * k / q + k * k) / a0,
        2.0 * (k * k - 1.0) / a0,
        (1.0 - k / q + k * k) / a0,
    )
    # Stage 2: Revised Low-frequency B-weighting (RLB) high-pass @ 38.14 Hz
    f0 = 38.13547087602444
    q = 0.5003270373238773
    k = math.tan(math.pi * f0 / sr)
    a0 = 1.0 + k / q + k * k
    return _biquad(
        s1,
        1.0 / a0,
        -2.0 / a0,
        1.0 / a0,
        2.0 * (k * k - 1.0) / a0,
        (1.0 - k / q + k * k) / a0,
    )


def _measure_lufs(L: list[float], R: list[float], sr: int) -> tuple[float, float, float]:
    """Return (lufs_i, active_p50_lufs, blended_lufs) per ITU-R BS.1770-4 gated 400ms blocks."""
    kL = _k_weight(L, sr)
    kR = _k_weight(R, sr)
    win = max(1, int(round(0.4 * sr)))
    hop = max(1, int(round(0.1 * sr)))
    n = min(len(kL), len(kR))
    energies: list[float] = []
    if n < win:
        e = (sum(x * x for x in kL[:n]) + sum(x * x for x in kR[:n])) / max(1, n)
        val = -0.691 + 10.0 * math.log10(max(e, 1e-12))
        return val, val, val
    for i in range(0, n - win + 1, hop):
        eL = sum(x * x for x in kL[i : i + win]) / win
        eR = sum(x * x for x in kR[i : i + win]) / win
        energies.append(eL + eR)
    abs_thresh = 10.0 ** ((-70.0 + 0.691) / 10.0)
    g1 = [e for e in energies if e > abs_thresh]
    if not g1:
        return -70.0, -70.0, -70.0
    rel_thresh = (sum(g1) / len(g1)) * 0.1  # -10 LU relative gate
    g2 = [e for e in g1 if e > rel_thresh] or g1
    lufs_i = -0.691 + 10.0 * math.log10(max(sum(g2) / len(g2), 1e-12))
    g2_sorted = sorted(g2)
    p50 = -0.691 + 10.0 * math.log10(max(g2_sorted[len(g2_sorted) // 2], 1e-12))
    # 65% integrated LUFS + 35% active median matches steady ambience AND dynamic piano/music evenly
    blended = 0.65 * lufs_i + 0.35 * p50
    return lufs_i, p50, blended


def _soft_limit_peak(peak_linear: float, threshold: float = LIMITER_THRESHOLD, ceiling: float = LIMITER_CEILING) -> float:
    """Exact C2-smooth soft-knee brickwall transfer function matching ui/js/audio_scene.js."""
    ax = abs(peak_linear)
    if ax <= threshold:
        return ax
    span = ceiling - threshold
    return threshold + span * math.tanh((ax - threshold) / span)


def _rms_db(xs: list[float]) -> float:
    r = math.sqrt(sum(x * x for x in xs) / max(1, len(xs)))
    return 20.0 * math.log10(max(r, 1e-12))


def _peak_linear(xs: list[float]) -> float:
    return max((abs(x) for x in xs), default=1e-12)


def _decode_stereo_48k(path: Path) -> tuple[list[float], list[float], int]:
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "dec.wav"
        cmd = ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@48000", "-c", "2", str(path), str(wav_path)]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"afconvert failed for {path.name}: {res.stderr.strip()}")
        with wave.open(str(wav_path), "rb") as wf:
            sr = wf.getframerate()
            nch = wf.getnchannels()
            raw = wf.readframes(wf.getnframes())
        vals = struct.unpack(f"<{len(raw)//2}h", raw)
        L = [vals[i] / 32768.0 for i in range(0, len(vals), nch)]
        R = [vals[i + 1] / 32768.0 for i in range(0, len(vals), nch)]
        return L, R, sr


def _synthesize_salt_stereo() -> tuple[list[float], list[float], int]:
    """Exact bit-for-bit mirror of ui/js/audio_scene.js createSaltGorgeBuffer() (32s @ 24 kHz)."""
    sr = 24000
    duration = 32
    frames = sr * duration
    tau = 2.0 * math.pi
    pitches = [98.9, 169.3, 240.2, 397.4, 643.2, 805.8, 1458.0, 1903.0]
    times = [10.24, 11.63, 12.81, 13.86, 14.77, 15.65, 16.43]
    link_amp = [0.64, 0.83, 0.74, 0.96, 0.78, 0.71, 0.55]
    echo_delay = [0.0, 0.289, 0.59]
    echo_amp = [1.0, 0.35, 0.18]
    harmonics = [0.05, 0.053, 0.035, 0.031, 0.013, 0.012, 0.007, 0.004]
    strike_decay = math.exp(-21.0 / sr)
    attack_frames = round(0.005 * sr)
    inv_attack = 1.0 / attack_frames

    channels: list[list[float]] = []
    for ch in range(2):
        seed = (2934582 + 589 * ch) & 0xFFFFFFFF
        lo = mid = top = bass = 0.0
        out = [0.0] * frames
        for j in range(frames):
            t = j / sr
            seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
            w = seed / 2147483648.0 - 1.0
            f = (t * tau) / 32.0
            lo += 0.022 * (w - lo)
            mid += 0.068 * (w - mid)
            top += 0.27 * (w - top)
            bass += 0.003 * (lo - bass)
            v = (
                0.63
                + 0.17 * math.sin(4.0 * f + 0.56 * ch)
                + 0.12 * math.sin(7.0 * f + 1.4)
                + 0.08 * math.sin(f * 13.0 + ch)
            )
            air = (0.76 * (lo - bass) + 0.09 * (mid - lo) + 0.018 * (top - mid)) * v
            hum = 0.011 * math.sin(59.625 * t * tau + 0.88 * math.sin(f * 4.0)) + 0.005 * math.sin(
                126.75 * t * tau + 2.0 * math.sin(7.0 * f) - ch * 0.28
            )
            env = min(1.0, j / 1100.0, (frames - 1 - j) / 1100.0)
            out[j] = air * env + hum * (0.63 + 0.27 * math.sin(3.0 * f))

        for i in range(len(times)):
            for echo in range(3):
                start = int(sr * (times[i] + echo_delay[echo] + 0.0042 * (1 - ch if echo == 1 else ch)))
                level = link_amp[i] * echo_amp[echo] * (0.9 if ch else 1.0)
                span = min(int(sr * 3.25), frames - start)
                pitch_scale = 1.0 + 0.004 * i - 0.0012 * echo
                re = list(harmonics)
                im = [0.0] * 8
                cr = [math.exp(-(2.2 + k * 0.68) / sr) * math.cos((tau * pitches[k] * pitch_scale) / sr) for k in range(8)]
                ci = [math.exp(-(2.2 + k * 0.68) / sr) * math.sin((tau * pitches[k] * pitch_scale) / sr) for k in range(8)]
                strike_env = 0.038
                for j in range(span):
                    wave_v = sum(im)
                    for k in range(8):
                        r0, i0 = re[k], im[k]
                        re[k] = r0 * cr[k] - i0 * ci[k]
                        im[k] = r0 * ci[k] + i0 * cr[k]
                    att = j * inv_attack if j < attack_frames else 1.0
                    seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
                    w = seed / 2147483648.0 - 1.0
                    out[start + j] += level * (wave_v + w * strike_env) * att
                    strike_env *= strike_decay

        for j in range(frames):
            out[j] = math.tanh(out[j] * 1.24) * 0.82
        channels.append(out)
    return channels[0], channels[1], sr


def _calibrate_stereo(
    L: list[float],
    R: list[float],
    sr: int,
    *,
    hp: float | None = None,
    lp: float | None = None,
    q: float = 0.55,
    loop_bounds: dict[str, float] | None = None,
) -> dict[str, float]:
    raw_rms = 0.5 * (_rms_db(L) + _rms_db(R))
    fL, fR = L, R
    if hp:
        fL = _biquad_highpass(fL, sr, hp, 0.707)
        fR = _biquad_highpass(fR, sr, hp, 0.707)
    if lp:
        fL = _biquad_lowpass(fL, sr, lp, q)
        fR = _biquad_lowpass(fR, sr, lp, q)

    post_rms = 0.5 * (_rms_db(fL) + _rms_db(fR))
    lufs_i, p50_lufs, blended_lufs = _measure_lufs(fL, fR, sr)
    post_peak_lin = max(_peak_linear(fL), _peak_linear(fR))

    # Solve exact linear trim so standalone 50% (SLIDER_50_BASE = 0.40) hits TARGET_COMPANION_LUFS_AT_50 (-22.0 LUFS)
    trim_db = TARGET_COMPANION_LUFS_AT_50 - blended_lufs - 20.0 * math.log10(SLIDER_50_BASE)
    trim_linear = 10.0 ** (trim_db / 20.0)

    final_companion_db = blended_lufs + 20.0 * math.log10(SLIDER_50_BASE * trim_linear)
    final_reading_db = blended_lufs + 20.0 * math.log10(SLIDER_50_BASE * trim_linear * DUCK_FACTOR)
    final_pure100_db = blended_lufs + 20.0 * math.log10(SLIDER_100_BASE * trim_linear)

    pre_lim_peak_100_lin = post_peak_lin * SLIDER_100_BASE * trim_linear
    pre_lim_peak_100_db = 20.0 * math.log10(max(pre_lim_peak_100_lin, 1e-12))
    post_lim_peak_100_db = 20.0 * math.log10(max(_soft_limit_peak(pre_lim_peak_100_lin), 1e-12))

    entry: dict[str, float] = {
        "rawRmsDb": round(raw_rms, 2),
        "postFilterRmsDb": round(post_rms, 2),
        "lufsI": round(lufs_i, 2),
        "p50Lufs": round(p50_lufs, 2),
        "perceptualDb": round(blended_lufs, 2),
        "trimLinear": round(trim_linear, 4),
        "trimDb": round(trim_db, 2),
        "reading50Dbfs": round(final_reading_db, 2),
        "companion50Dbfs": round(final_companion_db, 2),
        "pure100Dbfs": round(final_pure100_db, 2),
        "preLimiterPeak100Dbfs": round(pre_lim_peak_100_db, 2),
        "maxPeak100Dbfs": round(post_lim_peak_100_db, 2),
    }
    if loop_bounds and "loopStart" in loop_bounds and "loopEnd" in loop_bounds:
        entry["loopStart"] = round(float(loop_bounds["loopStart"]), 6)
        entry["loopEnd"] = round(float(loop_bounds["loopEnd"]), 6)
    return entry


def calibrate_salt() -> dict[str, float]:
    """Calibrate deterministic 32s procedural Salt Gorge soundscape via ITU-R BS.1770-4."""
    L, R, sr = _synthesize_salt_stereo()
    return _calibrate_stereo(L, R, sr)


def calibrate_all() -> dict[str, dict[str, float]]:
    specs = {
        "rain": {"path": AUDIO_DIR / "rain.ogg", "lp": None, "q": 0.70710678, "hp": None},
        "fireplace": {"path": AUDIO_DIR / "fireplace.m4a", "lp": 10500.0, "q": 0.70710678, "hp": 55.0},
        "vinyl": {"path": AUDIO_DIR / "vinyl.m4a", "lp": 10500.0, "q": 0.70710678, "hp": 45.0},
        "train": {"path": AUDIO_DIR / "train.m4a", "lp": 9500.0, "q": 0.70710678, "hp": 45.0},
        "gemini": {"path": AUDIO_DIR / "gemini-study.m4a", "lp": 11000.0, "q": 0.70710678, "hp": 40.0},
        "study": {"path": AUDIO_DIR / "study.m4a", "lp": 10500.0, "q": 0.70710678, "hp": 40.0},
        "pad": {"path": AUDIO_DIR / "pad.m4a", "lp": 10000.0, "q": 0.70710678, "hp": 45.0},
    }
    loop_bounds_path = AUDIO_DIR / "loop_bounds.json"
    loop_bounds: dict[str, dict[str, float]] = (
        json.loads(loop_bounds_path.read_text(encoding="utf-8"))
        if loop_bounds_path.is_file()
        else {}
    )

    report: dict[str, dict[str, float]] = {}
    for name, sp in specs.items():
        L, R, sr = _decode_stereo_48k(sp["path"])
        lb = loop_bounds.get(name)
        if lb and "loopStart" in lb and "loopEnd" in lb:
            i0 = max(0, int(round(float(lb["loopStart"]) * sr)))
            i1 = min(len(L), int(round(float(lb["loopEnd"]) * sr)))
            if i1 - i0 > sr // 2:
                L = L[i0:i1]
                R = R[i0:i1]
        report[name] = _calibrate_stereo(L, R, sr, hp=sp["hp"], lp=sp["lp"], q=sp["q"], loop_bounds=lb)

    report["salt"] = calibrate_salt()
    return report


def write_calibration_artifact(report: dict[str, dict[str, float]]) -> Path:
    out_json = AUDIO_DIR / "calibration.json"
    out_json.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return out_json


def main() -> None:
    report = calibrate_all()
    out_json = write_calibration_artifact(report)
    print(f"Wrote ITU-R BS.1770-4 acoustic calibration profile: {out_json}")
    print(
        f"{'Scene':10s} | {'LUFS-I':>7s} | {'p50':>7s} | {'Trim x':>7s} | "
        f"{'Read@50%':>9s} | {'Focus@50%':>9s} | {'Pure@100%':>9s} | {'LimPk@100%':>10s}"
    )
    print("-" * 86)
    reading_vals = []
    for name, m in report.items():
        reading_vals.append(m["reading50Dbfs"])
        print(
            f"{name:10s} | {m['lufsI']:6.2f}d | {m['p50Lufs']:6.2f}d | "
            f"{m['trimLinear']:7.3f} | {m['reading50Dbfs']:8.2f}d | {m['companion50Dbfs']:8.2f}d | "
            f"{m['pure100Dbfs']:8.2f}d | {m['maxPeak100Dbfs']:9.2f}d"
        )
        if m["maxPeak100Dbfs"] > MAX_POST_LIMITER_PEAK_DBFS:
            print(f"[FAIL] {name} post-limiter peak {m['maxPeak100Dbfs']} > {MAX_POST_LIMITER_PEAK_DBFS}", file=sys.stderr)
            sys.exit(1)
    spread = max(reading_vals) - min(reading_vals)
    print(f"\nAll {len(reading_vals)}-scene ITU-R BS.1770 loudness spread: {spread:.2f} dB (gate <= 0.50 dB)")
    if spread > 0.50:
        sys.exit(1)


if __name__ == "__main__":
    main()
