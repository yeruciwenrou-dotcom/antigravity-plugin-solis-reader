// Chunked TTS synthesis/prefetch/eviction playback state machine & Sleep Timer.

// ── Playback Engine ──

// A session owns a document. A request owns one play/seek within that session.
const pendingAudio = new Map();
let playRequest = 0;
let playbackFailed = false;
let sleepGain = 1;

function speechProfile(cfg) {
  const provider = cfg.provider || "local";
  const prefix = provider === "openai_compat" ? "openai" : provider;
  const fields = ["BaseUrl", "Model", "CustomModel", "Voice", "CustomVoice", "Style", "LanguageHint", "Format"];
  return JSON.stringify([provider, cfg.format, cfg.sampleRate, ...fields.map(field => cfg[prefix + field])]);
}

// Settings, quick picks and other panels can all change the active voice.
// A decoded audio element and an in-flight prefetch belong to the old voice too.
function setPlaybackConfig(cfg, { silent = false } = {}) {
  const previous = state.config;
  state.config = cfg;
  if (!previous || playback.currentIndex < 0 || !playback.chunks.length ||
      speechProfile(previous) === speechProfile(cfg)) return false;

  const resume = !silent && !state.sleeping && !playback.finished &&
    (!el.audioEl.paused || playback.synthesizing);
  ++playRequest;
  ++playback.sessionId;
  playback.audioCache.clear();
  playback.chunkBakedRates.clear();
  playback.chunkDurations = new Array(playback.chunks.length).fill(null);
  playback.pendingSeekSec = null;
  playback.synthesizing = playback.transitioning = false;
  playbackFailed = !playback.finished;
  el.audioEl.pause();
  el.audioEl.removeAttribute("src");
  el.audioEl.load();
  if (resume) {
    playChunkAt(playback.sessionId, playback.currentIndex);
  } else if (state.ownsVoiceFocus) {
    releaseVoiceFocus();
  }
  return resume;
}

function resetLocalSession() {
  ++playRequest;
  playbackFailed = false;
  playback.sessionId += 1;
  playback.activeMessageId = null;
  state.activeStoryPlayback = null;
  playback.sourceText = "";
  playback.chunks = [];
  playback.chunkDurations = [];
  playback.currentIndex = -1;
  playback.synthesizing = false;
  playback.transitioning = false;
  playback.finished = false;
  playback.pendingSeekSec = null;
  playback.audioCache.clear();
  playback.chunkBakedRates.clear();
  el.audioEl.pause();
  el.audioEl.removeAttribute("src");
  el.audioEl.load();
}

async function stopAllPlayback() {
  endAudition();
  resetLocalSession();
  releaseVoiceFocus();
  scheduleSceneStop(true);
  if (state.backgroundState?.active) {
    try {
      const res = await callTool("vr_stop_background");
      state.backgroundState = res.backgroundState || { active: false, paused: false };
    } catch {
      state.backgroundState = { active: false, paused: false };
    }
  }
  syncPlayerUI();
  renderStream(true);
}

function fetchChunk(sessionId, index) {
  const key = sessionId + ":" + index;
  if (!pendingAudio.has(key)) {
    pendingAudio.set(key, loadChunk(sessionId, index).finally(() => pendingAudio.delete(key)));
  }
  return pendingAudio.get(key);
}

async function loadChunk(sessionId, index) {
  if (playback.audioCache.has(index)) return playback.audioCache.get(index);
  const text = playback.chunks[index];
  if (!text) return null;
  const cfg = state.config || {};
  const provider = cfg.provider || "local";
  const reqRate = Number(cfg.rate || 1.0);
  const res = await callTool("vr_synthesize_chunk", {
    text,
    provider,
    rate: reqRate,
  });
  if (sessionId !== playback.sessionId) return null;
  if (res.cache) updateCacheDisplay(res.cache);
  if (!res.audioDataUri) throw new Error(t("toastSynthFailed"));
  if (Math.abs(index - playback.currentIndex) > 2) return res.audioDataUri;
  playback.audioCache.set(index, res.audioDataUri);
  playback.chunkBakedRates.set(index, provider === "local" ? reqRate : 1.0);
  return res.audioDataUri;
}

async function playChunkAt(sessionId, index, { startOffsetSec = 0, paused = false } = {}) {
  if (sessionId !== playback.sessionId || sessionClosed()) return;
  const request = ++playRequest;
  const stale = () => sessionId !== playback.sessionId || request !== playRequest;
  playbackFailed = false;
  if (index < 0 || index >= playback.chunks.length) {
    playback.finished = true;
    playback.synthesizing = false;
    playback.transitioning = false;
    releaseVoiceFocus();
    scheduleSceneStop(false);
    syncPlayerUI();
    renderStream(true);
    return;
  }

  playback.transitioning = true;
  if (!el.audioEl.paused) el.audioEl.pause();
  playback.currentIndex = index;
  playback.finished = false;
  playback.synthesizing = !playback.audioCache.has(index);
  playback.pendingSeekSec = startOffsetSec > 0.05 ? startOffsetSec : null;
  cancelSceneStop();
  syncPlayerUI();
  renderStream(true);

  try {
    const dataUri = await fetchChunk(sessionId, index);
    if (stale() || !dataUri) return;
    playback.synthesizing = false;

    el.audioEl.src = dataUri;
    const targetRate = Number(state.config?.rate || 1.0);
    const bakedRate = playback.chunkBakedRates.get(index) || (state.config?.provider === "local" ? targetRate : 1.0);
    el.audioEl.playbackRate = state.config?.provider === "local"
      ? Math.max(0.6, Math.min(2.0, targetRate / bakedRate))
      : targetRate;
    if (paused) {
      el.audioEl.pause();
      el.audioEl.load();
    } else {
      unlockScene();
      await el.audioEl.play();
    }
    if (stale()) return;
    playback.transitioning = false;
    syncPlayerUI();
    renderStream(true);

    // Keep the same two-segment window during forward and backward seeks.
    for (const k of playback.audioCache.keys()) {
      if (Math.abs(k - index) > 2) {
        playback.audioCache.delete(k);
        playback.chunkBakedRates.delete(k);
      }
    }
    // Warm a single upcoming segment only while playing.
    if (paused) {
      releaseVoiceFocus();
      scheduleSceneStop(false);
      return;
    }
    if (index + 1 < playback.chunks.length && !playback.audioCache.has(index + 1)) {
      fetchChunk(sessionId, index + 1).catch(() => {});
    }
  } catch (err) {
    if (stale()) return;
    playbackFailed = true;
    playback.synthesizing = false;
    playback.transitioning = false;
    releaseVoiceFocus();
    showPlaybackError(err, index);
    scheduleSceneStop(false);
    syncPlayerUI();
    renderStream(true);
  }
}

function showPlaybackError(err, resumeIndex = 0) {
  const raw = String(err?.message || err || t("toastSynthFailed"));
  const cfg = state.config || {};
  const curP = cfg.provider || "local";
  const lower = raw.toLowerCase();
  const isRateLimit = /\b429\b|限流|\bquota\b|\brate[ -]limit/i.test(lower);
  const isAuth = lower.includes("401") || lower.includes("403") || lower.includes("密钥") || lower.includes("api key");

  let displayMsg = localizeServerError(raw);
  let action = null;

  if (isRateLimit) {
    if (curP === "gemini") {
      displayMsg = t("toastGemini429");
    } else if (curP === "openai_compat") {
      displayMsg = t("toastOpenaiRateLimit");
    } else {
      displayMsg = t("toastRateLimit");
    }

    action = { label: t("actOpenSettings"), onClick: () => { hideToast(); showSettings(true, curP); } };
  } else if (isAuth) {
    action = { label: t("actOpenSettings"), onClick: () => { hideToast(); showSettings(true, curP); } };
  }

  if (!action && /sample rate/i.test(raw)) {
    displayMsg = isEn() ? "Unsupported audio sample rate. Check the voice settings." : "采样率不受支持，请检查语音设置。";
    action = { label: t("actOpenSettings"), onClick: () => showSettings(true, curP) };
  }
  if (!action) {
    if (/timed? ?out|timeout/i.test(raw)) displayMsg = isEn() ? "Connection timed out." : "连接超时。";
    const session = playback.sessionId;
    action = { label: isEn() ? "Retry" : "重试", onClick: () => {
      if (session !== playback.sessionId || !playbackFailed) return;
      hideToast();
      claimVoiceFocus();
      playChunkAt(session, resumeIndex);
    } };
  }
  showToast(displayMsg, "error", 0, action);
}

function togglePlayPause() {
  if (sessionClosed()) return;
  if (playbackFailed && playback.currentIndex >= 0) {
    if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
    claimVoiceFocus();
    hideToast();
    return playChunkAt(playback.sessionId, playback.currentIndex);
  }
  if (!playback.chunks.length || playback.currentIndex < 0) return;
  if (el.audioEl.paused) {
    if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
    claimVoiceFocus();
    unlockScene({ force: typeof mediaSource !== "undefined" && Boolean(mediaSource) });
    cancelSceneStop();
    const request = playRequest;
    el.audioEl.play().catch((err) => {
      if (request !== playRequest || !el.audioEl.paused) return;
      releaseVoiceFocus();
      scheduleSceneStop(false);
      showToast(String(err.message || err), "error");
    });
  } else {
    if (typeof playTactileSound === "function") playTactileSound("pause", { forceGesture: true });
    el.audioEl.pause();
    releaseVoiceFocus();
    scheduleSceneStop(false);
  }
  syncPlayerUI();
  renderStream(true);
}

function seekGlobalTo(targetSec) {
  if (!playback.chunks.length || playback.currentIndex < 0) return;
  const { index, offset } = locateGlobalTime(targetSec);
  if (!playbackFailed && !playback.transitioning && index === playback.currentIndex && Number.isFinite(el.audioEl.duration) && el.audioEl.duration > 0) {
    el.audioEl.currentTime = Math.max(0, Math.min(el.audioEl.duration - 0.05, offset));
    updateTimelineUI();
    syncActiveLyricProgress({ forceScroll: true, smooth: true });
    syncMediaSessionPosition(true);
  } else {
    playChunkAt(playback.sessionId, index, {
      startOffsetSec: offset,
      paused: el.audioEl.paused && !playback.transitioning && !playback.synthesizing,
    });
  }
}

// A speech chunk can straddle two pages. Split only the requested boundary,
// keeping the prefix seekable and the opening punctuation on the new page.
function splitAtStoryPage(chunks, startLine) {
  const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const key = normalize(startLine).slice(0, 22);
  if (!key) return -1;
  const text = chunks.map(normalize).join("");
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    let cut = 0;
    for (const line of chunk.split("\n")) {
      const length = normalize(line).length;
      if (length && text.startsWith(key, offset)) {
        if (!cut) return i;
        chunks.splice(i, 1, chunk.slice(0, cut).trimEnd(), chunk.slice(cut));
        return i + 1;
      }
      offset += length;
      cut += line.length + 1;
    }
  }
  return -1;
}

async function startPlayback(rawText, messageId, alreadyClean = true, opts = {}) {
  if (sessionClosed()) return;
  state.sleeping = false;
  hideToast();
  const provider = state.config?.provider || "local";
  if (provider === "local" && typeof triggerVoiceOnboardingHint === "function") {
    triggerVoiceOnboardingHint();
  }
  if (provider === "gemini" && !state.config?.hasGeminiApiKey) {
    showSettings(true, "gemini");
    showToast(t("toastMissingGeminiKey"), "error");
    return;
  }
  if (provider === "elevenlabs" && !state.config?.hasElevenlabsApiKey) {
    showSettings(true, "elevenlabs");
    showToast(t("toastMissingElevenKey"), "error");
    return;
  }
  if (provider === "bailian" && !state.config?.hasBailianApiKey) {
    showSettings(true, "bailian");
    showToast(t("toastMissingBailianKey"), "error");
    return;
  }
  if (provider === "openai_compat" && !isOpenaiProviderReady(state.config)) {
    showSettings(true);
    setEditingProvider("openai_compat");
    showToast(t("toastMissingOpenaiKey"), "error");
    return;
  }

  // Persist current reply position before switching away
  if (playback.activeMessageId && playback.activeMessageId !== messageId) {
    maybeSaveBookmark({ force: true, finished: playback.finished });
  }

  claimVoiceFocus();
  unlockScene();
  cancelSceneStop();

  ++playRequest;
  playbackFailed = false;
  const sessionId = ++playback.sessionId;
  playback.activeMessageId = messageId;
  if (messageId !== "__paste__") state.pasteMode = false;
  if (opts.story) state.activeStoryPlayback = opts.story;
  if (!isStoryMessageId(messageId)) state.activeStoryPlayback = null;
  playback.sourceText = rawText;
  playback.chunks = [];
  playback.chunkDurations = [];
  playback.currentIndex = -1;
  playback.finished = false;
  playback.synthesizing = true;
  playback.transitioning = true;
  playback.pendingSeekSec = null;
  playback.audioCache.clear();
  playback.chunkBakedRates.clear();
  el.audioEl.pause();
  el.audioEl.removeAttribute("src");
  el.audioEl.load();
  syncPlayerUI();
  renderStream(true);

  if (state.backgroundState?.active) {
    try {
      const res = await callTool("vr_stop_background");
      state.backgroundState = res.backgroundState || { active: false, paused: false };
    } catch {
      state.backgroundState = { active: false, paused: false };
    }
  }

  if (sessionId !== playback.sessionId) return;
  try {
    const prep = await callTool("vr_prepare_text", {
      text: rawText,
      cleanMarkdown: alreadyClean ? false : el.cleanMdCheck.checked,
      skipCodeBlocks: alreadyClean ? false : el.skipCodeCheck.checked,
    });
    if (sessionId !== playback.sessionId) return;
    const chunks = prep.chunks || [];
    if (!chunks.length) {
      await stopAllPlayback();
      return;
    }
    playback.chunks = chunks;

    const bookmarkId = messageId === "__paste__" ? state.pastedId : messageId;
    let startIdx = 0;
    let startOffset = 0;
    if (opts.startLine) {
      startIdx = splitAtStoryPage(chunks, opts.startLine);
      if (startIdx < 0) throw new Error(isEn() ? "Page not found. Try From start." : "未找到本页，请从头朗读。");
    } else if (opts.targetNote) {
      startIdx = resolveAnchorChunkIndex(chunks, opts.targetNote);
      if (startIdx < 0) throw new Error(isEn() ? "This passage has changed. Select it again." : "原文已变化，请重新选中这一段。");
      startOffset = 0;
      showToast(t("toastJumpPlay", { n: startIdx + 1 }), "info", 1800);
    } else if (!opts.ignoreBookmark && bookmarkId && !isStoryMessageId(messageId) && state.bookmarks?.[bookmarkId]) {
      const bm = state.bookmarks[bookmarkId];
      const res = resolveBookmarkStart(chunks, bm);
      if (res.resumed) {
        startIdx = res.index;
        startOffset = res.offset;
        const resumeLabel = fmtTime(bm.globalElapsedSec || startOffset);
        showToast(t("toastResumed", { time: resumeLabel }), "info", 3800, {
          label: t("actRestartFrom0"),
          onClick: () => {
            if (sessionId !== playback.sessionId) return;
            delete state.bookmarks[bookmarkId];
            callTool("vr_clear_bookmark", { conversationId: state.selectedConversationId, messageId: bookmarkId }).catch(() => {});
            claimVoiceFocus();
            playChunkAt(playback.sessionId, 0, { startOffsetSec: 0 });
            hideToast();
          },
        });
      }
    }

    playback.chunkDurations = new Array(chunks.length).fill(null);
    await playChunkAt(sessionId, startIdx, { startOffsetSec: startOffset });
  } catch (err) {
    if (sessionId !== playback.sessionId) return;
    showToast(String(err.message || err), "error");
    await stopAllPlayback();
  }
}

async function handlePrimaryPlay() {
  if (sessionClosed()) return;
  if (isRemoteVoiceLive()) {
    if (typeof playTactileSound === "function") playTactileSound("pause", { forceGesture: true });
    return pauseRemoteVoice();
  }
  state.sleeping = false;
  if (playback.synthesizing || playback.transitioning) {
    if (typeof playTactileSound === "function") playTactileSound("pause", { forceGesture: true });
    ++playRequest;
    ++playback.sessionId;
    playback.synthesizing = playback.transitioning = false;
    playbackFailed = true;
    el.audioEl.pause();
    releaseVoiceFocus();
    scheduleSceneStop(false);
    syncPlayerUI();
    return;
  }
  const hasLocal = playback.chunks.length > 0 && playback.currentIndex >= 0;
  if (hasLocal && !playback.finished) {
    if (!playback.synthesizing) togglePlayPause();
    return;
  }
  if (!hasLocal && playback.activeMessageId && playback.sourceText) {
    if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
    return startPlayback(playback.sourceText, playback.activeMessageId,
      playback.activeMessageId !== "__paste__" && !isStoryMessageId(playback.activeMessageId));
  }
  if (state.backgroundState?.active) {
    if (typeof playTactileSound === "function") playTactileSound(state.backgroundState.paused ? "play" : "pause", { forceGesture: true });
    try {
      const res = await callTool("vr_pause_background");
      state.backgroundState = res.backgroundState || { active: false, paused: false };
      syncPlayerUI();
    } catch (err) {
      showToast(String(err.message || err), "error");
    }
    return;
  }
  if (hasLocal && playback.finished) {
    if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
    claimVoiceFocus();
    return playChunkAt(playback.sessionId, 0);
  }
  if (state.pasteMode) {
    const txt = (state.pastedText || "");
    if (txt) {
      if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
      setView("player");
      startPlayback(txt, "__paste__", false);
    }
    return;
  }
  const target = getSelectedMessage();
  if (target) {
    if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
    state.selectedMessageId = target.id;
    setView("player");
    try {
      const session = playback.sessionId;
      const text = await ensureMessageFullText(target);
      if (session !== playback.sessionId) return;
      if (state.selectedMessageId !== target.id) return;
      startPlayback(text, target.id, true);
    } catch (err) {
      showToast(String(err.message || err), "error");
    }
  }
}

async function playLatestNow() {
  if (!state.messages.length) return;
  const newest = state.messages[0];
  state.pasteMode = false;
  el.modeBtn.setAttribute("aria-pressed", "false");
  el.repliesBtn.setAttribute("aria-pressed", "true");
  el.streamWrap.hidden = false;
  el.pasteSheet.hidden = true;
  state.selectedMessageId = newest.id;
  setView("player");
  try {
    const session = playback.sessionId;
    const text = await ensureMessageFullText(newest);
    if (session !== playback.sessionId) return;
    if (state.selectedMessageId !== newest.id) return;
    startPlayback(text, newest.id, true);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}


function updateSleepTimerLabels() {
  const sleepRem = (state.sleepTimerMins && state.sleepTimerEndsAt > Date.now())
    ? (() => {
        const s = Math.max(0, Math.ceil((state.sleepTimerEndsAt - Date.now()) / 1000));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      })()
    : "";
  if (el.sceneTriggerLabel) {
    const remoteAmb = typeof isRemoteAmbientLive === "function" && isRemoteAmbientLive();
    const displayScene = remoteAmb ? (state.audioFocus?.ambient?.scene || state.currentScene) : (typeof effectivePrimaryAudio === "function" ? effectivePrimaryAudio() : state.currentScene);
    const primaryLabel = (typeof getSceneDisplayLabel === "function" ? getSceneDisplayLabel(displayScene) : "") || t("sceneLabelDefault");
    const hasLayer = Boolean(state.layerScene && state.layerScene !== displayScene && !remoteAmb);
    const baseSceneLbl = !displayScene ? t("sceneLabelDefault") : (hasLayer ? `${primaryLabel}+` : primaryLabel);
    el.sceneTriggerLabel.textContent = sleepRem ? `${baseSceneLbl} · ${sleepRem}` : baseSceneLbl;
  }
  if (el.scenicMixerBtn) {
    el.scenicMixerBtn.textContent = sleepRem ? t("mixerBtnTimer", { rem: sleepRem }) : t("mixerBtn");
    el.scenicMixerBtn.title = sleepRem ? t("mixerBtnTimerTitle", { rem: sleepRem }) : t("mixerBtnTitle");
  }
}

function updateSleepTimerUI() {
  if (!el.sleepTimerSeg) return;
  el.sleepTimerSeg.querySelectorAll(".sleep-chip").forEach((btn) => {
    const chosen = Number(btn.dataset.mins || 0) === state.sleepTimerMins;
    btn.classList.toggle("is-on", chosen);
    btn.setAttribute("aria-pressed", String(chosen));
  });
  if (!el.sleepTimerBadge) return;
  if (!state.sleepTimerMins || !state.sleepTimerEndsAt) {
    el.sleepTimerBadge.hidden = true;
    el.sleepTimerBadge.textContent = "";
    updateSleepTimerLabels();
    return;
  }
  const remSec = Math.max(0, Math.ceil((state.sleepTimerEndsAt - Date.now()) / 1000));
  const mm = Math.floor(remSec / 60);
  const ss = String(remSec % 60).padStart(2, "0");
  el.sleepTimerBadge.textContent = `${mm}:${ss}`;
  el.sleepTimerBadge.hidden = false;
  updateSleepTimerLabels();
}

function setSleepGain(gain) {
  sleepGain = gain;
  if (el.audioEl) el.audioEl.volume = gain;
  if (el.musicAudioEl) syncMusicDucking();
  // Reuse the active channels' gain ramps. Never open a mixer just for the timer.
  if (primaryChannel || layerChannel) syncScene({ skipUI: true });
}

function stopForSleep() {
  ++playRequest;
  ++playback.sessionId;
  ++musicRequest;
  state.sleepEpoch = (state.sleepEpoch || 0) + 1;
  if (typeof cancelVoicePreview === "function") cancelVoicePreview();
  else if (el.previewAudioEl) el.previewAudioEl.pause();
  state.musicLoading = false;
  state.chatQueueMsgId = null;
  state.sleeping = true;
  playbackFailed = playback.transitioning || playback.synthesizing;
  playback.transitioning = playback.synthesizing = false;
  if (playback.currentIndex < 0 && playback.activeMessageId) {
    playback.chunks = [];
    playback.finished = true;
  }
  el.audioEl.pause();
  releaseVoiceFocus();
  scheduleSceneStop(true);
  if (el.musicAudioEl) el.musicAudioEl.pause();
  state.musicPlaying = false;
  muteAmbientGlobally();
  setSleepTimer(0);
  syncPlayerUI();
  showToast(t("toastGoodnight"), "info", 3200);
}

function setSleepTimer(mins) {
  if (state.sleepTimerInterval) {
    clearInterval(state.sleepTimerInterval);
    state.sleepTimerInterval = null;
  }
  const m = Number(mins) || 0;
  state.sleepTimerMins = m;
  if (m <= 0) {
    state.sleepTimerEndsAt = 0;
    setSleepGain(1);
    updateSleepTimerUI();
    return;
  }
  setSleepGain(1);
  state.sleepTimerEndsAt = Date.now() + m * 60 * 1000;
  updateSleepTimerUI();
  showToast(t("toastSleepSet", { mins: m }), "info", 1800);
  state.sleepTimerInterval = setInterval(() => {
    const remMs = state.sleepTimerEndsAt - Date.now();
    if (remMs <= 0) return stopForSleep();
    if (remMs <= 12000) setSleepGain(Math.max(0.05, remMs / 12000));
    updateSleepTimerUI();
  }, 1000);
}

if (el.sleepTimerSeg) {
  el.sleepTimerSeg.querySelectorAll(".sleep-chip").forEach((btn) => {
    btn.addEventListener("click", () => setSleepTimer(Number(btn.dataset.mins || 0)));
  });
}
