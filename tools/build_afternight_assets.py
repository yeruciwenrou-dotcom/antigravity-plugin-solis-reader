#!/usr/bin/env python3
"""Build After Nightfall artwork, thumbnails and sound loops on macOS.

Use --thumbs-only with the bundled artwork. Rebuilding the originals requires
separate source archives and replaces the corresponding artwork and motion files.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import tempfile
import wave
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

# Base 14-artwork mapping: zip member -> (scene_id, jpeg_quality)
ARTWORK_SPECS: list[tuple[str, str, int]] = [
    ("art/01_pixel.png", "pixel", 86),
    ("art/02_train.png", "train", 80),
    ("art/03_rain.png", "rain", 82),
    ("art/04_koi.png", "koi", 82),
    ("art/05_fireplace.png", "fireplace", 82),
    ("art/06_vinyl.png", "vinyl", 82),
    ("art/07_mirror.png", "mirror", 82),
    ("art/08_salt.png", "salt", 80),
    ("art/09_rose.png", "rose", 80),
    ("art/10_blue.png", "blue", 82),
    ("art/11_daydragon.png", "daydragon", 82),
    ("art/12_daycat.png", "daycat", 80),
    ("art/13_bailong.png", "bailong", 82),
    ("art/14_gemini.png", "gemini", 82),
]

# Supplement 4-artwork mapping (replaces blue & daycat; adds salt_helm & salt_anchor -> 16 total)
SUPPLEMENT_ARTWORK_SPECS: list[tuple[str, str, int]] = [
    ("art/blue.png", "blue", 82),
    ("art/daycat.png", "daycat", 78),
    ("art/salt_helm.png", "salt_helm", 82),
    ("art/salt_anchor.png", "salt_anchor", 82),
]

# Lossless FLAC loop -> built-in scene audio mapping: (zip_member, out_filename, scene_id, bitrate_bps)
# Keep the independently supplied study and guitar tracks unchanged.
SUPPLEMENT_AUDIO_SPECS: list[tuple[str, str, str, int]] = [
    ("Loops/VE.flac", "vinyl.m4a", "vinyl", 80000),
    ("Loops/SA.flac", "train.m4a", "train", 96000),
    ("Loops/FC.flac", "fireplace.m4a", "fireplace", 96000),
]

ALL_SCENE_IDS: tuple[str, ...] = (
    "pixel",
    "train",
    "rain",
    "koi",
    "fireplace",
    "vinyl",
    "mirror",
    "salt",
    "salt_helm",
    "salt_anchor",
    "rose",
    "blue",
    "daydragon",
    "daycat",
    "bailong",
    "gemini",
)

LOOP_PAD_SECONDS = 0.100  # Periodic pre-roll & post-roll to absorb AAC encoder priming seamlessly
AUDIO_SAMPLE_RATE = 48000
MAX_AUDIO_BYTES = 680 * 1024  # Keeps base64 <= ~906 KiB, safely below 1 MiB MCP transport ceiling

TARGET_W = 816
TARGET_H = 1088
THUMB_W = 120
THUMB_H = 160
THUMB_QUALITY = 54
MAX_FILE_BYTES = 445 * 1024  # Keeps base64 well below 1 MiB MCP transport ceiling & 450 KB Retina budget


def _convert_png_to_retina_jpg(src_png: Path, dst_jpg: Path, quality: int) -> tuple[int, int, int]:
    """Convert a 3:4 PNG master to exact 816x1088 JPEG via macOS native sips."""
    q = quality
    while q >= 64:
        subprocess.run(
            [
                "/usr/bin/sips",
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                str(q),
                "-z",
                str(TARGET_H),
                str(TARGET_W),
                str(src_png),
                "--out",
                str(dst_jpg),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        size = dst_jpg.stat().st_size
        if size <= MAX_FILE_BYTES:
            break
        q -= 4

    # Verify exact 3:4 dimensions
    info = subprocess.check_output(
        ["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", str(dst_jpg)],
        text=True,
    )
    w = h = 0
    for line in info.splitlines():
        if "pixelWidth:" in line:
            w = int(line.split(":")[1].strip())
        elif "pixelHeight:" in line:
            h = int(line.split(":")[1].strip())
    if (w, h) != (TARGET_W, TARGET_H):
        raise RuntimeError(f"Dimension mismatch for {dst_jpg.name}: got {w}x{h}, expected {TARGET_W}x{TARGET_H}")
    return w, h, dst_jpg.stat().st_size


def _update_calibration_salt(repo: Path) -> None:
    """Ensure `salt` calibration stays synced with the authoritative ITU-R BS.1770 pipeline."""
    import sys

    tools_dir = str(repo / "tools")
    if tools_dir not in sys.path:
        sys.path.insert(0, tools_dir)
    import calibrate_soundscapes  # type: ignore

    cal_path = repo / "assets" / "audio" / "calibration.json"
    cal = json.loads(cal_path.read_text(encoding="utf-8"))
    cal["salt"] = calibrate_soundscapes.calibrate_salt()
    cal_path.write_text(json.dumps(cal, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _patch_letter_motion_hooks(code: str) -> str:
    """Idempotently inject GeminiLive beforeFrame/afterFrame & setPosition hooks into letter_motion.js."""
    patched = code
    if "options.beforeFrame" not in patched:
        old_frame = "      frame(key,clock,amount,paint)"
        new_frame = (
            "      if(typeof options.beforeFrame==='function')options.beforeFrame(ctx,clock,amount,key);\n"
            "      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;\n"
            "      frame(key,clock,amount,paint);\n"
            "      if(typeof options.afterFrame==='function'){\n"
            "        ctx.setTransform(z,0,0,z,x,y);ctx.globalAlpha=1;\n"
            "        options.afterFrame(ctx,clock,amount,key)\n"
            "      }"
        )
        if old_frame not in patched:
            raise RuntimeError("letter-motion.js upstream changed: frame() hook target not found")
        patched = patched.replace(old_frame, new_frame, 1)

    if "setPosition(position)" not in patched:
        old_set_scene = "    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},"
        new_set_scene = (
            old_set_scene
            + "\n    setPosition(position){pos=position;render()},"
        )
        if old_set_scene not in patched:
            raise RuntimeError("letter-motion.js upstream changed: setScene() hook target not found")
        patched = patched.replace(old_set_scene, new_set_scene, 1)

    return patched


def _patch_night_motion_hooks(code: str) -> str:
    """Idempotently expand blizzard snow pool/ceiling and inject SceneLive hooks into night_motion.js."""
    patched = code

    old_pool = "const pool=Array.from({length:2140},()=>[rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd()]);"
    new_pool = "const pool=Array.from({length:6400},()=>[rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd()]);"
    if old_pool in patched:
        patched = patched.replace(old_pool, new_pool, 1)

    old_str = "const strength=min(1.45,amount);"
    new_str = "const strength=min(2.8,amount);"
    if old_str in patched:
        patched = patched.replace(old_str, new_str, 1)

    old_snow_loop = (
        "    const gust=12*sin(t*.76)+9*sin(.315*t+.7)+2.3*sin(t*1.52);\n"
        "    const density=pixel?[676,441,307,72]:[615,357,179,45],size=pixel?[1.15,2.13,3.39,5.9]:[.96,1.72,2.94,5.55];\n"
        "    const base=[0,820,1400,1840],speed=[15,32,64,110];\n"
        "    for(let z=0;z<4;z++){\n"
        "      if(z===0)mask(pixel?[0,0,450,0,450,290,401,288,379,241,180,282,149,305,113,246,0,229]:\n"
        "                 [0,0,446,0,446,377,331,402,216,368,154,306,68,264,0,198]);\n"
        "      if(z===1&&pixel)mask([0,0,450,0,450,426,387,400,389,253,354,245,195,266,145,293,142,373,0,415]);\n"
        "      let target=density[z]*(.16+.84*strength);\n"
        "      for(let i=0;i<min(target,[820,580,440,125][z]);i++){"
    )
    new_snow_loop = (
        "    const heavyScale=strength>1?1+(strength-1)*1.72:strength;\n"
        "    const gust=(12*sin(t*.76)+9*sin(.315*t+.7)+2.3*sin(t*1.52))*(1+max(0,strength-1)*.45);\n"
        "    const density=pixel?[740,480,340,98]:[680,410,220,64],size=pixel?[1.15,2.13,3.39,5.9]:[.96,1.72,2.94,5.55];\n"
        "    const base=[0,2350,4150,5650],speed=[15,32,64,110];\n"
        "    for(let z=0;z<4;z++){\n"
        "      if(z===0)mask(pixel?[0,0,450,0,450,290,401,288,379,241,180,282,149,305,113,246,0,229]:\n"
        "                 [0,0,446,0,446,377,331,402,216,368,154,306,68,264,0,198]);\n"
        "      if(z===1&&pixel)mask([0,0,450,0,450,426,387,400,389,253,354,245,195,266,145,293,142,373,0,415]);\n"
        "      let target=density[z]*(.16+.84*heavyScale);\n"
        "      for(let i=0;i<min(target,[2320,1780,1480,580][z]);i++){"
    )
    if "heavyScale" not in patched:
        if old_snow_loop not in patched:
            raise RuntimeError("night-motion.js upstream changed: snow loop target not found")
        patched = patched.replace(old_snow_loop, new_snow_loop, 1)

    if "options.beforeFrame" not in patched:
        old_frame = "      frame(key,clock,amount,paint)"
        new_frame = (
            "      if(typeof options.beforeFrame==='function')options.beforeFrame(ctx,clock,amount,key);\n"
            "      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;\n"
            "      ctx.imageSmoothingEnabled=key!=='pixel';\n"
            "      frame(key,clock,amount,paint);\n"
            "      if(typeof options.afterFrame==='function'){\n"
            "        ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;\n"
            "        ctx.imageSmoothingEnabled=key!=='pixel';\n"
            "        options.afterFrame(ctx,clock,amount,key)\n"
            "      }"
        )
        if old_frame not in patched:
            raise RuntimeError("night-motion.js upstream changed: frame() hook target not found")
        patched = patched.replace(old_frame, new_frame, 1)

    old_set_amt = "setAmount(v){amount=max(0,min(1.45,v));render();resume()},"
    new_set_amt = "setAmount(v){amount=max(0,min(2.8,v));render();resume()},"
    if old_set_amt in patched:
        patched = patched.replace(old_set_amt, new_set_amt, 1)

    if "setPosition(position)" not in patched:
        old_set_scene = "    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},"
        new_set_scene = old_set_scene + "\n    setPosition(position){pos=position;render()},"
        if old_set_scene not in patched:
            raise RuntimeError("night-motion.js upstream changed: setScene() hook target not found")
        patched = patched.replace(old_set_scene, new_set_scene, 1)

    return patched


def _patch_supplement_motion_hooks(code: str) -> str:
    """Idempotently inject beforeFrame/afterFrame & setPosition() hooks into supplement_motion.js."""
    patched = code
    if "options.beforeFrame" not in patched:
        old_frame = "      frame(key,clock,amount,paint)"
        new_frame = (
            "      if(typeof options.beforeFrame==='function')options.beforeFrame(ctx,clock,amount,key);\n"
            "      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;\n"
            "      ctx.imageSmoothingEnabled=true;\n"
            "      frame(key,clock,amount,paint);\n"
            "      if(typeof options.afterFrame==='function'){\n"
            "        ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;\n"
            "        ctx.imageSmoothingEnabled=true;\n"
            "        options.afterFrame(ctx,clock,amount,key)\n"
            "      }"
        )
        if old_frame not in patched:
            raise RuntimeError("supplement-motion.js upstream changed: frame() hook target not found")
        patched = patched.replace(old_frame, new_frame, 1)
    if "setPosition(position)" not in patched:
        old_set_scene = "    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},"
        new_set_scene = (
            old_set_scene
            + "\n    setPosition(position){pos=position;render()},"
        )
        if old_set_scene not in patched:
            raise RuntimeError("supplement-motion.js upstream changed: setScene() hook target not found")
        patched = patched.replace(old_set_scene, new_set_scene, 1)
    return patched


def _encode_periodic_loop_m4a(
    src_flac: Path, dst_m4a: Path, bitrate_bps: int
) -> tuple[float, float, int]:
    """Encode a sample-exact seamless FLAC loop into AAC .m4a with 100ms periodic pre/post-roll.

    Because the pre-roll & post-roll are periodic extensions of the seamless loop body of exact
    duration T, setting WebAudio loopStart=LOOP_PAD_SECONDS and loopEnd=LOOP_PAD_SECONDS+T wraps
    to the exact sample regardless of whether the decoder strips AAC encoder priming frames.
    """
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        raw_wav = tmp / "body.wav"
        pad_wav = tmp / "padded.wav"
        subprocess.run(
            [
                "/usr/bin/afconvert",
                "-f",
                "WAVE",
                "-d",
                f"LEI16@{AUDIO_SAMPLE_RATE}",
                "-c",
                "2",
                str(src_flac),
                str(raw_wav),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(str(raw_wav), "rb") as wf:
            params = wf.getparams()
            n_frames = wf.getnframes()
            sr = wf.getframerate()
            frame_bytes = wf.getsampwidth() * wf.getnchannels()
            body = wf.readframes(n_frames)

        body_sec = n_frames / float(sr)
        pad_frames = int(round(LOOP_PAD_SECONDS * sr))
        pad_bytes = pad_frames * frame_bytes
        if len(body) <= pad_bytes * 2:
            raise RuntimeError(f"Loop {src_flac.name} too short for periodic padding: {body_sec:.2f}s")
        padded = body[-pad_bytes:] + body + body[:pad_bytes]
        with wave.open(str(pad_wav), "wb") as wf:
            wf.setparams(params)
            wf.setnframes(n_frames + 2 * pad_frames)
            wf.writeframes(padded)

        br = bitrate_bps
        while br >= 48000:
            subprocess.run(
                [
                    "/usr/bin/afconvert",
                    "-f",
                    "m4af",
                    "-d",
                    "aac",
                    "-b",
                    str(br),
                    "-q",
                    "127",
                    str(pad_wav),
                    str(dst_m4a),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            sz = dst_m4a.stat().st_size
            if sz <= MAX_AUDIO_BYTES:
                break
            br -= 8000

        return LOOP_PAD_SECONDS, round(LOOP_PAD_SECONDS + body_sec, 6), dst_m4a.stat().st_size


def build_thumbs(repo: Path = REPO) -> Path:
    """Build exact 3:4 120x160 Retina micro-thumbnails for instant LQIP & Scene-Tree UI."""
    scenes_dir = repo / "assets" / "scenes"
    thumbs: dict[str, str] = {}
    total_raw = 0
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        for scene_id in ALL_SCENE_IDS:
            src_jpg = scenes_dir / f"{scene_id}.jpg"
            if not src_jpg.is_file():
                raise FileNotFoundError(f"Missing scene artwork for thumbnail: {src_jpg}")
            out_thumb = tmp / f"{scene_id}_thumb.jpg"
            subprocess.run(
                [
                    "/usr/bin/sips",
                    "-s",
                    "format",
                    "jpeg",
                    "-s",
                    "formatOptions",
                    str(THUMB_QUALITY),
                    "-z",
                    str(THUMB_H),
                    str(THUMB_W),
                    str(src_jpg),
                    "--out",
                    str(out_thumb),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            raw = out_thumb.read_bytes()
            total_raw += len(raw)
            thumbs[scene_id] = "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii")

    out_path = scenes_dir / "thumbs.json"
    out_path.write_text(json.dumps(thumbs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Done: {len(thumbs)} scene thumbnails built ({total_raw / 1024:.1f} KB raw, "
        f"{out_path.stat().st_size / 1024:.1f} KB JSON) -> {out_path}"
    )
    return out_path


def build_supplement_assets(
    supp_zip: Path, repo: Path = REPO, *, include_audio: bool = True
) -> dict[str, tuple[float, float]]:
    """Apply the 4-artwork supplement, SupplementMotion engine, and active supplement FLAC loops."""
    if not supp_zip.is_file():
        raise FileNotFoundError(f"Supplement archive not found: {supp_zip}")

    scenes_dir = repo / "assets" / "scenes"
    scenes_dir.mkdir(parents=True, exist_ok=True)
    audio_dir = repo / "assets" / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    ui_js_dir = repo / "ui" / "js"

    loop_bounds: dict[str, tuple[float, float]] = {}
    with tempfile.TemporaryDirectory() as td, zipfile.ZipFile(supp_zip, "r") as zf:
        names = set(zf.namelist())
        prefix = ""
        for cand in names:
            if cand.endswith("art/blue.png"):
                prefix = cand[: -len("art/blue.png")]
                break
        tmp = Path(td)
        for member, scene_id, quality in SUPPLEMENT_ARTWORK_SPECS:
            raw = zf.read(prefix + member)
            src_png = tmp / f"{scene_id}.png"
            src_png.write_bytes(raw)
            dst_jpg = scenes_dir / f"{scene_id}.jpg"
            w, h, sz = _convert_png_to_retina_jpg(src_png, dst_jpg, quality)
            print(f"  [supp] {scene_id:11s} -> {w}x{h}  {sz / 1024:6.1f} KB")

        motion_raw = zf.read(prefix + "supplement-motion.js").decode("utf-8")
        patched = _patch_supplement_motion_hooks(motion_raw).encode("utf-8")
        (ui_js_dir / "supplement_motion.js").write_bytes(patched)
        print(f"  [supp] ui/js/supplement_motion.js ({len(patched) / 1024:.1f} KB)")

        if include_audio:
            for member, out_name, scene_id, br in SUPPLEMENT_AUDIO_SPECS:
                raw_flac = zf.read(prefix + member)
                src_flac = tmp / Path(member).name
                src_flac.write_bytes(raw_flac)
                dst_m4a = audio_dir / out_name
                lstart, lend, sz = _encode_periodic_loop_m4a(src_flac, dst_m4a, br)
                loop_bounds[scene_id] = (lstart, lend)
                print(
                    f"  [audio] {scene_id:10s} -> {out_name:17s} "
                    f"{sz / 1024:6.1f} KB  loop=[{lstart:.3f}, {lend:.3f}]s ({lend - lstart:.2f}s)"
                )
            # Merge exact loop boundaries into loop_bounds.json so independently curated
            # tracks (`gemini`, `pad`) are preserved across supplement rebuilds.
            loops_meta = audio_dir / "loop_bounds.json"
            existing_bounds: dict[str, dict[str, float]] = {}
            if loops_meta.is_file():
                try:
                    raw_existing = json.loads(loops_meta.read_text(encoding="utf-8"))
                    if isinstance(raw_existing, dict):
                        existing_bounds = raw_existing
                except (OSError, json.JSONDecodeError):
                    existing_bounds = {}
            for k, v in loop_bounds.items():
                existing_bounds[k] = {"loopStart": v[0], "loopEnd": v[1]}
            loops_meta.write_text(
                json.dumps(existing_bounds, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
    return loop_bounds


def build_assets(
    zip_path: Path | None,
    repo: Path = REPO,
    *,
    supplement_zip: Path | None = None,
    include_audio: bool = True,
) -> None:
    scenes_dir = repo / "assets" / "scenes"
    scenes_dir.mkdir(parents=True, exist_ok=True)
    ui_js_dir = repo / "ui" / "js"

    total_bytes = 0
    if zip_path is not None:
        if not zip_path.is_file():
            raise FileNotFoundError(f"Master archive not found: {zip_path}")
        with tempfile.TemporaryDirectory() as td, zipfile.ZipFile(zip_path, "r") as zf:
            names = set(zf.namelist())
            prefix = "AfterNight/" if "AfterNight/art/01_pixel.png" in names else ""
            tmp = Path(td)
            for member, scene_id, quality in ARTWORK_SPECS:
                raw = zf.read(prefix + member)
                src_png = tmp / f"{scene_id}.png"
                src_png.write_bytes(raw)
                dst_jpg = scenes_dir / f"{scene_id}.jpg"
                w, h, sz = _convert_png_to_retina_jpg(src_png, dst_jpg, quality)
                total_bytes += sz
                print(f"  [ok] {scene_id:11s} -> {w}x{h}  {sz / 1024:6.1f} KB")

            # Copy canonical dual motion engines (preserving SceneLive & GeminiLive hooks idempotently)
            for src_name, dst_name in (
                ("night-motion.js", "night_motion.js"),
                ("letter-motion.js", "letter_motion.js"),
            ):
                code = zf.read(prefix + src_name)
                if dst_name == "night_motion.js":
                    patched = _patch_night_motion_hooks(code.decode("utf-8"))
                    code = patched.encode("utf-8")
                elif dst_name == "letter_motion.js":
                    patched = _patch_letter_motion_hooks(code.decode("utf-8"))
                    code = patched.encode("utf-8")
                (ui_js_dir / dst_name).write_bytes(code)
                print(f"  [ok] ui/js/{dst_name} ({len(code) / 1024:.1f} KB)")

    if supplement_zip is not None:
        build_supplement_assets(supplement_zip, repo, include_audio=include_audio)

    _update_calibration_salt(repo)
    build_thumbs(repo)
    print("Done: artworks + motion engines & thumbs updated.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build After Nightfall Retina & audio assets for Solis Reader")
    env_zip = os.environ.get("AFTERNIGHT_MASTER_ZIP", "").strip()
    env_supp = os.environ.get("AFTERNIGHT_SUPPLEMENT_ZIP", "").strip()
    parser.add_argument(
        "--thumbs-only",
        action="store_true",
        help="Regenerate assets/scenes/thumbs.json directly from existing assets/scenes/*.jpg",
    )
    parser.add_argument(
        "--zip",
        dest="zip_path",
        type=Path,
        default=Path(env_zip).expanduser() if env_zip else None,
        help="Path to the base 14-artwork lossless AfterNight master ZIP archive",
    )
    parser.add_argument(
        "--supplement-zip",
        dest="supplement_zip",
        type=Path,
        default=Path(env_supp).expanduser() if env_supp else None,
        help="Path to the 4-artwork + 5-FLAC supplement master ZIP archive",
    )
    parser.add_argument(
        "--no-audio",
        action="store_true",
        help="Skip encoding supplement FLAC loops into assets/audio/*.m4a",
    )
    args = parser.parse_args()
    if args.thumbs_only:
        build_thumbs(REPO)
        return
    if not args.zip_path and not args.supplement_zip:
        parser.error("either --thumbs-only, --zip, or --supplement-zip is required")
    build_assets(
        args.zip_path,
        REPO,
        supplement_zip=args.supplement_zip,
        include_audio=not args.no_audio,
    )


if __name__ == "__main__":
    main()
