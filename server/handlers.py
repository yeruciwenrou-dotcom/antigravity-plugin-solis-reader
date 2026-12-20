"""Domain-grouped MCP tool call handlers and clean dispatch table."""

from __future__ import annotations

import base64
import hashlib
import json
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from adapters.antigravity import AntigravityAdapter
from assets_loader import load_scene_art, load_scene_audio
from core.audio_focus import handle_focus_action
from core.background_player import (
    get_background_state,
    stop_background_player,
    toggle_pause_background_player,
)
from core.bookmarks import clear_bookmark, save_bookmark
from core.exporter import export_reply_audio
from core.local_art import (
    ALLOWED_AUDIO_EXTS,
    list_local_artworks,
    load_local_art_audio,
    load_local_artwork,
)
from core.local_music import list_local_tracks, load_local_track
from core.notes import add_note, delete_note, load_note_sketch, query_reading_notes, update_note
from core.storage import (
    CacheIndex,
    get_public_config,
    load_config,
    read_latest_session,
    save_config,
)
from core.text_clean import clean_text_for_speech, split_text_chunks
from providers.local_say import _is_cjk_system_locale, is_local_tts_available
from providers.registry import synthesize_chunk
from state_builder import build_state_payload

_SUFFIXED_PUBLIC_TOOLS = frozenset({
    "open_voice_reader",
    "configure_voice_reader",
    "voice_reader_manage_cache",
    "get_reading_notes",
})


@dataclass(frozen=True)
class ToolContext:
    data_dir: Path
    cache_index: CacheIndex
    adapter: AntigravityAdapter
    plugin_root: Path
    display_name: str
    host_conversation_id: str = ""
    audio_config: dict[str, Any] | None = None
    cancelled: Callable[[], bool] | None = None


def _ok(structured: dict[str, Any], text: str = "ok") -> dict[str, Any]:
    return {"content": [{"type": "text", "text": text}], "structuredContent": structured}


def _pick_test_sample_text(
    cfg: dict[str, Any],
    eff_prov: str,
    overrides: dict[str, Any] | None = None,
) -> str:
    ov = overrides or {}
    ui_lang = str(ov.get("uiLanguage") or ov.get("language") or cfg.get("language") or "auto").strip().lower()
    en_sample = "Hello, your voice reader is connected and ready."
    zh_sample = "你好，语音朗读器已经连接成功，可以开始听读。"

    if eff_prov == "bailian":
        lang_hint = str(ov.get("languageHint") or cfg.get("bailianLanguageHint") or "").strip().lower()
        return en_sample if lang_hint == "en" else zh_sample

    if eff_prov in ("gemini", "openai_compat", "elevenlabs"):
        return en_sample

    # Local system voice: honor explicit voice choice first, then UI language / system locale.
    voice = str(ov.get("voice") if ov.get("voice") is not None else cfg.get("localVoice", "auto")).strip()
    if voice in ("Samantha", "Daniel", "en"):
        return en_sample
    if voice in ("Tingting", "Meijia", "Sinji", "zh", "cmn"):
        return zh_sample
    if ui_lang == "en":
        return en_sample
    if ui_lang == "zh":
        return zh_sample
    return zh_sample if _is_cjk_system_locale() else en_sample


# ---------------------------------------------------------------------------
# Public model-callable tools
# ---------------------------------------------------------------------------

def _source_token(ctx: ToolContext) -> str:
    """Match two host metadata envelopes without exposing a raw chat ID to the model."""
    cid = ctx.host_conversation_id.strip()
    return hashlib.sha256(("solis-reader:launch:" + cid).encode()).hexdigest() if cid else ""


def _handle_open_voice_reader(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    handle_focus_action(ctx.data_dir, "set_panel_open", "", panel_open=True)
    # Only echo explicit launch inputs. The panel fetches private state separately.
    state = {"displayName": ctx.display_name, "ready": True}
    state["initialText"] = str(args.get("text") or "").strip()
    state["initialTitle"] = str(args.get("title") or "").strip()
    state["initialAutoPlay"] = bool(args.get("autoPlay", False))
    if state["initialAutoPlay"] and not state["initialText"]:
        state["initialSourceToken"] = _source_token(ctx)
    state["initialOpenSettings"] = bool(args.get("openSettings", False))
    state["initialHighlightProvider"] = str(args.get("highlightProvider") or "").strip()
    return _ok(state, f"{ctx.display_name} panel is ready.")


def _handle_configure_voice_reader(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    action = str(args.get("action") or "status").strip().lower()
    if action == "apply":
        patch: dict[str, Any] = {}
        prov = str(args.get("provider") or "").strip()
        if prov:
            patch["provider"] = prov
        eff_prov = prov or str(load_config(ctx.data_dir).get("provider") or "local")

        model_key = {
            "gemini": "geminiModel",
            "elevenlabs": "elevenlabsModel",
            "openai_compat": "openaiModel",
            "bailian": "bailianModel",
        }.get(eff_prov)
        if args.get("model") is not None and model_key:
            patch[model_key] = str(args["model"]).strip()

        voice_key = {
            "gemini": "geminiVoice",
            "elevenlabs": "elevenlabsVoice",
            "openai_compat": "openaiVoice",
            "bailian": "bailianVoice",
        }.get(eff_prov, "localVoice")
        if args.get("voice") is not None:
            patch[voice_key] = str(args["voice"]).strip()

        if args.get("style") is not None and eff_prov == "gemini":
            patch["geminiStyle"] = str(args["style"]).strip()

        if args.get("baseUrl") is not None or args.get("listenMode") is not None or args.get("autoRead") is not None:
            raise ValueError(
                "Custom service URLs and Auto-read settings can only be changed directly in the Solis Reader panel Settings."
            )

        if args.get("openaiPreset") is not None:
            patch["openaiPreset"] = str(args["openaiPreset"]).strip()
        if args.get("rate") is not None:
            patch["rate"] = args["rate"]

        save_config(ctx.data_dir, patch)
        pub = get_public_config(ctx.data_dir)
        changed = {k: pub[k] for k in patch if k in pub and not k.endswith("Url")}
        changed["provider"] = pub["provider"]
        return _ok(
            {"ok": True, "config": changed},
            f"Updated {ctx.display_name} non-secret settings: provider={pub['provider']}.",
        )

    if action == "test_voice":
        if args.get("baseUrl") is not None:
            raise ValueError(
                "Custom service URLs cannot be supplied via model tool calls; configure them in the Solis Reader panel Settings."
            )
        cfg = ctx.audio_config or load_config(ctx.data_dir)
        eff_prov = str(args.get("provider") or cfg.get("provider") or "local").strip()
        overrides = {
            k: args[k]
            for k in ("provider", "model", "voice", "style", "languageHint", "rate")
            if k in args and args[k] is not None
        }
        sample = _pick_test_sample_text(cfg, eff_prov, overrides)
        res = synthesize_chunk(
            ctx.data_dir,
            sample,
            cache_index=ctx.cache_index,
            overrides=overrides,
            use_cache=False,
            config_snapshot=cfg,
        )
        return _ok(
            {
                "ok": True,
                "provider": res["provider"],
                "model": res["model"],
                "voice": res["voice"],
                "format": res["format"],
                "bytes": res["bytes"],
                "latencyMs": res["latencyMs"],
            },
            (
                f"Voice test succeeded: provider={res['provider']}, model={res['model']}, "
                f"voice={res['voice']}, format={res['format']}, latency={res['latencyMs']} ms."
            ),
        )

    pub = get_public_config(ctx.data_dir)
    status_payload = {
        "platform": sys.platform,
        "activeProvider": pub["provider"],
        "localTtsAvailable": is_local_tts_available(),
        "hasGeminiApiKey": pub["hasGeminiApiKey"],
        "geminiKeySource": pub["geminiKeySource"],
        "geminiModel": pub["geminiCustomModel"] or pub["geminiModel"],
        "geminiVoice": pub["geminiCustomVoice"] or pub["geminiVoice"],
        "geminiStyle": pub["geminiStyle"],
        "hasOpenaiApiKey": pub["hasOpenaiApiKey"],
        "openaiKeySource": pub["openaiKeySource"],
        "hasElevenlabsApiKey": pub["hasElevenlabsApiKey"],
        "elevenlabsKeySource": pub["elevenlabsKeySource"],
        "hasBailianApiKey": pub["hasBailianApiKey"],
        "bailianKeySource": pub["bailianKeySource"],
        "aiStudioKeyUrl": "https://aistudio.google.com/apikey",
        "aiStudioCreditsNote": "Check your account for rates, eligibility, limits and expiration dates.",
        "nextStepHint": "You can use a local voice. Enter any cloud key in Settings, never in chat.",
    }
    return _ok(status_payload, json.dumps(status_payload, ensure_ascii=False, indent=2))


def _public_cache_stats(index: CacheIndex) -> dict[str, Any]:
    stats = index.stats(force=True)
    stats.pop("cacheDir", None)
    return stats


def _handle_manage_cache(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    action = str(args.get("action") or "status").strip()
    if action == "clear_all":
        res = ctx.cache_index.clear()
        st = _public_cache_stats(ctx.cache_index)
        n = int(res["removedFiles"])
        unit = "clip" if n == 1 else "clips"
        msg = f"Cleared {n} local audio {unit} (freed {res['freedMb']} MB)."
        return _ok({**res, "cache": st}, msg)
    if action == "prune_days":
        days = max(1, int(args.get("olderThanDays") or 30))
        res = ctx.cache_index.clear(older_than_days=days)
        st = _public_cache_stats(ctx.cache_index)
        n = int(res["removedFiles"])
        rem = int(st["files"])
        msg = (
            f"Pruned {n} cached {'clip' if n == 1 else 'clips'} older than {days}d "
            f"(freed {res['freedMb']} MB); {rem} {'clip' if rem == 1 else 'clips'} ({st['totalMb']} MB) remaining."
        )
        return _ok({**res, "cache": st}, msg)
    st = _public_cache_stats(ctx.cache_index)
    n = int(st["files"])
    msg = (
        f"Local audio cache: {n} {'clip' if n == 1 else 'clips'}, {st['totalMb']} MB "
        f"(>7d: {st['olderThan7dFiles']}, >30d: {st['olderThan30dFiles']})"
    )
    return _ok({"cache": st}, msg)


def _handle_get_reading_notes(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cid = str(args.get("conversationId") or "").strip()
    if not cid and args.get("scope") != "all":
        cid = str(ctx.host_conversation_id or "").strip()
        if not cid:
            return _ok({"notes": [], "totalCount": 0, "hasMore": False, "nextOffset": 0},
                       "Select a conversation or specify its ID. Use scope=all only for an explicit cross-chat search.")
    mid = str(args.get("messageId") or "").strip()
    st = str(args.get("status") or "").strip()
    order = str(args.get("sortOrder") or "newest").strip()
    q = str(args.get("query") or "").strip()
    lim = int(args.get("limit") or 20)
    res = query_reading_notes(
        ctx.data_dir,
        conversation_id=cid,
        message_id=mid,
        status=st,
        sort_order=order,
        query=q,
        limit=lim,
        offset=int(args.get("offset") or 0),
    )
    for note in res["notes"]:
        if not note.get("includePrev"):
            note.pop("prevContext", None)
    return _ok({k: res[k] for k in ("notes", "totalCount", "hasMore", "nextOffset")}, res["markdownSummary"])


# ---------------------------------------------------------------------------
# App-only state, conversations, TTS & settings handlers
# ---------------------------------------------------------------------------

def _handle_vr_get_state(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    state = build_state_payload(
        data_dir=ctx.data_dir,
        cache_index=ctx.cache_index,
        adapter=ctx.adapter,
        plugin_root=ctx.plugin_root,
        display_name=ctx.display_name,
        conversation_id=args.get("conversationId"),
        host_conversation_id=ctx.host_conversation_id,
        conv_offset=int(args.get("convOffset") or 0),
        conv_limit=int(args.get("convLimit") or 30),
        conv_query=str(args.get("convQuery") or ""),
        msg_offset=int(args.get("msgOffset") or 0),
        msg_limit=int(args.get("msgLimit") or 30),
        selected_message_id=str(args.get("selectedMessageId") or ""),
        known_revision=str(args.get("knownRevision") or ""),
        include_catalogs=bool(args.get("includeCatalogs", False)),
        instance_id=str(args.get("instanceId") or ""),
        local_voice_active=bool(args.get("localVoiceActive", False)),
        local_ambient_active=bool(args.get("localAmbientActive", False)),
        ui_visible=bool(args.get("uiVisible", False)),
        track_presence=bool(args.get("trackPresence", False)),
        local_conv_title=str(args.get("localConversationTitle") or ""),
        local_scene=str(args.get("localScene") or ""),
        local_layer_scene=str(args.get("localLayerScene") or ""),
    )
    if ctx.host_conversation_id and state.get("selectedConversationId") == ctx.host_conversation_id:
        state["hostSourceToken"] = _source_token(ctx)
    return _ok(state)


def _handle_vr_list_conversations(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    latest = read_latest_session(ctx.data_dir)
    pinned = str(args.get("pinnedId") or ctx.host_conversation_id or latest.get("conversationId") or "")
    page = ctx.adapter.list_conversations_page(
        ctx.data_dir,
        offset=int(args.get("offset") or 0),
        limit=int(args.get("limit") or 30),
        query=str(args.get("query") or ""),
        pinned_id=pinned,
    )
    return _ok(page)


def _handle_vr_load_messages(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    conv_id = str(args.get("conversationId") or "").strip()
    page = ctx.adapter.load_messages_page(
        conv_id,
        offset=int(args.get("offset") or 0),
        limit=int(args.get("limit") or 30),
        clean_markdown=bool(cfg.get("cleanMarkdown", True)),
        skip_code_blocks=bool(cfg.get("skipCodeBlocks", True)),
        cfg=cfg,
        cache_index=ctx.cache_index,
        include_newest_text=False,
        data_dir=ctx.data_dir,
    )
    return _ok(page)


def _handle_vr_get_message(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    conv_id = str(args.get("conversationId") or "").strip()
    msg_id = str(args.get("messageId") or "").strip()
    detail = ctx.adapter.get_message_detail(
        conv_id,
        msg_id,
        clean_markdown=bool(cfg.get("cleanMarkdown", True)),
        skip_code_blocks=bool(cfg.get("skipCodeBlocks", True)),
        cfg=cfg,
        cache_index=ctx.cache_index,
        data_dir=ctx.data_dir,
    )
    if detail is None:
        raise ValueError(f"Could not locate reply: {msg_id}")
    return _ok({"message": detail})


def _handle_vr_prepare_text(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    raw = str(args.get("text") or "")
    clean_md = bool(args["cleanMarkdown"]) if "cleanMarkdown" in args else bool(cfg.get("cleanMarkdown", True))
    skip_code = bool(args["skipCodeBlocks"]) if "skipCodeBlocks" in args else bool(cfg.get("skipCodeBlocks", True))
    cleaned = clean_text_for_speech(raw, clean_markdown=clean_md, skip_code_blocks=skip_code)
    chunks = split_text_chunks(cleaned)
    return _ok({"cleanText": cleaned, "chunks": chunks, "totalChars": len(cleaned)}, f"{len(chunks)} chunks")


def _handle_vr_synthesize_chunk(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    text = str(args.get("text") or "").strip()
    overrides = {
        k: args[k]
        for k in ("provider", "model", "voice", "customVoice", "languageHint", "rate")
        if k in args and args[k] is not None
    }
    res = synthesize_chunk(
        ctx.data_dir,
        text,
        cache_index=ctx.cache_index,
        overrides=overrides,
        use_cache=True,
        config_snapshot=ctx.audio_config,
    )
    b64 = base64.b64encode(res["audioBytes"]).decode("ascii")
    return _ok({
        "audioDataUri": f"data:{res['mimeType']};base64,{b64}",
        "mimeType": res["mimeType"],
        "cached": res["cached"],
        "bytes": res["bytes"],
        "provider": res["provider"],
        "model": res["model"],
        "voice": res["voice"],
        "usage": res["usage"],
        "latencyMs": res["latencyMs"],
        "cache": ctx.cache_index.stats(),
    })


def _handle_vr_save_settings(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    patch = dict(args)
    if "provider" in patch:
        # Older panels could submit credentials from a hidden provider tab.
        provider = patch["provider"]
        active = "openai" if provider == "openai_compat" else provider
        for prefix in ("gemini", "openai", "bailian", "elevenlabs"):
            if active != prefix:
                patch.pop(prefix + "ApiKey", None)
                patch.pop(prefix + "BaseUrl", None)
    save_config(ctx.data_dir, patch)
    if patch.get("autoRead") is False or patch.get("listenMode") == "report":
        stop_background_player(ctx.data_dir)
    pub = get_public_config(ctx.data_dir)
    sc_out: dict[str, Any] = {"config": pub}
    if "customArtDir" in args:
        sc_out["localArt"] = list_local_artworks(str(pub.get("customArtDir") or ""))
    if "musicDir" in args:
        sc_out["localMusic"] = list_local_tracks(str(pub.get("musicDir") or ""))
    return _ok(sc_out, "saved")


def _handle_vr_test_connection(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    overrides = {
        k: args[k]
        for k in (
            "provider", "model", "customModel", "voice", "customVoice",
            "style", "languageHint", "baseUrl", "apiKey", "rate", "language", "uiLanguage",
        )
        if k in args and args[k] is not None
    }
    cfg = ctx.audio_config or load_config(ctx.data_dir)
    eff_p = str(overrides.get("provider") or cfg.get("provider") or "local").strip()
    sample_text = _pick_test_sample_text(cfg, eff_p, overrides)
    res = synthesize_chunk(
        ctx.data_dir,
        sample_text,
        cache_index=ctx.cache_index,
        overrides=overrides,
        use_cache=False,
        config_snapshot=cfg,
    )
    b64 = base64.b64encode(res["audioBytes"]).decode("ascii")
    return _ok({
        "audioDataUri": f"data:{res['mimeType']};base64,{b64}",
        "provider": res["provider"],
        "model": res["model"],
        "voice": res["voice"],
        "usage": res["usage"],
        "latencyMs": res["latencyMs"],
    })


# ---------------------------------------------------------------------------
# Local media, scene assets, background player, focus & companion handlers
# ---------------------------------------------------------------------------

def _handle_vr_list_local_music(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    target_dir = str(args.get("musicDir") if "musicDir" in args else cfg.get("musicDir") or "")
    return _ok(list_local_tracks(target_dir))


def _handle_vr_load_local_track(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    return _ok(load_local_track(str(cfg.get("musicDir") or ""), str(args.get("filename") or "")))


def _handle_vr_list_local_art(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    target_dir = str(args.get("customArtDir") if "customArtDir" in args else cfg.get("customArtDir") or "")
    return _ok(list_local_artworks(target_dir))


def _handle_vr_load_local_art(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    fname = str(args.get("filename") or "")
    ext = Path(fname.strip()).suffix.lower() if fname.strip() else ""
    if str(args.get("kind") or "").strip().lower() == "audio" or ext in ALLOWED_AUDIO_EXTS:
        return _ok(load_local_art_audio(str(cfg.get("customArtDir") or ""), fname))
    return _ok(load_local_artwork(str(cfg.get("customArtDir") or ""), fname, thumb=bool(args.get("thumb", False)),
                                  part=args.get("part", 0), revision=str(args.get("revision") or "")))


def _handle_vr_load_local_art_audio(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config(ctx.data_dir)
    return _ok(load_local_art_audio(str(cfg.get("customArtDir") or ""), str(args.get("filename") or "")))


def _handle_vr_get_scene_art(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(load_scene_art(ctx.plugin_root, str(args.get("scene") or "")))


def _handle_vr_get_scene_audio(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(load_scene_audio(ctx.plugin_root, str(args.get("scene") or "")))


def _handle_vr_pause_background(ctx: ToolContext, _args: dict[str, Any]) -> dict[str, Any]:
    bg = toggle_pause_background_player(ctx.data_dir)
    return _ok(
        {"backgroundPlaying": bool(bg.get("active")), "backgroundState": bg},
        "paused" if bg.get("paused") else "playing",
    )


def _handle_vr_stop_background(ctx: ToolContext, _args: dict[str, Any]) -> dict[str, Any]:
    stopped = stop_background_player(ctx.data_dir)
    bg = get_background_state(ctx.data_dir)
    return _ok(
        {"stopped": stopped, "backgroundPlaying": bool(bg.get("active")), "backgroundState": bg},
        "stopped" if stopped else "idle",
    )


def _handle_vr_clear_cache(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    days = args.get("olderThanDays")
    res = ctx.cache_index.clear(older_than_days=int(days) if days is not None else None)
    return _ok({**res, "cache": ctx.cache_index.stats(force=True)}, "cleared")


def _handle_vr_audio_focus(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    act = str(args.get("action") or "status").strip().lower()
    res = handle_focus_action(
        ctx.data_dir,
        act,
        str(args.get("instanceId") or ""),
        conversation_id=str(args.get("conversationId") or ctx.host_conversation_id or ""),
        conversation_title=str(args.get("conversationTitle") or ""),
        scene=str(args.get("scene") or ""),
        layer_scene=str(args.get("layerScene") or ""),
        if_unclaimed_only=bool(args.get("ifUnclaimedOnly", False)),
        panel_open=args.get("panelOpen") if "panelOpen" in args else None,
        expected_stop_seq=args.get("expectedStopSeq"),
    )
    if act == "mute_ambient":
        save_config(ctx.data_dir, {"companionActive": False, "scenicMuted": True})
    elif (act == "claim_voice" and res["granted"]) or not res["panel"]["open"]:
        stop_background_player(ctx.data_dir)
    return _ok({"audioFocus": res, "granted": bool(res.get("granted", True))})


# ---------------------------------------------------------------------------
# Bookmarks, reading notes & audio export handlers
# ---------------------------------------------------------------------------

def _handle_vr_save_bookmark(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(save_bookmark(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ""),
        message_id=str(args.get("messageId") or ""),
        chunk_index=int(args.get("chunkIndex") or 0),
        chunk_offset_sec=float(args.get("chunkOffsetSec") or 0.0),
        global_elapsed_sec=float(args.get("globalElapsedSec") or 0.0),
        total_duration_sec=float(args.get("totalDurationSec") or 0.0),
        chunk_hash=str(args.get("chunkHash") or ""),
        finished=bool(args.get("finished", False)),
    ))


def _handle_vr_clear_bookmark(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(clear_bookmark(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ""),
        message_id=str(args.get("messageId") or ""),
    ))


def _handle_vr_list_notes(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    res = query_reading_notes(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ""),
        message_id=str(args.get("messageId") or ""),
        status=str(args.get("status") or ""),
        sort_order=str(args.get("sortOrder") or "newest"),
        query=str(args.get("query") or ""),
        limit=int(args.get("limit") or 40),
        offset=int(args.get("offset") or 0),
    )
    return _ok({k: res[k] for k in ("notes", "totalCount", "hasMore", "nextOffset")})


def _handle_vr_add_note(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(add_note(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ctx.host_conversation_id or "__paste__"),
        conversation_title=str(args.get("conversationTitle") or ""),
        message_id=str(args.get("messageId") or ""),
        message_index=int(args.get("messageIndex") or 0),
        quote=str(args.get("quote") or ""),
        raw_excerpt=str(args.get("rawExcerpt") or ""),
        sketch_png=args.get("sketchPng") or "",
        prev_context=str(args.get("prevContext") or ""),
        include_prev=bool(args.get("includePrev", False)),
        comment=str(args.get("comment") or ""),
        intent=str(args.get("intent") or ""),
        status=str(args.get("status") or "open"),
        tags=list(args.get("tags") or []),
        chunk_index=int(args.get("chunkIndex") or 0),
        chunk_text=str(args.get("chunkText") or ""),
        chunk_hash=str(args.get("chunkHash") or ""),
        offset_sec=float(args.get("offsetSec") or 0.0),
        char_start=int(args.get("charStart") or 0),
        char_end=int(args.get("charEnd") or 0),
        ratio=float(args.get("ratio") or 0.0),
    ))


def _handle_vr_update_note(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(update_note(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ""),
        note_id=str(args.get("noteId") or ""),
        comment=args.get("comment") if "comment" in args else None,
        include_prev=args.get("includePrev") if "includePrev" in args else None,
        intent=args.get("intent") if "intent" in args else None,
        status=args.get("status") if "status" in args else None,
        tags=list(args["tags"]) if "tags" in args and args["tags"] is not None else None,
        sketch_png=str(args.get("sketchPng") or "") if "sketchPng" in args else None,
    ))


def _handle_vr_read_note_sketch(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(load_note_sketch(
        ctx.data_dir,
        str(args.get("conversationId") or ""),
        str(args.get("noteId") or ""),
    ))


def _handle_vr_delete_note(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(delete_note(
        ctx.data_dir,
        conversation_id=str(args.get("conversationId") or ""),
        note_id=str(args.get("noteId") or ""),
    ))


def _handle_vr_export_audio(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    return _ok(export_reply_audio(
        ctx.data_dir,
        text=str(args.get("text") or ""),
        title=str(args.get("title") or ""),
        message_index=int(args.get("messageIndex") or 0),
        already_clean=bool(args.get("alreadyClean", True)),
        confirmation=str(args.get("confirmation") or ""),
        synthesize_missing=bool(args.get("synthesizeMissing", False)),
        allow_partial=bool(args.get("allowPartial", False)),
        export_dir=str(args.get("exportDir") or ""),
        config_snapshot=ctx.audio_config,
        cancelled=ctx.cancelled,
        cache_index=ctx.cache_index,
    ))


TOOL_HANDLERS: dict[str, Callable[[ToolContext, dict[str, Any]], dict[str, Any]]] = {
    "open_voice_reader": _handle_open_voice_reader,
    "configure_voice_reader": _handle_configure_voice_reader,
    "voice_reader_manage_cache": _handle_manage_cache,
    "get_reading_notes": _handle_get_reading_notes,
    "vr_get_state": _handle_vr_get_state,
    "vr_list_conversations": _handle_vr_list_conversations,
    "vr_load_messages": _handle_vr_load_messages,
    "vr_get_message": _handle_vr_get_message,
    "vr_prepare_text": _handle_vr_prepare_text,
    "vr_synthesize_chunk": _handle_vr_synthesize_chunk,
    "vr_save_settings": _handle_vr_save_settings,
    "vr_test_connection": _handle_vr_test_connection,
    "vr_list_local_music": _handle_vr_list_local_music,
    "vr_load_local_track": _handle_vr_load_local_track,
    "vr_list_local_art": _handle_vr_list_local_art,
    "vr_load_local_art": _handle_vr_load_local_art,
    "vr_load_local_art_audio": _handle_vr_load_local_art_audio,
    "vr_get_scene_art": _handle_vr_get_scene_art,
    "vr_get_scene_audio": _handle_vr_get_scene_audio,
    "vr_pause_background": _handle_vr_pause_background,
    "vr_stop_background": _handle_vr_stop_background,
    "vr_clear_cache": _handle_vr_clear_cache,
    "vr_audio_focus": _handle_vr_audio_focus,
    "vr_save_bookmark": _handle_vr_save_bookmark,
    "vr_clear_bookmark": _handle_vr_clear_bookmark,
    "vr_list_notes": _handle_vr_list_notes,
    "vr_add_note": _handle_vr_add_note,
    "vr_update_note": _handle_vr_update_note,
    "vr_read_note_sketch": _handle_vr_read_note_sketch,
    "vr_delete_note": _handle_vr_delete_note,
    "vr_export_audio": _handle_vr_export_audio,
}


def dispatch_tool_call(
    name: str,
    args: dict[str, Any],
    *,
    ctx: ToolContext,
    tool_suffix: str = "",
) -> dict[str, Any]:
    if tool_suffix and name.endswith(tool_suffix):
        base_name = name[: -len(tool_suffix)]
        if base_name in _SUFFIXED_PUBLIC_TOOLS:
            name = base_name
    handler = TOOL_HANDLERS.get(name)
    if handler is None:
        raise ValueError(f"Unknown tool: {name}")
    return handler(ctx, args)
