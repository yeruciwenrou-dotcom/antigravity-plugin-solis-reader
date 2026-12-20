// Global Single-Owner Audio Focus Coordinator across multiple windows/tabs.

let lastFocusAppliedSig = "";

// The audible flag includes a short release tail. It cannot decide when that tail ends.
function hasSpeechWork() {
  return playback.activeMessageId !== null && !playback.finished &&
    (playback.transitioning || playback.synthesizing || !el.audioEl.paused);
}

function isSpeechSessionActive() {
  return voiceAudible || hasSpeechWork();
}

// ── Global Single-Owner Audio Focus Coordinator (Zero Multi-Window Overlap) ──

function isRemoteVoiceLive() {
  const v = state.audioFocus?.voice;
  return Boolean(v && v.playing && v.ownerId && v.ownerId !== INSTANCE_ID);
}

function isRemoteAmbientLive() {
  const a = state.audioFocus?.ambient;
  return Boolean(a && a.active && a.ownerId && a.ownerId !== INSTANCE_ID);
}

function getFocusMeta() {
  return {
    instanceId: INSTANCE_ID,
    expectedStopSeq: state.lastSeenStopAllSeq,
    conversationId: state.selectedConversationId || "",
    conversationTitle: typeof getCurrentConversationTitle === "function" ? getCurrentConversationTitle() : "",
    scene: state.currentScene || "",
    layerScene: state.layerScene || "",
  };
}

// Give long waits a visible way out without flashing a message between cached chunks.
let speechWaitTimer = null;
function syncSpeechWait(waiting) {
  if (!el.speechWait) return;
  if (!waiting || state.space !== "read") {
    clearTimeout(speechWaitTimer);
    speechWaitTimer = null;
    if (el.speechWait.textContent) el.speechWait.textContent = "";
  } else if (el.speechWait.textContent) {
    const label = t("speechWaitHint");
    if (el.speechWait.textContent !== label) el.speechWait.textContent = label;
  } else if (speechWaitTimer === null) {
    speechWaitTimer = setTimeout(() => {
      speechWaitTimer = null;
      if (playback.synthesizing && !isRemoteVoiceLive() && state.space === "read") {
        el.speechWait.textContent = t("speechWaitHint");
      }
    }, 900);
  }
}

function syncSharedPlayButton() {
  const remote = isRemoteVoiceLive();
  const playing = !el.audioEl.paused || (state.backgroundState?.active && !state.backgroundState?.paused);
  const icon = remote || playing ? "pause" : "play";
  if (el.heroPlayBtn.dataset.sharedIcon !== icon) {
    el.heroPlayBtn.innerHTML = icon === "play" ? SVG_PLAY : SVG_PAUSE;
    el.heroPlayBtn.dataset.sharedIcon = icon;
  }
  const waiting = !remote && playback.synthesizing;
  el.heroPlayBtn.title = remote ? t("remotePauseTitle") : waiting ? t("voicePillSynthTitle") : t("playPauseSpaceTitle");
  syncSpeechWait(waiting);
  el.heroPlayBtn.disabled = !remote && !state.backgroundState?.active && playback.activeMessageId === null &&
    !(state.pasteMode ? state.pastedText : getSelectedMessage());
}

function renderRemoteFocusUI() {
  renderSessionControl();
  const live = isRemoteVoiceLive();
  const shortTitle = remoteChatTitle(state.audioFocus?.voice?.conversationTitle, 14);
  const remoteConvId = String(state.audioFocus?.voice?.conversationId || "").trim();
  const canJump = Boolean(remoteConvId && remoteConvId !== state.selectedConversationId);
  const label = shortTitle ? t("remoteSpeakingIn", { title: shortTitle }) : t("remoteSpeakingElsewhere");

  if (el.remoteFocusWrap) {
    el.remoteFocusWrap.hidden = !live;
    if (live && el.remoteFocusText) el.remoteFocusText.textContent = label;
    if (el.remoteJumpBtn) el.remoteJumpBtn.hidden = !canJump;
  }
  if (el.scenicRemoteWrap) {
    el.scenicRemoteWrap.hidden = !(live && state.space === "scenic" && state.view === "player");
    if (live && el.scenicRemoteText) el.scenicRemoteText.textContent = label;
    if (el.scenicRemoteJumpBtn) el.scenicRemoteJumpBtn.hidden = !canJump;
  }
}

let voiceClaim = 0;
async function claimVoiceFocus() {
  if (sessionClosed()) return false;
  const request = ++voiceClaim;
  state.ownsVoiceFocus = true;
  if (typeof scheduleNextPoll === "function") scheduleNextPoll(true);
  try {
    const res = await callTool("vr_audio_focus", {
      action: "claim_voice",
      ...getFocusMeta(),
    });
    if (request !== voiceClaim) return;
    if (!res?.audioFocus) throw Error("Missing audio focus");
    applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
    if (res.granted === false && !sessionClosed()) silenceSession();
  } catch {
    if (request !== voiceClaim || !state.ownsVoiceFocus || sessionClosed()) return;
    sessionOffline = true;
    sessionOfflineFromStop = true;
    silenceSession();
    renderSessionControl();
  }
}

function releaseVoiceFocus() {
  const req = ++voiceClaim;
  if (!state.ownsVoiceFocus) return;
  state.ownsVoiceFocus = false;
  callTool("vr_audio_focus", {
    action: "release_voice",
    instanceId: INSTANCE_ID,
  }).then((res) => {
    if (req === voiceClaim && res?.audioFocus) applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
  }).catch(() => {});
}

async function pauseRemoteVoice() {
  try {
    const res = await callTool("vr_audio_focus", {
      action: "pause_voice",
      instanceId: INSTANCE_ID,
    });
    if (res?.audioFocus) applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
    showToast(t("toastRemotePaused"), "info", 2000);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

let ambientClaimCount = 0;
let ambientClaimSeq = 0;

async function claimAmbientFocus({ ifUnclaimedOnly = false } = {}) {
  if (state.choosingVoice) return false;
  if (sessionClosed() || (ifUnclaimedOnly && (state.audioFocus?.panel?.quiet || !readerVisible()))) return false;
  if (ifUnclaimedOnly) {
    if (state.ambientClaimInFlight || state.ownsAmbientFocus || isRemoteAmbientLive()) return false;
  } else {
    state.ownsAmbientFocus = true;
    state.planBPausedByFocusLoss = false;
    // Optimistically claim local ambient ownership synchronously inside the user-gesture stack
    // so unlockScene() / isAnySoundscapeActive() are NEVER blocked by a stale remote lease!
    if (!state.audioFocus || typeof state.audioFocus !== "object") {
      state.audioFocus = { seq: 0, voice: {}, ambient: {}, remoteCommands: {}, panel: { open: true } };
    }
    state.audioFocus.ambient = {
      ...(state.audioFocus.ambient || {}),
      active: true,
      ownerId: INSTANCE_ID,
      conversationId: state.selectedConversationId || "",
      scene: state.currentScene || "",
      layerScene: state.layerScene || "",
    };
  }
  const req = ++ambientClaimSeq;
  state._ambientClaimedAt = Date.now();
  ambientClaimCount += 1;
  state.ambientClaimInFlight = true;
  if (typeof scheduleNextPoll === "function") scheduleNextPoll(true);
  try {
    const res = await callTool("vr_audio_focus", {
      action: "claim_ambient",
      ifUnclaimedOnly,
      ...getFocusMeta(),
    });
    if (req !== ambientClaimSeq) return false;
    if (!res?.audioFocus || res.audioFocus.seq < state.audioFocus.seq) return false;
    const granted = res.granted !== false && !sessionClosed() && res.audioFocus.ambient?.ownerId === INSTANCE_ID;
    state.ownsAmbientFocus = granted;
    if (res?.audioFocus) applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
    syncScene({ skipUI: true });
    updateSceneUI({ skipArt: true });
    return granted;
  } catch {
    if (req !== ambientClaimSeq) return false;
    state.ownsAmbientFocus = false;
    syncScene();
    return false;
  } finally {
    ambientClaimCount = Math.max(0, ambientClaimCount - 1);
    state.ambientClaimInFlight = ambientClaimCount > 0;
  }
}

function releaseAmbientFocus() {
  const req = ++ambientClaimSeq;
  if (!state.ownsAmbientFocus) return;
  state.ownsAmbientFocus = false;
  callTool("vr_audio_focus", {
    action: "release_ambient",
    instanceId: INSTANCE_ID,
  }).then((res) => {
    if (req === ambientClaimSeq && res?.audioFocus) applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
  }).catch(() => {});
}

async function muteAmbientGlobally() {
  const req = ++ambientClaimSeq;
  ++musicRequest;
  state.musicLoading = false;
  state.ownsAmbientFocus = false;
  state.companionActive = false;
  state.scenicMutedByUser = true;
  state.ambientBlockedByAutoplay = false;
  state.planBPausedByFocusLoss = false;
  cancelPreview();
  if (el.musicAudioEl) {
    el.musicAudioEl.muted = true;
    if (state.musicPlaying && !el.musicAudioEl.paused) {
      el.musicAudioEl.pause();
      state.musicPlaying = false;
    }
  }
  syncScene();
  // Persist explicit mute state so reload/reopen remembers user intent.
  persistSceneSettings();
  try {
    const res = await callTool("vr_audio_focus", {
      action: "mute_ambient",
      instanceId: INSTANCE_ID,
    });
    if (req === ambientClaimSeq && res?.audioFocus) applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
  } catch {}
}

function releaseAllAudioFocus() {
  ++voiceClaim;
  ++ambientClaimSeq;
  if (!state.ownsVoiceFocus && !state.ownsAmbientFocus) return;
  state.ownsVoiceFocus = false;
  state.ownsAmbientFocus = false;
  callTool("vr_audio_focus", {
    action: "release_all",
    instanceId: INSTANCE_ID,
  }).catch(() => {});
}

function evaluatePlanBAmbientFocus() {
  if (state.crossWindowAmbient) {
    if (state.planBPausedByFocusLoss) {
      state.planBPausedByFocusLoss = false;
      syncScene();
    }
    return;
  }
  const bound = state.boundConversationId || "";
  const sel = state.selectedConversationId || "";
  const switchedAway = Boolean(document.hidden || (bound && sel && bound !== sel && !state.pasteMode));

  if (switchedAway && !isSpeechSessionActive()) {
    if (state.ownsAmbientFocus && !state.planBPausedByFocusLoss) {
      state.planBPausedByFocusLoss = true;
      releaseAmbientFocus();
      syncScene();
    }
  } else if (!switchedAway && state.planBPausedByFocusLoss) {
    state.planBPausedByFocusLoss = false;
    if (state.companionActive && !state.scenicMutedByUser && !isRemoteAmbientLive()) {
      claimAmbientFocus({ ifUnclaimedOnly: true });
    } else {
      syncScene();
    }
  }
}

function applyAudioFocusState(focus, { fromLocalAction = false } = {}) {
  if (!focus || typeof focus !== "object" || focus.seq < state.audioFocus?.seq) return;
  const wasClosed = state.audioFocus?.panel?.open === false;
  const newerStop = Number(focus.remoteCommands?.stopAllSeq || 0) > state.lastSeenStopAllSeq;
  if (focus.panel?.open === false || newerStop) fromLocalAction = true;
  const prevOptAmbient = (!fromLocalAction && state.ambientClaimInFlight && state.ownsAmbientFocus)
    ? state.audioFocus?.ambient
    : null;
  const merged = prevOptAmbient ? { ...focus, ambient: prevOptAmbient } : focus;
  const v = merged.voice || {};
  const a = merged.ambient || {};
  const rc = merged.remoteCommands || {};
  const p = merged.panel || {};
  const focusSig = [
    Number(merged.seq || 0),
    v.playing ? 1 : 0, v.ownerId || "", v.conversationId || "", v.conversationTitle || "",
    a.active ? 1 : 0, a.ownerId || "", a.scene || "", a.layerScene || "", a.conversationTitle || "",
    Number(rc.pauseVoiceSeq || 0), Number(rc.muteAmbientSeq || 0), Number(rc.stopAllSeq || 0),
    Number(rc.nextTrackSeq || 0), Number(rc.prevTrackSeq || 0), Number(rc.toggleVoiceSeq || 0),
    p.open === false ? 0 : 1, p.quiet ? 1 : 0, p.userStopped ? 1 : 0, p.activeInstanceId || "",
    state.ownsVoiceFocus ? 1 : 0, state.ownsAmbientFocus ? 1 : 0, state.ambientClaimInFlight ? 1 : 0,
  ].join("|");

  state.audioFocus = merged;
  if (sessionOffline && (p.open === false || !sessionOfflineFromStop)) {
    sessionOffline = false;
    sessionOfflineFromStop = false;
  }
  if (!fromLocalAction && state.focusWatermarksInit && focusSig === lastFocusAppliedSig) {
    if (sessionClosed()) { renderSessionControl(); return; }
    evaluatePlanBAmbientFocus();
    return;
  }
  lastFocusAppliedSig = focusSig;

  if (!state.focusWatermarksInit) {
    state.focusWatermarksInit = true;
    state.lastSeenPauseVoiceSeq = Number(rc.pauseVoiceSeq || 0);
    state.lastSeenMuteAmbientSeq = Number(rc.muteAmbientSeq || 0);
    state.lastSeenStopAllSeq = Number(rc.stopAllSeq || 0);
    state.lastSeenNextTrackSeq = Number(rc.nextTrackSeq || 0);
    state.lastSeenPrevTrackSeq = Number(rc.prevTrackSeq || 0);
    state.lastSeenToggleVoiceSeq = Number(rc.toggleVoiceSeq || 0);
  }

  const remotePauseHit = Number(rc.pauseVoiceSeq || 0) > state.lastSeenPauseVoiceSeq;
  if (remotePauseHit) state.lastSeenPauseVoiceSeq = Number(rc.pauseVoiceSeq || 0);

  const remoteMuteHit = Number(rc.muteAmbientSeq || 0) > state.lastSeenMuteAmbientSeq;
  if (remoteMuteHit) state.lastSeenMuteAmbientSeq = Number(rc.muteAmbientSeq || 0);

  if (typeof welcomeActive !== "undefined" && welcomeActive && focus.voice?.playing &&
      focus.voice.ownerId !== INSTANCE_ID) cancelVoicePreview();
  const remoteStopAllHit = Number(rc.stopAllSeq || 0) > state.lastSeenStopAllSeq;
  if (remoteStopAllHit) state.lastSeenStopAllSeq = Number(rc.stopAllSeq || 0);

  const remoteNextHit = Number(rc.nextTrackSeq || 0) > state.lastSeenNextTrackSeq;
  if (remoteNextHit) state.lastSeenNextTrackSeq = Number(rc.nextTrackSeq || 0);

  const remotePrevHit = Number(rc.prevTrackSeq || 0) > state.lastSeenPrevTrackSeq;
  if (remotePrevHit) state.lastSeenPrevTrackSeq = Number(rc.prevTrackSeq || 0);

  const remoteToggleHit = Number(rc.toggleVoiceSeq || 0) > state.lastSeenToggleVoiceSeq;
  if (remoteToggleHit) state.lastSeenToggleVoiceSeq = Number(rc.toggleVoiceSeq || 0);

  if (remoteStopAllHit || (!wasClosed && p.open === false)) silenceSession();
  if (remoteStopAllHit && p.open !== false) state.sleeping = false;
  if (wasClosed && p.open !== false) {
    state.sleeping = false;
    state.lastRevision = "";
    if (!p.quiet) {
      // Waking from passive tab-switch sleep: restore persisted ambient preference instead of staying muted.
      state.companionActive = state.config?.companionActive !== false;
      state.scenicMutedByUser = Boolean(state.config?.scenicMuted);
      state.ambientBootTried = false;
    }
  }
  renderSessionControl();
  if (sessionClosed()) return;
  if (p.quiet && !state.ambientClaimInFlight) {
    state.companionActive = false;
    state.scenicMutedByUser = true;
  }

  const localSpeaking = playback.activeMessageId !== null && !playback.finished && (!el.audioEl.paused || playback.synthesizing || playback.transitioning);
  const voicePreemptedByOther = Boolean(v.playing && v.ownerId && v.ownerId !== INSTANCE_ID);
  if (!remoteStopAllHit && localSpeaking &&
      ((!fromLocalAction && voicePreemptedByOther) || (remotePauseHit && state.ownsVoiceFocus && v.ownerId !== INSTANCE_ID))) {
    state.ownsVoiceFocus = false;
    if (typeof maybeSaveBookmark === "function") maybeSaveBookmark({ force: true, finished: false });
    if (playback.synthesizing || playback.transitioning) {
      ++playRequest;
      playbackFailed = true;
      playback.sessionId += 1;
      playback.synthesizing = false;
      playback.transitioning = false;
    }
    el.audioEl.pause();
    scheduleSceneStop(false);
    if (typeof syncPlayerUI === "function") syncPlayerUI();
    if (typeof renderStream === "function") renderStream(true);
    showToast(voicePreemptedByOther ? t("toastVoiceHandedOff") : t("toastVoicePausedRemote"), "info", 2200);
  } else if (v.ownerId === INSTANCE_ID && v.playing) {
    state.ownsVoiceFocus = true;
  } else if (!localSpeaking && v.ownerId !== INSTANCE_ID) {
    state.ownsVoiceFocus = false;
  }

  const ambientPreemptedByOther = Boolean(a.active && a.ownerId && a.ownerId !== INSTANCE_ID);
  if (state.ownsAmbientFocus && ((!fromLocalAction && !state.ambientClaimInFlight && ambientPreemptedByOther) || (remoteMuteHit && a.ownerId !== INSTANCE_ID))) {
    state.ownsAmbientFocus = false;
    if (remoteMuteHit) {
      state.companionActive = false;
      state.scenicMutedByUser = true;
      state.ambientBlockedByAutoplay = false;
    }
    if (el.musicAudioEl && state.musicPlaying && !el.musicAudioEl.paused) {
      el.musicAudioEl.pause();
      state.musicPlaying = false;
    }
    syncScene();
  } else if (a.ownerId === INSTANCE_ID && a.active) {
    state.ownsAmbientFocus = true;
  } else if (!a.active && state.ownsAmbientFocus && !fromLocalAction && !state.ambientClaimInFlight) {
    state.ownsAmbientFocus = false;
    syncScene();
  }

  const isHardwareTarget =
    state.ownsVoiceFocus ||
    (!isRemoteVoiceLive() && !document.hidden && (!focus.panel?.activeInstanceId || focus.panel.activeInstanceId === INSTANCE_ID));
  if (!fromLocalAction && isHardwareTarget) {
    if (remoteNextHit && typeof handleStepAction === "function") handleStepAction(+1);
    else if (remotePrevHit && typeof handleStepAction === "function") handleStepAction(-1);
    else if (remoteToggleHit && typeof handlePrimaryPlay === "function") handlePrimaryPlay();
  }

  evaluatePlanBAmbientFocus();
  renderRemoteFocusUI();
  syncSharedPlayButton();
  updateSceneUI({ skipArt: true });
  if (!fromLocalAction && !isRemoteAmbientLive() && typeof tryAutoStartAmbient === "function") {
    const missingChannel = Boolean(
      state.ownsAmbientFocus &&
      state.companionActive &&
      !state.scenicMutedByUser &&
      !state.musicPlaying &&
      (!sceneContext || sceneContext.state !== "running" || (!primaryChannel && !layerChannel && !primaryReq && !layerReq))
    );
    if (!state.ownsAmbientFocus || missingChannel) {
      if (typeof scheduleAutoStartAmbient === "function") scheduleAutoStartAmbient(80);
      else tryAutoStartAmbient();
    }
  }
  if (fromLocalAction && typeof scheduleNextPoll === "function") scheduleNextPoll(false);
}

// The host owns its tabs. Our shared session can go quiet without discarding a
// draft, navigating a conversation, or asking an agent to close a host window.
let sessionChanging = false;
let sessionSilentWake = false;
let sessionOffline = false;
let sessionOfflineFromStop = false;
let panelIntersects = true;
let lastPanelContact = 0;

function readerVisible() {
  return !document.hidden && panelIntersects && window.innerWidth > 0 && window.innerHeight > 0;
}

function sessionClosed() {
  return sessionOffline || (sessionChanging && !sessionSilentWake) || state.audioFocus?.panel?.open === false;
}

function renderSessionControl() {
  const closed = sessionClosed();
  const curtain = el.sessionCurtain;
  const p = state.audioFocus?.panel;
  // Never flash the stopped curtain on an actively visible view during silent passive-sleep wake.
  const suppressPassiveFlash = Boolean(
    !sessionOffline &&
    p?.open === false &&
    p?.userStopped === false &&
    !p?.quiet &&
    (sessionSilentWake || (!curtain.open && typeof canAutoWakePassiveSleep === "function" && canAutoWakePassiveSleep()))
  );
  const showCurtain = closed && !suppressPassiveFlash;
  const changed = curtain.open !== showCurtain;
  const live = isRemoteVoiceLive() || isRemoteAmbientLive() || state.ownsAmbientFocus ||
    state.ownsVoiceFocus || state.backgroundState?.active || state.musicPlaying || hasSpeechWork();
  el.stopEverywhere.classList.toggle("has-audio", Boolean(live));
  el.stopEverywhere.title = t("stopEverywhereHint");
  el.stopEverywhere.setAttribute("aria-label", t("stopEverywhereHint"));
  el.stopEverywhere.querySelector("span").textContent = t("stopEverywhere");
  el.sessionTitle.textContent = t(sessionChanging ? "sessionWaiting" : sessionOffline ? "sessionUnconfirmed" : "sessionStopped");
  el.sessionReturn.textContent = t(sessionOffline ? "sessionRetry" : "sessionReturn");
  el.sessionReturn.disabled = sessionChanging;
  if (changed) {
    if (showCurtain) curtain.showModal();
    else curtain.close();
  }
  if (!document.hidden && changed && !showCurtain && document.activeElement === document.body) {
    // Never park focus on #stopEverywhere (Space would immediately trigger Stop All!).
    if (el.appRoot) {
      if (el.appRoot.tabIndex < 0) el.appRoot.tabIndex = -1;
      el.appRoot.focus?.({ preventScroll: true });
    }
  }
  if (!document.hidden && showCurtain && !sessionChanging && document.activeElement === document.body) {
    el.sessionReturn.focus({ preventScroll: true });
  }
}

function silenceSession() {
  if (state.ownsVoiceFocus && hasSpeechWork()) maybeSaveBookmark({ force: true, finished: false });
  // Revoke pending synthesis, seeks, auto-read, previews and track loads before pausing.
  ++voiceClaim;
  ++ambientClaimSeq;
  ++playRequest;
  ++playback.sessionId;
  ++musicRequest;
  ++launchGeneration;
  state.sleepEpoch = (state.sleepEpoch || 0) + 1;
  state.chatQueueMsgId = null;
  state.skipNextAutoRead = true;
  state.sleeping = true;
  if (playback.synthesizing || playback.transitioning) playbackFailed = true;
  playback.synthesizing = playback.transitioning = false;
  state.ownsVoiceFocus = state.ownsAmbientFocus = false;
  state.musicPlaying = state.musicLoading = false;
  state.companionActive = state.ambientBlockedByAutoplay = state.planBPausedByFocusLoss = false;
  state.scenicMutedByUser = true;
  state.backgroundState = { active: false, paused: false };
  cancelPreview();
  cancelVoicePreview();
  if (typeof endSketchStrokeSound === "function") endSketchStrokeSound();
  el.audioEl.pause();
  el.musicAudioEl.pause();
  el.musicAudioEl.muted = true;
  if (state.sleepTimerMins) setSleepTimer(0);
  scheduleSceneStop(true);
  flushDyingChannels("primary");
  flushDyingChannels("layer");
  syncPlayerUI();
}

async function changeSession(open, { silent = false } = {}) {
  if (sessionChanging) return;
  sessionChanging = true;
  sessionSilentWake = Boolean(open && silent);
  if (!open) silenceSession();
  renderSessionControl();
  let timer;
  let shouldWakeAmbient = false;
  try {
    const request = callTool("vr_audio_focus", {
      action: "set_panel_open", instanceId: INSTANCE_ID, panelOpen: open,
      expectedStopSeq: state.lastSeenStopAllSeq,
    });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error("Session timed out")), 6000);
    });
    const res = await Promise.race([request, timeout]);
    if (typeof res?.audioFocus?.panel?.open !== "boolean") throw Error("No session state");
    sessionOffline = false;
    sessionOfflineFromStop = false;
    applyAudioFocusState(res.audioFocus, { fromLocalAction: true });
    shouldWakeAmbient = Boolean(open && !res.audioFocus.panel.quiet && !state.scenicMutedByUser && state.companionActive);
  } catch {
    // Never report a global success when only this instance has stopped.
    if (!open) {
      sessionOffline = true;
      sessionOfflineFromStop = true;
    } else if (!silent) {
      showToast(t("toastRequestFailed"), "error");
    }
  } finally {
    clearTimeout(timer);
    sessionChanging = false;
    sessionSilentWake = false;
    renderSessionControl();
    if (shouldWakeAmbient) {
      state.ambientBootTried = false;
      if (typeof unlockScene === "function") unlockScene({ force: !silent });
      if (typeof tryAutoStartAmbient === "function") tryAutoStartAmbient();
    }
    scheduleNextPoll(true);
  }
}
