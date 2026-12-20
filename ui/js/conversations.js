// Reply/conversation navigation, syncPlayerUI, infinite pagination & race-safe state hydration.

function updateCacheDisplay(cache) {
  if (!cache) return;
  state.cache = cache;
  el.cacheSummary.textContent = t("cacheSummary", { files: cache.files, mb: cache.totalMb });
}

function isActivelyListening() {
  return (
    playback.activeMessageId !== null &&
    playback.activeMessageId !== "__paste__" &&
    !isStoryMessageId(playback.activeMessageId) &&
    !playback.finished &&
    (!el.audioEl.paused || playback.synthesizing || playback.transitioning)
  );
}

function getCurrentReplyIndex() {
  if (!state.messages.length) return -1;
  const activeId = (playback.activeMessageId && playback.activeMessageId !== "__paste__" && !isStoryMessageId(playback.activeMessageId))
    ? playback.activeMessageId
    : state.selectedMessageId;
  if (activeId) {
    const idx = state.messages.findIndex((m) => m.id === activeId);
    if (idx >= 0) return idx;
  }
  return 0;
}

function updateReplyNav() {
  const loaded = state.messages.length;
  const total = Math.max(loaded, state.messagesTotal || 0);
  if (state.pasteMode || loaded === 0) {
    el.replyNav.hidden = true;
    return;
  }
  el.replyNav.hidden = false;
  const idx = getCurrentReplyIndex();
  const msg = state.messages[idx];
  const chrono = msg?.chronoIndex || Math.max(1, total - idx);
  el.replyPosBtn.textContent = total > 1 ? t("replyPosShort", { n: chrono, total }) : t("replyPosFirst");
  el.replyPosBtn.title = t("replyPosHover", { n: chrono, total });
  el.prevReplyBtn.disabled = (idx >= loaded - 1) && !state.messagesHasMore;
  el.nextReplyBtn.disabled = idx <= 0;
}

async function ensureMessageFullText(msg) {
  if (!msg) return "";
  if (msg.rawText) state.messageRawTextCache.set(msg.id, msg.rawText);
  if (msg.cleanText && msg.hasFullText) {
    state.messageTextCache.set(msg.id, msg.cleanText);
    return msg.cleanText;
  }
  if (state.messageTextCache.has(msg.id)) {
    msg.cleanText = state.messageTextCache.get(msg.id);
    if (state.messageRawTextCache.has(msg.id)) msg.rawText = state.messageRawTextCache.get(msg.id);
    msg.hasFullText = true;
    return msg.cleanText;
  }
  const convId = state.selectedConversationId;
  if (!convId) throw new Error(isEn() ? "Select a conversation first." : "请先选择对话。");
  const res = await callTool("vr_get_message", { conversationId: convId, messageId: msg.id });
  const detail = res?.message;
  if (convId !== state.selectedConversationId) return "";
  if (detail?.cleanText && detail.id === msg.id) {
    msg.cleanText = detail.cleanText;
    if (detail.rawText) {
      msg.rawText = detail.rawText;
      state.messageRawTextCache.set(msg.id, detail.rawText);
    }
    msg.hasFullText = true;
    msg.cached = detail.cached;
    msg.cacheState = detail.cacheState;
    state.messageTextCache.set(msg.id, detail.cleanText);
    return detail.cleanText;
  }
  throw new Error(isEn() ? "Full reply unavailable. Try again." : "暂时无法读取完整回复，请重试。");
}

async function loadMoreMessages() {
  if (!state.messagesHasMore || !state.selectedConversationId) return false;
  el.loadMoreMsgsBtn.disabled = true;
  el.loadMoreMsgsBtn.textContent = t("loading");
  const reqSeq = ++state.stateReqSeq;
  const targetConv = state.selectedConversationId;
  try {
    const page = await callTool("vr_load_messages", {
      conversationId: targetConv,
      offset: state.messages.length,
      limit: 30,
    });
    if (reqSeq < state.latestAppliedSeq || targetConv !== state.selectedConversationId) return false;
    state.latestAppliedSeq = reqSeq;
    const seen = new Set(state.messages.map((m) => m.id));
    for (const item of page.items || []) {
      if (!seen.has(item.id)) {
        if (item.cleanText) state.messageTextCache.set(item.id, item.cleanText);
        if (item.rawText) state.messageRawTextCache.set(item.id, item.rawText);
        state.messages.push(item);
        seen.add(item.id);
      }
    }
    state.messagesTotal = Number(page.totalCount ?? state.messages.length);
    state.messagesHasMore = Boolean(page.hasMore);
    renderStream(true);
    syncPlayerUI();
    return true;
  } catch (err) {
    showToast(String(err.message || err), "error");
    return false;
  } finally {
    el.loadMoreMsgsBtn.disabled = false;
  }
}

async function stepReply(deltaIndex, { autoPlay = null } = {}) {
  if (state.pasteMode || !state.messages.length) return;
  const curIdx = getCurrentReplyIndex();
  let nextIdx = curIdx + deltaIndex;
  if (nextIdx >= state.messages.length && state.messagesHasMore) {
    const ok = await loadMoreMessages();
    if (!ok) return;
  }
  if (nextIdx < 0 || nextIdx >= state.messages.length) {
    showToast(nextIdx < 0 ? t("toastNewestReply") : t("toastOldestReply"), "info", 1300);
    return;
  }
  const target = state.messages[nextIdx];
  const wasPlaying = autoPlay !== null ? Boolean(autoPlay) : isActivelyListening();
  state.selectedMessageId = target.id;
  try {
    const requestSession = playback.sessionId;
    const text = await ensureMessageFullText(target);
    if (requestSession !== playback.sessionId) return;
    if (state.selectedMessageId !== target.id) return;
    if (wasPlaying) {
      startPlayback(text, target.id, true);
    } else {
      resetLocalSession();
      renderStream(true);
      syncPlayerUI();
    }
    if (state.space === "read" && el.lyricsStage) {
      el.lyricsStage.scrollTop = 0;
      el.lyricsStage.classList.remove("is-page-turning");
      void el.lyricsStage.offsetWidth;
      el.lyricsStage.classList.add("is-page-turning");
    }
    if (state.space === "scenic") {
      const total = Math.max(state.messages.length, state.messagesTotal || 0);
      const chrono = target.chronoIndex || Math.max(1, total - nextIdx);
      const snippet = [...stripMarkdownMarkers(target.preview || text || "")].slice(0, 18).join("");
      showToast(t("toastReplyStepSnippet", { n: chrono, total, snippet: snippet || t("switchedDefault") }), "info", 1400);
    }
    if (!el.notesSheet.hidden && state.notesScope === "draft") {
      fetchNotesList();
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

function handleStepAction(dir, { alternate = false } = {}) {
  const useSeek = alternate ? (state.stepControlMode !== "seek") : (state.stepControlMode === "seek");
  if (useSeek) {
    if (playback.activeMessageId !== null && playback.chunks.length && !playback.synthesizing) {
      seekGlobalTo(getGlobalElapsed() + (dir > 0 ? 15 : -15));
      if (state.space === "scenic") showToast(dir > 0 ? t("toastSeekFwd") : t("toastSeekBack"), "info", 900);
    }
    return;
  }
  // Chronological step: dir > 0 = newer reply (index - 1); dir < 0 = older reply (index + 1)
  stepReply(dir > 0 ? -1 : +1);
}

function syncPasteEditor() {
  const pasteText = el.pasteInput.value.trim();
  const pasteMetrics = analyzeSpeechMetrics(pasteText);
  el.pasteCount.textContent = pasteMetrics.lang === "en" && pasteMetrics.latinWords > 0
    ? t("unitWords", { n: pasteMetrics.latinWords })
    : t("unitChars", { n: [...pasteText].length });
  el.pasteClearBtn.disabled = !pasteText;
  el.pastePlayBtn.disabled = !pasteText;

  document.getElementById("pasteReadBtn").disabled = !pasteText;
  const provider = state.config?.provider || "local";
  const providerLabels = {
    gemini: "Gemini",
    openai_compat: "OpenAI",
    elevenlabs: "ElevenLabs",
    bailian: isEn() ? "Bailian" : "阿里百炼",
  };
  const providerName = providerLabels[provider] || provider;
  document.getElementById("pastePrivacy").textContent = provider === "local"
    ? (isEn() ? "Read aloud with a voice on this device." : "使用本机声音朗读。")
    : (isEn() ? "Reading aloud sends text to " + providerName + "." : "朗读时将文本发送至 " + providerName + "。");
}

function syncPlayerUI() {
  const hasSession = playback.activeMessageId !== null;
  const local = hasSession && playback.currentIndex >= 0;
  const busy = hasSession && playback.synthesizing;
  const playing = local && !busy && !playback.finished && !el.audioEl.paused;

  syncSharedPlayButton();
  el.heroPlayBtn.classList.toggle("loading", busy);
  syncScenicFocusUI();
  syncMediaSession();

  el.rewindBtn.disabled = !local || busy;
  el.forwardBtn.disabled = !local || busy;

  const newer = hasNewerReplyThanActive();
  if (newer && state.messages[0]) {
    const preview = stripMarkdownMarkers(state.messages[0].title) || readingTitle(getMessageCleanText(state.messages[0]));
    el.newReplyPreview.textContent = t("newReplyPrefix") + [...preview].slice(0, 16).join("") + (preview.length > 16 ? "…" : "");
    el.newReplyWrap.hidden = false;
  } else {
    el.newReplyWrap.hidden = true;
  }

  const totalMsgs = Math.max(state.messages.length, state.messagesTotal || 0);
  el.replyCount.textContent = String(totalMsgs);
  if (!el.pasteSheet.hidden) syncPasteEditor();

  el.loadMoreMsgsWrap.hidden = !state.messagesHasMore;
  if (state.messagesHasMore) {
    el.loadMoreMsgsBtn.textContent = t("loadMoreMsgsProgress", { shown: state.messages.length, total: totalMsgs });
  }

  updateReplyNav();
  updateTimelineUI();
  renderLyrics();
  if (state.view === "player" && playing) startAuraLoop();
}

// ── Conversation Switcher (Search + Infinite Pagination) ──

function openConvSheet() {
  closeEngineMenu();
  closeSceneSheet();
  closeArtPlaque();
  closeNotesSheet();
  closeSelectionPopover();
  el.convBackdrop.hidden = false;
  el.convSheet.hidden = false;
  el.convTriggerBtn.classList.add("on");
  renderConversations(true);
  setTimeout(() => el.convSearchInput.focus(), 40);
}

function closeConvSheet() {
  el.convBackdrop.hidden = true;
  el.convSheet.hidden = true;
  el.convTriggerBtn.classList.remove("on");
}

async function fetchConversationsList({ reset = true } = {}) {
  const offset = reset ? 0 : state.conversations.length;
  const query = el.convSearchInput.value.trim();
  state.convQuery = query;
  if (!reset) {
    el.loadMoreConvsBtn.disabled = true;
    el.loadMoreConvsBtn.textContent = t("loading");
  }
  const reqSeq = ++state.stateReqSeq;
  try {
    const page = await callTool("vr_list_conversations", {
      offset,
      limit: 30,
      query,
      pinnedId: state.boundConversationId || "",
    });
    if (reqSeq < state.latestAppliedSeq || query !== el.convSearchInput.value.trim()) return;
    if (reset) {
      state.conversations = page.items || [];
    } else {
      const seen = new Set(state.conversations.map((c) => c.conversationId));
      for (const c of page.items || []) {
        if (!seen.has(c.conversationId)) {
          state.conversations.push(c);
          seen.add(c.conversationId);
        }
      }
    }
    state.conversationsTotal = Number(page.totalCount ?? state.conversations.length);
    state.conversationsHasMore = Boolean(page.hasMore);
    renderConversations(true);
  } catch (err) {
    showToast(String(err.message || err), "error");
  } finally {
    el.loadMoreConvsBtn.disabled = false;
  }
}

async function selectConversation(targetId) {
  if (!targetId) return;
  closeConvSheet();
  if (targetId === state.selectedConversationId) return;

  const prevId = state.selectedConversationId;
  const prevTitle = getCurrentConversationTitle();
  const reqSeq = ++state.stateReqSeq;
  state.userPinnedConv = Boolean(state.boundConversationId && targetId !== state.boundConversationId);
  state.selectedMessageId = null;
  state.lastRevision = "";
  state.pasteMode = false;
  state.chatQueueMsgId = null;
  el.modeBtn.setAttribute("aria-pressed", "false");
  el.repliesBtn.setAttribute("aria-pressed", "true");
  el.streamWrap.hidden = false;
  el.pasteSheet.hidden = true;
  await stopAllPlayback();
  try {
    const data = await callTool("vr_get_state", {
      conversationId: targetId,
      msgOffset: 0,
      msgLimit: 30,
    });
    if (reqSeq < state.latestAppliedSeq) return;
    state.latestAppliedSeq = reqSeq;
    hydrateState(data, { silent: true, forceReplaceMessages: true });
    recordConversationVisit(prevId, prevTitle);
    if (state.messages.length) {
      state.selectedMessageId = state.messages[0].id;
      setView("player");
      renderStream(true);
      syncPlayerUI();
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

function renderConversations(force = false) {
  const sig =
    state.conversations.map((c) => `${c.conversationId}:${c.replyCount}:${c.title}`).join("|") +
    "::" + state.selectedConversationId + "::" + state.pasteMode + "::" + state.customPasteTitle +
    "::" + state.boundConversationId +
    "::" + state.conversationsTotal +
    "::" + state.conversationsHasMore;
  if (!force && sig === state.lastConvsSig) return;
  state.lastConvsSig = sig;

  const found = state.conversations.find((c) => c.conversationId === state.selectedConversationId);
  if (found) state.selectedConv = found;
  const activeConv = state.selectedConv?.conversationId === state.selectedConversationId ? state.selectedConv : null;
  el.convTriggerLabel.textContent = state.pasteMode
    ? (state.customPasteTitle || t("pasteHeaderLabel"))
    : (activeConv ? localizeFallbackConvTitle(activeConv.title) : t("noConvs"));
  el.convSheetTitle.textContent = state.conversationsTotal > 0
    ? t("convSheetTitleCount", { n: state.conversationsTotal })
    : t("convSheetTitle");

  el.convList.textContent = "";
  if (!state.conversations.length) {
    const emp = document.createElement("div");
    emp.className = "lyric-empty";
    emp.style.padding = "24px 0";
    emp.textContent = state.convQuery ? t("noMatchingConvs") : t("noConvs");
    el.convList.appendChild(emp);
  } else {
    for (const c of state.conversations) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "conv-item" + (c.conversationId === state.selectedConversationId ? " is-current" : "");

      const title = document.createElement("span");
      title.className = "conv-item-title";
      title.textContent = localizeFallbackConvTitle(c.title);

      const meta = document.createElement("span");
      meta.className = "conv-item-meta";
      if (c.conversationId === state.boundConversationId) {
        const hostTag = document.createElement("span");
        hostTag.className = "conv-host-tag";
        hostTag.textContent = t("currentWindow");
        meta.appendChild(hostTag);
      }
      if (Number.isFinite(Number(c.replyCount)) && Number(c.replyCount) > 0) {
        const cnt = document.createElement("span");
        cnt.textContent = t("repliesUnit", { n: c.replyCount });
        meta.appendChild(cnt);
      }

      btn.appendChild(title);
      btn.appendChild(meta);
      btn.addEventListener("click", () => selectConversation(c.conversationId));
      el.convList.appendChild(btn);
    }
  }

  el.loadMoreConvsWrap.hidden = !state.conversationsHasMore;
  if (state.conversationsHasMore) {
    el.loadMoreConvsBtn.textContent = t("loadMoreConvsProgress", { shown: state.conversations.length, total: state.conversationsTotal });
  }
}

function renderStream(force = false) {
  if (state.view !== "list") {
    state.streamDirty = true;
    return;
  }
  state.streamDirty = false;
  const sig =
    getUiLang() + "::" +
    state.messages.map((m) => `${m.id}:${m.charCount}:${m.cacheState || ""}`).join("|") +
    "::" + (state.selectedMessageId || "") +
    "::" + (playback.activeMessageId || "") +
    "::" + (el.audioEl.paused ? "P" : "R") +
    "::" + (playback.synthesizing ? "S" : "I") +
    "::" + (playback.finished ? "F" : "N") +
    "::" + state.messagesTotal;
  if (!force && sig === state.lastStreamSig) return;
  state.lastStreamSig = sig;

  const scrollArea = el.streamWrap.parentElement;
  const scrollTop = scrollArea.scrollTop;
  el.stream.textContent = "";

  if (!state.messages.length) {
    const empty = document.createElement("div");
    empty.className = "lyric-empty";
    empty.textContent = t("waitingReplies");
    el.stream.appendChild(empty);
    return;
  }

  for (const msg of state.messages) {
    const isActive = playback.activeMessageId === msg.id;
    const isPlayingNow = isActive && !playback.synthesizing && !playback.finished && !el.audioEl.paused;
    const isSelected = state.selectedMessageId === msg.id;

    const row = document.createElement("div");
    row.className = "row" + (isSelected ? " is-selected" : "") + (isActive ? " is-playing" : "");

    const mainCol = document.createElement("div");
    mainCol.className = "row-main";

    const title = document.createElement("div");
    title.className = "row-title";
    title.textContent = stripMarkdownMarkers(msg.title) || readingTitle(getMessageCleanText(msg)) || stripMarkdownMarkers(msg.preview) || "";

    const meta = document.createElement("div");
    meta.className = "row-meta";
    if (isPlayingNow) {
      const live = document.createElement("span");
      live.className = "row-playing-tag";
      live.textContent = t("playingNow");
      meta.appendChild(live);
    }
    if (msg.chronoIndex) {
      const idxEl = document.createElement("span");
      idxEl.textContent = `#${msg.chronoIndex}`;
      meta.appendChild(idxEl);
    }
    const chars = document.createElement("span");
    chars.textContent = msg.speechLang === "en" && Number(msg.wordCount) > 0
      ? t("unitWords", { n: msg.wordCount })
      : t("unitChars", { n: msg.charCount });
    meta.appendChild(chars);
    if (msg.cacheState === "full" || msg.cached) {
      const c = document.createElement("span");
      c.textContent = t("cachedTag");
      meta.appendChild(c);
    }
    const bm = state.bookmarks?.[msg.id];
    if (bm && Number(bm.globalElapsedSec || 0) >= 1.2 && !isPlayingNow) {
      const bEl = document.createElement("span");
      bEl.className = "row-resume-tag";
      bEl.textContent = t("resumeTag", { time: fmtTime(bm.globalElapsedSec) });
      meta.appendChild(bEl);
    }

    mainCol.appendChild(title);
    mainCol.appendChild(meta);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "row-play";
    playBtn.innerHTML = isPlayingNow ? SVG_PAUSE : SVG_PLAY;
    playBtn.title = isPlayingNow ? t("pause") : t("playNow");

    const activateRow = async (toggleIfActive) => {
      state.pasteMode = false;
      if (playback.activeMessageId && !isActive) stopAllPlayback();
      state.selectedMessageId = msg.id;
      setView("player");
      if (isActive && !playback.synthesizing && !playback.finished) {
        if (toggleIfActive) togglePlayPause();
        else if (el.audioEl.paused) togglePlayPause();
      } else {
        try {
          const session = playback.sessionId;
          const text = await ensureMessageFullText(msg);
          if (session !== playback.sessionId) return;
          if (state.selectedMessageId !== msg.id) return;
          startPlayback(text, msg.id, true);
        } catch (err) {
          showToast(String(err.message || err), "error");
        }
      }
      renderStream(true);
      syncPlayerUI();
    };

    playBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      activateRow(true);
    });
    row.addEventListener("click", () => activateRow(false));

    row.appendChild(mainCol);
    row.appendChild(playBtn);
    el.stream.appendChild(row);
  }
  scrollArea.scrollTop = scrollTop;
}

function hydrateState(data, { silent = false, forceReplaceMessages = false } = {}) {
  if (data?.audioFocus) {
    lastPanelContact = Date.now();
    if (data.audioFocus.seq < state.audioFocus.seq) return;
    if (!state.focusWatermarksInit && data.config?.language && setUiLangPreference(data.config.language)) {
      if (typeof applyStaticI18n === "function") applyStaticI18n();
    }
    // Process the stop before rendering, following a new reply or requesting an audio asset.
    if (data.audioFocus.panel?.open === false || sessionClosed() ||
        data.audioFocus.remoteCommands?.stopAllSeq > state.lastSeenStopAllSeq) {
      applyAudioFocusState(data.audioFocus);
      if (sessionClosed()) {
        state.lastRevision = data.revision || "";
        if (typeof maybeAutoWakePassiveSleep === "function") maybeAutoWakePassiveSleep();
        return;
      }
    }
  }
  if (!data || data.unchanged) {
    if (data?.revision) state.lastRevision = data.revision;
    if (data?.boundConversationId) state.boundConversationId = data.boundConversationId;
    if (data?.audioFocus) applyAudioFocusState(data.audioFocus);
    return;
  }
  if (data.revision) state.lastRevision = data.revision;

  if (data.displayName) {
    document.title = data.displayName;
  }
  state.supportsNoteSketches = data.supportsNoteSketches === true;
  if (Array.isArray(data.availableSceneArts)) {
    state.availableSceneArts = data.availableSceneArts;
  }
  if (data.localArt) {
    const prevDir = state.localArt?.directory || "";
    state.localArt = data.localArt;
    if (prevDir && prevDir !== (data.localArt.directory || "")) {
      resetGalleryCache();
      if (typeof clearCustomAudioCaches === "function") clearCustomAudioCaches();
    }
    if (state.customArtFile && !(data.localArt.artworks || []).some((a) => a.name === state.customArtFile)) {
      state.customArtFile = "";
    }
    updateCustomArtUI();
  }
  if (data.localMusic) {
    state.localMusic = data.localMusic;
    updateMusicUI();
  }
  if (data.catalogs && !state.catalogsLoaded) {
    populateCatalogs(data.catalogs, data.config);
  }
  if (data.backgroundState) {
    state.backgroundState = data.backgroundState;
  } else if (typeof data.backgroundPlaying === "boolean") {
    state.backgroundState = { active: data.backgroundPlaying, paused: false };
  }
  // Keep messages and focus commands, but never replay a pre-save settings snapshot.
  if (data.config && state.latestAppliedSeq <= state.sceneSavedThrough) {
    state.lastRevision = ""; // Reconcile all settings on the next heartbeat.
  } else if (data.config) {
    if (typeof voiceWelcome !== "undefined" && voiceWelcome.open && !welcomeFromPrefs &&
        (data.config.voiceGuideDismissed || data.config.provider !== "local")) {
      closeWelcome();
      state.choosingVoice = false;
    }
    const quiet = data.audioFocus?.panel?.quiet;
    applyConfigToUI(quiet ? { ...data.config, companionActive: false, scenicMuted: true } : data.config, { silent });
  }

  if (Array.isArray(data.conversations) && !state.convQuery) {
    // Preserve any already-paginated extra conversations while keeping head fresh
    if (state.conversations.length <= data.conversations.length || forceReplaceMessages) {
      state.conversations = data.conversations;
    } else {
      const freshIds = new Set(data.conversations.map((c) => c.conversationId));
      const tail = state.conversations.filter((c) => !freshIds.has(c.conversationId));
      state.conversations = [...data.conversations, ...tail];
    }
    state.conversationsTotal = Number(data.conversationsTotal ?? state.conversations.length);
    state.conversationsHasMore = state.conversations.length < state.conversationsTotal;
  }

  const activelyListening = isActivelyListening();
  const incomingHostId = data.hostConversationId || data.boundConversationId || "";
  if (incomingHostId) {
    if (state.lastHostConversationId && incomingHostId !== state.lastHostConversationId) {
      if (activelyListening && state.selectedConversationId && state.selectedConversationId !== incomingHostId) {
        state.userPinnedConv = true;
      } else {
        state.userPinnedConv = false;
      }
    }
    state.lastHostConversationId = incomingHostId;
    state.boundConversationId = incomingHostId;
  }

  let ignoredStaleSwitch = false;
  if (data.selectedConversationId !== undefined) {
    if (state.selectedConversationId && state.selectedConversationId !== data.selectedConversationId) {
      if (activelyListening) {
        state.userPinnedConv = true;
        ignoredStaleSwitch = true;
      } else {
        const prevId = state.selectedConversationId;
        const prevTitle = getCurrentConversationTitle();
        state.selectedMessageId = null;
        if (playback.activeMessageId && playback.activeMessageId !== "__paste__" && !isStoryMessageId(playback.activeMessageId)) {
          stopAllPlayback();
        }
        state.selectedConversationId = data.selectedConversationId;
        recordConversationVisit(prevId, prevTitle);
        forceReplaceMessages = true;
      }
    } else {
      state.selectedConversationId = data.selectedConversationId;
    }
  }

  if (!ignoredStaleSwitch && data.selectedConversationId === state.selectedConversationId) {
    if (data.bookmarks) state.bookmarks = data.bookmarks;
    if (Array.isArray(data.notes)) {
      const notesSig = JSON.stringify([
        state.selectedConversationId || "",
        Number(data.notesCount ?? data.notes.length),
        data.notes.map((n) => [n.id, n.status || "", n.intent || "", n.comment || "", Boolean(n.hasSketch), n.updatedAt || n.createdAt || ""]),
      ]);
      const notesChanged = notesSig !== state._lastNotesSig;
      state._lastNotesSig = notesSig;
      state.convNotes = data.notes;
      state.notesCount = Number(data.notesCount ?? data.notes.length);
      updateNotesBadge();
      if (notesChanged) {
        if (!state.sketchingNoteId && !el.lyricsStage.querySelector("textarea:focus")) refreshNoteHighlightsInLyrics();
        if (!el.notesSheet.hidden && !el.notesList.querySelector("textarea:focus")) queueMicrotask(fetchNotesList);
      }
    }
  }
  const viewingOther =
    state.boundConversationId &&
    state.selectedConversationId &&
    state.selectedConversationId !== state.boundConversationId;
  el.followBtn.hidden = !viewingOther;

  if (!ignoredStaleSwitch && Array.isArray(data.messages)) {
    const prevTopId = state.messages[0]?.id || null;
    for (const m of data.messages) {
      if (m.cleanText) {
        state.messageTextCache.delete(m.id);
        state.messageTextCache.set(m.id, m.cleanText);
      }
      if (m.rawText) {
        state.messageRawTextCache.delete(m.id);
        state.messageRawTextCache.set(m.id, m.rawText);
      }
    }
    while (state.messageTextCache.size > 40) state.messageTextCache.delete(state.messageTextCache.keys().next().value);
    while (state.messageRawTextCache.size > 40) state.messageRawTextCache.delete(state.messageRawTextCache.keys().next().value);

    if (forceReplaceMessages || state.messages.length <= data.messages.length) {
      state.messages = data.messages;
    } else {
      // Merge fresh page head with already-loaded older pages so user never loses pagination depth!
      const freshIds = new Set(data.messages.map((m) => m.id));
      const olderTail = state.messages.filter((m) => !freshIds.has(m.id));
      state.messages = [...data.messages, ...olderTail];
    }

    state.messagesTotal = Number(data.messagesTotal ?? state.messages.length);
    state.messagesHasMore = state.messages.length < state.messagesTotal;

    const newTopId = state.messages[0]?.id || null;
    const convKey = state.selectedConversationId || "";
    const seenTopBefore = convKey ? (state.convSeenTopMsg.get(convKey) || "") : "";
    const brandNewReplyArrived = Boolean(!state.skipNextAutoRead && convKey && seenTopBefore &&
      newTopId && newTopId !== seenTopBefore && !forceReplaceMessages);
    state.skipNextAutoRead = false;
    if (convKey && newTopId) state.convSeenTopMsg.set(convKey, newTopId);

    if (newTopId && newTopId !== prevTopId && !isStoryMessageId(playback.activeMessageId)) {
      if (!state.selectedMessageId || state.selectedMessageId === prevTopId) {
        state.selectedMessageId = newTopId;
      }
      if (playback.finished && playback.activeMessageId && playback.activeMessageId !== "__paste__") {
        resetLocalSession();
        state.selectedMessageId = newTopId;
      }
    } else if (!state.selectedMessageId && newTopId) {
      state.selectedMessageId = newTopId;
    }

    // Chat Mode (微信连续自动播): auto-play or smoothly queue genuinely new replies hands-free!
    if (
      brandNewReplyArrived && !state.sleeping && !isStoryMessageId(playback.activeMessageId) &&
      state.listenMode === "chat" &&
      !state.pasteMode &&
      readerVisible() && !sessionClosed() &&
      (!data.audioFocus?.voice?.playing || data.audioFocus.voice.ownerId === INSTANCE_ID)
    ) {
      const session = playback.sessionId;
      const playIfCurrent = () => {
        if (session === playback.sessionId && !state.sleeping && !state.pasteMode &&
            state.messages[0]?.id === newTopId && readerVisible() && !sessionClosed() && !isRemoteVoiceLive() && state.listenMode === "chat") playLatestNow();
      };
      const remSec = isActivelyListening() ? Math.max(0, getTotalDuration() - getGlobalElapsed()) : 0;
      if (!isActivelyListening()) {
        setTimeout(playIfCurrent, 80);
      } else if (remSec <= 4.5) {
        state.chatQueueMsgId = newTopId;
      } else {
        state.chatQueueMsgId = null;
        setTimeout(playIfCurrent, 80);
      }
    }
  }
  updatePrevConvJumpBtn();

  if (data.cache) updateCacheDisplay(data.cache);

  renderConversations();
  renderStream();
  syncPlayerUI();
  if (data.audioFocus) applyAudioFocusState(data.audioFocus);
  else evaluatePlanBAmbientFocus();
  if (typeof syncScene === "function" && typeof isAnySoundscapeActive === "function" && state.ownsAmbientFocus && isAnySoundscapeActive()) {
    syncScene();
  }
  if (typeof scheduleAutoStartAmbient === "function") {
    scheduleAutoStartAmbient(80);
  } else if (typeof tryAutoStartAmbient === "function") {
    tryAutoStartAmbient();
  }

  if (!silent) {
    if (data.initialOpenSettings) {
      showSettings(true, data.initialHighlightProvider || "");
    } else if (data.initialText) {
      if (playback.activeMessageId) stopAllPlayback();
      el.pasteInput.value = data.initialText;
      state.customPasteTitle = String(data.initialTitle || "").trim();
      setPastedSource(data.initialText);
      setView("player");
      setSpace("read");
      if (el.convTriggerLabel && state.customPasteTitle) {
        el.convTriggerLabel.textContent = state.customPasteTitle;
      }
      syncPlayerUI();
      if (data.initialAutoPlay) {
        startPlayback(data.initialText, "__paste__", false);
      } else {
        renderLyrics();
      }
    } else if (data.initialAutoPlay) {
      const source = data.selectedConversationId;
      if (!data.confirmedLaunchSource || ignoredStaleSwitch || source !== state.selectedConversationId ||
          !state.messages.length || data.messages?.[0]?.id !== state.messages[0].id) {
        setSpace("read");
        setView("list");
        showToast(t("chooseReplyToRead"), "info", 6000);
        return;
      }
      const generation = launchGeneration;
      const top = state.messages[0];
      state.selectedMessageId = top.id;
      setView("player");
      const session = playback.sessionId;
      ensureMessageFullText(top).then((txt) => {
        if (txt && generation === launchGeneration && source === state.selectedConversationId &&
            session === playback.sessionId && state.selectedMessageId === top.id) {
          startPlayback(txt, top.id, true);
        }
      }).catch(() => {});
    }
  }
}
