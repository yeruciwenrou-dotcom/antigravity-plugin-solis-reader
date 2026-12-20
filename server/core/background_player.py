"""Background playback controlled by a revocable session, never by a PID from disk."""
from __future__ import annotations

import json
import secrets
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

from .storage import atomic_write_text
from .transactions import file_lock

_IDLE = {"active": False, "paused": False}


def _file(directory):
    return directory / "player_state.json"


def _lock(directory):
    return file_lock(directory / ".player.lock")


def _read(directory):
    p = _file(directory)
    for attempt in range(3):
        try:
            state = json.loads(p.read_text(encoding="utf-8"))
            if (isinstance(state, dict) and isinstance(state.get("updated"), (int, float)) and state.get("session")
                    and 0 <= time.time() - float(state.get("updated", 0)) < 180):
                return state
            return dict(_IDLE)
        except PermissionError:
            if attempt < 2:
                time.sleep(0.02)
                continue
        except (ValueError, TypeError, OSError):
            break
    return dict(_IDLE)


def _write(directory, state):
    state["updated"] = time.time()
    atomic_write_text(_file(directory), json.dumps(state, ensure_ascii=False))


def reserve_player(directory: Path, conversation: str) -> str:
    token = secrets.token_hex(16)
    with _lock(directory):
        _write(directory, {"active": True, "paused": False, "session": token,
                           "conversationId": conversation})
    return token


def get_background_state(data_dir: Path) -> dict:
    state = _read(data_dir)
    return {k: v for k, v in state.items() if k not in ("session", "updated")}


def update_player(directory, token, **fields):
    with _lock(directory):
        state = _read(directory)
        if state.get("session") != token:
            return False
        state.update(fields)
        _write(directory, state)
        return True


def toggle_pause_background_player(data_dir: Path) -> dict:
    with _lock(data_dir):
        state = _read(data_dir)
        if state.get("active"):
            state["paused"] = not state["paused"]
            _write(data_dir, state)
    return get_background_state(data_dir)


def stop_background_player(data_dir: Path, token: str | None = None) -> bool:
    with _lock(data_dir):
        state = _read(data_dir)
        if token is not None and token != state.get("session"):
            return False
        _file(data_dir).unlink(missing_ok=True)
        return bool(state.get("active"))


def playback_mode(directory, token):
    state = _read(directory)
    if state.get("session") != token:
        return "stop"
    if time.time() - state["updated"] > 8 and not update_player(directory, token):
        return "stop"
    return "pause" if state["paused"] else "play"


def wait_until_ready(directory, token):
    while (mode := playback_mode(directory, token)) == "pause":
        time.sleep(0.1)
    return mode == "play"


def player_command(path: str, rate: float) -> list[str] | None:
    if sys.platform == "darwin":
        return ["/usr/bin/afplay", *(["-r", f"{rate:.2f}"] if rate != 1 else []), path]
    mpv = shutil.which("mpv")
    if mpv:
        return [mpv, "--no-config", "--no-video", "--really-quiet", f"--speed={rate:.2f}", "--", path]
    ffplay = shutil.which("ffplay")
    if ffplay:
        return [ffplay, "-nodisp", "-autoexit", "-loglevel", "error",
                "-af", f"atempo={rate:.2f}", "-i", path]
    if path.lower().endswith(".wav") and rate == 1:
        # SIGSTOP freezes the client but cannot retract audio already queued
        # in the sound server. Keep that queue short for pause and takeover.
        paplay = shutil.which("paplay")
        if paplay:
            return [paplay, "--latency-msec=80", path]
        aplay = shutil.which("aplay")
        if aplay:
            return [aplay, "--buffer-time=80000", path]
    return None


def can_play_background(local: bool) -> bool:
    return sys.platform == "win32" or bool(player_command("voice.wav" if local else "voice.mp3", 1))


def _mci(command: str) -> str:
    import ctypes
    buf = ctypes.create_unicode_buffer(256)
    code = ctypes.windll.winmm.mciSendStringW(command, buf, len(buf), None)
    if code:
        raise RuntimeError(f"Windows audio device error {code}")
    return buf.value.strip().lower()


def _play_windows(path: str, rate: float, mode) -> None:
    # Use Unicode MCI with a fixed alias scoped to the worker process.
    if '"' in path or Path(path).suffix.lower() not in (".wav", ".mp3"):
        raise ValueError("Windows background playback needs WAV or MP3.")
    kind = "waveaudio" if path.lower().endswith(".wav") else "mpegvideo"
    _mci(f'open "{path}" type {kind} alias solis')
    try:
        if rate != 1:
            try:
                _mci(f"set solis speed {round(rate * 1000)}")
            except RuntimeError:
                pass  # Some drivers can only play at normal speed.
        started = paused = False
        while True:
            wanted = mode()
            if wanted == "stop":
                break
            if wanted == "play" and not started:
                _mci("play solis")
                started = True
            if started:
                if wanted == "pause" and not paused:
                    _mci("pause solis")
                    paused = True
                elif wanted == "play" and paused:
                    try:
                        _mci("resume solis")
                    except RuntimeError:
                        _mci("play solis")
                    paused = False
                if not paused and _mci("status solis mode") == "stopped":
                    break
            time.sleep(0.08)
    finally:
        _mci("close solis")


def play_file(directory: Path, token: str, path: str, rate: float):
    def mode():
        return playback_mode(directory, token)

    # A new session revokes the previous one before waiting for the audio device.
    with file_lock(directory / ".playback.lock"):
        if not wait_until_ready(directory, token):
            return
        if sys.platform == "win32":
            _play_windows(path, rate, mode)
            return
        command = player_command(path, rate)
        if not command:
            raise RuntimeError("Install mpv or ffplay for background playback.")
        with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL) as child:
            paused = False
            try:
                while child.poll() is None:
                    wanted = mode()
                    if wanted == "stop":
                        return
                    if paused != (wanted == "pause"):
                        paused = not paused
                        child.send_signal(signal.SIGSTOP if paused else signal.SIGCONT)
                    time.sleep(0.08)
                if child.returncode:
                    raise RuntimeError(f"Audio player exited with code {child.returncode}")
            finally:
                if child.poll() is None:
                    child.terminate()
                    if paused:
                        child.send_signal(signal.SIGCONT)
                    try:
                        child.wait(timeout=1)
                    except subprocess.TimeoutExpired:
                        child.kill()
