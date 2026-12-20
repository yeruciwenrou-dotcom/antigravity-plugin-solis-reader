"""Zero-key local system TTS fallback (macOS `say`, Windows System.Speech, Linux `espeak-ng`)."""

from __future__ import annotations

import locale
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from core.text_clean import is_cjk_dominant as _detect_cjk_dominant, speak_signed_numbers
from providers.base import SynthesisOutput, valid_audio

LOCAL_VOICES = [
    {"id": "auto", "label": "自动随语言（中文婷婷 / 英文 Samantha · 免 Key）", "labelEn": "Auto by language (Samantha EN / Tingting ZH · Keyless)"},
    {"id": "Samantha", "label": "Samantha（macOS 英文女声 · 免 Key）", "labelEn": "Samantha (macOS US English · Keyless)"},
    {"id": "Daniel", "label": "Daniel（macOS 英式男声 · 免 Key）", "labelEn": "Daniel (macOS British English · Keyless)"},
    {"id": "Tingting", "label": "婷婷（macOS 中文女声 · 免 Key）", "labelEn": "Tingting (macOS Mandarin · Keyless)"},
    {"id": "Meijia", "label": "美佳（macOS 台湾中文 · 免 Key）", "labelEn": "Meijia (macOS Taiwan Mandarin · Keyless)"},
    {"id": "Sinji", "label": "善怡（macOS 粤语 · 免 Key）", "labelEn": "Sinji (macOS Cantonese · Keyless)"},
    {"id": "", "label": "系统默认语音", "labelEn": "OS Default Voice"},
]

LOCAL_VOICES_GENERIC = [
    {"id": "auto", "label": "自动随语言（本机系统语音 · 免 Key）", "labelEn": "Auto by language (System Voice · Keyless)"},
    {"id": "", "label": "系统默认语音", "labelEn": "OS Default Voice"},
]


def get_local_voices() -> list[dict[str, str]]:
    """Return macOS-curated system voices on Darwin and clean generic options on Windows/Linux."""
    return list(LOCAL_VOICES if sys.platform == "darwin" else LOCAL_VOICES_GENERIC)


def is_cjk_dominant(text: str) -> bool:
    s = (text or "").strip()
    if not any(c.isalpha() for c in s):
        return _is_cjk_system_locale()
    return _detect_cjk_dominant(s)


def _is_cjk_system_locale() -> bool:
    for env_key in ("LC_ALL", "LC_CTYPE", "LANG"):
        val = (os.environ.get(env_key) or "").lower()
        if val.startswith(("zh", "ja", "ko")):
            return True
    try:
        loc = (locale.getlocale()[0] or "").lower()
        if loc.startswith(("zh", "ja", "ko")):
            return True
    except Exception:
        pass
    return False


def resolve_local_voice(voice: str, text: str = "") -> str:
    """Resolve `auto` or legacy non-local voice IDs to a sensible macOS/system voice."""
    raw = (voice or "").strip()
    if not raw:
        return ""
    if sys.platform != "darwin":
        if raw in ("default", "system"):
            return ""
        if raw == "cmn":
            return "zh"
        if raw in ("en", "zh"):
            return raw
        if raw in ("Tingting", "Meijia", "Sinji"):
            return "zh"
        if raw in ("Samantha", "Daniel"):
            return "en"
        return "zh" if is_cjk_dominant(text) else "en"
    if raw.lower() == "auto" or raw.startswith("long"):
        return "Tingting" if is_cjk_dominant(text) else "Samantha"
    return {"default": "", "system": "", "en": "Samantha", "zh": "Tingting", "cmn": "Tingting"}.get(raw, raw)


def _languages(executable: str) -> frozenset[str]:
    result = subprocess.run([executable, "--voices"], capture_output=True, timeout=5)
    rows = (line.split() for line in result.stdout.decode("utf-8", "replace").splitlines())
    return frozenset(fields[1] for fields in rows if len(fields) > 1 and fields[0].isdigit())


def _linux_engine(path: str) -> str:
    # Installing or removing the executable need not change PATH in a running host.
    return shutil.which("espeak-ng", path=path) or shutil.which("espeak", path=path) or ""


def local_engine_voice(language: str) -> tuple[str, str]:
    if sys.platform == "darwin":
        return "system-local", language
    if sys.platform == "win32":
        return "windows-sapi", language or "system"
    executable = _linux_engine(os.environ.get("PATH", ""))
    engine = Path(executable).stem or "espeak-ng"
    if language == "zh":
        return engine, "cmn" if engine == "espeak-ng" else "zh"
    return engine, language or "default"


def is_local_tts_available() -> bool:
    if sys.platform == "darwin" and Path("/usr/bin/say").exists():
        return True
    if sys.platform == "win32":
        return bool(shutil.which("powershell"))
    return bool(shutil.which("espeak-ng") or shutil.which("espeak"))


def local_speech_text(text: str, voice: str) -> str:
    """Spell out unary signs that macOS can silently drop in ordinary prose."""
    if sys.platform != "darwin" or ("-" not in text and "−" not in text):
        return text
    chinese = voice in ("Tingting", "Meijia", "Sinji") or (not voice and is_cjk_dominant(text))
    return speak_signed_numbers(text, chinese=chinese)


def synthesize_local(text: str, *, voice: str = "auto", rate: float = 1.0) -> SynthesisOutput:
    clamped_rate = max(0.5, min(2.0, float(rate or 1.0)))
    say_voice = resolve_local_voice(voice, text)

    if sys.platform == "darwin" and Path("/usr/bin/say").exists():
        wpm = max(90, min(360, int(195 * clamped_rate)))
        with tempfile.TemporaryDirectory() as td:
            aiff = Path(td) / "out.aiff"
            wav = Path(td) / "out.wav"
            # Keep prose (including leading minus signs) off the command line.
            cmd = ["/usr/bin/say", "-r", str(wpm), "-o", str(aiff), "-f", "-"]
            prose = local_speech_text(text, say_voice).encode("utf-8")
            voices = (say_voice, "") if say_voice else ("",)
            for selected in voices:
                args = cmd + (["-v", selected] if selected else [])
                res = subprocess.run(args, input=prose, capture_output=True, timeout=30)
                if res.returncode == 0:
                    break
            if res.returncode != 0:
                detail = res.stderr.decode("utf-8", "replace").strip()
                raise RuntimeError(f"macOS say failed: {detail}")
            conv = subprocess.run(
                ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@22050", str(aiff), str(wav)],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if conv.returncode != 0 or not wav.exists():
                raise RuntimeError(f"afconvert audio transcoding failed: {conv.stderr.strip()}")
            audio = wav.read_bytes()
            if not valid_audio(audio, "wav"):
                raise RuntimeError("macOS returned no speech. Check the installed system voice and host audio access.")
            return SynthesisOutput(
                audio_bytes=audio,
                audio_format="wav",
                provider="local",
                model="macos-say",
                voice=selected or "system",
                usage={"engine": "macos-say", "wpm": wpm, "characters": len(text)},
            )

    # Map legacy saved voice names to languages. Only macOS selects those names.
    language = ("zh" if say_voice in ("Tingting", "Meijia", "Sinji", "zh") else "en") if say_voice else ""
    if sys.platform == "win32":
        # System.Speech only ships in Windows PowerShell 5.1 (not PowerShell 7 / pwsh).
        ps = shutil.which("powershell")
        if ps:
            with tempfile.TemporaryDirectory() as td:
                wav = Path(td) / "out.wav"
                source = Path(td) / "in.txt"
                source.write_text(text, encoding="utf-8")
                # No paths or prose interpolated into executable PowerShell.
                script = """
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    if ($env:SOLIS_LANG) {
        $v = $s.GetInstalledVoices() | Where-Object {
            $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $env:SOLIS_LANG
        } | Select-Object -First 1
        if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
    }
    $s.Rate = [int]$env:SOLIS_RATE
    $s.SetOutputToWaveFile($env:SOLIS_OUTPUT)
    $s.Speak([System.IO.File]::ReadAllText($env:SOLIS_INPUT, [System.Text.Encoding]::UTF8))
} finally { $s.Dispose() }
"""
                env = dict(os.environ, SOLIS_LANG=language, SOLIS_INPUT=str(source),
                           SOLIS_OUTPUT=str(wav), SOLIS_RATE=str(round((clamped_rate - 1.0) * 6)))
                res = subprocess.run(
                    [ps, "-NoProfile", "-NonInteractive", "-Command", script],
                    env=env, capture_output=True, timeout=35,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                if res.returncode == 0 and wav.is_file() and wav.stat().st_size > 44:
                    return SynthesisOutput(
                        audio_bytes=wav.read_bytes(), audio_format="wav", provider="local",
                        model="windows-sapi", voice=language or "system",
                        usage={"engine": "windows-sapi", "characters": len(text)},
                    )
                err = (res.stderr or b"").decode("utf-8", errors="ignore").strip()[:200]
                detail = f" ({err})" if err else ""
                raise RuntimeError(
                    "Windows speech failed. Check System.Speech and installed speech languages, "
                    f"or choose System Default.{detail}"
                )

        raise RuntimeError("Windows speech requires Windows PowerShell 5.1 and System.Speech.")

    espeak = _linux_engine(os.environ.get("PATH", ""))
    if espeak:
        engine, variant = local_engine_voice(language)
        if language == "zh" and variant not in _languages(espeak):
            raise RuntimeError(f"Missing Mandarin voice ({variant}). Install the {engine} language data "
                               "and reopen Solis Reader.")
        speed = max(90, min(320, int(165 * clamped_rate)))
        with tempfile.TemporaryDirectory() as td:
            wav = Path(td) / "out.wav"
            cmd = [espeak, "-s", str(speed), "-w", str(wav), "-b", "1"]
            if language:
                cmd.extend(["-v", variant])
            res = subprocess.run([*cmd, "--stdin"], input=text.encode("utf-8"), capture_output=True, timeout=30)
            if res.returncode != 0 or not wav.is_file() or wav.stat().st_size <= 44:
                raise RuntimeError("eSpeak failed. Check the installed voice data for the selected language.")
            return SynthesisOutput(
                audio_bytes=wav.read_bytes(), audio_format="wav", provider="local", model=engine,
                voice=variant, usage={"engine": engine, "characters": len(text)},
            )

    raise RuntimeError(
        "No offline system TTS engine detected (macOS say / Windows SAPI / Linux espeak-ng). "
        "Add a Google AI Studio GEMINI_API_KEY in Settings, "
        "or switch to OpenAI, ElevenLabs, or local Kokoro."
    )
