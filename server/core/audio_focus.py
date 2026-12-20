"""Global single-owner Audio Focus lease coordinator across multiple windows/tabs.

Stores atomic lease state in ``DATA_DIR/audio_focus.json`` protected by a cross-platform file
lock so multiple isolated iframes—and even separate MCP server
processes—never overlap voice playback or ambient soundscapes.

Zero external dependencies (Python 3.10+ stdlib).
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from .storage import atomic_write_text
from .transactions import file_lock

AUDIO_FOCUS_FILENAME = "audio_focus.json"
AUDIO_FOCUS_LOCK = ".audio_focus.lock"
LEASE_TTL_SEC = 10.0
HEARTBEAT_WRITE_INTERVAL_SEC = 2.0
# Antigravity retains hidden frames and does not notify the app of tab closure.
# Allow >2 idle heartbeat intervals plus a cold sidebar/full-page handoff.
PANEL_GRACE_SEC = 7.5


def _empty_focus() -> dict[str, Any]:
    return {
        "version": 1,
        "seq": 0,
        "voice": {
            "ownerId": "",
            "conversationId": "",
            "conversationTitle": "",
            "playing": False,
            "updatedAt": 0.0,
        },
        "ambient": {
            "ownerId": "",
            "conversationId": "",
            "conversationTitle": "",
            "scene": "",
            "layerScene": "",
            "active": False,
            "updatedAt": 0.0,
        },
        "remoteCommands": {
            "pauseVoiceSeq": 0,
            "muteAmbientSeq": 0,
            "stopAllSeq": 0,
            "nextTrackSeq": 0,
            "prevTrackSeq": 0,
            "toggleVoiceSeq": 0,
        },
        "panel": {
            "open": True,
            "userStopped": False,
            "lastActiveUiAt": 0.0,
            "activeInstanceId": "",
            "updatedAt": 0.0,
        },
    }


def _focus_lock(data_dir: Path):
    return file_lock(data_dir / AUDIO_FOCUS_LOCK)


def _read_raw(data_dir: Path) -> dict[str, Any]:
    path = data_dir / AUDIO_FOCUS_FILENAME
    base = _empty_focus()
    if not path.is_file():
        return base
    raw = None
    for attempt in range(3):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            break
        except PermissionError:
            if attempt < 2:
                time.sleep(0.02 * (attempt + 1))
                continue
            return base
        except (OSError, ValueError):
            return base
    if not isinstance(raw, dict):
        return base

    base["seq"] = int(raw.get("seq") or 0)
    if isinstance(raw.get("voice"), dict):
        base["voice"].update(raw["voice"])
    if isinstance(raw.get("ambient"), dict):
        base["ambient"].update(raw["ambient"])
    if isinstance(raw.get("remoteCommands"), dict):
        base["remoteCommands"].update(raw["remoteCommands"])
    if isinstance(raw.get("panel"), dict):
        base["panel"].update(raw["panel"])
    return base


def _close_session(doc: dict[str, Any], now: float, *, user_stopped: bool = False) -> None:
    doc["panel"].update(
        open=False,
        quiet=user_stopped,
        userStopped=user_stopped,
        activeInstanceId="",
        lastActiveUiAt=0.0,
        updatedAt=now,
    )
    doc["voice"].update(playing=False, ownerId="")
    doc["ambient"].update(active=False, ownerId="")
    commands = doc["remoteCommands"]
    for key in ("stopAllSeq", "pauseVoiceSeq", "muteAmbientSeq"):
        commands[key] = int(commands.get(key) or 0) + 1


def _lost_all_views(panel: dict[str, Any], now: float) -> bool:
    # Old / headless clients have never enrolled in visible-panel playback.
    last = float(panel.get("lastActiveUiAt") or 0)
    return bool(panel.get("tracked") and last and now - last > PANEL_GRACE_SEC)


def _prune_expired(doc: dict[str, Any], now: float, *, live_owner_id: str = "") -> bool:
    """Clear leases whose owner stopped sending heartbeats past LEASE_TTL_SEC."""
    changed = False
    v = doc["voice"]
    v_owner = str(v.get("ownerId") or "")
    if v.get("playing") and (not v_owner or (v_owner != live_owner_id and (now - float(v.get("updatedAt") or 0.0)) > LEASE_TTL_SEC)):
        v["playing"] = False
        v["ownerId"] = ""
        changed = True
    a = doc["ambient"]
    a_owner = str(a.get("ownerId") or "")
    if a.get("active") and (not a_owner or (a_owner != live_owner_id and (now - float(a.get("updatedAt") or 0.0)) > LEASE_TTL_SEC)):
        a["active"] = False
        a["ownerId"] = ""
        changed = True
    if changed and doc["panel"].get("tracked"):
        # An owner vanished without releasing (e.g. its host tab was destroyed).
        # Do not start its soundscape from a different, still-mounted view.
        _close_session(doc, now)
    return changed


def _public_snapshot(doc: dict[str, Any], now: float, *, granted: bool = True) -> dict[str, Any]:
    return {
        "seq": int(doc.get("seq") or 0),
        "granted": granted,
        "serverNow": round(now, 3),
        "ttlSec": LEASE_TTL_SEC,
        "voice": dict(doc["voice"]),
        "ambient": dict(doc["ambient"]),
        "remoteCommands": dict(doc["remoteCommands"]),
        "panel": dict(doc["panel"]),
    }


def get_audio_focus(data_dir: Path, *, now: float | None = None) -> dict[str, Any]:
    ts = time.time() if now is None else float(now)
    doc = _read_raw(data_dir)
    if _prune_expired(doc, ts):
        doc["seq"] += 1
    return _public_snapshot(doc, ts)


def focus_revision_token(focus: dict[str, Any]) -> str:
    """Compact deterministic token folded into vr_get_state revision."""
    v = focus.get("voice") or {}
    a = focus.get("ambient") or {}
    rc = focus.get("remoteCommands") or {}
    p = focus.get("panel") or {}
    return (
        f"{int(focus.get('seq') or 0)}:"
        f"{1 if v.get('playing') else 0}:{v.get('ownerId') or ''}:"
        f"{1 if a.get('active') else 0}:{a.get('ownerId') or ''}:{a.get('scene') or ''}:"
        f"{int(rc.get('pauseVoiceSeq') or 0)}:{int(rc.get('muteAmbientSeq') or 0)}:"
        f"{int(rc.get('stopAllSeq') or 0)}:{int(rc.get('nextTrackSeq') or 0)}:"
        f"{int(rc.get('prevTrackSeq') or 0)}:{int(rc.get('toggleVoiceSeq') or 0)}:"
        f"{1 if p.get('open', True) else 0}:{1 if p.get('quiet') else 0}:{1 if p.get('userStopped') else 0}"
    )


def has_live_ui_panel(data_dir: Path, *, max_age_sec: float = 6.0, now: float | None = None) -> bool:
    """True if a visible mounted Solis Reader panel sent a heartbeat recently."""
    ts = time.time() if now is None else float(now)
    doc = _read_raw(data_dir)
    p = doc.get("panel") or {}
    if not p.get("open", True):
        return False
    last = float(p.get("lastActiveUiAt") or 0.0)
    return last > 0.0 and (ts - last) <= max_age_sec


def is_panel_globally_closed(data_dir: Path) -> bool:
    """Also suppress a detached reader after the last UI disappeared."""
    doc = _read_raw(data_dir)
    p = doc.get("panel") or {}
    return p.get("open", True) is False or _lost_all_views(p, time.time())


def heartbeat_focus(
    data_dir: Path,
    instance_id: str,
    *,
    voice_active: bool = False,
    ambient_active: bool = False,
    ui_visible: bool = False,
    track_presence: bool = False,
    conversation_id: str = "",
    conversation_title: str = "",
    scene: str = "",
    layer_scene: str = "",
    now: float | None = None,
) -> dict[str, Any]:
    """Refresh owner TTL timestamps without bumping seq unless ownership state changes."""
    iid = (instance_id or "").strip()[:80]
    ts = time.time() if now is None else float(now)
    if not iid:
        return get_audio_focus(data_dir, now=ts)

    with _focus_lock(data_dir):
        doc = _read_raw(data_dir)
        pruned = _prune_expired(doc, ts, live_owner_id=iid if ui_visible else "")
        dirty = pruned
        seq_bump = pruned
        ttl_stale = False

        p = doc["panel"]
        if track_presence and not ui_visible and p.get("open", True) and _lost_all_views(p, ts):
            _close_session(doc, ts)
            dirty = seq_bump = True
        if ui_visible and p.get("open", True):
            if track_presence and not p.get("tracked"):
                p["tracked"] = True
                dirty = True
            prev_ui_at = float(p.get("lastActiveUiAt") or 0.0)
            prev_inst = str(p.get("activeInstanceId") or "")
            if not prev_inst or prev_ui_at <= 0.0:
                p["lastActiveUiAt"] = ts
                p["activeInstanceId"] = iid
                dirty = True
            elif (ts - prev_ui_at) >= HEARTBEAT_WRITE_INTERVAL_SEC or ts < prev_ui_at:
                p["lastActiveUiAt"] = ts
                ttl_stale = True

        v = doc["voice"]
        if v.get("ownerId") == iid:
            if voice_active:
                prev_v_at = float(v.get("updatedAt") or 0.0)
                v_title = conversation_title[:80] if conversation_title else ""
                v_meta_changed = (
                    not v.get("playing")
                    or (bool(conversation_id) and v.get("conversationId") != conversation_id)
                    or (bool(v_title) and v.get("conversationTitle") != v_title)
                )
                if v_meta_changed:
                    v["playing"] = True
                    v["updatedAt"] = ts
                    if conversation_id:
                        v["conversationId"] = conversation_id
                    if v_title:
                        v["conversationTitle"] = v_title
                    dirty = True
                elif prev_v_at <= 0.0 or (ts - prev_v_at) >= HEARTBEAT_WRITE_INTERVAL_SEC or ts < prev_v_at:
                    v["updatedAt"] = ts
                    ttl_stale = True
            elif v.get("playing"):
                v["playing"] = False
                v["ownerId"] = ""
                dirty = True
                seq_bump = True

        a = doc["ambient"]
        if a.get("ownerId") == iid:
            if ambient_active:
                prev_a_at = float(a.get("updatedAt") or 0.0)
                a_title = conversation_title[:80] if conversation_title else ""
                a_meta_changed = (
                    not a.get("active")
                    or (bool(conversation_id) and a.get("conversationId") != conversation_id)
                    or (bool(a_title) and a.get("conversationTitle") != a_title)
                    or (bool(scene) and a.get("scene") != scene)
                    or a.get("layerScene", "") != layer_scene
                )
                if a_meta_changed:
                    a["active"] = True
                    a["updatedAt"] = ts
                    if conversation_id:
                        a["conversationId"] = conversation_id
                    if a_title:
                        a["conversationTitle"] = a_title
                    if scene:
                        a["scene"] = scene
                    a["layerScene"] = layer_scene
                    dirty = True
                elif prev_a_at <= 0.0 or (ts - prev_a_at) >= HEARTBEAT_WRITE_INTERVAL_SEC or ts < prev_a_at:
                    a["updatedAt"] = ts
                    ttl_stale = True
            elif a.get("active"):
                a["active"] = False
                a["ownerId"] = ""
                dirty = True
                seq_bump = True

        if seq_bump:
            doc["seq"] = int(doc.get("seq") or 0) + 1
        if dirty or ttl_stale:
            # Refresh all active timestamps together when flushing so subsequent polls stay quiet
            if ui_visible and p.get("open", True):
                p["lastActiveUiAt"] = ts
                p["activeInstanceId"] = iid
            if v.get("ownerId") == iid and voice_active:
                v["updatedAt"] = ts
            if a.get("ownerId") == iid and ambient_active:
                a["updatedAt"] = ts
            atomic_write_text(data_dir / AUDIO_FOCUS_FILENAME, json.dumps(doc, ensure_ascii=False))
        return _public_snapshot(doc, ts)


def handle_focus_action(
    data_dir: Path,
    action: str,
    instance_id: str,
    *,
    conversation_id: str = "",
    conversation_title: str = "",
    scene: str = "",
    layer_scene: str = "",
    if_unclaimed_only: bool = False,
    panel_open: bool | None = None,
    expected_stop_seq: int | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """Execute an atomic Audio Focus claim, handoff, release, or remote control command."""
    act = (action or "").strip().lower()
    iid = (instance_id or "").strip()[:80]
    ts = time.time() if now is None else float(now)

    with _focus_lock(data_dir):
        doc = _read_raw(data_dir)
        live_id = iid if iid and act in (
            "claim_voice", "claim_ambient", "release_voice", "release_ambient", "pause_voice", "mute_ambient"
        ) else ""
        pruned = _prune_expired(doc, ts, live_owner_id=live_id)
        changed = pruned
        granted = True

        v = doc["voice"]
        a = doc["ambient"]
        rc = doc["remoteCommands"]

        # Claims sent before Stop must not revive audio after an immediate reopen.
        stale = expected_stop_seq is not None and expected_stop_seq != rc["stopAllSeq"]
        if act == "set_panel_open" and panel_open is True and stale:
            granted = False
        elif act in ("claim_voice", "claim_ambient") and (
            not doc["panel"].get("open", True) or stale
        ):
            granted = False
        elif act == "claim_voice":
            if not iid:
                raise ValueError("instanceId is required for claim_voice")
            v["ownerId"] = iid
            v["playing"] = True
            v["conversationId"] = conversation_id or v.get("conversationId", "")
            v["conversationTitle"] = (conversation_title or v.get("conversationTitle", ""))[:80]
            v["updatedAt"] = ts
            changed = True

        elif act == "release_voice":
            if iid and v.get("ownerId") == iid:
                v["playing"] = False
                v["ownerId"] = ""
                changed = True

        elif act == "pause_voice":
            if v.get("playing") or v.get("ownerId"):
                v["playing"] = False
                v["ownerId"] = ""
            rc["pauseVoiceSeq"] = int(rc.get("pauseVoiceSeq") or 0) + 1
            changed = True

        elif act == "claim_ambient":
            if not iid:
                raise ValueError("instanceId is required for claim_ambient")
            live_other = bool(a.get("active") and a.get("ownerId") and a.get("ownerId") != iid)
            if if_unclaimed_only and (live_other or doc["panel"].get("quiet")):
                granted = False
            else:
                doc["panel"]["quiet"] = False
                a["ownerId"] = iid
                a["active"] = True
                a["conversationId"] = conversation_id or a.get("conversationId", "")
                a["conversationTitle"] = (conversation_title or a.get("conversationTitle", ""))[:80]
                a["scene"] = scene or a.get("scene", "")
                a["layerScene"] = layer_scene
                a["updatedAt"] = ts
                changed = True

        elif act == "release_ambient":
            if iid and a.get("ownerId") == iid:
                a["active"] = False
                a["ownerId"] = ""
                changed = True

        elif act == "mute_ambient":
            if a.get("active") or a.get("ownerId"):
                a["active"] = False
                a["ownerId"] = ""
            rc["muteAmbientSeq"] = int(rc.get("muteAmbientSeq") or 0) + 1
            changed = True

        elif act == "release_all":
            # A pagehide from a former owner may arrive after a handoff.
            if iid and iid in (v.get("ownerId"), a.get("ownerId")):
                if doc["panel"].get("tracked"):
                    _close_session(doc, ts)
                else:
                    if v.get("ownerId") == iid:
                        v.update(playing=False, ownerId="")
                    if a.get("ownerId") == iid:
                        a.update(active=False, ownerId="")
                changed = True

        elif act == "set_panel_open":
            target_open = True if panel_open is None else bool(panel_open)
            p = doc["panel"]
            if target_open:
                # Only an explicit user "Stop everywhere" keeps the reopened panel quiet;
                # passive tab-switch / grace-timeout sleep resumes ambient cleanly on reopen.
                keep_quiet = bool(p.get("userStopped"))
                p.update(
                    open=True,
                    quiet=keep_quiet,
                    userStopped=False,
                    updatedAt=ts,
                    lastActiveUiAt=ts,
                    activeInstanceId=iid,
                )
            else:
                _close_session(doc, ts, user_stopped=True)
            changed = True

        elif act == "media_next":
            rc["nextTrackSeq"] = int(rc.get("nextTrackSeq") or 0) + 1
            changed = True

        elif act == "media_prev":
            rc["prevTrackSeq"] = int(rc.get("prevTrackSeq") or 0) + 1
            changed = True

        elif act == "media_toggle":
            rc["toggleVoiceSeq"] = int(rc.get("toggleVoiceSeq") or 0) + 1
            changed = True

        elif act == "status":
            pass
        else:
            raise ValueError(f"Unsupported audio focus action: {action}")

        if changed:
            doc["seq"] = int(doc.get("seq") or 0) + 1
            atomic_write_text(data_dir / AUDIO_FOCUS_FILENAME, json.dumps(doc, ensure_ascii=False))
        return _public_snapshot(doc, ts, granted=granted)
