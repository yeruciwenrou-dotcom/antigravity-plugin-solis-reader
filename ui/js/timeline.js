// Chunk-to-block alignment, inline note highlights, timeline scrubbing & Read-stage lyrics renderer.

function getRenderedSegmentsList() {
  const units = el.lyricsStage ? el.lyricsStage.children : [];
  const out = [];
  for (let i = 0; i < units.length; i++) {
    const seg = units[i].classList.contains("lyric-unit") ? units[i].firstElementChild : null;
    if (seg && seg.dataset.segText !== undefined) out.push(seg.dataset.segText);
  }
  return out;
}

function getSelectedMessage() {
  if (state.selectedMessageId) {
    const found = state.messages.find((m) => m.id === state.selectedMessageId);
    if (found) return found;
  }
  return state.messages[0] || null;
}

function isStoryMessageId(id) {
  return typeof id === "string" && id.startsWith("__story_");
}

function getCurrentDraftMessageId() {
  if (state.pasteMode) return state.pastedId || "";
  if (isStoryMessageId(playback.activeMessageId)) return playback.activeMessageId;
  return playback.activeMessageId || getSelectedMessage()?.id || "";
}

function getMessageCleanText(msg) {
  if (!msg) return "";
  if (typeof msg.cleanText === "string" && msg.cleanText) return msg.cleanText;
  if (state.messageTextCache.has(msg.id)) return state.messageTextCache.get(msg.id);
  return msg.preview || "";
}

function getMessageRawText(msg) {
  if (!msg) return "";
  if (typeof msg.rawText === "string" && msg.rawText) return msg.rawText;
  if (state.messageRawTextCache.has(msg.id)) return state.messageRawTextCache.get(msg.id);
  return "";
}

function getViewportCenterSegmentIndex() {
  const stage = el.lyricsStage;
  if (!stage || !stage.childElementCount) return 0;
  const sRect = stage.getBoundingClientRect();
  const midY = sRect.top + sRect.height * 0.42;
  let bestIdx = 0;
  let bestDist = Infinity;
  const units = stage.children;
  for (let i = 0; i < units.length; i++) {
    const seg = units[i].classList.contains("lyric-unit") ? units[i].firstElementChild : units[i];
    if (!seg || !seg.classList.contains("lyric-seg")) continue;
    const r = seg.getBoundingClientRect();
    const cy = r.top + r.height * 0.5;
    const dist = Math.abs(cy - midY);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function getDraftNotesForCurrentReply() {
  const msgId = getCurrentDraftMessageId();
  if (!msgId) return [];
  const cid = state.selectedConversationId || "__paste__";
  return (state.convNotes || [])
    .filter((n) => n.conversationId === cid && n.messageId === msgId)
    .slice()
    .sort((a, b) => {
      const ca = Number(a.anchor?.chunkIndex || 0) - Number(b.anchor?.chunkIndex || 0);
      if (ca !== 0) return ca;
      const sa = Number(a.anchor?.charStart || 0) - Number(b.anchor?.charStart || 0);
      if (sa !== 0) return sa;
      return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });
}

function highlightSpans(segText, segNotes) {
  // Split overlapping/nested spans so more specific or annotated active notes stay visible & clickable.
  const spans = [];
  for (const n of (segNotes || [])) {
    const q = String(n.quote || "").trim();
    if (!q) continue;
    let start = -1;
    const hinted = Number(n.anchor?.charStart || 0);
    if (hinted >= 0 && segText.slice(hinted, hinted + q.length) === q) {
      start = hinted;
    } else {
      start = segText.indexOf(q);
    }
    if (start >= 0 && start < segText.length) {
      const end = Math.min(segText.length, start + q.length);
      spans.push({ start, end, note: n });
    }
  }
  if (spans.length <= 1) return spans;
  const pts = [...new Set(spans.flatMap(s => [s.start, s.end]))].sort((a, b) => a - b);
  const rank = (sp) => {
    const active = sp.note.status !== "resolved" ? 1 : 0;
    const annotated = typeof isRevisionNote === "function" && isRevisionNote(sp.note) ? 1 : 0;
    return [active, annotated, -(sp.end - sp.start), String(sp.note.createdAt || "")];
  };
  const better = (a, b) => {
    const ra = rank(a), rb = rank(b);
    for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i];
    return ra[3] > rb[3];
  };
  const merged = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a >= b) continue;
    let top = null;
    for (const sp of spans) {
      if (sp.start <= a && sp.end >= b && (!top || better(sp, top))) top = sp;
    }
    if (!top) continue;
    const prev = merged.at(-1);
    if (prev && prev.end === a && prev.note === top.note) prev.end = b;
    else merged.push({ start: a, end: b, note: top.note });
  }
  return merged;
}

const inlineSketchDrafts = new Map();

const NOTE_ICON_PATHS = {
  tag: ["M3 5h17", "M3 10h12", "M3 15h6", "M12 21l1-4 6.5-6.5 3 3L16 20l-4 1z"],
  draw: ["M2 17C5 10 10 1 12 3S5 20 4 18s11-9 12-7-6 9-4 9c2 0 6-7 7-6s-2 6 3 3"],
  check: ["M5 13l4 4L19 7"],
  reopen: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5"],
  send: ["M7 17L17 7", "M8 7h9v9"],
  trash: ["M3 6h18", "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2", "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6", "M10 11v6", "M14 11v6"],
  collapse: ["M6 15l6-6 6 6"],
  jump: ["M8 5v14l11-7z"],
};

function makeNoteIcon(name) {
  if (typeof document.createElementNS !== "function") return null;
  const paths = NOTE_ICON_PATHS[name];
  if (!paths) return null;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "note-act-ico");
  for (const d of paths) {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

const INLINE_INTENT_KEYS = ["rewrite", "cut", "expand", "verify", "keep"];

// Render from a segment-wide coordinate system, including each table cell.
// A new mark can split a text node, but never changes its quotation offsets.
function paintSegment(seg, notes) {
  const plain = seg.dataset.segText || "";
  // A playback tick or repeated host snapshot must not detach a live selection.
  // The source and its tokens are immutable for the lifetime of this segment.
  const key = notes.length ? JSON.stringify([getUiLang(), ...notes.map(n =>
    [n.id, n.quote, n.anchor?.charStart, n.intent, n.status, n.comment, n.hasSketch])]) : "";
  if (seg._paintKey === key) return;
  const spans = highlightSpans(plain, notes);
  let spanIndex = 0;
  const runs = [];
  const table = seg._quoteCells;
  let pos = 0;

  const makeMark = (note, childNode) => {
    const mark = document.createElement("mark");
    const intent = note.intent || "";
    const resolved = note.status === "resolved";
    const pureHighlight = !isRevisionNote(note);
    mark.className = "note-hl" + (intent ? ` intent-${intent}` : (pureHighlight ? " is-highlight" : " is-annotated")) + (resolved ? " is-resolved" : "");
    mark.dataset.noteId = note.id;
    const headLbl = pureHighlight && !resolved ? t("intentHighlight") : getIntentLabel(intent);
    mark.title = headLbl + (note.comment ? `${isEn() ? ": " : "："}${note.comment}` : "");
    mark.appendChild(childNode);
    mark.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (typeof playTactileSound === "function") playTactileSound("tap");
      if (!isRevisionNote(note)) {
        if (state.expandedHighlight === note.id && state.showInlineNotes) {
          state.expandedHighlight = null;
          if (state.editingIntentNoteId === note.id) state.editingIntentNoteId = null;
          if (state.sketchingNoteId === note.id) state.sketchingNoteId = null;
          refreshNoteHighlightsInLyrics();
          return;
        }
        state.expandedHighlight = note.id;
      }
      if (!state.showInlineNotes || state.expandedHighlight === note.id) {
        state.showInlineNotes = true;
        refreshNoteHighlightsInLyrics();
      }
      const card = el.lyricsStage.querySelector(`.inline-note-card[data-note-id="${note.id}"]`);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
        card.classList.remove("is-flash");
        void card.offsetWidth;
        card.classList.add("is-flash");
        setTimeout(() => card.classList.remove("is-flash"), 760);
      }
    });
    return mark;
  };

  function appendRun(parent, display, run) {
    const start = pos;
    pos += run.text.length;
    const prefix = run.prefix || 0;
    if (table || run.tag || runs.length) runs.push({ start, end: pos, length: display.length, prefix });
    const visualIndex = offset => offset >= pos ? display.length : Math.max(0, offset - start - prefix);
    let drawn = 0;
    const write = (until, note) => {
      if (until <= drawn) return;
      const child = document.createTextNode(display.slice(drawn, until));
      parent.appendChild(note ? makeMark(note, child) : child);
      drawn = until;
    };
    while (spanIndex < spans.length && spans[spanIndex].start < pos) {
      const span = spans[spanIndex];
      if (span.end > start) {
        write(visualIndex(span.start));
        write(visualIndex(span.end), span.note);
      }
      if (span.end > pos) break;
      spanIndex++;
    }
    write(display.length);
  }

  function paint(parent, tokens) {
    parent.textContent = "";
    for (const tok of tokens) {
      const tag = {strong: "strong", em: "em", code: "code", math: "span"}[tok.type];
      const dest = tag ? document.createElement(tag) : parent;
      if (tok.type === "code") dest.className = "doc-code";
      if (tok.type === "math") dest.className = "doc-math" + (tok.text.length <= 28 ? " is-short-math" : "");
      if (tok.bold && dest !== parent) dest.style.fontWeight = "600";
      if (tok.type === "math" && tok.rawExpr) appendPhysicsMathDom(dest, tok.rawExpr, appendRun);
      else appendRun(dest, tok.text, tok);
      if (dest !== parent) parent.appendChild(dest);
    }
  }

  if (table) {
    for (const cell of table) {
      pos = cell.start;
      paint(cell.node, cell.tokens);
    }
  } else {
    paint(seg.querySelector(".lyric-seg-text"), seg._mdTokens || [{type: "text", text: plain}]);
  }
  seg._quoteRuns = runs;
  seg._paintKey = key;
}

function renderInlineNotesStack(stackEl, segNotes, segText) {
  segNotes = (segNotes || []).filter(n => isRevisionNote(n) || n.id === state.expandedHighlight);
  const stackKey = JSON.stringify([
    Boolean(state.showInlineNotes),
    typeof getUiLang === "function" ? getUiLang() : "",
    state.editingIntentNoteId || "",
    state.sketchingNoteId || "",
    state.supportsNoteSketches !== false,
    segNotes.map(n => [n.id, n.status || "", n.intent || "", n.comment || "", Boolean(n.hasSketch), n.quote || ""]),
  ]);
  if (stackEl._stackKey === stackKey) return;
  if (stackEl.querySelector?.("textarea:focus")) return;
  if (stackEl.querySelector?.(".inline-sketch-box") && typeof endSketchStrokeSound === "function") {
    endSketchStrokeSound();
  }
  stackEl._stackKey = stackKey;
  stackEl.textContent = "";
  if (!state.showInlineNotes || !segNotes || !segNotes.length) {
    stackEl.hidden = true;
    return;
  }
  stackEl.hidden = false;

  const makeActionBtn = (cls, iconName, labelText, onClick, title = "") => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "inline-act-btn" + (cls ? " " + cls : "");
    if (title) btn.title = title;
    const ico = iconName ? makeNoteIcon(iconName) : null;
    if (ico) btn.appendChild(ico);
    if (labelText) {
      const sp = document.createElement("span");
      sp.textContent = labelText;
      btn.appendChild(sp);
    }
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onClick(ev);
    });
    return btn;
  };

  for (const n of segNotes) {
    const resolved = n.status === "resolved";
    const intent = n.intent || "";
    const pureHighlight = !isRevisionNote(n);
    const badgeLabel = pureHighlight && !resolved ? t("intentHighlight") : getIntentLabel(intent);
    const toneClass = intent ? ` intent-${intent}` : (pureHighlight ? " is-highlight" : " is-note-only");

    const card = document.createElement("div");
    card.className = "inline-note-card" + toneClass + (resolved ? " is-resolved" : "");
    card.dataset.noteId = n.id;

    const top = document.createElement("div");
    top.className = "inline-note-top";

    const badges = document.createElement("div");
    badges.className = "inline-note-badges";

    const pill = document.createElement("span");
    pill.className = "intent-pill" + toneClass + (resolved ? " is-resolved" : "");
    pill.textContent = resolved ? `✓ ${badgeLabel}` : badgeLabel;
    badges.appendChild(pill);

    const qTrim = String(n.quote || "").trim();
    const isSubQuote = qTrim && qTrim.length < segText.length * 0.85;
    if (resolved) {
      const doneTxt = document.createElement("span");
      doneTxt.className = "inline-note-snippet";
      doneTxt.textContent = n.comment ? t("resolvedPrefix", { text: n.comment }) : t("resolvedLabel");
      badges.appendChild(doneTxt);
    } else if (isSubQuote) {
      const snip = document.createElement("span");
      snip.className = "inline-note-snippet";
      const lim = isEn() ? 36 : 24;
      snip.textContent = "“" + (qTrim.length > lim ? qTrim.slice(0, lim) + "…" : qTrim) + "”";
      badges.appendChild(snip);
    }
    top.appendChild(badges);

    if (resolved) {
      const rBtns = document.createElement("div");
      rBtns.className = "inline-note-btns";
      rBtns.appendChild(makeActionBtn("", "reopen", t("reopenBtn"), () => toggleNoteResolved(n), t("reopenTitle")));
      rBtns.appendChild(makeActionBtn("danger", "trash", t("deleteBtn"), () => deleteNoteEverywhere(n), t("deleteNoteTitle")));
      top.appendChild(rBtns);
      card.appendChild(top);
      if (n.hasSketch) addSketchButton(card, n);
      stackEl.appendChild(card);
      continue;
    }

    if (pureHighlight) {
      const closeBtn = makeActionBtn("collapse", "collapse", "", () => {
        state.expandedHighlight = null;
        if (state.editingIntentNoteId === n.id) state.editingIntentNoteId = null;
        if (state.sketchingNoteId === n.id) state.sketchingNoteId = null;
        if (typeof playTactileSound === "function") playTactileSound("tap");
        refreshNoteHighlightsInLyrics();
      }, t("collapseCardTitle"));
      closeBtn.setAttribute("aria-label", t("collapseCardTitle"));
      top.appendChild(closeBtn);
    }
    card.appendChild(top);
    if (n.hasSketch) addSketchButton(card, n);

    const sketchOpen = state.sketchingNoteId === n.id && typeof buildSketchPad === "function";
    if (sketchOpen) {
      const skBox = document.createElement("div");
      skBox.className = "inline-sketch-box";
      const padHost = document.createElement("div");
      padHost.className = "inline-sketch-pad";
      if (!inlineSketchDrafts.has(n.id)) inlineSketchDrafts.set(n.id, []);
      const draftPaths = inlineSketchDrafts.get(n.id);
      let savingInk = false;

      const skFoot = document.createElement("div");
      skFoot.className = "inline-sketch-foot";
      const cancelSk = document.createElement("button");
      cancelSk.type = "button";
      cancelSk.className = "inline-act-btn";
      cancelSk.textContent = t("cancel");
      cancelSk.addEventListener("click", (ev) => {
        ev.stopPropagation();
        inlineSketchDrafts.delete(n.id);
        state.sketchingNoteId = null;
        if (typeof playTactileSound === "function") playTactileSound("tap");
        refreshNoteHighlightsInLyrics();
      });
      const saveSk = document.createElement("button");
      saveSk.type = "button";
      saveSk.className = "inline-note-save";
      saveSk.textContent = t("saveSketchBtn");
      saveSk.disabled = !draftPaths.length;
      saveSk.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        if (savingInk || !draftPaths.length) return;
        savingInk = true;
        saveSk.disabled = true;
        try {
          const png = typeof pathsToSketchPng === "function" ? pathsToSketchPng(draftPaths) : "";
          if (png && typeof updateNoteSketchEverywhere === "function") {
            await updateNoteSketchEverywhere(n, png);
          }
        } finally {
          savingInk = false;
          if (saveSk.isConnected) saveSk.disabled = !draftPaths.length;
        }
      });
      buildSketchPad(padHost, draftPaths, {
        onChange: (count) => { saveSk.disabled = savingInk || !count; },
        isBusy: () => savingInk,
      });
      skFoot.append(cancelSk, saveSk);
      skBox.append(padHost, skFoot);
      card.appendChild(skBox);
    }

    const intentOpen = state.editingIntentNoteId === n.id;
    const intentRow = document.createElement("div");
    intentRow.className = "inline-intent-row";
    intentRow.hidden = !intentOpen;
    for (const key of INLINE_INTENT_KEYS) {
      const chip = document.createElement("button");
      chip.type = "button";
      const on = intent === key;
      chip.className = "inline-intent-chip intent-" + key + (on ? " is-on" : "");
      chip.textContent = getIntentLabel(key);
      chip.setAttribute("aria-pressed", String(on));
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (typeof updateNoteIntentEverywhere === "function") updateNoteIntentEverywhere(n, key);
      });
      intentRow.appendChild(chip);
    }
    card.appendChild(intentRow);

    const inputWrap = document.createElement("div");
    inputWrap.className = "inline-note-input-wrap";

    const cInput = document.createElement("textarea");
    cInput.rows = 1;
    cInput.className = "inline-note-input";
    cInput.placeholder = pureHighlight ? t("highlightCommentPh") : t("editCommentPh");
    cInput.value = noteEdits.get(n.id) ?? n.comment ?? "";
    cInput.setAttribute("aria-label", cInput.placeholder);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "inline-note-save";
    saveBtn.textContent = t("saveInlineBtn");
    const syncDirty = () => {
      const cur = cInput.value.trim();
      saveBtn.hidden = cur === (n.comment || "");
    };
    syncDirty();

    const autoSize = () => {
      cInput.style.height = "auto";
      cInput.style.height = Math.max(30, cInput.scrollHeight) + "px";
    };
    cInput.addEventListener("input", () => {
      noteEdits.set(n.id, cInput.value);
      syncDirty();
      autoSize();
    });
    cInput.addEventListener("click", (ev) => ev.stopPropagation());
    const saveEdit = async () => {
      const nextVal = cInput.value.trim();
      if (nextVal === (n.comment || "") && !noteWrites.has(n.id)) {
        noteEdits.delete(n.id);
        syncDirty();
        return;
      }
      await updateNoteCommentEverywhere(n, nextVal);
      syncDirty();
    };
    saveBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
    saveBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      saveEdit().then(() => { if (document.activeElement === cInput) cInput.blur(); });
    });
    cInput.addEventListener("blur", saveEdit);
    cInput.addEventListener("keydown", (ev) => {
      if (!ev.isComposing && ev.keyCode !== 229 && ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        cInput.blur();
      }
    });
    inputWrap.append(cInput, saveBtn);
    card.appendChild(inputWrap);
    requestAnimationFrame(autoSize);

    const foot = document.createElement("div");
    foot.className = "inline-note-foot";

    const tagBtn = makeActionBtn(
      (intent || intentOpen) ? "is-active" : "",
      "tag",
      t("inlineTagBtn"),
      () => {
        state.editingIntentNoteId = state.editingIntentNoteId === n.id ? null : n.id;
        if (typeof playTactileSound === "function") playTactileSound("tap");
        refreshNoteHighlightsInLyrics();
      },
      t("inlineTagTitle")
    );
    tagBtn.setAttribute("aria-expanded", String(intentOpen));
    foot.appendChild(tagBtn);

    if (state.supportsNoteSketches !== false && typeof buildSketchPad === "function") {
      const drawBtn = makeActionBtn(
        sketchOpen ? "ink is-active" : "ink",
        "draw",
        t(n.hasSketch ? "inlineRedrawBtn" : "inlineDrawBtn"),
        () => {
          state.sketchingNoteId = state.sketchingNoteId === n.id ? null : n.id;
          if (typeof playTactileSound === "function") playTactileSound("tap");
          refreshNoteHighlightsInLyrics();
        },
        t("inlineDrawTitle")
      );
      drawBtn.setAttribute("aria-expanded", String(sketchOpen));
      foot.appendChild(drawBtn);
    }

    if (!pureHighlight) {
      foot.appendChild(makeActionBtn("", "check", t("resolveActionBtn"), () => toggleNoteResolved(n), t("resolveTitle")));
    }

    if (typeof sendNotesToConversation === "function" && typeof sendActionLabel === "function") {
      foot.appendChild(makeActionBtn("accent", "send", sendActionLabel(true), () => sendNotesToConversation([n], { asRevision: isRevisionNote(n) })));
    }

    foot.appendChild(makeActionBtn("danger push-end", "trash", t("deleteBtn"), () => deleteNoteEverywhere(n), t("deleteNoteTitle")));

    card.appendChild(foot);
    stackEl.appendChild(card);
  }
}

function updateDraftReviewBar(draftNotes) {
  if (!el.draftReviewBar) return;
  draftNotes = draftNotes.filter(isRevisionNote);
  const total = draftNotes.length;
  if (total === 0) {
    el.draftReviewBar.hidden = true;
    return;
  }
  const openCount = draftNotes.filter((n) => n.status !== "resolved").length;
  const resolvedCount = total - openCount;
  el.draftReviewBar.hidden = false;
  if (el.draftReviewDot) el.draftReviewDot.classList.toggle("is-all-done", openCount === 0);
  if (el.draftReviewCount) {
    el.draftReviewCount.textContent = openCount > 0
      ? t("draftOpenCount", { open: openCount }) + (resolvedCount > 0 ? t("draftResolvedPart", { n: resolvedCount }) : "")
      : t("draftAllResolved", { n: resolvedCount });
  }
  if (el.draftToggleInlineBtn) {
    el.draftToggleInlineBtn.textContent = state.showInlineNotes ? t("hideInlineNotes") : t("showInlineNotes");
  }
  if (el.draftSendRevisionBtn) syncDraftActionLabel(openCount);
}

// Restore a cross-paragraph selection only when every adjacent fragment
// still matches. Keep the inline card and document ordering on the first block.
function passageMarks(texts, index, note) {
  const quote = String(note.quote || "");
  const parts = quote.split("\n\n");
  const start = note.anchor?.charStart;
  if (parts.length < 2 || index < 0 || !Number.isInteger(start) ||
      note.anchor.charEnd !== start + quote.length || index + parts.length > texts.length) return null;
  if (!parts.every((part, i) => {
    const text = texts[index + i];
    if (!part) return false;
    if (!i) return text.slice(start).trimEnd() === part;
    return i === parts.length - 1 ? text.trimStart().startsWith(part) : text.trim() === part;
  })) return null;
  return parts.map((part, i) => ({
    ...note, quote: part, anchor: { ...note.anchor, charStart: i ? texts[index + i].indexOf(part) : start },
  }));
}

function refreshNoteHighlightsInLyrics() {
  if (!el.lyricsStage) return;
  const draftNotes = getDraftNotesForCurrentReply();
  updateDraftReviewBar(draftNotes);

  const units = el.lyricsStage.children;
  const segTexts = [];
  for (let i = 0; i < units.length; i++) {
    const seg = units[i].classList.contains("lyric-unit") ? units[i].firstElementChild : null;
    segTexts.push(seg?.dataset?.segText || "");
  }

  const bySeg = new Map();
  const marks = new Map();
  for (const n of draftNotes) {
    const idx = resolveAnchorChunkIndex(segTexts, n);
    if (!bySeg.has(idx)) bySeg.set(idx, []);
    bySeg.get(idx).push(n);
    const pieces = passageMarks(segTexts, idx, n) || [n];
    pieces.forEach((piece, i) => {
      if (!marks.has(idx + i)) marks.set(idx + i, []);
      marks.get(idx + i).push(piece);
    });
  }

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit.classList.contains("lyric-unit")) continue;
    const seg = unit.firstElementChild;
    const stack = unit.lastElementChild;
    const segNotes = bySeg.get(i) || [];
    const hasOpen = segNotes.some((n) => n.status !== "resolved");
    seg.classList.toggle("has-note", hasOpen);
    paintSegment(seg, marks.get(i) || []);
    if (stack && stack.classList.contains("inline-notes-stack")) {
      renderInlineNotesStack(stack, segNotes, seg.dataset.segText || "");
    }
  }
}

function hasNewerReplyThanActive() {
  if (state.pasteMode || !state.messages.length) return false;
  if (isStoryMessageId(playback.activeMessageId)) return false;
  const newestId = state.messages[0].id;
  if (playback.activeMessageId && playback.activeMessageId !== "__paste__") {
    return newestId !== playback.activeMessageId;
  }
  if (state.selectedMessageId && state.selectedMessageId !== newestId) {
    return true;
  }
  return false;
}

function getChunkDur(i) {
  const real = playback.chunkDurations[i];
  if (Number.isFinite(real) && real > 0.1) return real;
  const text = playback.chunks[i] || "";
  return estimateTextDuration(text, 1.2);
}

// Measured durations arrive one segment at a time. Rebuild prefix sums only
// when a measurement, the document or the estimated speech rate changes.
let durationMemo = null;
function durationPrefix() {
  const { chunks, chunkDurations, wordsPerSec, charsPerSec, timingVersion } = playback;
  const memo = durationMemo;
  if (memo && memo.chunks === chunks && memo.chunkDurations === chunkDurations &&
      memo.wordsPerSec === wordsPerSec && memo.charsPerSec === charsPerSec &&
      memo.timingVersion === timingVersion && memo.prefix.length === chunks.length + 1) {
    return memo.prefix;
  }
  const prefix = [0];
  for (let i = 0; i < chunks.length; i++) prefix.push(prefix[i] + getChunkDur(i));
  durationMemo = { chunks, chunkDurations, wordsPerSec, charsPerSec, timingVersion, prefix };
  return prefix;
}

function getTotalDuration() {
  if (playback.chunks.length) return durationPrefix().at(-1);
  const msg = getSelectedMessage();
  if (!state.pasteMode && msg && Number.isFinite(msg.estSeconds) && msg.estSeconds > 0.1) {
    return Math.max(1.5, msg.estSeconds);
  }
  const target = state.pasteMode ? (state.pastedText || "") : getMessageCleanText(msg);
  if (target) return estimateTextDuration(target, 1.5);
  const chars = msg?.charCount || 0;
  return chars ? Math.max(1.5, chars / (playback.charsPerSec || 4.3)) : 0;
}

function getGlobalElapsed() {
  if (!playback.chunks.length || playback.currentIndex < 0) return 0;
  if (playback.finished) return getTotalDuration();
  const sum = durationPrefix()[playback.currentIndex];
  const cur = Number.isFinite(el.audioEl.currentTime) ? el.audioEl.currentTime : 0;
  return sum + Math.min(cur, getChunkDur(playback.currentIndex));
}

function locateGlobalTime(targetSec) {
  const total = getTotalDuration();
  const clamped = Math.max(0, Math.min(total - 0.05, targetSec));
  let acc = 0;
  for (let i = 0; i < playback.chunks.length; i++) {
    const d = getChunkDur(i);
    if (clamped < acc + d || i === playback.chunks.length - 1) {
      return { index: i, offset: Math.max(0, Math.min(d - 0.05, clamped - acc)) };
    }
    acc += d;
  }
  return { index: 0, offset: 0 };
}

function updateTimelineUI() {
  const total = getTotalDuration();
  const cur = getGlobalElapsed();
  el.timeCur.textContent = fmtTime(cur);
  el.timeDur.textContent = fmtTime(total);
  const pct = total > 0 ? Math.max(0, Math.min(100, (cur / total) * 100)) : 0;
  if (!isScrubbing) {
    el.scrubber.value = String(Math.round(pct * 10));
    el.scrubber.setAttribute("aria-valuenow", el.scrubber.value);
    el.scrubber.setAttribute("aria-valuetext", fmtTime(cur) + (isEn() ? " of " : " / ") + fmtTime(total));
    el.scrubber.style.setProperty("--progress", pct.toFixed(2) + "%");
    if (typeof syncMediaSessionPosition === "function") syncMediaSessionPosition(false);
  }
}

let _lyricsUserScrollUntil = 0;
let _lyricsScrollRaf = 0;

if (el.lyricsStage) {
  ["wheel", "touchstart"].forEach((evt) => {
    el.lyricsStage.addEventListener(evt, () => {
      _lyricsUserScrollUntil = Date.now() + 4500;
    }, { passive: true });
  });
}

function getSafeIntraChunkFrac(chunkIdx) {
  if (chunkIdx < 0 || !playback.chunks.length) return 0;
  const estDur = getChunkDur(chunkIdx);
  if (playback.transitioning || playback.synthesizing) {
    if (Number.isFinite(playback.pendingSeekSec) && playback.pendingSeekSec > 0 && estDur > 0.1) {
      return Math.max(0, Math.min(0.99, playback.pendingSeekSec / estDur));
    }
    return 0;
  }
  const realDur = (Number.isFinite(el.audioEl.duration) && el.audioEl.duration > 0.1) ? el.audioEl.duration : estDur;
  const cur = Number.isFinite(el.audioEl.currentTime) ? el.audioEl.currentTime : 0;
  if (realDur <= 0.1) return 0;
  return Math.max(0, Math.min(1, cur / realDur));
}

function computeActiveLyricTarget() {
  const hasActiveChunks = playback.activeMessageId !== null && playback.chunks.length > 0 && !playback.finished;
  if (!hasActiveChunks) return { activeIdx: -1, spanLocalFrac: 0 };
  const curC = Math.max(0, Math.min(playback.chunks.length - 1, playback.currentIndex));
  const frac = getSafeIntraChunkFrac(curC);
  const spans = el.lyricsStage?._chunkSpans?.[curC];
  if (Array.isArray(spans) && spans.length) {
    let chosen = spans[spans.length - 1];
    for (let i = 0; i < spans.length; i++) {
      if (frac < spans[i].fracEnd || i === spans.length - 1) {
        chosen = spans[i];
        break;
      }
    }
    const spanW = Math.max(0.01, chosen.fracEnd - chosen.fracStart);
    const spanLocalFrac = Math.max(0, Math.min(1, (frac - chosen.fracStart) / spanW));
    return { activeIdx: chosen.blockIdx, spanLocalFrac };
  }
  const fallbackMap = el.lyricsStage?._chunkToBlock;
  if (Array.isArray(fallbackMap) && fallbackMap[curC] !== undefined) {
    return { activeIdx: fallbackMap[curC], spanLocalFrac: frac };
  }
  return { activeIdx: curC, spanLocalFrac: frac };
}

function scrollActiveLyricIntoView(smooth = true, { force = false, intraFrac = null, retry = 0 } = {}) {
  const stage = el.lyricsStage;
  if (!stage) return;
  if (force) _lyricsUserScrollUntil = 0;

  let activeNode = stage.querySelector(".lyric-seg.active");
  if (!activeNode && playback.activeMessageId !== null && !playback.finished) {
    const { activeIdx } = computeActiveLyricTarget();
    const unit = activeIdx >= 0 ? stage.children[activeIdx] : null;
    const cand = unit && unit.classList.contains("lyric-unit") ? unit.firstElementChild : unit;
    if (cand && cand.classList.contains("lyric-seg")) activeNode = cand;
  }
  if (!activeNode) return;

  const stageH = stage.clientHeight;
  if (stageH <= 24) {
    if (retry < 3) {
      if (_lyricsScrollRaf) cancelAnimationFrame(_lyricsScrollRaf);
      _lyricsScrollRaf = requestAnimationFrame(() => {
        _lyricsScrollRaf = 0;
        scrollActiveLyricIntoView(false, { force, intraFrac, retry: retry + 1 });
      });
    }
    return;
  }

  const unit = activeNode.closest(".lyric-unit") || activeNode;
  const nodeTop = unit.offsetTop;
  const nodeH = activeNode.offsetHeight || unit.offsetHeight || 40;
  let desiredTop;
  if (nodeH > stageH * 0.62 && Number.isFinite(intraFrac)) {
    const focusY = nodeTop + nodeH * Math.max(0, Math.min(1, intraFrac));
    const minTop = Math.max(0, nodeTop - 20);
    const maxTop = Math.max(minTop, nodeTop + nodeH - stageH * 0.68);
    desiredTop = Math.max(minTop, Math.min(maxTop, focusY - stageH * 0.40));
  } else {
    desiredTop = nodeTop + nodeH * 0.5 - stageH * 0.40;
  }

  const maxScroll = Math.max(0, stage.scrollHeight - stageH);
  const clampedTop = Math.max(0, Math.min(maxScroll, desiredTop));
  if (Math.abs(stage.scrollTop - clampedTop) >= 3) {
    stage.scrollTo({ top: clampedTop, behavior: smooth ? "smooth" : "auto" });
  }

  // On explicit space/view switches, re-verify once on the next frame after layout/banner settles
  if (force && !smooth && retry === 0) {
    if (_lyricsScrollRaf) cancelAnimationFrame(_lyricsScrollRaf);
    _lyricsScrollRaf = requestAnimationFrame(() => {
      _lyricsScrollRaf = 0;
      scrollActiveLyricIntoView(false, { force: true, intraFrac, retry: 1 });
    });
  }
}

function applyActiveLyricClasses(activeIdx) {
  const stage = el.lyricsStage;
  if (!stage) return;
  const units = stage.children;
  for (let i = 0; i < units.length; i++) {
    const seg = units[i].classList.contains("lyric-unit") ? units[i].firstElementChild : units[i];
    if (!seg || !seg.classList.contains("lyric-seg")) continue;
    seg.classList.toggle("active", activeIdx >= 0 && i === activeIdx);
    seg.classList.toggle("past", activeIdx >= 0 && i < activeIdx);
  }
  stage._activeBlockIdx = activeIdx;
}

function syncActiveLyricProgress({ forceScroll = false, smooth = true } = {}) {
  const stage = el.lyricsStage;
  if (!stage || !stage.childElementCount) return;
  const hasActiveChunks = playback.activeMessageId !== null && playback.chunks.length > 0 && !playback.finished;
  if (!hasActiveChunks) {
    if (stage._activeBlockIdx !== -1) applyActiveLyricClasses(-1);
    return;
  }

  const { activeIdx, spanLocalFrac } = computeActiveLyricTarget();
  const prevIdx = Number.isInteger(stage._activeBlockIdx) ? stage._activeBlockIdx : -1;
  const changed = activeIdx !== prevIdx;
  if (changed) {
    applyActiveLyricClasses(activeIdx);
  }

  const canScroll = state.view === "player" && state.space === "read" && (!el.selectionPopover || el.selectionPopover.hidden);
  if (!canScroll) return;
  if (forceScroll) {
    scrollActiveLyricIntoView(smooth, { force: true, intraFrac: spanLocalFrac });
    return;
  }
  if (Date.now() < _lyricsUserScrollUntil) return;
  if (changed) {
    scrollActiveLyricIntoView(smooth, { force: false, intraFrac: spanLocalFrac });
    return;
  }
  // Smoothly glide down very tall paragraphs (>62% viewport height) as audio progresses through them
  const activeUnit = activeIdx >= 0 ? stage.children[activeIdx] : null;
  const activeSeg = activeUnit && activeUnit.classList.contains("lyric-unit") ? activeUnit.firstElementChild : activeUnit;
  const stageH = stage.clientHeight;
  if (activeSeg && stageH > 40 && activeSeg.offsetHeight > stageH * 0.62) {
    const focusY = activeUnit.offsetTop + activeSeg.offsetHeight * spanLocalFrac;
    const targetTop = Math.max(0, Math.min(stage.scrollHeight - stageH, focusY - stageH * 0.42));
    if (Math.abs(stage.scrollTop - targetTop) >= 48) {
      stage.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }
}

function normAlignKey(str) {
  return String(str || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function scoreSubLineToBlock(sk, bk, bIdx, cursor) {
  if (!sk || !bk) return 0;
  let score = 0;
  const head = sk.slice(0, 14);
  if (head.length >= 4 && bk.includes(head)) {
    score = 100;
  } else if (sk.length >= 16) {
    const midStart = Math.floor(sk.length * 0.42);
    const mid = sk.slice(midStart, midStart + 14);
    const tail = sk.slice(-14);
    if ((mid.length >= 6 && bk.includes(mid)) || (tail.length >= 6 && bk.includes(tail))) {
      score = 92;
    }
  }
  if (score === 0 && bk.length >= 6 && sk.includes(bk.slice(0, 12))) {
    score = 86;
  }
  if (score === 0 && sk.length >= 4 && bk.length >= 4) {
    // Sample bigrams across head, middle, and tail so leading LaTeX/links never kill alignment
    const probes = [];
    for (let k = 0; k < Math.min(sk.length - 1, 20); k += 2) probes.push(sk.slice(k, k + 2));
    if (sk.length > 28) {
      const m0 = Math.floor(sk.length * 0.45);
      for (let k = m0; k < Math.min(sk.length - 1, m0 + 16); k += 2) probes.push(sk.slice(k, k + 2));
      const t0 = Math.max(0, sk.length - 16);
      for (let k = t0; k < sk.length - 1; k += 2) probes.push(sk.slice(k, k + 2));
    }
    let hits = 0;
    for (let i = 0; i < probes.length; i++) {
      if (bk.includes(probes[i])) hits++;
    }
    score = hits * 3;
  }
  if (score > 0) {
    // Gentle monotonic proximity bias so repeated short phrases pick the next sequential occurrence
    const dist = bIdx - cursor;
    if (dist === 0 || dist === 1) score += 4;
    else if (dist === 2) score += 2;
    else if (dist < 0) score -= 3;
  }
  return score;
}

function mapChunksToEditorialBlocks(chunks, blocks) {
  const chunkToBlock = [];
  const chunkSpans = [];
  const blockToChunk = new Array(blocks.length).fill(-1);
  const blockToChunkFrac = new Array(blocks.length).fill(0);
  if (!chunks.length || !blocks.length) {
    return { chunkToBlock, chunkSpans, blockToChunk, blockToChunkFrac };
  }
  const bKeys = blocks.map((b) => normAlignKey(b.plain));
  let cursor = 0;

  for (let c = 0; c < chunks.length; c++) {
    const rawSubs = String(chunks[c] || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const subs = rawSubs.length ? rawSubs : [String(chunks[c] || "")];
    const matched = [];

    for (let si = 0; si < subs.length; si++) {
      const sub = subs[si];
      const isCodeSkip = /^(?:（此处略过一段代码）|\(code block skipped\))$/i.test(sub);
      let bestB = -1;
      let bestScore = 0;
      if (isCodeSkip) {
        const searchEnd = Math.min(blocks.length, cursor + 6);
        for (let b = cursor; b < searchEnd; b++) {
          if (blocks[b].kind === "codepill") {
            bestB = b;
            bestScore = 100;
            break;
          }
        }
      }
      if (bestB < 0) {
        const sk = normAlignKey(sub);
        const lookStart = Math.max(0, cursor - (si === 0 ? 1 : 0));
        const lookEnd = Math.min(blocks.length, cursor + 10);
        for (let b = lookStart; b < lookEnd; b++) {
          if (blocks[b].kind === "codepill") continue;
          const sc = scoreSubLineToBlock(sk, bKeys[b], b, cursor);
          if (sc > bestScore) {
            bestScore = sc;
            bestB = b;
          }
        }
      }
      if (bestB < 0 || bestScore < 6) {
        bestB = matched.length > 0
          ? Math.min(blocks.length - 1, matched[matched.length - 1].blockIdx + 1)
          : Math.min(blocks.length - 1, Math.max(cursor, Math.floor((c / Math.max(1, chunks.length)) * blocks.length)));
        while (bestB < blocks.length - 1 && blocks[bestB].kind === "codepill") bestB++;
      } else {
        cursor = bestB;
      }
      const w = Math.max(8, sub.length);
      if (matched.length > 0 && matched[matched.length - 1].blockIdx === bestB) {
        matched[matched.length - 1].weight += w;
      } else {
        matched.push({ blockIdx: bestB, weight: w });
      }
    }

    const totalW = matched.reduce((acc, item) => acc + item.weight, 0) || 1;
    let accW = 0;
    const spans = matched.map((item, idx) => {
      const fracStart = accW / totalW;
      accW += item.weight;
      const fracEnd = idx === matched.length - 1 ? 1 : (accW / totalW);
      if (blockToChunk[item.blockIdx] < 0) {
        blockToChunk[item.blockIdx] = c;
        blockToChunkFrac[item.blockIdx] = fracStart;
      }
      return { blockIdx: item.blockIdx, fracStart, fracEnd };
    });

    chunkSpans.push(spans);
    chunkToBlock.push(spans[0].blockIdx);
  }

  // Backfill any unmapped editorial block to nearest spoken chunk
  let lastC = 0;
  let lastF = 0;
  for (let b = 0; b < blocks.length; b++) {
    if (blockToChunk[b] >= 0) {
      lastC = blockToChunk[b];
      lastF = blockToChunkFrac[b];
    } else {
      blockToChunk[b] = lastC;
      blockToChunkFrac[b] = lastF;
    }
  }
  return { chunkToBlock, chunkSpans, blockToChunk, blockToChunkFrac };
}

function renderLyrics() {
  const hasActiveChunks = playback.activeMessageId !== null && playback.chunks.length > 0 && !playback.finished;
  const speakingNow = hasActiveChunks && !el.audioEl.paused;
  el.lyricsStage.classList.toggle("is-speaking", speakingNow || (hasActiveChunks && playback.synthesizing));

  const playingStory = isStoryMessageId(playback.activeMessageId) && !playback.finished;
  const targetMsg = playingStory
    ? {
        id: playback.activeMessageId,
        rawText: state.activeStoryPlayback?.id === playback.activeMessageId ? state.activeStoryPlayback.rawText : playback.sourceText,
        cleanText: playback.sourceText,
      }
    : state.pasteMode
      ? { id: "__paste__", rawText: (state.pastedText || ""), cleanText: (state.pastedText || "") }
      : (playback.activeMessageId && playback.activeMessageId !== "__paste__"
        ? (state.messages.find((m) => m.id === playback.activeMessageId) || getSelectedMessage())
        : getSelectedMessage());
  const rawSource = (playingStory || state.pasteMode)
    ? (targetMsg?.rawText || "")
    : (getMessageRawText(targetMsg) || getMessageCleanText(targetMsg));
  if (el.lyricsStage._source !== rawSource) {
    el.lyricsStage._source = rawSource;
    el.lyricsStage._version = (el.lyricsStage._version || 0) + 1;
  }
  const fastSig = `${getUiLang()}:${targetMsg?.id || ""}:${el.lyricsStage._version}:${hasActiveChunks ? `${playback.sessionId}:${playback.chunks.length}:${playback.currentIndex}` : "idle"}`;
  if (el.lyricsStage.dataset.fastSig === fastSig && el.lyricsStage.childElementCount > 0) {
    if (hasActiveChunks) syncActiveLyricProgress({ forceScroll: false, smooth: true });
    return;
  }

  const stage = el.lyricsStage;
  if (stage._parsedRevision !== stage._version || stage._parsedLanguage !== getUiLang()) {
    stage._blocks = parseEditorialBlocks(rawSource);
    stage._parsedRevision = stage._version;
    stage._parsedLanguage = getUiLang();
    stage._mapping = null;
    stage._mappedChunks = null;
  }
  const editorialBlocks = stage._blocks;

  let blocks = editorialBlocks;
  let activeIdx = -1;
  let blockToChunk = null;
  let blockToChunkFrac = null;
  let chunkToBlock = null;
  let chunkSpans = null;
  let sig = "";

  if (hasActiveChunks && editorialBlocks.length) {
    // Preserve full book-grade Markdown headings, tables, bold & math during playback & pause!
    if (!stage._mapping || stage._mappedChunks !== playback.chunks) {
      stage._mapping = mapChunksToEditorialBlocks(playback.chunks, editorialBlocks);
      stage._mappedChunks = playback.chunks;
    }
    const mapping = stage._mapping;
    blockToChunk = mapping.blockToChunk;
    blockToChunkFrac = mapping.blockToChunkFrac;
    chunkToBlock = mapping.chunkToBlock;
    chunkSpans = mapping.chunkSpans;
    el.lyricsStage._chunkSpans = chunkSpans;
    el.lyricsStage._chunkToBlock = chunkToBlock;
    activeIdx = computeActiveLyricTarget().activeIdx;
    sig = `docplay:${targetMsg?.id || ""}:${el.lyricsStage._version}:${playback.sessionId}:${playback.currentIndex}:${activeIdx}`;
  } else if (hasActiveChunks) {
    blocks = playback.chunks.map((c) => ({ kind: "p", plain: c, tokens: [{ type: "text", text: c }] }));
    activeIdx = Math.max(0, playback.currentIndex);
    chunkSpans = playback.chunks.map((_, idx) => [{ blockIdx: idx, fracStart: 0, fracEnd: 1 }]);
    chunkToBlock = playback.chunks.map((_, idx) => idx);
    sig = `play:${playback.sessionId}:${blocks.length}:${activeIdx}`;
  } else {
    activeIdx = -1;
    sig = `doc:${targetMsg?.id || ""}:${el.lyricsStage._version}`;
  }

  el.lyricsStage.dataset.fastSig = fastSig;
  if (el.lyricsStage.dataset.sig === sig) {
    if (hasActiveChunks) syncActiveLyricProgress({ forceScroll: false, smooth: true });
    return;
  }
  const prevPrefix = el.lyricsStage.dataset.prefix || "";
  const nextPrefix = editorialBlocks.length
    ? `doc:${targetMsg?.id || ""}:${el.lyricsStage._version}`
    : (hasActiveChunks ? `play:${playback.sessionId}:${blocks.length}` : sig);
  const needRebuild = prevPrefix !== nextPrefix || el.lyricsStage.childElementCount !== blocks.length;

  el.lyricsStage.dataset.sig = sig;
  el.lyricsStage.dataset.prefix = nextPrefix;
  el.lyricsStage._blockToChunk = blockToChunk;
  el.lyricsStage._blockToChunkFrac = blockToChunkFrac;
  el.lyricsStage._chunkToBlock = chunkToBlock;
  el.lyricsStage._chunkSpans = chunkSpans;

  if (needRebuild) {
    el.lyricsStage.textContent = "";
    if (!blocks.length) {
      const emp = document.createElement("div");
      emp.className = "lyric-empty";
      emp.textContent = state.pasteMode ? t("pastePromptEmpty") : t("waitingReplies");
      el.lyricsStage.appendChild(emp);
      updateDraftReviewBar([]);
      return;
    }
    blocks.forEach((blk, i) => {
      const unit = document.createElement("div");
      unit.className = "lyric-unit";
      unit.dataset.segIdx = String(i);

      const p = document.createElement(blk.kind === "table" ? "div" : "p");
      const kindCls = blk.kind === "table" ? " doc-table-wrap" : (blk.kind && blk.kind !== "p" ? ` doc-${blk.kind}` : "");
      p.className = "lyric-seg" + kindCls;
      p.dataset.segIdx = String(i);
      p.dataset.segText = blk.plain;
      p._mdTokens = blk.tokens;

      if (blk.kind === "table") {
        const tbl = document.createElement("table");
        tbl.className = "doc-table";
        const head = document.createElement("thead");
        const body = document.createElement("tbody");
        p._quoteCells = [];
        blk.grid.forEach((cells, row) => {
          const tr = document.createElement("tr");
          for (const cell of cells) {
            const node = document.createElement(row ? "td" : "th");
            p._quoteCells.push({ ...cell, node });
            tr.appendChild(node);
          }
          (row ? body : head).appendChild(tr);
        });
        tbl.append(head, body);
        p.appendChild(tbl);
      } else {
        const txt = document.createElement("span");
        txt.className = "lyric-seg-text";
        p.appendChild(txt);
      }

      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = "seg-pin-btn";
      pinBtn.title = t("pinSegTitle");
      pinBtn.setAttribute("aria-label", t("pinSegAria"));
      pinBtn.innerHTML = `<svg class="ico" style="width:13px;height:13px;" viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="14"/><line x1="9" y1="11" x2="15" y2="11"/></svg>`;
      pinBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        quickHighlightSegmentAt(i);
      });
      p.appendChild(pinBtn);

      // Calm editorial click:
      // - During active speech playback: jump audio right to this paragraph!
      // - While idle/paused (no selection, stationary click): let click bubble to #readStage so
      //   1 gentle click on text glides right back into 赏景 sanctuary (mirrors Scenic -> Read)!
      p.addEventListener("click", (ev) => {
        if (Date.now() - (state.lastSelectionTs || 0) < 380) return;
        const sel = window.getSelection ? window.getSelection().toString().trim() : "";
        if (sel) return;
        if (ev.target && ev.target.closest && ev.target.closest("button, a, .note-hl, .inline-note-card, .doc-table")) return;
        if (playback.activeMessageId !== null && playback.chunks.length && !playback.finished && !el.audioEl.paused) {
          ev.stopPropagation();
          _lyricsUserScrollUntil = 0;
          const mapArr = el.lyricsStage._blockToChunk;
          const fracArr = el.lyricsStage._blockToChunkFrac;
          const targetChunk = Array.isArray(mapArr) && mapArr[i] !== undefined ? mapArr[i] : Math.min(playback.chunks.length - 1, i);
          const targetFrac = Array.isArray(fracArr) && fracArr[i] !== undefined ? fracArr[i] : 0;
          const startOffsetSec = targetFrac > 0.04 ? targetFrac * getChunkDur(targetChunk) : 0;
          playChunkAt(playback.sessionId, Math.max(0, targetChunk), { startOffsetSec });
        }
      });

      const stack = document.createElement("div");
      stack.className = "inline-notes-stack";
      stack.hidden = true;

      unit.append(p, stack);
      el.lyricsStage.appendChild(unit);
    });
  }

  applyActiveLyricClasses(activeIdx);
  if (needRebuild) refreshNoteHighlightsInLyrics();
  if (state.view === "player" && state.space === "read" && el.selectionPopover.hidden && hasActiveChunks) {
    if (needRebuild || Date.now() >= _lyricsUserScrollUntil) {
      const { spanLocalFrac } = computeActiveLyricTarget();
      scrollActiveLyricIntoView(!needRebuild, { force: needRebuild, intraFrac: spanLocalFrac });
    }
  }
}
