// Main shell: view/space transitions, event wiring, adaptive polling & instant-boot LQIP.

// Main controller: race-safe state hydration, infinite pagination, playback engine, and settings.

function setView(view) {
  if (view === "list" && state.view !== "list") {
    state.listOpener = document.activeElement;
    setPasteMode(false);
  }
  if (state.view === "list" && view === "player") {
    el.pasteInput.value = state.pastedText || "";
    requestAnimationFrame(() => state.listOpener?.focus?.());
  }
  state.view = view;
  el.appRoot.dataset.view = view;
  el.playerView.hidden = view !== "player";
  el.listView.hidden = view !== "list";
  if (view === "player") {
    renderLyrics();
    syncActiveLyricProgress({ forceScroll: true, smooth: false });
    syncSceneArt();
    startAuraLoop();
  } else {
    closeSceneSheet();
    setSceneArtClass(false);
    stopAuraLoop(true);
    if (state.streamDirty) renderStream(true);
  }
}

// ── UI Event Wiring ──

function setPasteMode(on) {
  if (!on) renderConversations(true);
  el.modeBtn.setAttribute("aria-pressed", String(on));
  el.repliesBtn.setAttribute("aria-pressed", String(!on));
  el.streamWrap.hidden = on;
  el.pasteSheet.hidden = !on;
  syncPlayerUI();
  if (on) el.pasteInput.focus();
}


function openSceneSheet() {
  closeEngineMenu();
  closeSceneTree();
  closeArtPlaque();
  closeConvSheet();
  closeNotesSheet();
  closeSelectionPopover();
  el.sheetBackdrop.hidden = false;
  el.sceneSheet.hidden = false;
  updateSceneUI();
}
function closeSceneSheet() {
  el.sheetBackdrop.hidden = true;
  el.sceneSheet.hidden = true;
}

if (el.convPasteQuickBtn) {
  el.convPasteQuickBtn.addEventListener("click", () => {
    closeConvSheet();
    setView("list");
    setPasteMode(true);
    setTimeout(() => el.pasteInput && el.pasteInput.focus(), 60);
  });
}


el.themeToggleBtn.addEventListener("click", cycleReadingAppearance);
if (el.bookHeaderMeta) el.bookHeaderMeta.addEventListener("click", () => setView("list"));
if (el.bookColophonBtn) {
  el.bookColophonBtn.addEventListener("click", () => {
    if (typeof isStoryMessageId === "function" && isStoryMessageId(playback.activeMessageId)) {
      if (typeof openStoryBooklet === "function") openStoryBooklet(state.activeStoryKey);
    } else if (state.pasteMode) {
      setView("list");
      setPasteMode(true);
    } else {
      setView("list");
    }
  });
}
if (el.scenicSubtitle) {
  el.scenicSubtitle.addEventListener("click", (ev) => {
    ev.stopPropagation();
    setSpace("read");
    syncActiveLyricProgress({ forceScroll: true, smooth: true });
  });
}
el.backPlayerBtn.addEventListener("click", () => setView("player"));
el.repliesBtn.addEventListener("click", () => setPasteMode(false));
el.modeBtn.addEventListener("click", () => setPasteMode(true));
el.settingsBtn.addEventListener("click", () => showSettings(el.settingsPanel.hidden));
el.closeSettingsBtn.addEventListener("click", () => showSettings(false));
el.toastClose.addEventListener("click", hideToast);
el.toastActionBtn.addEventListener("click", () => {
  const fn = toastActionHandler;
  if (typeof fn === "function") fn();
});

// Step 3: Notes Drawer, Quick Highlight, Text-Selection Popover & Cache Export Wiring
el.notesToggleBtn.addEventListener("click", () => {
  if (el.notesSheet.hidden) openNotesSheet();
  else closeNotesSheet();
});
el.notesBackdrop.addEventListener("click", closeNotesSheet);
el.notesCloseBtn.addEventListener("click", closeNotesSheet);
el.notesAddQuickBtn.addEventListener("click", quickHighlightCurrentSentence);
el.notesExportBtn.addEventListener("click", () => triggerReplyAudioExport({ synthesizeMissing: false, allowPartial: false }));
el.exportPartialBtn.addEventListener("click", () => triggerReplyAudioExport({ synthesizeMissing: false, allowPartial: true }));
el.exportSynthBtn.addEventListener("click", () => triggerReplyAudioExport({ synthesizeMissing: true, allowPartial: false }));
el.exportCancelBtn.addEventListener("click", () => { exportPlan = null; el.exportConfirmBox.hidden = true; });

el.notesSendAllBtn.addEventListener("click", () => {
  const draft = state.notesScope === "draft";
  const visible = state.notes.filter(n => !draft || n.status !== "resolved");
  sendNotesToConversation(visible, { asRevision: draft, review: state.notesScope === "all" });
});
el.notesScopeDraftBtn.addEventListener("click", () => {
  state.notesScope = "draft";
  fetchNotesList();
});
el.notesScopeConvBtn.addEventListener("click", () => {
  state.notesScope = "conv";
  fetchNotesList();
});
el.notesScopeAllBtn.addEventListener("click", () => {
  state.notesScope = "all";
  fetchNotesList();
});
el.notesSearchInput.addEventListener("input", () => {
  state.notesQuery = el.notesSearchInput.value.trim();
  invalidateNoteSearch();
  if (notesSearchTimer) clearTimeout(notesSearchTimer);
  notesSearchTimer = setTimeout(fetchNotesList, 180);
});

el.draftToggleInlineBtn.addEventListener("click", () => {
  state.showInlineNotes = !state.showInlineNotes;
  refreshNoteHighlightsInLyrics();
});
el.draftSendRevisionBtn.addEventListener("click", () => sendCurrentDraftRevisionPacket());
el.selIntentRow.querySelectorAll(".intent-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    setSelectionIntent(btn.dataset.intent || "");
    if (typeof playTactileSound === "function") playTactileSound("tap");
    el.selCommentInput.focus();
  });
});

// A click outside a draft must not silently discard ink, switch replies, or start playback.
document.addEventListener("click", ev => {
  if (el.selectionPopover.hidden || el.selectionPopover.contains(ev.target) || ev.target.closest("dialog, #toast")) return;
  if (hasSelectionDraft() || state.savingSelection) {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    dismissSelection();
  }
}, true);
el.lyricsStage.addEventListener("pointerdown", ev => {
  if (ev.pointerType) touchSelection = ev.pointerType !== "mouse";
}, { passive: true });
document.addEventListener("selectionchange", syncTouchSelection);
el.selTools.addEventListener("pointerdown", holdSelectionTool, { passive: true });
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, releaseSelectionTool, { capture: true, passive: true });
}
el.lyricsStage.addEventListener("mouseup", ev => {
  if (!touchSelection) handleLyricsSelectionEnd(ev);
});
el.lyricsStage.addEventListener("keyup", ev => {
  if (ev.shiftKey && ev.key.startsWith("Arrow")) handleLyricsSelectionEnd(ev);
});
el.lyricsStage.addEventListener("scroll", queueSelectionPlacement, { passive: true });
window.addEventListener("resize", queueSelectionPlacement, { passive: true });
for (const event of ["resize", "scroll"]) {
  window.visualViewport?.addEventListener(event, queueSelectionPlacement, { passive: true });
}
el.selTools.addEventListener("click", ev => {
  const tool = ev.target.closest("button")?.dataset.tool;
  if (!tool) return;
  if (tool === "high") {
    if (!hasSelectionDraft()) saveSelectionNote();
  } else {
    if (typeof playTactileSound === "function") playTactileSound("tap");
    showSelectionMode(tool);
  }
});
el.selBackBtn.addEventListener("click", () => {
  const mode = el.selectionPopover.dataset.mode;
  if (mode === "draw" && selectionInk.length) return showSelectionMode("note");
  showSelectionMode("bar");
  el.selTools.querySelector('[data-tool="' + mode + '"]').focus({ preventScroll: true });
});
el.selSketchBtn.addEventListener("click", () => showSelectionMode("draw"));
el.selMoreBtn.addEventListener("click", () => {
  el.selIntentRow.hidden = !el.selIntentRow.hidden;
  syncSelectionEditor();
  placeSelection();
});
el.selCancelBtn.addEventListener("click", dismissSelection);
el.selAttach.addEventListener("change", updateSelectionSubmit);
el.selCommentInput.addEventListener("input", updateSelectionSubmit);
el.selSaveBtn.addEventListener("click", () => saveSelectionNote({ sendToModel: el.selAttach.checked }));
el.selCommentInput.addEventListener("keydown", ev => {
  if (ev.isComposing || ev.keyCode === 229) return;
  if (ev.key === "Enter" && !ev.shiftKey) {
    ev.preventDefault();
    if (!el.selSaveBtn.disabled) el.selSaveBtn.click();
  }
});
if (el.sceneTreePop) {
  el.sceneTreePop.addEventListener("pointerenter", ev => {
    if (ev.pointerType === "touch") return;
    sceneTreeHovering = true;
    cancelSceneTreeAutoClose();
    if (scenicIdleTimer) { clearTimeout(scenicIdleTimer); scenicIdleTimer = null; }
    setScenicIdle(false);
  });
  el.sceneTreePop.addEventListener("pointerleave", ev => {
    if (ev.pointerType === "touch") return;
    sceneTreeHovering = false;
    if (state.sceneTreeRoom && !isScenicDockOrTreeHovered()) {
      scheduleSceneTreeAutoClose(1000, { force: false });
    }
  });
}
if (el.scenicDock) {
  el.scenicDock.addEventListener("pointerenter", ev => {
    if (ev.pointerType === "touch") return;
    scenicDockHovering = true;
    cancelSceneTreeAutoClose();
    if (scenicIdleTimer) { clearTimeout(scenicIdleTimer); scenicIdleTimer = null; }
    setScenicIdle(false);
  });
  el.scenicDock.addEventListener("pointerleave", ev => {
    if (ev.pointerType === "touch") return;
    scenicDockHovering = false;
    if (state.sceneTreeRoom) {
      if (!isScenicDockOrTreeHovered()) {
        scheduleSceneTreeAutoClose(1000, { force: false });
      }
    } else if (canScenicAutoHide()) {
      scheduleScenicIdle(scenicPointerInsideWindow ? 900 : 240);
    }
  });
}

document.addEventListener("mousedown", (ev) => {
  if (!el.selectionPopover.hidden && !el.selectionPopover.contains(ev.target) && !document.querySelector("dialog[open]")) {
    if (hasSelectionDraft() || state.savingSelection) { ev.preventDefault(); return; }
    // A compatibility mouse event can follow a long press or a handle adjustment.
    if (touchSelection && el.selEditor.hidden && el.lyricsStage.contains(ev.target) &&
        !window.getSelection()?.isCollapsed) return;
    closeSelectionPopover();
  }
  if (
    state.sceneTreeRoom &&
    el.sceneTreePop &&
    !el.sceneTreePop.hidden &&
    !el.sceneTreePop.contains(ev.target) &&
    !(el.scenicStrip && el.scenicStrip.contains(ev.target)) &&
    !(el.scenicArtTitleBtn && el.scenicArtTitleBtn.contains(ev.target))
  ) {
    closeSceneTree({ immediate: false, markDismissed: true });
  }
  if (
    state.plaqueOpen &&
    el.artPlaqueCard &&
    !el.artPlaqueCard.hidden &&
    !el.artPlaqueCard.contains(ev.target) &&
    !(el.scenicPlaqueBtn && el.scenicPlaqueBtn.contains(ev.target))
  ) {
    closeArtPlaque({ markDismissed: true });
  }
});

function jumpToRemoteVoiceConversation() {
  const targetId = String(state.audioFocus?.voice?.conversationId || "").trim();
  if (!targetId) return;
  selectConversation(targetId);
}

el.stopEverywhere.addEventListener("click", () => changeSession(false));
el.sessionReturn.addEventListener("click", () => changeSession(!sessionOffline));
el.sessionCurtain.addEventListener("cancel", ev => ev.preventDefault());
el.heroPlayBtn.addEventListener("click", handlePrimaryPlay);
el.newReplyPill.addEventListener("click", playLatestNow);
if (el.remotePauseBtn) el.remotePauseBtn.addEventListener("click", pauseRemoteVoice);
if (el.remoteJumpBtn) el.remoteJumpBtn.addEventListener("click", jumpToRemoteVoiceConversation);
if (el.scenicRemotePauseBtn) el.scenicRemotePauseBtn.addEventListener("click", pauseRemoteVoice);
if (el.scenicRemoteJumpBtn) el.scenicRemoteJumpBtn.addEventListener("click", jumpToRemoteVoiceConversation);
if (el.prevConvJumpBtn) {
  el.prevConvJumpBtn.addEventListener("click", () => {
    if (state.prevConversationId) selectConversation(state.prevConversationId);
  });
}

// ── Cinema-Grade Idle Dock Auto-Hide & Instant Wake inside Scenic Sanctuary ──
let scenicIdleTimer = null;
let lastScenicIdleBumpAt = 0;
let scenicPointerInsideWindow = true;
const scenicTouches = new Set();
let scenicWakeTap = false;
const scenicRestMs = 1800;

function hasKeyboardDockFocus() {
  try {
    return Boolean(el.scenicDock && el.scenicDock.querySelector(":focus-visible"));
  } catch {
    return false;
  }
}

function canScenicAutoHide() {
  if (state.space !== "scenic" || state.view !== "player") return false;
  if (!el.sceneSheet.hidden || !el.settingsPanel.hidden || state.sceneTreeRoom || state.plaqueOpen) return false;
  if (el.scenicDock && el.scenicDock.classList.contains("is-tree-closing")) return false;
  if (el.storySheet && !el.storySheet.hidden) return false;
  if (el.convSheet && !el.convSheet.hidden) return false;
  if (el.notesSheet && !el.notesSheet.hidden) return false;
  if (scenicTouches.size) return false;
  if (!el.scenicDock?.hasAttribute("data-touch") && (el.scenicDock?.matches(":hover") || hasKeyboardDockFocus())) return false;
  return true;
}

function setScenicIdle(idle) {
  const on = Boolean(idle);
  if (el.scenicDock) el.scenicDock.classList.toggle("is-idle-dock", on);
  if (el.appRoot) el.appRoot.classList.toggle("is-scenic-idle", on);
}

function scheduleScenicIdle(delayMs) {
  if (scenicIdleTimer) clearTimeout(scenicIdleTimer);
  // The click following pointerup may close a sheet. Check overlays at expiry.
  if (state.space !== "scenic" || scenicTouches.size) return;
  scenicIdleTimer = setTimeout(() => {
    scenicIdleTimer = null;
    if (canScenicAutoHide()) setScenicIdle(true);
  }, delayMs);
}

function onSceneTreeClosed({ afterPick = false } = {}) {
  try {
    scenicDockHovering = Boolean(el.scenicDock && !el.scenicDock.hasAttribute("data-touch") && el.scenicDock.matches(":hover"));
  } catch {
    scenicDockHovering = false;
  }
  if (!scenicPointerInsideWindow) {
    scheduleScenicIdle(120);
    return;
  }
  if (afterPick) {
    scheduleScenicIdle(850);
    return;
  }
  scheduleScenicIdle(1400);
}

function bumpScenicIdle(ev) {
  if (ev?.pointerType === "touch") return;
  if (ev) {
    el.scenicDock?.removeAttribute("data-touch");
    if (ev.type === "keydown" || ev.type === "pointerdown") scenicWakeTap = false;
  }
  if (ev && (ev.type === "pointermove" || ev.type === "pointerenter" || ev.type === "pointerdown")) {
    scenicPointerInsideWindow = true;
  }
  const now = performance.now();
  const isMove = Boolean(ev && ev.type === "pointermove");
  const isIdleNow = Boolean(el.scenicDock && el.scenicDock.classList.contains("is-idle-dock"));
  // Always wake on the very first pixel when hidden; only throttle timer resets while already visible.
  if (isMove && !isIdleNow && (now - lastScenicIdleBumpAt) < 220) {
    return;
  }
  lastScenicIdleBumpAt = now;
  setScenicIdle(false);
  scheduleScenicIdle(scenicRestMs);
}

// A finger lifting is neither mouse hover nor a departure from the window.
function startScenicTouch(ev) {
  if (ev.pointerType !== "touch") return;
  scenicWakeTap = false;
  el.scenicDock?.setAttribute("data-touch", "");
  scenicPointerInsideWindow = true;
  scenicDockHovering = sceneTreeHovering = false;
  if (state.space !== "scenic" || state.view !== "player") return;
  scenicTouches.add(ev.pointerId);
  scenicWakeTap = el.scenicDock.classList.contains("is-idle-dock") &&
    (ev.target === el.scenicCanvasTap || ev.target === el.scenicSpaceLayer || ev.target.id === "scenicStage");
  clearTimeout(scenicIdleTimer);
  cancelSceneTreeAutoClose();
  setScenicIdle(false);
}

function finishScenicTouch(ev) {
  if (!scenicTouches.delete(ev.pointerId)) return;
  if (ev.type === "pointercancel") scenicWakeTap = false;
  if (scenicTouches.size || state.space !== "scenic") return;
  if (state.sceneTreeRoom) scheduleSceneTreeAutoClose();
  else scheduleScenicIdle(scenicRestMs);
}

// A remote pane can be suspended without pointerup, pointercancel or blur.
function resetTransientTouches() {
  releaseSelectionTool();
  scenicTouches.clear();
  scenicWakeTap = false;
}

function handleScenicWindowLeave(ev) {
  if (ev?.pointerType === "touch") return;
  if (ev?.type === "blur") resetTransientTouches();
  scenicPointerInsideWindow = false;
  scenicDockHovering = false;
  sceneTreeHovering = false;
  if (state.sceneTreeRoom) {
    // Unified curtain-drop: tuck open scene-tree cleanly, which chains straight into hiding the dock
    scheduleSceneTreeAutoClose(240, { force: true });
    return;
  }
  if (canScenicAutoHide()) scheduleScenicIdle(280);
}

["pointermove", "pointerenter", "pointerdown", "keydown"].forEach((evt) => {
  document.addEventListener(evt, bumpScenicIdle, { passive: true });
});
document.addEventListener("pointerdown", startScenicTouch, { capture: true, passive: true });
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, finishScenicTouch, { capture: true, passive: true });
}
// WebKit re-targets compatibility mouse events after a tap. The newly visible
// slider could otherwise jump to the finger position before click even fires.
el.scenicSpaceLayer.addEventListener("touchend", ev => {
  if (scenicWakeTap && ev.cancelable) ev.preventDefault();
}, { passive: false });
el.scenicSpaceLayer.addEventListener("click", ev => {
  if (!scenicWakeTap || !ev.detail) return;
  scenicWakeTap = false;
  ev.preventDefault();
  ev.stopImmediatePropagation();
}, true);
document.documentElement.addEventListener("pointerleave", handleScenicWindowLeave, { passive: true });
window.addEventListener("blur", handleScenicWindowLeave);

// ── Unified Dual-Space Controller: [ 听读 | 赏景 ] ──

function setSpace(nextSpace, { persist = true } = {}) {
  const target = nextSpace === "scenic" ? "scenic" : "read";
  const changed = state.space !== target;
  if (state.view !== "player") setView("player");
  state.space = target;
  if (persist && changed && typeof playTactileSound === "function") playTactileSound("tap");
  state.lastSyncedSpace = target;
  try { localStorage.setItem("avr_last_space", target); } catch {}

  if (target === "scenic") {
    closeConvSheet();
    closeNotesSheet();
    closeSelectionPopover();
    if (!ROOMS[state.currentScene] && state.currentScene !== "study" && !state.customArtFile) {
      state.currentScene = getArtworkMeta(effectiveArtworkId()).audio || state.lastScenicScene || "gemini";
    }
    // Natural sight+sound unity: entering Sanctuary starts ambient sound by default unless explicitly muted.
    if (!state.scenicMutedByUser) {
      state.companionActive = true;
      const sameRemote = isRemoteAmbientLive() && state.audioFocus?.ambient?.scene === state.currentScene;
      if (!sameRemote) claimAmbientFocus({ ifUnclaimedOnly: false });
    }
    unlockScene({ force: !state.scenicMutedByUser });
    syncScene();
    if (persist) persistSceneSettings();
    prefetchNeighborArts();
    bumpScenicIdle();
  } else {
    closeSceneTree();
    closeArtPlaque();
    closeStoryBooklet();
    if (scenicIdleTimer) clearTimeout(scenicIdleTimer);
    setScenicIdle(false);
    // Returning to Read Space keeps ambient sound seamlessly coupled (auto-ducks during speech!)
    syncScenicFocusUI();
    syncSceneArt();
    syncMotionEngines();
    if (persist) persistSceneSettings();
    if (typeof triggerVoiceOnboardingHint === "function") triggerVoiceOnboardingHint();
    renderLyrics();
    syncActiveLyricProgress({ forceScroll: true, smooth: false });
  }
}

el.spaceReadBtn.addEventListener("click", () => setSpace("read"));
el.spaceScenicBtn.addEventListener("click", () => setSpace("scenic"));
if (el.topbarSpacer) {
  el.topbarSpacer.addEventListener("click", () => {
    if (state.view === "player" && state.space === "read") setSpace("scenic");
  });
}

// Only a deliberate tap on the visible canvas switches back to reading.
el.scenicCanvasTap.addEventListener("click", () => {
  if (state.sceneTreeRoom) { closeSceneTree({ immediate: false, markDismissed: true }); return; }
  if (state.plaqueOpen) { closeArtPlaque({ markDismissed: true }); return; }
  // Swallow the click that immediately follows outside-mousedown dismissal of Scene-Tree or Plaque
  // so closing a floating popover NEVER accidentally throws the user into Reading mode!
  if (Date.now() - Math.max(state.sceneTreeDismissedAt || 0, state.plaqueDismissedAt || 0) < 420) return;
  setSpace("read");
});

let readStageDownPt = null;
el.readStage.addEventListener("pointerdown", (ev) => {
  readStageDownPt = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
}, { passive: true });
el.readStage.addEventListener("click", (ev) => {
  if (state.view !== "player" || state.space !== "read") return;
  if (!el.selectionPopover.hidden || !el.notesSheet.hidden || !el.sceneSheet.hidden || !el.convSheet.hidden) return;
  if (Date.now() - (state.lastSelectionTs || 0) < 380) return;
  const sel = window.getSelection ? window.getSelection().toString().trim() : "";
  if (sel) return;
  if (readStageDownPt) {
    const moved = Math.hypot(ev.clientX - readStageDownPt.x, ev.clientY - readStageDownPt.y);
    readStageDownPt = null;
    if (moved > 5) return;
  }
  const target = ev.target;
  if (target === el.readStage || target === el.lyricsStage) {
    setSpace("scenic");
    return;
  }
  if (target && target.closest && target.closest("button, a, input, textarea, select, .inline-note-card, .seg-pin-btn, .note-hl, .doc-table")) {
    return;
  }
});

// Desktop right-click acts on a selection or switches spaces.
el.playerView.addEventListener("contextmenu", (ev) => {
  if (state.view !== "player") return;
  if (!el.settingsPanel.hidden || !el.notesSheet.hidden || !el.convSheet.hidden || !el.sceneSheet.hidden) return;
  const target = ev.target;
  const tag = (target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
  if (target && target.closest && target.closest(".inline-note-card, .sel-popover, .scenic-dock, .controls")) return;
  // Keep the native copy/translate menu. A long press may precede the first range.
  if (state.space === "read" && touchSelection && el.lyricsStage.contains(target)) return;

  if (!el.selectionPopover.hidden && hasSelectionDraft()) { ev.preventDefault(); return; }
  const sel = window.getSelection ? window.getSelection().toString().trim() : "";
  if (state.space === "read" && sel) {
    ev.preventDefault();
    if (typeof handleLyricsSelectionEnd === "function") handleLyricsSelectionEnd(ev, { immediate: true });
    return;
  }
  ev.preventDefault();
  setSpace(state.space === "scenic" ? "read" : "scenic");
});

// Gentle horizontal trackpad swipe in Scenic flips scenes; rightward swipe in Read glides back to Scenic!
let scenicWheelLock = 0;
el.scenicCanvasTap.addEventListener("wheel", (ev) => {
  if (state.space !== "scenic") return;
  if (Math.abs(ev.deltaX) > 26 && Math.abs(ev.deltaX) > Math.abs(ev.deltaY) * 1.3) {
    const now = Date.now();
    if (now - scenicWheelLock < 420) return;
    scenicWheelLock = now;
    ev.preventDefault();
    stepScenicScene(ev.deltaX > 0 ? 1 : -1);
  }
}, { passive: false });

el.readStage.addEventListener("wheel", (ev) => {
  if (state.space !== "read" || state.view !== "player") return;
  if (!el.selectionPopover.hidden || !el.notesSheet.hidden || !el.sceneSheet.hidden || !el.convSheet.hidden) return;
  if (ev.target && ev.target.closest && ev.target.closest(".doc-table-wrap")) return;
  // macOS two-finger swipe right (negative deltaX) glides calmly back into Scenic sanctuary
  if (ev.deltaX < -34 && Math.abs(ev.deltaX) > Math.abs(ev.deltaY) * 1.6) {
    const now = Date.now();
    if (now - scenicWheelLock < 520) return;
    scenicWheelLock = now;
    ev.preventDefault();
    setSpace("scenic");
  }
}, { passive: false });

el.scenicPrevBtn.addEventListener("click", (ev) => { ev.stopPropagation(); closeSceneTree(); stepScenicScene(-1); });
el.scenicNextBtn.addEventListener("click", (ev) => { ev.stopPropagation(); closeSceneTree(); stepScenicScene(+1); });
el.scenicStrip.querySelectorAll(".scenic-pill[data-room]").forEach((btn) => {
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    handleRoomPillClick(btn.dataset.room || "gemini");
  });
});
if (el.scenicArtTitleBtn) {
  el.scenicArtTitleBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const roomId = getActiveRoomId();
    if (!isMultiBranchRoom(roomId)) return;
    if (state.sceneTreeRoom === roomId) closeSceneTree();
    else openSceneTree(roomId);
  });
}
if (el.scenicStoryBtn) {
  el.scenicStoryBtn.addEventListener("click", () => {
    closeSceneTree();
    const key = getCurrentStoryKey();
    if (key) openStoryBooklet(key);
  });
}
if (el.scenicVariantSeg) {
  el.scenicVariantSeg.querySelectorAll(".scenic-var-btn[data-variant]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const v = btn.dataset.variant || "game";
      if (typeof setStudyGeminiVariant === "function") setStudyGeminiVariant(v);
    });
  });
}
if (el.scenicDiptychBtn) {
  el.scenicDiptychBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleDiptychSolo();
    if (state.sceneTreeRoom) syncSceneTreeState(state.sceneTreeRoom);
  });
}
if (el.scenicPlaqueBtn) el.scenicPlaqueBtn.addEventListener("click", () => toggleArtPlaque());
if (el.artPlaqueCloseBtn) el.artPlaqueCloseBtn.addEventListener("click", () => closeArtPlaque());
if (el.artPlaqueReadBtn) {
  el.artPlaqueReadBtn.addEventListener("click", () => {
    const key = getCurrentStoryKey();
    if (key) openStoryBooklet(key);
  });
}
if (el.artPlaqueSpeakBtn) {
  el.artPlaqueSpeakBtn.addEventListener("click", () => {
    const key = getCurrentStoryKey();
    if (key) speakCurrentStory(key);
  });
}
if (el.storyBackdrop) el.storyBackdrop.addEventListener("click", closeStoryBooklet);
if (el.storyCloseBtn) el.storyCloseBtn.addEventListener("click", closeStoryBooklet);
if (el.storySpeakBtn) el.storySpeakBtn.addEventListener("click", () => speakCurrentStory(undefined, true));
document.getElementById("storyRestart").addEventListener("click", () => speakCurrentStory());
if (el.storyPrevPageBtn) el.storyPrevPageBtn.addEventListener("click", () => stepStoryPage(-1));
if (el.storyNextPageBtn) el.storyNextPageBtn.addEventListener("click", () => stepStoryPage(+1));
el.scenicSoundBtn.addEventListener("click", () => {
  toggleAmbientSound({ fromScenic: true });
  el.scenicSoundBtn.blur();
});
el.scenicVolSlider.addEventListener("input", () => {
  const val = Number(el.scenicVolSlider.value || 0);
  state.sceneVolumeVal = val;
  el.sceneVolume.value = String(val);
  if (val > 0) {
    state.lastNonZeroSceneVol = val;
    if (!state.companionActive || !state.ownsAmbientFocus) {
      state.companionActive = true;
      state.scenicMutedByUser = false;
      if (el.musicAudioEl) el.musicAudioEl.muted = false;
      claimAmbientFocus({ ifUnclaimedOnly: false });
      unlockScene({ force: true });
    }
  } else {
    muteAmbientGlobally();
  }
  syncScene();
  persistSceneSettings();
});
el.scenicMixerBtn.addEventListener("click", openSceneSheet);

async function toggleListenMode() {
  const nextMode = state.listenMode === "chat" ? "report" : "chat";
  state.listenMode = nextMode;
  state.chatQueueMsgId = null;
  syncListenModeUI();
  syncScenicFocusUI();
  try {
    const res = await callTool("vr_save_settings", {
      listenMode: nextMode,
      autoRead: nextMode === "chat",
    });
    if (res.config) applyConfigToUI(res.config, { silent: true });
    showToast(
      nextMode === "chat"
        ? t("toastAutoReadOn")
        : t("toastAutoReadOff"),
      "info",
      2200
    );
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

if (el.scenicVoicePlayBtn) el.scenicVoicePlayBtn.addEventListener("click", (ev) => { ev.stopPropagation(); handlePrimaryPlay(); });
if (el.scenicVoicePrevBtn) el.scenicVoicePrevBtn.addEventListener("click", (ev) => { ev.stopPropagation(); handleStepAction(-1, { alternate: ev.altKey }); });
if (el.scenicVoiceNextBtn) el.scenicVoiceNextBtn.addEventListener("click", (ev) => { ev.stopPropagation(); handleStepAction(+1, { alternate: ev.altKey }); });
if (el.scenicVoicePosBtn) el.scenicVoicePosBtn.addEventListener("click", (ev) => { ev.stopPropagation(); setSpace("read"); });

el.readAmbientToggleBtn.addEventListener("click", () => {
  toggleAmbientSound({ fromScenic: false });
  el.readAmbientToggleBtn.blur();
});

el.rewindBtn.addEventListener("click", () => seekGlobalTo(getGlobalElapsed() - 10));
el.forwardBtn.addEventListener("click", () => seekGlobalTo(getGlobalElapsed() + 10));

el.rateTrigger.addEventListener("click", async () => {
  const cur = Number(state.config?.rate || 1.0);
  const idx = RATES.findIndex((r) => Math.abs(r - cur) < 0.05);
  const next = RATES[(idx + 1) % RATES.length];
  if (state.config) state.config.rate = next;
  if (state.config?.provider === "local") {
    // Immediately speed/slow the currently playing local chunk while evicting prefetched future chunks
    // so subsequent sentences synthesize natively at the new speed without pitch shift.
    for (const k of [...playback.audioCache.keys()]) {
      if (k > playback.currentIndex) {
        playback.audioCache.delete(k);
        playback.chunkBakedRates.delete(k);
      }
    }
    const curBaked = playback.chunkBakedRates.get(playback.currentIndex) || cur || 1.0;
    el.audioEl.playbackRate = Math.max(0.6, Math.min(2.0, next / curBaked));
  } else {
    el.audioEl.playbackRate = next;
  }
  el.rateTrigger.textContent = (Number.isInteger(next) ? next.toFixed(1) : String(next)) + "×";
  syncMediaSessionPosition(true);
  try { await callTool("vr_save_settings", { rate: next }); } catch {}
});


el.sceneTrigger.addEventListener("click", openSceneSheet);
el.sheetBackdrop.addEventListener("click", closeSceneSheet);

el.sceneGrid.querySelectorAll(".scene-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const picked = btn.dataset.scene || "";
    state.currentScene = picked;
    if (ROOMS[picked] || picked === "study") {
      state.lastScenicScene = picked;
      // Preserve Custom Local Gallery visual if active; otherwise pair with room artwork
      if (!state.customArtFile) {
        const curId = effectiveArtworkId();
        if (picked === "study") {
          if (curId !== "study_gemini" && curId !== "study_bailong") {
            state.diptychLeft = "study_bailong";
            state.diptychRight = "study_gemini";
            state.currentArtwork = "study_gemini";
            state.roomLastArtwork.gemini = "study_gemini";
          }
        } else if (getArtworkMeta(curId).roomId !== picked) {
          state.currentArtwork = state.roomLastArtwork[picked] || ROOMS[picked].defaultArtwork;
        } else if (picked === "gemini" && (curId === "study_gemini" || curId === "study_bailong")) {
          state.diptychLeft = "bailong";
          state.diptychRight = "gemini";
          state.currentArtwork = "gemini";
          state.roomLastArtwork.gemini = "gemini";
        }
      }
      state.companionActive = true;
      state.scenicMutedByUser = false;
      claimAmbientFocus({ ifUnclaimedOnly: false });
    } else if (!picked) {
      muteAmbientGlobally();
      clearAuraCanvas();
    }
    if (state.layerScene && state.layerScene === state.currentScene) {
      state.layerScene = "";
    }
    cancelPreview();
    unlockScene({ force: Boolean(picked) });
    syncScene();
    persistSceneSettings();
    syncPlayerUI();
  });
});

if (el.snowAmountSeg) {
  el.snowAmountSeg.querySelectorAll(".snow-chip").forEach((btn) => {
    btn.addEventListener("click", () => setSnowAmount(Number(btn.dataset.snow || 1)));
  });
}

el.companionToggleBtn.addEventListener("click", () => {
  toggleAmbientSound({ fromScenic: state.space === "scenic" });
  syncPlayerUI();
});

el.layerSceneSelect.addEventListener("change", () => {
  state.layerScene = el.layerSceneSelect.value || "";
  if (state.layerScene) {
    state.companionActive = true;
    state.scenicMutedByUser = false;
    claimAmbientFocus({ ifUnclaimedOnly: false });
  }
  unlockScene({ force: Boolean(state.layerScene) });
  syncScene();
  persistSceneSettings();
});

el.layerVolume.addEventListener("input", () => {
  state.layerVolumeVal = Number(el.layerVolume.value || 0);
  syncScene();
  persistSceneSettings();
});

el.sheetMotionToggle.addEventListener("click", () => {
  state.sceneMotion = !state.sceneMotion;
  syncMotionEngines();
  if (!state.sceneMotion && !isAudioPlayingNow()) stopAuraLoop(true);
  else startAuraLoop();
  syncSceneArt();
  persistSceneSettings();
});
if (el.sheetSubtitleToggle) {
  el.sheetSubtitleToggle.addEventListener("click", () => {
    state.scenicSubtitles = !state.scenicSubtitles;
    if (el.scenicSubtitlesCheck) el.scenicSubtitlesCheck.checked = state.scenicSubtitles;
    syncScenicFocusUI();
    persistSceneSettings();
    showToast(state.scenicSubtitles ? t("toastSubOn") : t("toastSubOff"), "info", 1600);
  });
}
if (el.crossWindowToggle) {
  el.crossWindowToggle.addEventListener("click", () => {
    state.crossWindowAmbient = !state.crossWindowAmbient;
    evaluatePlanBAmbientFocus();
    updateSceneUI();
    persistSceneSettings();
    showToast(
      state.crossWindowAmbient
        ? t("toastCrossWinOn")
        : t("toastCrossWinOff"),
      "info",
      2400
    );
  });
}

if (el.customArtPrevBtn) el.customArtPrevBtn.addEventListener("click", () => stepCustomArt(-1));
if (el.customArtNextBtn) el.customArtNextBtn.addEventListener("click", () => stepCustomArt(+1));
if (el.customArtToggleBtn) el.customArtToggleBtn.addEventListener("click", () => toggleCustomArtMode());
if (el.openCustomArtConfigBtn) {
  el.openCustomArtConfigBtn.addEventListener("click", () => {
    closeSceneSheet();
    showSettings(true);
    if (el.localDirsDetails) el.localDirsDetails.open = true;
    setTimeout(() => el.customArtDirInput?.focus(), 60);
  });
}

el.musicPlayBtn.addEventListener("click", () => toggleLocalMusic());
el.musicPrevBtn.addEventListener("click", () => playLocalTrackAt(state.musicTrackIndex - 1));
el.musicNextBtn.addEventListener("click", () => playLocalTrackAt(state.musicTrackIndex + 1));
el.musicVolume.addEventListener("input", () => {
  state.musicVolumeVal = Number(el.musicVolume.value || 40);
  updateMusicUI();
  persistSceneSettings();
});
el.musicAudioEl.addEventListener("ended", () => {
  if (state.musicPlaying) playLocalTrackAt(state.musicTrackIndex + 1);
});
el.openMusicConfigBtn.addEventListener("click", () => {
  closeSceneSheet();
  showSettings(true);
  if (el.localDirsDetails) el.localDirsDetails.open = true;
  setTimeout(() => el.musicDirInput.focus(), 60);
});

el.sceneVolume.addEventListener("input", () => {
  const val = Number(el.sceneVolume.value || 0);
  state.sceneVolumeVal = val;
  if (val > 0) {
    state.lastNonZeroSceneVol = val;
    if (!state.companionActive || !state.ownsAmbientFocus) {
      state.companionActive = true;
      state.scenicMutedByUser = false;
      if (el.musicAudioEl) el.musicAudioEl.muted = false;
      claimAmbientFocus({ ifUnclaimedOnly: false });
      unlockScene({ force: true });
    }
  } else {
    muteAmbientGlobally();
  }
  syncScene();
  persistSceneSettings();
});

el.scenePreview.addEventListener("click", () => {
  if (previewing) { endAudition(); return; }
  unlockScene({ force: true });
  previewing = true;
  previewTimer = setTimeout(endAudition, 6500);
  syncScene();
});

el.convTriggerBtn.addEventListener("click", () => {
  if (el.convSheet.hidden) openConvSheet();
  else closeConvSheet();
});
el.convBackdrop.addEventListener("click", closeConvSheet);
el.convCloseBtn.addEventListener("click", closeConvSheet);
el.convSearchInput.addEventListener("input", () => {
  if (convSearchTimer) clearTimeout(convSearchTimer);
  convSearchTimer = setTimeout(() => fetchConversationsList({ reset: true }), 180);
});
el.loadMoreConvsBtn.addEventListener("click", () => fetchConversationsList({ reset: false }));
el.loadMoreMsgsBtn.addEventListener("click", () => loadMoreMessages());

el.prevReplyBtn.addEventListener("click", () => stepReply(+1));
el.nextReplyBtn.addEventListener("click", () => stepReply(-1));
el.replyPosBtn.addEventListener("click", () => setView("list"));

el.followBtn.addEventListener("click", async () => {
  const reqSeq = ++state.stateReqSeq;
  state.userPinnedConv = false;
  state.selectedMessageId = null;
  state.lastRevision = "";
  await stopAllPlayback();
  try {
    const data = await callTool("vr_get_state", { msgOffset: 0, msgLimit: 30 });
    if (reqSeq < state.latestAppliedSeq) return;
    state.latestAppliedSeq = reqSeq;
    hydrateState(data, { silent: true, forceReplaceMessages: true });
    if (state.messages.length) {
      state.selectedMessageId = state.messages[0].id;
      setView("player");
      renderStream(true);
      syncPlayerUI();
    }
    showToast(t("toastFollowOn"), "info", 1500);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
});

const byId = id => document.getElementById(id);
byId("voiceCloseBtn").addEventListener("click", closeEngineMenu);
byId("openPasteBtn").addEventListener("click", () => { setView("list"); setPasteMode(true); });
byId("mixCloseBtn").addEventListener("click", closeSceneSheet);
byId("pasteCancelBtn").addEventListener("click", () => setView("player"));
el.pasteInput.addEventListener("input", syncPasteEditor);
el.pasteClearBtn.addEventListener("click", () => {
  el.pasteInput.value = "";
  syncPasteEditor();
  el.pasteInput.focus();
});
function commitPaste(aloud) {
  const txt = el.pasteInput.value.trim();
  if (!txt) return;
  maybeSaveBookmark({ force: true, finished: playback.finished });
  stopAllPlayback();
  if (txt !== state.pastedText) state.customPasteTitle = "";
  setPastedSource(txt);
  setView("player");
  setSpace("read");
  renderConversations(true);
  syncPlayerUI();
  if (aloud) startPlayback(txt, "__paste__", false);
}
byId("pasteReadBtn").addEventListener("click", () => commitPaste(false));
el.pastePlayBtn.addEventListener("click", () => commitPaste(true));

el.scrubber.addEventListener("input", () => {
  isScrubbing = true;
  const pct = Number(el.scrubber.value) / 10;
  el.scrubber.style.setProperty("--progress", pct.toFixed(2) + "%");
  const total = getTotalDuration();
  if (total > 0) el.timeCur.textContent = fmtTime((pct / 100) * total);
});
el.scrubber.addEventListener("change", () => {
  isScrubbing = false;
  const pct = Number(el.scrubber.value) / 1000;
  const total = getTotalDuration();
  if (total > 0) seekGlobalTo(pct * total);
});

// Main Playback Audio Events
el.audioEl.addEventListener("loadedmetadata", () => {
  const d = el.audioEl.duration;
  if (Number.isFinite(d) && d > 0.1 && playback.currentIndex >= 0) {
    playback.chunkDurations[playback.currentIndex] = d;
    playback.timingVersion = (playback.timingVersion || 0) + 1;
    const chunkTxt = playback.chunks[playback.currentIndex] || "";
    const cm = analyzeSpeechMetrics(chunkTxt);
    if (cm.lang === "en" && cm.latinWords >= 6) {
      const measuredWps = Math.max(1.8, Math.min(3.8, cm.latinWords / d));
      playback.wordsPerSec = (playback.wordsPerSec || 2.65) * 0.6 + measuredWps * 0.4;
    } else {
      const chars = [...chunkTxt].length;
      if (chars >= 20) {
        const measured = Math.max(2.8, Math.min(6.2, chars / d));
        playback.charsPerSec = playback.charsPerSec * 0.6 + measured * 0.4;
      }
    }
    if (playback.pendingSeekSec !== null) {
      el.audioEl.currentTime = Math.max(0, Math.min(d - 0.05, playback.pendingSeekSec));
      playback.pendingSeekSec = null;
      syncActiveLyricProgress({ forceScroll: true, smooth: false });
    }
  }
  updateTimelineUI();
});
el.audioEl.addEventListener("timeupdate", () => {
  if (!isScrubbing) updateTimelineUI();
  if (!el.audioEl.paused) {
    updateScenicSubtitle();
    syncActiveLyricProgress({ forceScroll: false, smooth: true });
    maybeSaveBookmark({ force: false, finished: false });
  }
});
el.audioEl.addEventListener("play", () => {
  if (mediaSource && sceneContext?.state !== "running") unlockScene();
  updateVoiceRoute();
  cancelSceneStop();
});
el.audioEl.addEventListener("playing", () => {
  cancelPreview();
  cancelSceneStop();
  voiceAudible = true;
  unlockScene();
  syncScene();
  syncMusicDucking();
  syncPlayerUI();
  renderStream(true);
  startAuraLoop();
});
el.audioEl.addEventListener("pause", () => {
  // Natural completion queues pause before ended. Let ended advance the
  // segment or release the lease once, without a handoff between segments.
  if (el.audioEl.ended || !el.audioEl.paused) return;
  if (!playback.transitioning) {
    maybeSaveBookmark({ force: true, finished: playback.finished });
    releaseVoiceFocus();
    scheduleSceneStop(false);
  }
  syncPlayerUI();
  renderStream(true);
});
el.audioEl.addEventListener("ended", () => {
  if (state.sleeping || playback.activeMessageId === null || playback.transitioning || !el.audioEl.ended) return;
  const next = playback.currentIndex + 1;
  if (next < playback.chunks.length) {
    playback.transitioning = true;
    cancelSceneStop();
    playChunkAt(playback.sessionId, next, { startOffsetSec: 0 });
  } else {
    playback.finished = true;
    playback.transitioning = false;
    maybeSaveBookmark({ force: true, finished: true });
    releaseVoiceFocus();
    scheduleSceneStop(false);

    // 1. Chat Mode queue handoff: seamlessly read the queued fresh reply!
    if (state.chatQueueMsgId && !state.pasteMode && !isStoryMessageId(playback.activeMessageId)) {
      const queuedId = state.chatQueueMsgId;
      state.chatQueueMsgId = null;
      const msg = state.messages.find((m) => m.id === queuedId);
      if (msg) {
        state.selectedMessageId = msg.id;
        const session = playback.sessionId;
        ensureMessageFullText(msg).then((txt) => {
          if (!state.sleeping && session === playback.sessionId && state.selectedMessageId === msg.id) startPlayback(txt, msg.id, true);
        }).catch(() => {});
        return;
      }
    }

    // 2. Report Mode optional podcast auto-advance: read the next newer reply!
    if (state.listenMode === "report" && state.reportAutoAdvance && !state.pasteMode && !isStoryMessageId(playback.activeMessageId)) {
      const idx = getCurrentReplyIndex();
      if (idx > 0) {
        stepReply(-1, { autoPlay: true });
        return;
      }
    }

    syncPlayerUI();
    renderStream(true);
  }
});
el.audioEl.addEventListener("error", () => {
  if (playback.activeMessageId !== null && !playback.transitioning && !state.sleeping && el.audioEl.error) {
    playbackFailed = true;
    releaseVoiceFocus();
    scheduleSceneStop(false);
    syncPlayerUI();
    showToast(isEn() ? "Audio stopped. Press Play to retry." : "音频中断，可按播放重试。", "error");
  }
});


document.addEventListener("click", async (ev) => {
  const link = ev.target && ev.target.closest ? ev.target.closest("a[data-ext-link]") : null;
  if (!link) return;
  ev.preventDefault();
  const url = link.getAttribute("href");
  if (!url?.startsWith("https://")) return;
  try {
    if (typeof app.openLink === "function") {
      const result = await app.openLink({ url });
      if (!result?.isError) return;
    }
  } catch {
    // Some hosts cannot open external pages. Keep the URL available for manual use.
  }
  await reviewAction(t("linkFallback"), url);
});

// Keyboard Shortcuts (strictly blocked inside inputs/textareas/selects/contentEditable and modal overlays)
document.addEventListener("keydown", (ev) => {
  const target = ev.target;
  if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (sessionClosed() || document.querySelector("dialog[open]")) return;
  if (ev.key === "Escape" && target && [el.notesSearchInput, el.convSearchInput].includes(target) && target.value) {
    ev.preventDefault();
    target.value = "";
    target.dispatchEvent(new Event("input"));
    return;
  }
  if (ev.key === "Escape") {
    if (ev.repeat) return;
    if (el.storySheet && !el.storySheet.hidden) closeStoryBooklet();
    else if (state.sceneTreeRoom) closeSceneTree({ immediate: false, markDismissed: true });
    else if (state.plaqueOpen) closeArtPlaque({ markDismissed: true });
    else if (!el.selectionPopover.hidden) dismissSelection();
    else if (!el.notesSheet.hidden) closeNotesSheet();
    else if (!el.convSheet.hidden) closeConvSheet();
    else if (el.engineMenu && !el.engineMenu.hidden) closeEngineMenu();
    else if (!el.sceneSheet.hidden) closeSceneSheet();
    else if (!el.settingsPanel.hidden) showSettings(false);
    else if (state.view === "list") setView("player");
    else if (state.space === "read") setSpace("scenic");
    return;
  }
  if (el.storySheet && !el.storySheet.hidden) {
    if (ev.key === "ArrowLeft") { ev.preventDefault(); stepStoryPage(-1); return; }
    if (ev.key === "ArrowRight") { ev.preventDefault(); stepStoryPage(+1); return; }
  }
  if (ev.repeat || state.view === "list" || target?.isContentEditable ||
      target?.closest?.("input, textarea, select, [role=textbox], [role=combobox], [role=slider]")) return;
  // Read and Play retain keyboard focus after a click. Keep their native Space/arrow behavior.
  if (!/^[mnv]$/i.test(ev.key) &&
      target?.closest?.("button, a, summary, [role=button], [role=tab]")) return;
  if ((ev.key === "m" || ev.key === "M") && state.view === "player" && state.space === "read" &&
      !el.selectionPopover.hidden && el.selEditor?.hidden && state.pendingSelection) {
    ev.preventDefault();
    quickHighlightCurrentSentence();
    return;
  }
  const modalOpen = Boolean(
    !el.settingsPanel.hidden ||
    (el.storySheet && !el.storySheet.hidden) ||
    !el.convSheet.hidden ||
    (el.engineMenu && !el.engineMenu.hidden) ||
    !el.sceneSheet.hidden ||
    !el.notesSheet.hidden ||
    !el.selectionPopover.hidden
  );
  if (modalOpen) return;
  if (ev.code === "Space") {
    ev.preventDefault();
    if (state.view === "player" && state.space === "scenic") {
      const hasLiveVoice = Boolean(
        (playback.activeMessageId !== null && !playback.finished &&
          (playback.chunks.length > 0 || playback.synthesizing || playback.transitioning)) ||
        state.backgroundState?.active || isRemoteVoiceLive()
      );
      if (hasLiveVoice) {
        handlePrimaryPlay();
      } else {
        toggleAmbientSound({ fromScenic: true });
      }
    } else {
      handlePrimaryPlay();
    }
  } else if ((ev.key === "m" || ev.key === "M") && state.view === "player" && (
      state.space === "read" ||
      (state.space === "scenic" && playback.activeMessageId !== null && playback.chunks.length > 0 && !playback.finished && playback.currentIndex >= 0)
  )) {
    ev.preventDefault();
    quickHighlightCurrentSentence();
  } else if ((ev.key === "n" || ev.key === "N") && state.view === "player") {
    ev.preventDefault();
    if (state.space === "scenic") setSpace("read");
    if (el.notesSheet.hidden) openNotesSheet();
    else closeNotesSheet();
  } else if ((ev.key === "v" || ev.key === "V") && state.view === "player") {
    ev.preventDefault();
    setSpace(state.space === "scenic" ? "read" : "scenic");
  } else if (ev.key === "ArrowLeft" && state.view === "player") {
    ev.preventDefault();
    if (state.space === "scenic") { closeSceneTree({ immediate: true }); stepScenicScene(-1); }
    else if (ev.shiftKey) stepReply(+1);
    else seekGlobalTo(getGlobalElapsed() - 10);
  } else if (ev.key === "ArrowRight" && state.view === "player") {
    ev.preventDefault();
    if (state.space === "scenic") { closeSceneTree({ immediate: true }); stepScenicScene(+1); }
    else if (ev.shiftKey) stepReply(-1);
    else seekGlobalTo(getGlobalElapsed() + 10);
  }
});

document.addEventListener("pointerdown", (ev) => {
  // Never wake AudioContext during pointerdown on a mute button (let click toggle first!)
  if (sessionClosed() || ev.target?.closest?.("#stopEverywhere, #scenicSoundBtn, #readAmbientToggleBtn, #companionToggleBtn")) return;
  unlockScene();
}, { capture: true });
// Pause GPU motion when hidden, keeping ambient audio alive across switches when crossWindowAmbient is enabled.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    resetTransientTouches();
    if (typeof endSketchStrokeSound === "function") endSketchStrokeSound();
    cancelPreview();
    cancelVoicePreview();
    stopAuraLoop();
    pauseMotionClockOnHide();
    if (!state.crossWindowAmbient && state.ownsAmbientFocus && !isSpeechSessionActive()) {
      releaseAmbientFocus();
    }
  } else {
    if (state.space === "scenic" && el.scenicDock.hasAttribute("data-touch")) {
      if (state.sceneTreeRoom) scheduleSceneTreeAutoClose();
      else scheduleScenicIdle(scenicRestMs);
    }
    resumeMotionClockOnShow();
    restoreScenicLayout();
    if (state.view === "player" && isAudioPlayingNow()) startAuraLoop();
    if (typeof maybeAutoWakePassiveSleep === "function") maybeAutoWakePassiveSleep();
    state.ambientBootTried = false;
    if (typeof tryAutoStartAmbient === "function") tryAutoStartAmbient();
    scheduleNextPoll(true);
  }
  syncScene();
});
window.addEventListener("pagehide", () => {
  resetTransientTouches();
  if (typeof endSketchStrokeSound === "function") endSketchStrokeSound();
  if (state.ownsVoiceFocus) maybeSaveBookmark({ force: true, finished: playback.finished });
  releaseAllAudioFocus();
  silenceSession();
  stopAuraLoop();
  destroyAllSceneMotions();
  scheduleSceneStop(true);
  if (sceneContext) sceneContext.suspend().catch(() => {});
});
window.addEventListener("pageshow", (ev) => {
  if (ev.persisted) { state.lastRevision = ""; state.sleeping = sessionClosed(); }
  restoreScenicLayout();
  if (mediaSource && !sessionClosed()) unlockScene();
  scheduleNextPoll(true);
});

// A retained pane can receive the window resize before it gets its final bounds.
// Observe the outer layer, never the inner frame whose dimensions we write.
let scenicLayoutFrame = 0;
function requestScenicLayout() {
  if (scenicLayoutFrame || document.hidden) return;
  scenicLayoutFrame = requestAnimationFrame(() => {
    scenicLayoutFrame = 0;
    const host = el.sceneArtLayer;
    if (document.hidden || !host || host.clientWidth < 8 || host.clientHeight < 8) return;
    if (typeof isStageFading === "function" && isStageFading()) return;
    if (state.space === "scenic" && scenicBounds && scenicBounds.paired !== isWideDiptychActive()) syncSceneArt();
    else layoutScenicFrame();
    if (state.sceneTreeRoom) alignSceneTreeStem(state.sceneTreeRoom);
    resizeMotionEngines();
  });
}
if (el.sceneArtLayer && typeof ResizeObserver === "function") {
  new ResizeObserver(requestScenicLayout).observe(el.sceneArtLayer);
}
window.addEventListener("resize", requestScenicLayout, { passive: true });

// A WebView restored into another pane may keep a suspended animation ticket
// or receive the final size without a media query change. Use a bounded retry.
let scenicSettleTimer = 0;
function restoreScenicLayout() {
  if (scenicLayoutFrame) cancelAnimationFrame(scenicLayoutFrame);
  scenicLayoutFrame = 0;
  requestScenicLayout();
  clearTimeout(scenicSettleTimer);
  scenicSettleTimer = setTimeout(() => {
    if (scenicBoundsChanged()) requestScenicLayout();
  }, 180);
}
window.addEventListener("focus", restoreScenicLayout);
window.visualViewport?.addEventListener("resize", requestScenicLayout, { passive: true });
// Responsive wide/narrow diptych transition (>=820px <-> narrow side pane)
if (window.matchMedia) {
  const diptychMq = window.matchMedia("(min-width: 820px)");
  const onWidthCross = () => {
    if (state.view === "player" && hasArtForCurrentScene()) {
      syncSceneArt();
      syncScenicCaptionUI();
      resizeMotionEngines();
      if (state.sceneTreeRoom) {
        renderSceneTree(state.sceneTreeRoom);
        alignSceneTreeStem(state.sceneTreeRoom);
      }
    }
    if (el.storySheet && !el.storySheet.hidden) {
      renderStorySpread({ animate: false });
    }
  };
  if (typeof diptychMq.addEventListener === "function") diptychMq.addEventListener("change", onWidthCross);
  else if (typeof diptychMq.addListener === "function") diptychMq.addListener(onWidthCross);
}

// Race-Safe Silent Polling with Revision Short-Circuit & Adaptive Audio-Focus Heartbeat
let pollInFlight = false;
let pollTimer = null;

function desiredPollIntervalMs() {
  // Fast 400ms heartbeat during active speech for responsive cross-window audio focus sync.
  if (state.ownsVoiceFocus || isRemoteVoiceLive()) return 400;
  if (state.ownsAmbientFocus || isRemoteAmbientLive() || state.musicLoading || previewPending || previewing || (typeof welcomeActive !== "undefined" && welcomeActive)) return 750;
  return 2400;
}

function scheduleNextPoll(soon = false) {
  if (pollTimer) clearTimeout(pollTimer);
  const wait = soon ? 450 : desiredPollIntervalMs();
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (readerVisible() || state.ownsVoiceFocus || state.ownsAmbientFocus || hasSpeechWork() || state.musicPlaying || state.musicLoading) {
      // Reuse the existing heartbeat. No new timers or network calls while idle.
      if (scenicBoundsChanged()) restoreScenicLayout();
      await pollState(true, false);
    }
    scheduleNextPoll(false);
  }, wait);
}

async function pollState(silent = true, forceFull = false) {
  if (pollInFlight || sessionChanging) return;
  pollInFlight = true;
  const watchdog = setTimeout(checkSessionContact, 15000);
  const reqSeq = ++state.stateReqSeq;
  try {
    const keepPinned = (state.userPinnedConv || isActivelyListening()) && state.selectedConversationId;
    const localVoiceActive = Boolean(
      playback.activeMessageId !== null &&
      !playback.finished &&
      (!el.audioEl.paused || playback.synthesizing || playback.transitioning)
    );
    const ambientActuallyAudible = Boolean(
      (typeof sceneContext !== "undefined" && sceneContext && sceneContext.state === "running" &&
        (primaryChannel || layerChannel || primaryReq || layerReq)) ||
      (state.musicPlaying && !el.musicAudioEl.paused)
    );
    const recentAmbientClaim = state.ambientClaimInFlight || (Date.now() - (state._ambientClaimedAt || 0) < 3500);
    const localAmbientActive = Boolean(
      state.ownsAmbientFocus &&
      (!document.hidden || state.crossWindowAmbient) &&
      (isAnySoundscapeActive() || (state.musicPlaying && !el.musicAudioEl.paused)) &&
      (ambientActuallyAudible || recentAmbientClaim)
    );
    const args = {
      msgOffset: 0,
      msgLimit: 30,
      selectedMessageId: state.selectedMessageId || "",
      includeCatalogs: !state.catalogsLoaded,
      instanceId: INSTANCE_ID,
      localVoiceActive,
      localAmbientActive,
      uiVisible: readerVisible(), trackPresence: true,
      localConversationTitle: getCurrentConversationTitle(),
      localScene: state.currentScene || "",
      localLayerScene: state.layerScene || "",
    };
    if (keepPinned) args.conversationId = state.selectedConversationId;
    if (!forceFull && state.lastRevision) args.knownRevision = state.lastRevision;

    const data = await callTool("vr_get_state", args);
    if (sessionChanging || reqSeq < state.latestAppliedSeq) return; // Discard stale response!
    state.latestAppliedSeq = reqSeq;
    hydrateState(data, { silent });
  } catch {
    checkSessionContact();
  } finally {
    clearTimeout(watchdog);
    pollInFlight = false;
  }
}

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.locale && typeof setHostLocaleHint === "function" && setHostLocaleHint(ctx.locale)) {
    refreshLocalizedUI();
  }
  const persisted = state.config?.theme;
  let localSaved = "";
  try { localSaved = localStorage.getItem("avr_pane_theme") || ""; } catch {}
  const override = persisted || localSaved;
  if (override === "light" || override === "dark") {
    applyPaneTheme(override, false);
  } else if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    applyPaneTheme(ctx.theme, false);
  } else if (!document.documentElement.dataset.theme) {
    const sysDark = Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
    applyPaneTheme(sysDark ? "dark" : "light", false);
  }
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

// Hidden host iframes may keep a visible Document. Check the frame as well.
if (typeof IntersectionObserver === "function") {
  new IntersectionObserver(([entry]) => {
    const visible = Boolean(entry.isIntersecting && entry.intersectionRatio > 0);
    if (panelIntersects === visible) return;
    panelIntersects = visible;
    if (!visible) {
      endAudition();
      cancelVoicePreview();
      stopAuraLoop();
      pauseMotionClockOnHide();
    } else {
      resumeMotionClockOnShow();
      restoreScenicLayout();
      if (state.view === "player" && isAudioPlayingNow()) startAuraLoop();
      if (typeof maybeAutoWakePassiveSleep === "function") maybeAutoWakePassiveSleep();
      state.ambientBootTried = false;
      if (typeof tryAutoStartAmbient === "function") tryAutoStartAmbient();
    }
    scheduleNextPoll(true);
  }, { threshold: [0, 0.01] }).observe(el.appRoot);
}

function checkSessionContact() {
  if (sessionClosed() || !lastPanelContact || Date.now() - lastPanelContact < 14000) return;
  if (!state.ownsVoiceFocus && !state.ownsAmbientFocus && !hasSpeechWork() && !state.musicPlaying) return;
  sessionOffline = true;
  sessionOfflineFromStop = false;
  silenceSession();
  renderSessionControl();
}

let hydratedFromTool = false;
let launchGeneration = 0;
function confirmedLaunchSource(launch, data) {
  // The latest hook may belong to a different window.
  return Boolean(launch.initialSourceToken && launch.initialSourceToken === data.hostSourceToken &&
    data.hostConversationId && data.hostConversationId === data.selectedConversationId);
}

let lastAutoWokeStopSeq = -1;
function canAutoWakePassiveSleep() {
  const p = state.audioFocus?.panel;
  if (!p || p.open !== false || p.userStopped !== false || p.quiet) return false;
  if (sessionChanging || sessionOffline || !readerVisible()) return false;
  const stopSeq = Number(state.audioFocus?.remoteCommands?.stopAllSeq || 0);
  return !(stopSeq > 0 && stopSeq === lastAutoWokeStopSeq);
}
function maybeAutoWakePassiveSleep() {
  if (!canAutoWakePassiveSleep()) return;
  lastAutoWokeStopSeq = Number(state.audioFocus?.remoteCommands?.stopAllSeq || 0);
  changeSession(true, { silent: true });
}

async function loadReader(launch = {}) {
  const generation = ++launchGeneration;
  const data = await callTool("vr_get_state", {
    includeCatalogs: true, msgLimit: 30, instanceId: INSTANCE_ID, uiVisible: readerVisible(), trackPresence: true,
  });
  if (generation !== launchGeneration || sessionChanging) return;
  for (const key of ["initialAutoPlay", "initialText", "initialTitle", "initialOpenSettings", "initialHighlightProvider"]) {
    if (Object.hasOwn(launch, key)) data[key] = launch[key];
  }
  data.confirmedLaunchSource = confirmedLaunchSource(launch, data);
  // A direct request to read text or configure a voice takes precedence.
  const openIntro = !welcomeStarted && wantsWelcome(data,launch);
  welcomeStarted = true;
  if (launch.initialAutoPlay || launch.initialText || launch.initialOpenSettings) {
    if (voiceWelcome.open) closeWelcome();
    welcomeSettings = false;
  }
  state.choosingVoice = openIntro || voiceWelcome.open || welcomeSettings;
  state.latestAppliedSeq = ++state.stateReqSeq;
  hydrateState(data, { silent: false, forceReplaceMessages: true });
  if (openIntro && !sessionClosed()) openWelcome();
  else if (!voiceWelcome.open && !welcomeSettings) state.choosingVoice = false;
  maybeAutoWakePassiveSleep();
}
app.ontoolresult = (result) => {
  if (!result?.structuredContent) return;
  hydratedFromTool = true;
  loadReader(result.structuredContent).catch((err) => {
    showToast(String(err.message || err), "error", 0, {label: isEn() ? "Retry" : "重试", onClick: () => app.ontoolresult(result)});
  });
};
app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
  restoreScenicLayout();
};

function paintInstantBootLqip() {
  try {
    const lastSpace = localStorage.getItem("avr_last_space") || "scenic";
    const lastArt = localStorage.getItem("avr_last_art") || "gemini";
    if (lastSpace === "read") return;
    const meta = getArtworkMeta(lastArt);
    const thumb = typeof getThumbUri === "function" ? getThumbUri(meta.id) : "";
    if (!thumb) return;
    state.currentArtwork = meta.id;
    state.currentScene = meta.audio;
    state.space = "scenic";
    el.appRoot.dataset.space = "scenic";
    el.appRoot.dataset.scene = meta.audio;
    const effPos = typeof getEffectiveArtPosition === "function" ? getEffectiveArtPosition(meta.id) : meta.position;
    applySingleArtBuffer(`art:${meta.id}`, thumb, effPos, {
      slideDir: 0,
      pixelated: Boolean(meta.pixelated),
      lqip: true,
    });
  } catch {}
}

async function boot() {
  if (typeof applyStaticI18n === "function") applyStaticI18n();
  if (typeof markFullI18nApplied === "function") markFullI18nApplied();
  paintInstantBootLqip();
  syncMediaSession();
  try {
    await app.connect();
    applyHostContext(app.getHostContext());
    if (!hydratedFromTool) await loadReader();
    scheduleNextPoll(false);
  } catch (err) {
    showToast(t("toastHostConnectErr", { err: String(err.message || err) }), "error");
  }
}

boot();
