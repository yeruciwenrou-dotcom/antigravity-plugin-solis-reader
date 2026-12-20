"""State hydration & ultra-fast revision short-circuit builder for vr_get_state."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from adapters.antigravity import AntigravityAdapter
from assets_loader import available_scene_arts
from core.audio_focus import (
    focus_revision_token,
    get_audio_focus,
    heartbeat_focus,
)
from core.background_player import get_background_state, stop_background_player
from core.bookmarks import get_conversation_bookmarks
from core.local_art import list_local_artworks
from core.local_music import list_local_tracks
from core.notes import load_conversation_notes, note_revision
from core.storage import (
    CacheIndex,
    get_public_config,
    load_config,
    read_latest_session,
)
from providers.registry import get_catalogs


def build_state_payload(
    *,
    data_dir: Path,
    cache_index: CacheIndex,
    adapter: AntigravityAdapter,
    plugin_root: Path,
    display_name: str,
    conversation_id: str | None = None,
    host_conversation_id: str = "",
    conv_offset: int = 0,
    conv_limit: int = 30,
    conv_query: str = "",
    msg_offset: int = 0,
    msg_limit: int = 30,
    selected_message_id: str = "",
    known_revision: str = "",
    include_catalogs: bool = True,
    instance_id: str = "",
    local_voice_active: bool = False,
    local_ambient_active: bool = False,
    ui_visible: bool = False,
    track_presence: bool = False,
    local_conv_title: str = "",
    local_scene: str = "",
    local_layer_scene: str = "",
) -> dict[str, Any]:
    latest = read_latest_session(data_dir)
    latest_id = str(latest.get("conversationId") or "").strip()
    host_id = host_conversation_id.strip()
    bound_id = host_id or latest_id
    manual_id = (conversation_id or "").strip()
    can_short_circuit = bool(known_revision and conv_offset == 0 and msg_offset == 0 and not conv_query)

    # Ultra-fast short-circuit path: avoid loading/masking config or sorting all N conversations
    # unless the lightweight revision hash actually differs from `known_revision`.
    conv_page: dict[str, Any] | None = None
    if can_short_circuit:
        conv_total, newest_conv_id = adapter.get_quick_conv_summary(
            data_dir, pinned_id=bound_id, allow_ttl=True
        )
        if manual_id:
            selected_id, match_source = manual_id, "manual"
        elif host_id:
            selected_id, match_source = host_id, "host_meta"
        elif latest_id:
            selected_id, match_source = latest_id, "latest_hook"
        elif newest_conv_id:
            selected_id, match_source = newest_conv_id, "newest_file"
        else:
            selected_id, match_source = "", "none"
    else:
        conv_page = adapter.list_conversations_page(
            data_dir,
            offset=conv_offset,
            limit=conv_limit,
            query=conv_query,
            pinned_id=bound_id,
            allow_ttl=False,
        )
        conv_total = conv_page["totalCount"]
        convs_preview = conv_page["items"]
        if manual_id:
            selected_id, match_source = manual_id, "manual"
        elif host_id:
            selected_id, match_source = host_id, "host_meta"
        elif latest_id:
            selected_id, match_source = latest_id, "latest_hook"
        elif convs_preview:
            selected_id, match_source = convs_preview[0]["conversationId"], "newest_file"
        else:
            selected_id, match_source = "", "none"

    bg = get_background_state(data_dir)
    cstats = cache_index.stats()
    if instance_id.strip():
        focus = heartbeat_focus(
            data_dir,
            instance_id,
            voice_active=local_voice_active,
            ambient_active=local_ambient_active,
            ui_visible=ui_visible,
            track_presence=track_presence,
            conversation_id=selected_id,
            conversation_title=local_conv_title,
            scene=local_scene,
            layer_scene=local_layer_scene,
        )
    else:
        focus = get_audio_focus(data_dir)

    if not focus["panel"]["open"] and bg.get("active"):
        stop_background_player(data_dir)
        bg = get_background_state(data_dir)

    quick_top_id, quick_conv_rev = (
        adapter.get_conversation_quick_rev(selected_id, data_dir=data_dir)
        if selected_id
        else ("", "")
    )
    rev = adapter.compute_revision(
        data_dir,
        bound_id=bound_id,
        selected_id=selected_id,
        bg_state=bg,
        conv_total=conv_total,
        conv_top_id=quick_top_id,
        conv_rev=quick_conv_rev,
        cache_files=int(cstats.get("files", 0)),
        focus_token=f"{focus_revision_token(focus)}:{note_revision(data_dir, selected_id)}",
    )

    if can_short_circuit and known_revision == rev:
        return {
            "unchanged": True,
            "revision": rev,
            "boundConversationId": bound_id,
            "selectedConversationId": selected_id,
            "audioFocus": focus,
        }

    # Revision changed (or full hydration requested): now load config, conv list, messages, notes
    cfg = load_config(data_dir)
    pub_cfg = get_public_config(data_dir)
    if conv_page is None:
        conv_page = adapter.list_conversations_page(
            data_dir,
            offset=conv_offset,
            limit=conv_limit,
            query=conv_query,
            pinned_id=bound_id,
            allow_ttl=True,
        )
    convs = conv_page["items"]

    want_ids = {selected_message_id.strip()} if selected_message_id.strip() else set()
    msg_page = (
        adapter.load_messages_page(
            selected_id,
            offset=msg_offset,
            limit=msg_limit,
            clean_markdown=bool(cfg.get("cleanMarkdown", True)),
            skip_code_blocks=bool(cfg.get("skipCodeBlocks", True)),
            cfg=cfg,
            cache_index=cache_index,
            include_full_text_ids=want_ids,
            include_newest_text=(msg_offset == 0),
            data_dir=data_dir,
        )
        if selected_id
        else {
            "items": [],
            "totalCount": 0,
            "offset": 0,
            "limit": msg_limit,
            "hasMore": False,
            "convRevision": "",
        }
    )
    top_msg_id = msg_page["items"][0]["id"] if msg_page["items"] else quick_top_id
    if top_msg_id != quick_top_id or msg_page["convRevision"] != quick_conv_rev or conv_page["totalCount"] != conv_total:
        rev = adapter.compute_revision(
            data_dir,
            bound_id=bound_id,
            selected_id=selected_id,
            bg_state=bg,
            conv_total=conv_page["totalCount"],
            conv_top_id=top_msg_id,
            conv_rev=msg_page["convRevision"],
            cache_files=int(cstats.get("files", 0)),
            focus_token=f"{focus_revision_token(focus)}:{note_revision(data_dir, selected_id)}",
        )

    # Single read for notes; isolate a damaged notebook file so it never bricks the Reader UI
    notes_error = ""
    if selected_id:
        try:
            all_notes = load_conversation_notes(data_dir, selected_id)
        except ValueError as exc:
            all_notes = []
            notes_error = str(exc)
    else:
        all_notes = []

    payload: dict[str, Any] = {
        "unchanged": False,
        "revision": rev,
        "displayName": display_name,
        "config": pub_cfg,
        "conversations": convs,
        "conversationsTotal": conv_page["totalCount"],
        "conversationsHasMore": conv_page["hasMore"],
        "conversationsOffset": conv_page["offset"],
        "boundConversationId": bound_id,
        "hostConversationId": host_id,
        "matchSource": match_source,
        "selectedConversationId": selected_id,
        "messages": msg_page["items"],
        "messagesTotal": msg_page["totalCount"],
        "messagesHasMore": msg_page["hasMore"],
        "messagesOffset": msg_page["offset"],
        "backgroundPlaying": bool(bg.get("active")),
        "backgroundState": bg,
        "cache": cstats,
        "availableSceneArts": available_scene_arts(plugin_root),
        "localArt": list_local_artworks(str(cfg.get("customArtDir") or "")),
        "localMusic": list_local_tracks(str(cfg.get("musicDir") or "")),
        "bookmarks": get_conversation_bookmarks(data_dir, selected_id),
        "supportsNoteSketches": True,
        "notesCount": len(all_notes),
        "notes": all_notes,
        "audioFocus": focus,
    }
    if include_catalogs:
        payload["catalogs"] = get_catalogs()
    return payload
