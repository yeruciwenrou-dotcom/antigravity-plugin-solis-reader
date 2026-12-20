// Step 3: Per-reply resume bookmarks, zero-interruption audio-anchored notes,
// text-selection glass popover, cache-reusing audio export, and updateModelContext loop.

let bookmarkLastSavedTs = 0;
let notesSearchTimer = null;

// Bit-exact FNV-1a 32-bit hash over Unicode code points (matches server/core/notes.py)
function computeChunkHash(text) {
  const norm = String(text || "").trim().replace(/\s+/g, " ");
  let h = 0x811c9dc5;
  for (const ch of norm) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function getCurrentConversationTitle() {
  const cur = (state.conversations || []).find((c) => (c.conversationId || c.id) === state.selectedConversationId);
  const cached = state.selectedConv?.conversationId === state.selectedConversationId ? state.selectedConv : null;
  return cur?.title || cached?.title || "";
}

function hasModelContextCapability() {
  try {
    const caps = typeof app.getHostCapabilities === "function" ? app.getHostCapabilities() : null;
    if (caps && typeof caps === "object") {
      if ("updateModelContext" in caps) return Boolean(caps.updateModelContext);
    }
  } catch {}
  return typeof app.updateModelContext === "function";
}

function isRevisionNote(n) {
  return Boolean(n.hasSketch || n.intent || String(noteEdits.get(n.id) ?? n.comment ?? "").trim());
}

function syncDraftActionLabel(open) {
  const attach = hasModelContextCapability();
  el.draftSendRevisionBtn.title = t(attach ? "draftSendRevisionTitle" : "copyRevisionBtn");
  el.draftSendRevisionBtn.textContent = t(attach ? "sendRevisionBtn" : "copyRevisionBtn") + " (" + open + ")";
  el.draftSendRevisionBtn.disabled = open === 0;
}

function syncNotesSendActionLabels() {
  const attach = hasModelContextCapability();
  if (el.selAttach && !el.selectionPopover.hidden) updateSelectionSubmit();
  if (el.notesSendAllBtn) {
    const inDraft = state.notesScope === "draft";
    const items = (state.notes || []).filter(n => !inDraft || n.status !== "resolved");
    const edits = inDraft ? items.filter(isRevisionNote) : [];
    const draft = inDraft && (edits.length > 0 || !items.length);
    const count = edits.length || items.length;
    const label = draft ? t(attach ? "sendRevisionShort" : "copyRevisionShort") : sendActionLabel(true);
    el.notesSendAllBtn.title = attach ? t(draft ? "draftSendRevisionTitle" : "sendNotesTitle") : label;
    el.notesSendAllBtn.textContent = label + " (" + count + ")";
    el.notesSendAllBtn.disabled = !count || Boolean(state.notesLoading);
    el.notesSendAllBtn.hidden = !count;
  }
  if (el.draftSendRevisionBtn) {
    const open = getDraftNotesForCurrentReply().filter(n => n.status !== "resolved" && isRevisionNote(n)).length;
    syncDraftActionLabel(open);
  }
}

function upsertNoteLocal(note) {
  if (!note) return;
  if (note.conversationId === (state.selectedConversationId || "__paste__")) {
    state.convNotes = [note, ...(state.convNotes || []).filter((n) => n.id !== note.id)];
  }
  const matchesDrawer =
    state.notesScope === "all" ||
    (state.notesScope === "conv" && note.conversationId === state.selectedConversationId) ||
    (state.notesScope === "draft" && note.conversationId === (state.selectedConversationId || "__paste__") && note.messageId === getCurrentDraftMessageId());
  if (matchesDrawer && !state.notesQuery) {
    state.notes = [note, ...(state.notes || []).filter((n) => n.id !== note.id)];
  } else {
    state.notes = (state.notes || []).map((n) => (n.id === note.id ? note : n));
  }
}

function replaceNoteLocal(note) {
  if (!note) return;
  state.convNotes = (state.convNotes || []).map((n) => (n.id === note.id ? note : n));
  state.notes = (state.notes || []).map((n) => (n.id === note.id ? note : n));
}

function removeNoteLocal(noteId) {
  state.convNotes = (state.convNotes || []).filter((n) => n.id !== noteId);
  state.notes = (state.notes || []).filter((n) => n.id !== noteId);
}

async function toggleNoteResolved(note) {
  if (!note) return;
  if (!(await savedSnapshot([note]))) return;
  const nextStatus = note.status === "resolved" ? "open" : "resolved";
  try {
    const upd = await callTool("vr_update_note", {
      conversationId: note.conversationId,
      noteId: note.id,
      status: nextStatus,
    });
    if (upd.note) {
      replaceNoteLocal(upd.note);
      if (typeof playTactileSound === "function") playTactileSound("tap");
      refreshNoteHighlightsInLyrics();
      if (!el.notesSheet.hidden) fetchNotesList();
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

// Serialize edits per note. Preserve a failed draft through a redraw and retry
// on blur or before adding it to the chat. Never send the pre-edit object.
const noteEdits = new Map();
const noteWrites = new Map();
function updateNoteCommentEverywhere(note, nextVal) {
  const id = note.id;
  noteEdits.set(id, nextVal);
  const writing = (noteWrites.get(id) || Promise.resolve()).then(async () => {
    try {
      const upd = await callTool("vr_update_note", {
        conversationId: note.conversationId, noteId: id, comment: nextVal,
      });
      if (!upd.note || upd.note.comment !== nextVal) throw new Error("Save failed");
      replaceNoteLocal(upd.note);
      note.comment = nextVal;
      if (noteEdits.get(id) === nextVal) noteEdits.delete(id);
      if (nextVal && typeof playTactileSound === "function") playTactileSound("pen");
      if (!el.lyricsStage.querySelector("textarea:focus")) refreshNoteHighlightsInLyrics();
      return upd.note;
    } catch {
      showToast(isEn() ? "Comment not saved. Edit again or retry before sharing." : "批注未保存，已保留本次编辑，请重试。", "error");
      return null;
    } finally {
      if (noteWrites.get(id) === writing) noteWrites.delete(id);
    }
  });
  noteWrites.set(id, writing);
  return writing;
}

async function savedSnapshot(notes) {
  const result = [];
  for (const note of notes) {
    let saved = note;
    while (noteWrites.has(note.id) || noteEdits.has(note.id)) {
      saved = await (noteWrites.get(note.id) || updateNoteCommentEverywhere(note, noteEdits.get(note.id).trim()));
      if (!saved) return null;
    }
    result.push({ ...saved });
  }
  return result;
}

async function updateNoteIntentEverywhere(note, nextIntent) {
  if (!note) return null;
  if (!(await savedSnapshot([note]))) return null;
  const clean = note.intent === nextIntent ? "" : String(nextIntent || "");
  try {
    const upd = await callTool("vr_update_note", {
      conversationId: note.conversationId,
      noteId: note.id,
      intent: clean,
    });
    if (upd.note) {
      replaceNoteLocal(upd.note);
      note.intent = upd.note.intent || "";
      if (state.editingIntentNoteId === note.id) state.editingIntentNoteId = null;
      if (typeof playTactileSound === "function") playTactileSound("pen");
      refreshNoteHighlightsInLyrics();
      if (!el.notesSheet.hidden) fetchNotesList();
      return upd.note;
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
  return null;
}

async function updateNoteSketchEverywhere(note, sketchPng) {
  if (!note) return null;
  if (sketchPng && !state.supportsNoteSketches) {
    showToast(t("inkUnavailable"), "error");
    return null;
  }
  if (sketchPng && sketchPng.length > 524288) {
    showToast(t("inkTooLarge"), "error");
    return null;
  }
  if (!(await savedSnapshot([note]))) return null;
  try {
    const upd = await callTool("vr_update_note", {
      conversationId: note.conversationId,
      noteId: note.id,
      sketchPng: String(sketchPng || ""),
    });
    if (!upd.note || (sketchPng && !upd.note.hasSketch)) throw new Error(t("inkUnavailable"));
    replaceNoteLocal(upd.note);
    note.hasSketch = Boolean(upd.note.hasSketch);
    if (typeof inlineSketchDrafts !== "undefined") inlineSketchDrafts.delete(note.id);
    if (state.sketchingNoteId === note.id) state.sketchingNoteId = null;
    if (sketchPng && typeof playTactileSound === "function") playTactileSound("pen");
    refreshNoteHighlightsInLyrics();
    if (!el.notesSheet.hidden) fetchNotesList();
    if (sketchPng) showToast(t("sketchSavedToast"), "info", 2000);
    return upd.note;
  } catch (err) {
    showToast(String(err.message || err), "error");
    return null;
  }
}

async function deleteNoteEverywhere(note, { undoNewMark = false } = {}) {
  if (!note) return;
  try {
    const pureHighlight = !isRevisionNote(note);
    const question = note.hasSketch
      ? (isEn() ? "Delete this note and its sketch?" : "删除这条笔记和手绘？")
      : pureHighlight
        ? t("deleteHighlightConfirm")
        : (isEn() ? "Delete this note?" : "删除这条笔记？");
    // Undo is scoped to an untouched highlight made in this panel a moment ago.
    const immediate = undoNewMark && pureHighlight && !noteWrites.has(note.id)
      && state.convNotes.find(n => n.id === note.id) === note && note.status !== "resolved";
    if (!immediate && !await reviewAction(question,
      [note.quote, noteEdits.get(note.id) ?? note.comment].filter(Boolean).join("\n"),
      t("deleteBtn"), [], { destructive: true })) return;
    await noteWrites.get(note.id);
    const res = await callTool("vr_delete_note", {
      conversationId: note.conversationId,
      noteId: note.id,
    });
    if (!res.deleted) throw new Error(isEn() ? "Note not found. Refresh the list." : "找不到这条笔记，请刷新列表。");
    noteEdits.delete(note.id);
    if (typeof inlineSketchDrafts !== "undefined") inlineSketchDrafts.delete(note.id);
    if (state.expandedHighlight === note.id) state.expandedHighlight = null;
    if (state.editingIntentNoteId === note.id) state.editingIntentNoteId = null;
    if (state.sketchingNoteId === note.id) state.sketchingNoteId = null;
    removeNoteLocal(note.id);
    if (note.conversationId === (state.selectedConversationId || "__paste__")) {
      state.notesCount = Number(res.totalCount ?? state.convNotes.length);
      updateNotesBadge();
    }
    refreshNoteHighlightsInLyrics();
    if (!el.notesSheet.hidden) fetchNotesList();
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

function sendActionLabel(compact = false) {
  if (hasModelContextCapability()) return compact ? t("sendToChat") : t("saveAndSend");
  return compact ? t("copyNotes") : t("saveAndCopy");
}

// Match a spoken chunk back to the original raw Markdown/LaTeX paragraph so equations stay pristine in notes
function extractMatchingRawExcerpt(rawText, spokenText, ratio = 0) {
  const raw = String(rawText || "").trim();
  if (!raw) return "";
  const paras = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!paras.length) return "";
  if (paras.length === 1) return paras[0];

  // Tokenize meaningful CJK bigrams / Latin words from spoken text to locate matching raw paragraph
  const tokens = (String(spokenText || "").match(/[A-Za-z0-9_]{3,}|[\u4e00-\u9fff]{2}/g) || []).slice(0, 18);
  let bestIdx = Math.max(0, Math.min(paras.length - 1, Math.round(ratio * (paras.length - 1))));
  let bestScore = -1;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    let score = 0;
    for (const tk of tokens) {
      if (p.includes(tk)) score += 1;
    }
    // Slight positional tie-breaker toward ratio
    const posDist = Math.abs(i / Math.max(1, paras.length - 1) - ratio);
    const total = score - posDist * 0.4;
    if (total > bestScore) {
      bestScore = total;
      bestIdx = i;
    }
  }
  return paras[bestIdx];
}

// ── 1. Per-Reply Resume Bookmarks ──

function maybeSaveBookmark({ force = false, finished = false } = {}) {
  const cid = state.selectedConversationId;
  const mid = playback.activeMessageId === "__paste__" ? state.pastedId : playback.activeMessageId;
  if (!cid || !mid || mid === "__paste__" || (typeof isStoryMessageId === "function" && isStoryMessageId(mid)) || !playback.chunks.length || playback.currentIndex < 0) return;

  const now = Date.now();
  if (!force && !finished && now - bookmarkLastSavedTs < 4000) return;
  bookmarkLastSavedTs = now;

  const chunkIdx = Math.max(0, playback.currentIndex);
  const chunkOffset = Number.isFinite(el.audioEl.currentTime) ? el.audioEl.currentTime : 0;
  const elapsed = getGlobalElapsed();
  const total = getTotalDuration();
  const cHash = computeChunkHash(playback.chunks[chunkIdx] || "");

  if (finished || (total > 4.0 && total > 0 && elapsed / total >= 0.96)) {
    delete state.bookmarks[mid];
  } else if (chunkIdx > 0 || elapsed >= 1.2) {
    state.bookmarks[mid] = {
      conversationId: cid,
      messageId: mid,
      chunkIndex: chunkIdx,
      chunkOffsetSec: Number(chunkOffset.toFixed(2)),
      globalElapsedSec: Number(elapsed.toFixed(2)),
      totalDurationSec: Number(total.toFixed(2)),
      chunkHash: cHash,
    };
  }

  callTool("vr_save_bookmark", {
    conversationId: cid,
    messageId: mid,
    chunkIndex: chunkIdx,
    chunkOffsetSec: chunkOffset,
    globalElapsedSec: elapsed,
    totalDurationSec: total,
    chunkHash: cHash,
    finished: Boolean(finished),
  }).catch(() => {
    if (force && !finished) showToast(isEn() ? "Couldn’t save your reading position." : "阅读位置未能保存。", "error");
  });
}

function resolveBookmarkStart(chunks, bookmark) {
  if (!bookmark || !chunks || !chunks.length) return { index: 0, offset: 0, resumed: false };
  const targetIdx = resolveAnchorChunkIndex(chunks, { anchor: bookmark });
  if (targetIdx < 0) return { index: 0, offset: 0, resumed: false };
  const offset = Math.max(0, Number(bookmark.chunkOffsetSec || 0));
  const resumed = targetIdx > 0 || offset >= 1.2;
  return { index: targetIdx, offset, resumed };
}

// ── 2. Triple-Redundant Note Anchor Resolution ──

function resolveAnchorChunkIndex(chunks, note) {
  if (!chunks || !chunks.length) return 0;
  const anchor = note?.anchor || {};
  if (anchor.chunkHash) {
    const hint = Number(anchor.chunkIndex || 0);
    let exact = -1;
    chunks.forEach((c, i) => {
      if (computeChunkHash(c) === anchor.chunkHash && (exact < 0 || Math.abs(i - hint) < Math.abs(exact - hint))) exact = i;
    });
    if (exact >= 0) return exact;
  }
  const qNorm = String(note?.quote || "").trim().replace(/\s+/g, " ");
  const hintIdx = Number.isFinite(Number(anchor.chunkIndex)) ? Number(anchor.chunkIndex) : -1;
  if (qNorm) {
    const probe = qNorm.slice(0, 28);
    const matches = [];
    chunks.forEach((c, idx) => {
      const cn = String(c || "").trim().replace(/\s+/g, " ");
      if (cn.includes(probe) || (cn.length >= 12 && qNorm.includes(cn.slice(0, 24)))) {
        matches.push(idx);
      }
    });
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      if (hintIdx >= 0) {
        return matches.reduce((best, cur) => (Math.abs(cur - hintIdx) < Math.abs(best - hintIdx) ? cur : best), matches[0]);
      }
      return matches[0];
    }
  }
  if (qNorm || anchor.chunkHash) return -1;
  if (hintIdx >= 0 && hintIdx < chunks.length) return hintIdx;
  const ratio = Math.max(0, Math.min(1, Number(anchor.ratio || 0)));
  return Math.max(0, Math.min(chunks.length - 1, Math.round(ratio * (chunks.length - 1))));
}

function getActiveContextForNote(explicitIdx = null, { exactQuote = false } = {}) {
  const msg = getSelectedMessage();
  const hasPlaying = playback.activeMessageId !== null && playback.chunks.length > 0;
  const rendered = getRenderedSegmentsList();
  const blockToChunk = el.lyricsStage?._blockToChunk;
  const chunkToBlock = el.lyricsStage?._chunkToBlock;

  let idx = 0;
  let curText = "";
  let prevText = "";
  let ratio = 0;
  let offsetSec = hasPlaying ? getGlobalElapsed() : 0;

  if (explicitIdx !== null && rendered.length && explicitIdx >= 0 && explicitIdx < rendered.length) {
    // Explicit DOM editorial block index (per-paragraph pin button or text selection):
    // ALWAYS read text from the rendered editorial block, and map to audio chunk via blockToChunk!
    idx = explicitIdx;
    curText = rendered[idx] || "";
    prevText = idx > 0 ? (rendered[idx - 1] || "") : "";
    ratio = rendered.length > 1 ? idx / (rendered.length - 1) : 0;
    if (hasPlaying) {
      const mappedChunk = Array.isArray(blockToChunk) && blockToChunk[idx] !== undefined
        ? Math.max(0, blockToChunk[idx])
        : Math.min(playback.chunks.length - 1, idx);
      if (mappedChunk !== playback.currentIndex) {
        let acc = 0;
        for (let i = 0; i < mappedChunk; i++) acc += getChunkDur(i);
        offsetSec = acc;
      }
    }
  } else if (hasPlaying) {
    // Keyboard M / quick-highlight during live playback: capture spoken sentence & map to editorial block
    const cIdx = Math.max(0, Math.min(playback.chunks.length - 1, playback.currentIndex));
    curText = playback.chunks[cIdx] || "";
    prevText = cIdx > 0 ? (playback.chunks[cIdx - 1] || "") : "";
    const mappedBlock = Array.isArray(chunkToBlock) && chunkToBlock[cIdx] !== undefined ? chunkToBlock[cIdx] : cIdx;
    idx = mappedBlock;
    ratio = rendered.length > 1 ? mappedBlock / (rendered.length - 1) : (playback.chunks.length > 1 ? cIdx / (playback.chunks.length - 1) : 0);
  } else {
    const segments = rendered.length ? rendered : splitPreviewParagraphs(state.pasteMode ? (state.pastedText || "") : getMessageCleanText(msg));
    idx = explicitIdx !== null && explicitIdx >= 0 && explicitIdx < segments.length
      ? explicitIdx
      : getViewportCenterSegmentIndex();
    curText = segments[idx] || "";
    prevText = idx > 0 ? (segments[idx - 1] || "") : "";
    ratio = segments.length > 1 ? idx / (segments.length - 1) : 0;
  }

  const playingStory = typeof isStoryMessageId === "function" && isStoryMessageId(playback.activeMessageId);
  const rawFull = playingStory
    ? (state.activeStoryPlayback?.rawText || playback.sourceText || "")
    : (state.pasteMode ? (state.pastedText || "") : getMessageRawText(msg));
  const rawExcerpt = !exactQuote && rawFull ? extractMatchingRawExcerpt(rawFull, curText, ratio) : "";
  return {
    conversationId: state.selectedConversationId || "__paste__",
    conversationTitle: playingStory ? (state.activeStoryPlayback?.title || t("storyAria")) : (state.pasteMode ? state.customPasteTitle || t("pasteHeaderLabel") : getCurrentConversationTitle()),
    messageId: getCurrentDraftMessageId(),
    messageIndex: (state.pasteMode || playingStory) ? 0 : (msg?.chronoIndex || msg?.index || 0),
    chunkIndex: idx,
    chunkText: curText,
    rawExcerpt: rawExcerpt.length > Math.max(600, curText.length * 2) ? curText : rawExcerpt,
    chunkHash: computeChunkHash(curText),
    prevContext: prevText,
    offsetSec,
    ratio,
  };
}

// ── 3. Zero-Interruption Quick Highlight (Shortcut M / Flank Button / Per-Paragraph Pin) ──

function formatMarkSnippet(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const limit = isEn() ? 32 : 18;
  const chars = [...clean];
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : clean;
}

function pulseMarkedSegment(chunkIdx) {
  const unit = el.lyricsStage?.children?.[chunkIdx];
  const seg = unit?.classList?.contains("lyric-unit") ? unit.firstElementChild : unit;
  if (!seg || !seg.classList) return;
  try { seg.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch {}
  seg.classList.remove("is-marked-pulse");
  void seg.offsetWidth;
  seg.classList.add("is-marked-pulse");
  setTimeout(() => seg.classList.remove("is-marked-pulse"), 820);
}

async function quickHighlightSegmentAt(explicitIdx = null) {
  const ctx = getActiveContextForNote(explicitIdx);
  if (!ctx.chunkText || !ctx.messageId) {
    showToast(t("toastNoCurrentSeg"), "error", 2000);
    return;
  }
  const existing = findExactOpenNoteForSelection({
    conversationId: ctx.conversationId,
    messageId: ctx.messageId,
    chunkIndex: ctx.chunkIndex,
    quote: ctx.chunkText,
  });
  if (existing) {
    if (!isRevisionNote(existing)) state.expandedHighlight = existing.id;
    state.showInlineNotes = true;
    refreshNoteHighlightsInLyrics();
    if (typeof playTactileSound === "function") playTactileSound("tap");
    pulseMarkedSegment(ctx.chunkIndex);
    const card = el.lyricsStage?.querySelector?.(`.inline-note-card[data-note-id="${existing.id}"]`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      card.classList.remove("is-flash");
      void card.offsetWidth;
      card.classList.add("is-flash");
      setTimeout(() => card.classList.remove("is-flash"), 760);
    }
    showToast(t("alreadyHighlighted"), "info", 2000);
    return;
  }
  try {
    const res = await callTool("vr_add_note", {
      conversationId: ctx.conversationId,
      conversationTitle: ctx.conversationTitle,
      messageId: ctx.messageId,
      messageIndex: ctx.messageIndex,
      quote: ctx.chunkText,
      rawExcerpt: ctx.rawExcerpt,
      prevContext: ctx.prevContext,
      includePrev: false,
      comment: "",
      chunkIndex: ctx.chunkIndex,
      chunkText: ctx.chunkText,
      chunkHash: ctx.chunkHash,
      offsetSec: ctx.offsetSec,
      ratio: ctx.ratio,
    });
    if (res.note) {
      if (typeof playTactileSound === "function") playTactileSound("highlight");
      upsertNoteLocal(res.note);
      if (res.note.conversationId === (state.selectedConversationId || "__paste__")) state.notesCount = Number(res.totalCount ?? state.convNotes.length);
      updateNotesBadge();
      refreshNoteHighlightsInLyrics();
      if (state.view === "player" && state.space === "read") pulseMarkedSegment(ctx.chunkIndex);
      if (!el.notesSheet.hidden) fetchNotesList();

      const msgText = t("toastMarkedQuote", { quote: formatMarkSnippet(ctx.chunkText) });
      const fromLiveAudio = explicitIdx === null;
      if (fromLiveAudio && ctx.prevContext && ctx.prevContext.trim() !== ctx.chunkText.trim()) {
        const savedId = res.note.id;
        const savedCid = res.note.conversationId;
        showToast(msgText, "info", 4400, {
          label: t("actIncludePrev"),
          onClick: async () => {
            try {
              const upd = await callTool("vr_update_note", {
                conversationId: savedCid,
                noteId: savedId,
                includePrev: true,
              });
              if (upd.note) {
                replaceNoteLocal(upd.note);
                refreshNoteHighlightsInLyrics();
                if (!el.notesSheet.hidden) fetchNotesList();
              }
              showToast(t("toastPrevIncluded"), "info", 1800);
            } catch (err) {
              showToast(String(err.message || err), "error");
            }
          },
        });
      } else {
        showToast(msgText, "info", 3800, {
          label: t("undoInk"),
          onClick: () => { hideToast(); deleteNoteEverywhere(res.note, { undoNewMark: true }); },
        });
      }
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

async function quickHighlightCurrentSentence() {
  if (state.pendingSelection && el.selEditor?.hidden !== false) {
    return saveSelectionNote();
  }
  if (state.view === "player" && state.space === "read") {
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.rangeCount && selectedPassage(sel.getRangeAt(0))) {
      handleLyricsSelectionEnd(null, { immediate: true });
      if (state.pendingSelection) return saveSelectionNote();
    }
  }
  const hasActiveVoice = Boolean(
    playback.activeMessageId !== null &&
    playback.chunks.length > 0 &&
    !playback.finished &&
    playback.currentIndex >= 0
  );
  if (hasActiveVoice) {
    return quickHighlightSegmentAt(null);
  }
  if (typeof playTactileSound === "function") playTactileSound("tap");
  showToast(t("toastMarkIdleHint"), "info", 3200);
}

// ── 4. Text-Selection Frosted Glass Popover ──

const selectionLabels = { high: "markText", note: "writeNote", draw: "sketch", revise: "reviseText" };
let selectionRange = null;
let selectionFrame = 0;
let touchSelection = Boolean(globalThis.matchMedia?.("(pointer: coarse)")?.matches);
let selectionDismissTimer = 0;
let selectionToolPointer = null;

// WebKit may collapse the system range on contact, before the tool gets a click.
function holdSelectionTool(ev) {
  if (!touchSelection || ev.pointerType === "mouse" || !ev.target.closest("button")) return;
  clearTimeout(selectionDismissTimer);
  selectionToolPointer = ev.pointerId;
}

function releaseSelectionTool(ev) {
  if (selectionToolPointer === null || (ev && ev.pointerId !== selectionToolPointer)) return;
  selectionToolPointer = null;
  if (window.getSelection()?.isCollapsed) syncTouchSelection();
}

// Native selection handles can keep moving after touchend, without a mouseup.
function syncTouchSelection() {
  if (!touchSelection || selectionToolPointer !== null || state.space !== "read" || state.view !== "player" ||
      (!el.selectionPopover.hidden && !el.selEditor.hidden) || state.savingSelection || hasSelectionDraft() ||
      sessionClosed() || document.querySelector("dialog[open]")) return;
  clearTimeout(selectionDismissTimer);
  const sel = window.getSelection();
  const range = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  const inText = node => {
    const elem = node.nodeType === 1 ? node : node.parentElement;
    return el.lyricsStage.contains(node) && elem?.closest(".lyric-seg") &&
      !elem.closest("button, input, textarea, [contenteditable=true]");
  };
  if (range && inText(range.startContainer) && inText(range.endContainer) && sel.toString().trim()) {
    handleLyricsSelectionEnd(null, { immediate: true });
    return;
  }
  if (el.selectionPopover.hidden) return;
  // Tapping a tool may collapse the native range before the click arrives.
  const pending = state.pendingSelection;
  selectionDismissTimer = setTimeout(() => {
    if (pending === state.pendingSelection && el.selEditor.hidden && !state.savingSelection &&
        !hasSelectionDraft()) closeSelectionPopover({ keepNative: true });
  }, 240);
}

function hasSelectionDraft() {
  return Boolean(state.pendingSelection && (state.selectedIntent || el.selCommentInput.value.trim() || selectionInk.length));
}

function updateSelectionSubmit() {
  const attach = hasModelContextCapability();
  el.selAttachLabel.textContent = t(attach ? "alsoAttach" : "alsoCopy");
  el.selSaveBtn.textContent = t(!el.selAttach.checked ? "saveNote" : attach ? "storeAttach" : "storeCopy");
  el.selSaveBtn.disabled = state.savingSelection || !hasSelectionDraft();
}

function syncSelectionEditor() {
  const mode = el.selectionPopover.dataset.mode;
  const drawing = mode === "draw";
  el.selHeading.textContent = t(selectionLabels[mode] || "writeNote");
  el.selPaper.hidden = !drawing;
  el.selSketchBtn.hidden = drawing;
  el.selMoreBtn.hidden = mode === "revise";
  el.selMoreBtn.setAttribute("aria-expanded", String(!el.selIntentRow.hidden));
  el.selCommentInput.placeholder = t(mode === "note" ? "selPlaceholder" : "selOptional");
  el.selCommentInput.rows = drawing ? 1 : 2;
  _setTxt("selInkLabel", selectionInk.length ? "editSketch" : "addInk");
  for (const btn of el.selIntentRow.querySelectorAll(".intent-chip")) {
    const on = btn.dataset.intent === state.selectedIntent;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  }
  updateSelectionSubmit();
}

function selectionPosition(rect, box, width, height) {
  const left = Math.max(10, Math.min(rect.left + (rect.width - box.width) / 2, width - box.width - 10));
  const below = rect.bottom + 10, above = rect.top - 10 - box.height;
  const top = below + box.height <= height - 10 ? below : above >= 10 ? above :
    Math.min(height - box.height - 10, Math.max(10, below));
  return { left, top: Math.max(10, top) };
}

function placeSelection() {
  const panel = el.selectionPopover;
  if (panel.hidden || !selectionRange) return;
  el.selQuotePreview.hidden = true;
  const touch = panel.hasAttribute("data-touch");
  const viewport = touch && !el.selEditor.hidden ? window.visualViewport : null;
  const width = viewport?.width || innerWidth;
  const height = viewport?.height || innerHeight;
  const left = viewport?.offsetLeft || 0;
  const top = viewport?.offsetTop || 0;
  panel.style.maxHeight = viewport ? Math.max(0, height - 20) + "px" : "";
  panel.style.maxWidth = viewport ? Math.max(0, width - 20) + "px" : "";
  if (el.selEditor.hidden && touch) {
    // A rotation or a scrolling selection handle can temporarily move the text offscreen.
    panel.style.left = panel.style.top = "";
    return;
  }
  const rect = selectionRange.getBoundingClientRect();
  const view = el.lyricsStage.getBoundingClientRect();
  const lost = !rect.width || rect.bottom <= view.top || rect.top >= view.bottom;
  if (lost && el.selEditor.hidden && !hasSelectionDraft()) return closeSelectionPopover();
  const box = panel.getBoundingClientRect();
  const pos = selectionPosition({
    left: rect.left - left, width: rect.width, top: rect.top - top, bottom: rect.bottom - top,
  }, box, width, height);
  pos.top += top;
  pos.left += left;
  if (!el.selEditor.hidden && (lost || (pos.top < rect.bottom && pos.top + box.height > rect.top))) {
    el.selQuotePreview.hidden = false;
    pos.top = top + Math.max(10, (height - panel.offsetHeight) / 2);
  }
  panel.style.left = Math.round(pos.left) + "px";
  panel.style.top = Math.round(pos.top) + "px";
}

function queueSelectionPlacement() {
  if (!el.selectionPopover.hidden && !selectionFrame) {
    selectionFrame = requestAnimationFrame(() => { selectionFrame = 0; placeSelection(); });
  }
}

function showSelectionMode(mode) {
  if (!state.pendingSelection || state.savingSelection) return;
  const bar = mode === "bar";
  if (bar && !hasSelectionDraft()) el.selAttach.checked = false;
  el.selectionPopover.dataset.mode = mode;
  el.selTools.hidden = !bar;
  el.selEditor.hidden = bar;
  if (mode === "draw") mountSketchPad();
  el.selIntentRow.hidden = !state.selectedIntent && mode !== "revise";
  el.selTools.querySelector('[data-tool="high"]').disabled = hasSelectionDraft();
  syncSelectionEditor();
  placeSelection();
  if (bar) return;
  const focus = mode === "draw" ? el.selPaper.querySelector("button[aria-pressed=true]")
    : mode === "revise" ? el.selIntentRow.querySelector("button") : el.selCommentInput;
  focus.focus({ preventScroll: true });
}

function setSelectionIntent(intent) {
  state.selectedIntent = state.selectedIntent === intent ? "" : intent;
  syncSelectionEditor();
}

async function dismissSelection() {
  const pending = state.pendingSelection;
  if (!pending || state.savingSelection || document.querySelector("dialog[open]")) return;
  if (hasSelectionDraft() && !await reviewAction(t("dropDraft"), pending.quote, t("discardDraft"), [], { destructive: true })) return;
  if (pending === state.pendingSelection) closeSelectionPopover();
}

function closeSelectionPopover({ keepNative = false } = {}) {
  clearTimeout(selectionDismissTimer);
  selectionToolPointer = null;
  selectionRange = null;
  globalThis.CSS?.highlights?.delete("solis-selection");
  if (!keepNative && !el.selectionPopover.hidden) window.getSelection()?.removeAllRanges();
  resetSelectionInk();
  state.pendingSelection = null;
  state.selectedIntent = "";
  el.selectionPopover.hidden = true;
  el.selCommentInput.value = "";
  el.selAttach.checked = false;
}

// Range offsets count DOM text, omitting table delimiters and script markers.
// At a shared cell boundary the start belongs to the right, the end to the left.
function quoteOffset(block, node, offset, atEnd) {
  const before = document.createRange();
  before.selectNodeContents(block);
  before.setEnd(node, offset);
  let rest = before.toString().length;
  const runs = block._quoteRuns;
  if (!runs?.length || (!block._quoteCells && rest < runs[0].start)) return rest;
  if (!block._quoteCells) rest -= runs[0].start;
  if (rest === 0 && atEnd) return block._quoteCells ? 0 : runs[0].start;
  for (const run of runs) {
    if (rest === 0 && run.length) return run.start;
    if (rest < run.length) return run.start + run.prefix + rest;
    rest -= run.length;
    if (rest === 0 && atEnd) return run.end;
  }
  return block.dataset.segText.length;
}

function selectedPassage(range) {
  const segment = node => (node.nodeType === 1 ? node : node.parentElement)?.closest(".lyric-seg");
  const first = segment(range.startContainer);
  const last = segment(range.endContainer);
  if (!first || !last || !el.lyricsStage.contains(first) || !el.lyricsStage.contains(last)) return null;
  const chunks = [];
  let segIdx, charStart;
  for (let i = Number(first.dataset.segIdx); i <= Number(last.dataset.segIdx); i++) {
    const block = el.lyricsStage.children[i]?.firstElementChild;
    if (!block?.classList.contains("lyric-seg")) return null;
    const body = block.dataset.segText || "";
    const start = block === first ? quoteOffset(block, range.startContainer, range.startOffset, false) : 0;
    const end = block === last ? quoteOffset(block, range.endContainer, range.endOffset, true) : body.length;
    const raw = body.slice(start, end);
    const text = raw.trim();
    if (!text) continue;
    if (!chunks.length) {
      charStart = start + raw.indexOf(text);
      segIdx = i;
    }
    chunks.push(text);
  }
  return chunks.length ? { rawQuote: chunks.join("\n\n"), segIdx, charStart } : null;
}

function handleLyricsSelectionEnd(ev, { immediate = false } = {}) {
  if (state.view !== "player" || state.space !== "read") return;
  const run = () => {
    if (state.savingSelection || hasSelectionDraft() || state.space !== "read" || state.view !== "player") return;
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const passage = selectedPassage(sel.getRangeAt(0));
    if (!passage) return;
    const { rawQuote, segIdx, charStart } = passage;
    state.lastSelectionTs = Date.now();
    const ctx = getActiveContextForNote(segIdx, { exactQuote: true });
    const charEnd = charStart + rawQuote.length;

    state.pendingSelection = {
      conversationId: ctx.conversationId,
      conversationTitle: ctx.conversationTitle,
      messageId: ctx.messageId,
      messageIndex: ctx.messageIndex,
      quote: rawQuote,
      rawExcerpt: rawQuote,
      prevContext: ctx.prevContext,
      chunkIndex: segIdx,
      chunkText: ctx.chunkText || rawQuote,
      chunkHash: computeChunkHash(ctx.chunkText || rawQuote),
      offsetSec: ctx.offsetSec,
      charStart,
      charEnd,
      ratio: ctx.ratio,
    };

    resetSelectionInk();
    el.selQuotePreview.textContent = "“" + (rawQuote.length > 90 ? rawQuote.slice(0, 90) + "…" : rawQuote) + "”";
    state.selectedIntent = "";
    el.selCommentInput.value = "";
    el.selAttach.checked = false;
    selectionRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (selectionRange && globalThis.CSS?.highlights && globalThis.Highlight) {
      CSS.highlights.set("solis-selection", new Highlight(selectionRange));
    }
    el.selectionPopover.toggleAttribute("data-touch", touchSelection);
    el.selectionPopover.hidden = false;
    showSelectionMode("bar");
  };
  if (immediate) run();
  else setTimeout(run, 16);
}

function findExactOpenNoteForSelection(pend) {
  if (!pend) return null;
  const qNorm = String(pend.quote || "").trim();
  if (!qNorm) return null;
  const cIdx = Number(pend.chunkIndex ?? -1);
  const cStart = Number(pend.charStart ?? -1);
  return (state.convNotes || []).find((n) => {
    if (!n || n.status === "resolved") return false;
    if (n.conversationId !== pend.conversationId || n.messageId !== pend.messageId) return false;
    if (String(n.quote || "").trim() !== qNorm) return false;
    const nIdx = Number(n.anchor?.chunkIndex ?? -1);
    const nStart = Number(n.anchor?.charStart ?? -1);
    return nIdx === cIdx && (cStart < 0 || nStart < 0 || nStart === cStart);
  }) || null;
}

async function saveSelectionNote({ sendToModel = false } = {}) {
  const pend = state.pendingSelection;
  if (!pend || state.savingSelection) return;
  if (pend.conversationId !== (state.selectedConversationId || "__paste__") || pend.messageId !== getCurrentDraftMessageId()) {
    showToast(t("missingSelection"), "warn");
    return;
  }
  const comment = el.selCommentInput.value.trim();
  const intent = state.selectedIntent || "";
  const sketchPng = selectionSketchPng();
  const hasAdditions = Boolean(comment || intent || sketchPng);
  const existing = findExactOpenNoteForSelection(pend);

  // Exact same span already highlighted: never spawn a ghost duplicate — open it instead.
  if (existing && !hasAdditions) {
    closeSelectionPopover();
    try { window.getSelection()?.removeAllRanges(); } catch {}
    if (!isRevisionNote(existing)) state.expandedHighlight = existing.id;
    state.showInlineNotes = true;
    refreshNoteHighlightsInLyrics();
    if (typeof playTactileSound === "function") playTactileSound("tap");
    const card = el.lyricsStage?.querySelector?.(`.inline-note-card[data-note-id="${existing.id}"]`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      card.classList.remove("is-flash");
      void card.offsetWidth;
      card.classList.add("is-flash");
      setTimeout(() => card.classList.remove("is-flash"), 760);
    }
    showToast(t("alreadyHighlighted"), "info", 2000);
    return;
  }

  state.savingSelection = true;
  el.selectionPopover.inert = true;
  el.selSaveBtn.disabled = true;
  try {
    if (sketchPng && !state.supportsNoteSketches) throw new Error(t("inkUnavailable"));
    if (sketchPng.length > 524288) throw new Error(t("inkTooLarge"));
    // Re-selecting an untouched highlight to add a note/tag/sketch upgrades it in place.
    const upgradeExisting = Boolean(existing && hasAdditions && !isRevisionNote(existing));
    const res = upgradeExisting
      ? await callTool("vr_update_note", {
          conversationId: existing.conversationId,
          noteId: existing.id,
          ...(comment ? { comment } : {}),
          ...(intent ? { intent } : {}),
          ...(sketchPng ? { sketchPng } : {}),
        })
      : await callTool("vr_add_note", {
          ...pend,
          ...(sketchPng ? { sketchPng } : {}),
          includePrev: false,
          comment,
          intent,
          status: "open",
        });
    if (!res.note) throw new Error(isEn() ? "Couldn’t save this note. Retry." : "未能保存笔记，请重试。");
    if (sketchPng && !res.note.hasSketch) throw new Error(t("inkUnavailable"));
    if (state.pendingSelection === pend) {
      closeSelectionPopover();
      try { window.getSelection()?.removeAllRanges(); } catch {}
    }
    if (res.note) {
      if (typeof playTactileSound === "function") {
        playTactileSound(isRevisionNote(res.note) ? "pen" : "highlight");
      }
      if (upgradeExisting) replaceNoteLocal(res.note);
      else upsertNoteLocal(res.note);
      if (res.note.conversationId === (state.selectedConversationId || "__paste__")) state.notesCount = Number(res.totalCount ?? state.convNotes.length);
      updateNotesBadge();
      refreshNoteHighlightsInLyrics();
      if (!el.notesSheet.hidden) fetchNotesList();
      if (sendToModel && pend.messageId === getCurrentDraftMessageId() && pend.conversationId === (state.selectedConversationId || "__paste__")) {
        await sendNotesToConversation([res.note], { asRevision: isRevisionNote(res.note) });
      } else {
        const asRevision = isRevisionNote(res.note);
        showToast(t(asRevision ? "toastNoteSaved" : "highlightSaved"), "info", 3800, asRevision ? {
          label: sendActionLabel(true),
          onClick: () => sendNotesToConversation([res.note], { asRevision }),
        } : {
          label: t("undoInk"),
          onClick: () => { hideToast(); deleteNoteEverywhere(res.note, { undoNewMark: true }); },
        });
      }
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  } finally {
    state.savingSelection = false;
    el.selectionPopover.inert = false;
    updateSelectionSubmit();
  }
}

// ── 5. Agent Live Loop: Structured Revision Packet + app.updateModelContext() ──

function sortNotesInDocumentOrder(notesArr) {
  return (notesArr || []).slice().sort((a, b) => {
    const ca = Number(a.anchor?.chunkIndex || 0) - Number(b.anchor?.chunkIndex || 0);
    if (ca !== 0) return ca;
    const sa = Number(a.anchor?.charStart || 0) - Number(b.anchor?.charStart || 0);
    if (sa !== 0) return sa;
    return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  });
}

function formatNotesForModelContext(notesArr, { asRevision = false } = {}) {
  const ordered = (asRevision ? sortNotesInDocumentOrder(notesArr) : notesArr).map(n =>
    n.sketchRef ? { ...n, comment: [n.comment, n.sketchRef].filter(Boolean).join("\n   ") } : n);
  if (isEn()) {
    if (asRevision) {
      const first = ordered[0] || {};
      const src = first.conversationTitle || first.conversationId || "Current Draft";
      const idx = first.messageIndex ? `Reply #${first.messageIndex}` : "Current Draft";
      const lines = [
        `[Draft Revision Sheet · Source: ${src} · ${idx} · ${ordered.length} open item${ordered.length === 1 ? "" : "s"}]`,
        "Please revise the draft using the notes below. Keep the other paragraphs as close to the original as possible and briefly list each change at the end.",
      ];
      ordered.forEach((n, i) => {
        const segNo = Number(n.anchor?.chunkIndex || 0) + 1;
        const intentLbl = getIntentLabel(n.intent || "");
        lines.push(`\n${i + 1}. **[Segment ${segNo} · ${intentLbl}]**`);
        if (n.includePrev && n.prevContext) lines.push(`   - Preceding context: ${n.prevContext}`);
        const quoteStr = n.quote && n.rawExcerpt && n.quote.length < n.rawExcerpt.length * 0.72
          ? `${n.quote} (in paragraph: ${n.rawExcerpt})`
          : (n.rawExcerpt || n.quote);
        lines.push(`   - Quote: ${quoteStr}`);
        if (n.comment) lines.push(`   - Revision note: ${n.comment}`);
        else if (n.intent === "cut") lines.push("   - Revision note: Shorten this passage.");
        else if (n.intent === "expand") lines.push("   - Revision note: Explain this point in more detail.");
        else if (n.intent === "verify") lines.push("   - Revision note: Check this statement and any calculations.");
        else if (n.intent === "keep") lines.push("   - Revision note: Keep this wording.");
      });
      return lines.join("\n");
    }
    const lines = ["[Reading Notes from Solis Reader]"];
    for (const n of ordered) {
      const tStr = fmtTime(n.anchor?.offsetSec || 0);
      const src = n.conversationTitle || n.conversationId || "Current Conversation";
      const idx = n.messageIndex ? `Reply #${n.messageIndex}` : "Excerpt";
      const intentTag = n.intent ? ` · ${getIntentLabel(n.intent)}` : "";
      lines.push(`\n### ${src} · ${idx}${intentTag} (@ ${tStr})`);
      if (n.includePrev && n.prevContext) lines.push(`> [Previous] ${n.prevContext}`);
      lines.push(`> ${n.rawExcerpt || n.quote}`);
      if (n.comment) lines.push(`**My note**: ${n.comment}`);
    }
    return lines.join("\n");
  }

  if (asRevision) {
    const first = ordered[0] || {};
    const src = first.conversationTitle || first.conversationId || "当前文稿";
    const idx = first.messageIndex ? `回复 #${first.messageIndex}` : "当前稿件";
    const lines = [
      `[文稿修订批注单 · 来源：${src} · ${idx} · 共 ${ordered.length} 处待改]`,
      "请按下面的批注改稿，其他段落尽量保持原样。文末请简要列出每处改动。",
    ];
    ordered.forEach((n, i) => {
      const segNo = Number(n.anchor?.chunkIndex || 0) + 1;
      const intentLbl = getIntentLabel(n.intent || "");
      lines.push(`\n${i + 1}. **[第 ${segNo} 段 · ${intentLbl}]**`);
      if (n.includePrev && n.prevContext) {
        lines.push(`   - 前文参考：${n.prevContext}`);
      }
      const quoteStr = n.quote && n.rawExcerpt && n.quote.length < n.rawExcerpt.length * 0.72
        ? `${n.quote}（所属原段：${n.rawExcerpt}）`
        : (n.rawExcerpt || n.quote);
      lines.push(`   - 原句摘录：${quoteStr}`);
      if (n.comment) {
        lines.push(`   - 修改意见：${n.comment}`);
      } else if (n.intent === "cut") {
        lines.push("   - 修改意见：这段请写得简短些。");
      } else if (n.intent === "expand") {
        lines.push("   - 修改意见：这里请再展开说说。");
      } else if (n.intent === "verify") {
        lines.push("   - 修改意见：请核对这里的说法和推导。");
      } else if (n.intent === "keep") {
        lines.push("   - 修改意见：请保留原文。");
      }
    });
    return lines.join("\n");
  }

  const lines = ["[来自 Solis Reader 的听读笔记摘录]"];
  for (const n of ordered) {
    const tStr = fmtTime(n.anchor?.offsetSec || 0);
    const src = n.conversationTitle || n.conversationId || "当前对话";
    const idx = n.messageIndex ? `回复 #${n.messageIndex}` : "摘录";
    const intentTag = n.intent ? ` · ${getIntentLabel(n.intent)}` : "";
    lines.push(`\n### ${src} · ${idx}${intentTag} (@ ${tStr})`);
    if (n.includePrev && n.prevContext) {
      lines.push(`> [前文] ${n.prevContext}`);
    }
    lines.push(`> ${n.rawExcerpt || n.quote}`);
    if (n.comment) {
      lines.push(`**我的批注**：${n.comment}`);
    }
  }
  return lines.join("\n");
}

let preparingNotes = false;
async function sendNotesToConversation(notesArr, options = {}) {
  if (preparingNotes) return;
  preparingNotes = true;
  try {
    await prepareNoteHandoff(notesArr, options);
  } finally {
    preparingNotes = false;
  }
}

async function prepareNoteHandoff(notesArr, { asRevision = false, review = false } = {}) {
  const source = state.selectedConversationId;
  if (notesArr?.length) {
    const saved = await savedSnapshot(notesArr);
    if (!saved || source !== state.selectedConversationId) return;
    notesArr = saved;
  }
  if (!notesArr || !notesArr.length) {
    showToast(t("toastNoNotesToSend"), "info", 1600);
    return;
  }
  if (asRevision) {
    const edits = notesArr.filter(n => n.status !== "resolved" && isRevisionNote(n));
    asRevision = edits.length > 0;
    notesArr = asRevision ? edits : sortNotesInDocumentOrder(notesArr.filter(n => n.status !== "resolved"));
    if (!notesArr.length) return;
  }
  // Older highlights may carry an entire paragraph alongside a partial selection.
  notesArr = notesArr.map(n => n.anchor?.charEnd > n.anchor?.charStart
    ? { ...n, rawExcerpt: n.quote } : n);
  const ordered = asRevision ? sortNotesInDocumentOrder(notesArr) : notesArr;
  let images = [];
  if (ordered.some(n => n.hasSketch)) {
    try {
      images = await prepareSketches(ordered);
    } catch {
      showToast(t("missingInk"), "error");
      return;
    }
    if (source !== state.selectedConversationId) return;
  }
  const md = formatNotesForModelContext(ordered, { asRevision });
  if (images.length || review || notesArr.some(note => note.conversationId !== (source || "__paste__"))) {
    const sources = new Set(ordered.map(n => n.conversationTitle || n.conversationId));
    if (!await reviewAction((images.length ? t("inkConfirm") : sendActionLabel(true)) + " (" + ordered.length + ")",
        [...sources].join(" · ") + "\n\n" + md, sendActionLabel(true), images)) return;
    if (source !== state.selectedConversationId) return;
    if (images.length) {
      try {
        await verifySketches(ordered, images);
      } catch {
        showToast(t("missingInk"), "error");
        return;
      }
      if (source !== state.selectedConversationId) return;
    }
  }
  const structured = {
    source: "solis-reader",
    mode: asRevision ? "revision_packet" : "reading_notes",
    count: ordered.length,
    notes: ordered.map((n) => ({
      id: n.id,
      conversationTitle: n.conversationTitle,
      messageIndex: n.messageIndex,
      chunkIndex: n.anchor?.chunkIndex || 0,
      offsetSec: n.anchor?.offsetSec || 0,
      intent: n.intent || "",
      status: n.status || "open",
      prevContext: n.includePrev ? n.prevContext : "",
      quote: n.rawExcerpt || n.quote,
      spokenQuote: n.quote,
      ...(n.sketchRef ? { sketch: n.sketchRef } : {}),
      comment: n.comment || "",
    })),
  };

  if (hasModelContextCapability() && typeof app.updateModelContext === "function") {
    try {
      const idx = ordered[0]?.messageIndex || 1;
      const label = isEn()
        ? (asRevision
            ? `Revision Notes · Reply #${idx} (${ordered.length})`
            : ordered.length === 1
              ? `Reading Note · Reply #${idx}`
              : `Reading Notes (${ordered.length})`)
        : (asRevision
            ? `改稿批注 · 回复 #${idx}（${ordered.length} 处待改）`
            : ordered.length === 1
              ? `听读笔记 · 回复 #${idx}`
              : `听读笔记（${ordered.length} 条）`);
      await app.updateModelContext({
        content: [
          {
            type: "text",
            text: md,
            _meta: { "com.google.antigravity/ui": { label } },
          },
        ],
        structuredContent: structured,
      });
      showToast(
        asRevision ? t("toastSentRevision", { n: ordered.length }) : t("toastSentNotes", { n: ordered.length }),
        "info",
        3400
      );
      return;
    } catch {
      showToast(isEn() ? "Could not add notes to chat. Your clipboard is unchanged." : "未能添加到对话，剪贴板保持原样。", "error");
      return;
    }
  }

  // Graceful fallback for global full-page view / hosts without updateModelContext
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(md);
      showToast(
        asRevision ? t("toastCopiedRevision", { n: ordered.length }) : t("toastCopiedNotes", { n: ordered.length }),
        "info",
        2800
      );
      return;
    }
  } catch {}
  showToast(t("toastCopyFailed"), "error", 2400);
}

async function sendCurrentDraftRevisionPacket() {
  const openDraftNotes = getDraftNotesForCurrentReply().filter((n) => n.status !== "resolved" && isRevisionNote(n));
  await sendNotesToConversation(openDraftNotes, { asRevision: true });
}

// ── 6. Triple-Redundant Audio Jump-Back (Direct Cross-Page Server Fetch!) ──

async function jumpToNoteAudio(note) {
  if (!note) return;
  const sleepEpoch = state.sleepEpoch;
  closeNotesSheet();
  setView("player");
  setSpace("read");

  if (String(note.messageId).startsWith("__paste__")) {
    if (note.messageId !== state.pastedId || note.conversationId !== (state.selectedConversationId || "__paste__")) {
      showToast(isEn() ? "Open the original pasted text in its chat. Older notes can’t be matched automatically." : "请在原对话重新粘贴同一篇原文。旧版贴文笔记无法自动匹配。", "error");
      return;
    }
    const pasteTxt = (state.pastedText || "");
    if (!pasteTxt) {
      showToast(isEn() ? "Paste area is empty — paste text again to jump back" : "贴文区内容已清空，请重新贴入后再回跳", "error", 2400);
      return;
    }
    state.pasteMode = true;
    await startPlayback(pasteTxt, "__paste__", false, { targetNote: note });
    return;
  }

  if (note.conversationId && note.conversationId !== "__paste__" && note.conversationId !== state.selectedConversationId) {
    await selectConversation(note.conversationId);
  }

  if (sleepEpoch !== state.sleepEpoch || note.conversationId !== state.selectedConversationId) return;
  if (isStoryMessageId(note.messageId)) {
    if (playback.activeMessageId !== note.messageId) {
      showToast(isEn() ? "Open the original story in the same language first." : "请先打开对应语言的原故事并朗读。", "info");
      return;
    }
    const index = resolveAnchorChunkIndex(playback.chunks, note);
    if (index >= 0) { claimVoiceFocus(); playChunkAt(playback.sessionId, index); }
    else showToast(isEn() ? "Passage not found." : "未找到原段落。", "error");
    return;
  }
  let targetMsg = (state.messages || []).find((m) => m.id === note.messageId);
  let fullText = "";

  if (targetMsg) {
    state.selectedMessageId = targetMsg.id;
    fullText = await ensureMessageFullText(targetMsg);
  } else if (note.conversationId && note.messageId && note.messageId !== "__paste__") {
    // Directly fetch older reply outside the current top-30 window — NEVER jump to the wrong reply!
    try {
      const res = await callTool("vr_get_message", {
        conversationId: note.conversationId,
        messageId: note.messageId,
      });
      const detail = res?.message;
      if (detail?.cleanText && state.selectedConversationId === note.conversationId && detail.id === note.messageId) {
        state.messageTextCache.set(detail.id, detail.cleanText);
        if (detail.rawText) state.messageRawTextCache.set(detail.id, detail.rawText);
        state.messages.push(detail);
        targetMsg = detail;
        state.selectedMessageId = detail.id;
        fullText = detail.cleanText;
      }
    } catch {}
  }

  if (sleepEpoch !== state.sleepEpoch) return;
  if (!targetMsg || !fullText || state.selectedConversationId !== note.conversationId) {
    showToast(isEn() ? "Original reply for this note could not be found" : "未找到该笔记对应的原始回复", "error", 2400);
    return;
  }

  state.pasteMode = false;
  if (playback.activeMessageId === targetMsg.id && playback.chunks.length > 0) {
    const idx = resolveAnchorChunkIndex(playback.chunks, note);
    if (idx < 0) return showToast(isEn() ? "Passage not found." : "未找到原段落。", "error");
    claimVoiceFocus();
    playChunkAt(playback.sessionId, idx, { startOffsetSec: 0 });
    showToast(t("toastJumpPlay", { n: idx + 1 }), "info", 1800);
    return;
  }

  await startPlayback(fullText, targetMsg.id, true, { targetNote: note });
}

// ── 7. Zero-Extra-Cost Cache Audio Export ──

let exportPlan = null;
async function triggerReplyAudioExport({ synthesizeMissing = false, allowPartial = false } = {}) {
  if (state.exportBusy) return;
  const sourceId = JSON.stringify([state.selectedConversationId, getCurrentDraftMessageId()]);
  const confirm = synthesizeMissing || allowPartial;
  if (confirm && (!exportPlan || sourceId !== exportPlan.sourceId)) {
    el.exportConfirmBox.hidden = true;
    showToast(isEn() ? "The source changed. Review the new export." : "原文已切换，请重新确认导出。", "error");
    return;
  }
  const msg = playback.activeMessageId && !state.pasteMode
    ? state.messages.find(m => m.id === playback.activeMessageId) : getSelectedMessage();
  let text = "";
  let title = getCurrentConversationTitle();
  let messageIndex = 0;
  let alreadyClean = true;

  if (isStoryMessageId(playback.activeMessageId)) {
    text = playback.sourceText;
    title = state.activeStoryPlayback?.title || t("storyAria");
    alreadyClean = false;
  } else if (state.pasteMode) {
    text = (state.pastedText || "");
    title = state.customPasteTitle || readingTitle(text) || "PastedText";
    alreadyClean = false;
  } else if (msg) {
    try { text = await ensureMessageFullText(msg); }
    catch (err) { showToast(String(err.message || err), "error"); return; }
    if (state.exportBusy || sourceId !== JSON.stringify([state.selectedConversationId, getCurrentDraftMessageId()])) return;
    messageIndex = msg.chronoIndex || msg.index || 0;
    alreadyClean = true;
  }

  if (!text) {
    showToast(t("toastNoTextExport"), "error", 2000);
    return;
  }

  state.exportBusy = true;
  el.notesExportBtn.disabled = true;
  el.exportSynthBtn.disabled = true;
  el.exportPartialBtn.disabled = true;

  if (synthesizeMissing) {
    showToast(t("toastExporting"), "info", 0);
  }

  try {
    const res = await callTool("vr_export_audio", {
      text,
      title,
      messageIndex,
      alreadyClean,
      synthesizeMissing,
      allowPartial,
      confirmation: confirm ? exportPlan.confirmation : "",
    });

    if (res.needsConfirm) {
      if (el.notesSheet.hidden || sourceId !== JSON.stringify([state.selectedConversationId, getCurrentDraftMessageId()])) return;
      exportPlan = { sourceId, confirmation: res.confirmation };
      const preview = text.trim().replace(/\s+/g, " ").slice(0, 72);
      el.exportConfirmText.textContent = [
        title, preview, res.provider + " · " + res.voice,
        t("exportConfirmMsg", { total: res.totalChunks, cached: res.cachedChunks, missing: res.missingChunks }),
        res.provider === "local" ? "" : (isEn() ? "Your provider may charge for new audio." : "服务商可能对补齐的音频收费。")
      ].filter(Boolean).join(" · ");
      el.exportPartialBtn.hidden = !(Number(res.cachedChunks || 0) > 0);
      el.exportConfirmBox.hidden = false;
      return;
    }

    el.exportConfirmBox.hidden = true;
    exportPlan = null;
    if (res.ok) {
      const detail = res.format === "zip"
        ? t("exportDetailZip")
        : (res.synthesizedChunks > 0 ? t("exportDetailSynth", { n: res.synthesizedChunks }) : t("exportDetailZeroCost"));
      showToast(t("toastExportDone", { fmt: `${res.sizeMb} MB`, detail, name: res.filename }), "info", 4200);
    }
  } catch (err) {
    showToast(t("toastExportFailed", { err: localizeServerError(err.message || err) }), "error");
  } finally {
    state.exportBusy = false;
    el.notesExportBtn.disabled = false;
    el.exportSynthBtn.disabled = false;
    el.exportPartialBtn.disabled = false;
  }
}

// ── 8. Notes Drawer UI Rendering & Controls ──

function updateNotesBadge() {
  const n = Number(state.notesCount || 0);
  el.notesBadge.textContent = n > 99 ? "99+" : String(n);
  el.notesBadge.hidden = n <= 0;
  el.notesToggleBtn.classList.toggle("on", !el.notesSheet.hidden);
}

let noteRequest = 0;
function invalidateNoteSearch() {
  ++noteRequest;
  state.notesLoading = true;
  state.notes = [];
  syncNotesSendActionLabels();
  el.notesList.textContent = t("loading");
  el.notesSheetCount.textContent = "";
}

async function fetchNotesList() {
  invalidateNoteSearch();
  const request = noteRequest;
  const scope = state.notesScope;
  const draft = scope === "draft";
  const cid = state.selectedConversationId || "__paste__";
  const mid = draft ? getCurrentDraftMessageId() : "";
  const query = state.notesQuery || "";
  const current = () => request === noteRequest && scope === state.notesScope &&
    cid === (state.selectedConversationId || "__paste__") && query === (state.notesQuery || "") &&
    (!draft || mid === getCurrentDraftMessageId());
  try {
    const notes = [];
    let offset = 0;
    while (!draft || mid) {
      const res = await callTool("vr_list_notes", {
        conversationId: scope === "all" ? "" : cid, messageId: mid,
        sortOrder: draft ? "document" : "newest", query, limit: 100, offset,
      });
      if (!current()) return;
      notes.push(...res.notes);
      if (!res.hasMore) break;
      if (!(res.nextOffset > offset)) throw new Error("Invalid offset");
      offset = res.nextOffset;
    }
    if (!current()) return;
    state.notesLoading = false;
    state.notes = notes;
    if (scope === "conv" && !query) {
      state.convNotes = notes;
      state.notesCount = notes.length;
      updateNotesBadge();
      refreshNoteHighlightsInLyrics();
    }
    renderNotesList();
  } catch {
    if (!current()) return;
    el.notesList.textContent = "";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "s-btn";
    retry.textContent = isEn() ? "Couldn’t load notes. Retry" : "笔记加载失败，点击重试";
    retry.onclick = fetchNotesList;
    el.notesList.appendChild(retry);
  }
}

function renderNotesList() {
  const isDraft = state.notesScope === "draft";
  const list = isDraft ? sortNotesInDocumentOrder(state.notes || []) : (state.notes || []);
  el.notesSheetCount.textContent = list.length ? t("notesCountUnit", { n: list.length }) : "";
  el.notesSearchInput.hidden = !list.length && !state.notesQuery && !el.notesSearchInput.value;
  if (el.notesScopeDraftBtn) el.notesScopeDraftBtn.classList.toggle("is-on", isDraft);
  el.notesScopeConvBtn.classList.toggle("is-on", state.notesScope === "conv");
  el.notesScopeAllBtn.classList.toggle("is-on", state.notesScope === "all");
  syncNotesSendActionLabels();
  for (const [btn, scope] of [[el.notesScopeDraftBtn, "draft"], [el.notesScopeConvBtn, "conv"], [el.notesScopeAllBtn, "all"]]) {
    btn?.setAttribute("aria-pressed", String(state.notesScope === scope));
  }
  el.notesList.textContent = "";

  if (!list.length) {
    const emp = document.createElement("div");
    emp.className = "notes-empty";
    emp.innerHTML = state.notesQuery
      ? "<strong>" + t("noNoteMatches") + "</strong><span>" + t("searchNoteHint") + "</span>"
      : t(isDraft ? "notesEmptyDraft" : "notesEmptyAll");
    el.notesList.appendChild(emp);
    return;
  }

  for (const n of list) {
    const resolved = n.status === "resolved";
    const intent = n.intent || "";
    const pureHighlight = !isRevisionNote(n);
    const card = document.createElement("article");
    const toneClass = intent ? ` intent-${intent}` : (pureHighlight ? " is-highlight" : " is-note-only");
    card.className = "note-card" + toneClass + (resolved ? " is-resolved" : "");

    // Header: intent/highlight badge + reply index + timestamp + prevContext chip
    const head = document.createElement("div");
    head.className = "note-card-head";

    const metaWrap = document.createElement("div");
    metaWrap.className = "inline-note-badges";
    const pill = document.createElement("span");
    pill.className = "intent-pill" + (intent ? ` intent-${intent}` : (pureHighlight ? " is-highlight" : " is-note-only")) + (resolved ? " is-resolved" : "");
    const lbl = pureHighlight && !resolved ? t("intentHighlight") : getIntentLabel(intent);
    pill.textContent = resolved ? `✓ ${lbl}` : lbl;
    metaWrap.appendChild(pill);

    const meta = document.createElement("span");
    meta.className = "note-meta";
    const tStr = fmtTime(n.anchor?.offsetSec || 0);
    const segNo = Number(n.anchor?.chunkIndex || 0) + 1;
    const idxPart = isDraft ? t("segNumber", { n: segNo }) : (n.messageIndex ? t("replyRef", { n: n.messageIndex }) : t("excerptLabel"));
    const titleLim = isEn() ? 20 : 14;
    meta.textContent =
      state.notesScope === "all" && n.conversationTitle
        ? `${n.conversationTitle.slice(0, titleLim)} · ${idxPart} · ${tStr}`
        : `${idxPart} · ${tStr}`;
    metaWrap.appendChild(meta);
    head.appendChild(metaWrap);

    if (n.prevContext) {
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "note-mini-chip" + (n.includePrev ? " is-on" : "");
      prevBtn.textContent = n.includePrev ? t("prevCtxIncluded") : t("prevCtxAdd");
      prevBtn.title = t("prevCtxTitle");
      prevBtn.addEventListener("click", async () => {
        const nextVal = !Boolean(n.includePrev);
        try {
          const upd = await callTool("vr_update_note", {
            conversationId: n.conversationId,
            noteId: n.id,
            includePrev: nextVal,
          });
          if (upd.note) {
            replaceNoteLocal(upd.note);
            renderNotesList();
          }
        } catch (err) {
          showToast(String(err.message || err), "error");
        }
      });
      head.appendChild(prevBtn);
    }
    card.appendChild(head);

    if (n.includePrev && n.prevContext) {
      const prevEl = document.createElement("div");
      prevEl.className = "note-prev-ctx";
      prevEl.textContent = n.prevContext;
      card.appendChild(prevEl);
    }

    const qEl = document.createElement("blockquote");
    qEl.className = "note-quote";
    // A selection already contains the displayed text. Don't parse it as Markdown again.
    const selectedText = n.anchor?.charEnd > n.anchor?.charStart;
    const quoteRaw = selectedText ? n.quote : String(n.rawExcerpt || n.quote || "")
      .split("\n")
      .filter((ln) => !/^\s*\|[\s:|-]+\|\s*$/.test(ln))
      .join("\n")
      .trim();
    if (!selectedText && typeof parseInlineMarkdownTokens === "function" && typeof appendPhysicsMathDom === "function") {
      const toks = parseInlineMarkdownTokens(quoteRaw);
      for (const tok of toks) {
        if (tok.type === "math") {
          const span = document.createElement("span");
          span.className = "doc-math" + (tok.text.length <= 28 ? " is-short-math" : "");
          if (tok.rawExpr) appendPhysicsMathDom(span, tok.rawExpr);
          else span.textContent = tok.text;
          qEl.appendChild(span);
        } else if (tok.type === "strong") {
          const st = document.createElement("strong");
          st.textContent = tok.text;
          qEl.appendChild(st);
        } else if (tok.type === "em") {
          const em = document.createElement("em");
          em.textContent = tok.text;
          qEl.appendChild(em);
        } else if (tok.type === "code") {
          const cd = document.createElement("code");
          cd.className = "doc-code";
          cd.textContent = tok.text;
          qEl.appendChild(cd);
        } else {
          qEl.appendChild(document.createTextNode(tok.text));
        }
      }
    } else {
      qEl.textContent = quoteRaw;
    }
    card.appendChild(qEl);
    if (n.hasSketch) addSketchButton(card, n);

    const cInput = document.createElement("textarea");
    cInput.rows = 1;
    cInput.className = "note-comment-input";
    cInput.placeholder = pureHighlight ? t("highlightCommentPh") : t("noteCommentPh");
    cInput.value = noteEdits.get(n.id) ?? n.comment ?? "";
    cInput.setAttribute("aria-label", cInput.placeholder);
    cInput.addEventListener("input", () => noteEdits.set(n.id, cInput.value));
    const autoSizeComment = () => {
      cInput.style.height = "auto";
      cInput.style.height = Math.max(28, cInput.scrollHeight) + "px";
    };
    cInput.addEventListener("input", autoSizeComment);
    const commitComment = async () => {
      const nextVal = cInput.value.trim();
      if (nextVal === (n.comment || "") && !noteWrites.has(n.id)) { noteEdits.delete(n.id); return; }
      await updateNoteCommentEverywhere(n, nextVal);
    };
    cInput.addEventListener("blur", commitComment);
    cInput.addEventListener("keydown", (ev) => {
      if (!ev.isComposing && ev.keyCode !== 229 && ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); cInput.blur(); }
    });
    card.appendChild(cInput);
    requestAnimationFrame(autoSizeComment);

    const foot = document.createElement("div");
    foot.className = "note-card-foot";

    const addFootBtn = (cls, iconName, labelText, onClick, title = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "note-foot-btn" + (cls ? " " + cls : "");
      if (title) btn.title = title;
      if (iconName && typeof makeNoteIcon === "function") {
        const ico = makeNoteIcon(iconName);
        if (ico) btn.appendChild(ico);
      }
      const sp = document.createElement("span");
      sp.textContent = labelText;
      btn.appendChild(sp);
      btn.addEventListener("click", onClick);
      return btn;
    };

    if (!pureHighlight || resolved) {
      foot.appendChild(addFootBtn(
        "",
        resolved ? "reopen" : "check",
        resolved ? t("reopenBtn") : t("resolveActionBtn"),
        () => toggleNoteResolved(n),
        resolved ? t("reopenTitle") : t("resolveTitle")
      ));
    }

    foot.appendChild(addFootBtn("", "jump", t("jumpAudioBtn"), () => jumpToNoteAudio(n)));
    foot.appendChild(addFootBtn("accent", "send", sendActionLabel(true), () => sendNotesToConversation([n], { asRevision: isRevisionNote(n) })));
    foot.appendChild(addFootBtn("danger", "trash", t("deleteBtn"), () => deleteNoteEverywhere(n), t("deleteNoteTitle")));

    card.appendChild(foot);
    el.notesList.appendChild(card);
  }
}

function openNotesSheet() {
  // The saved entry is visible in the drawer. Keep warnings and failures.
  if (el.toast?.className === "toast") hideToast();
  if (typeof closeEngineMenu === "function") closeEngineMenu();
  closeSceneSheet();
  closeConvSheet();
  closeArtPlaque();
  closeSelectionPopover();
  el.notesBackdrop.hidden = false;
  el.notesSheet.hidden = false;
  el.appRoot.classList.add("notes-open");
  el.exportConfirmBox.hidden = true;
  updateNotesBadge();
  fetchNotesList();
}

function closeNotesSheet() {
  ++noteRequest;
  clearTimeout(notesSearchTimer);
  exportPlan = null;
  el.notesBackdrop.hidden = true;
  el.notesSheet.hidden = true;
  el.appRoot.classList.remove("notes-open");
  el.exportConfirmBox.hidden = true;
  updateNotesBadge();
}
