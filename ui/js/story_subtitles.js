// Open-Book Companion Story Spread, Clause-Level Scenic Whisper Subtitles & Book Folio Chrome.

function toRomanNumeral(num) {
  const table = [
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let n = Math.max(1, Math.floor(Number(num) || 1));
  let out = "";
  for (const [val, sym] of table) {
    while (n >= val) { out += sym; n -= val; }
  }
  return out;
}

function estimateVisualUnits(text) {
  let units = 0;
  for (const ch of String(text || "")) {
    const cp = ch.codePointAt(0) || 0;
    units += (cp >= 0x2E80 && cp <= 0xFFEF) ? 1.0 : 0.30;
  }
  return units;
}

function paginateStory(story) {
  if (Array.isArray(story?.pages) && story.pages.length > 0) {
    return story.pages.map((pg) => (Array.isArray(pg) ? pg.slice() : [])).filter((pg) => pg.length > 0);
  }
  const paras = Array.isArray(story?.paragraphs) ? story.paragraphs : [];
  if (!paras.length) return [];
  const sample = paras.slice(0, 4).join(" ");
  const cjkCnt = (sample.match(/[\u3400-\u9fff]/g) || []).length;
  const latCnt = (sample.match(/[A-Za-z]/g) || []).length;
  const isLatinStory = latCnt > 0 && cjkCnt * 3.5 < latCnt;

  const pages = [];
  let cur = [];
  let weight = 0;

  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    const isFirstPage = pages.length === 0;
    const maxWeight = isLatinStory
      ? (isFirstPage ? 195 : 244)
      : (isFirstPage ? 215 : 320);
    const paraPad = isLatinStory ? 18 : 24;
    const maxParas = isLatinStory
      ? (isFirstPage ? 4 : 6)
      : (isFirstPage ? 4 : 6);
    const pLen = estimateVisualUnits(p) + paraPad;
    const isHighlight = Array.isArray(story.highlightLines) && story.highlightLines.includes(p);
    const isTicket = Array.isArray(story.ticketLines) && story.ticketLines.includes(p);
    const effectiveLen = pLen + (isTicket ? 14 : 0);
    // Avoid stranding a short introductory colon line at the very bottom of a page,
    // while capping quote/ticket clusters so English spreads never overflow.
    const prevEndsColon = cur.length > 0 && /[：:]$/.test(cur[cur.length - 1]);
    const overBudget = weight + effectiveLen > maxWeight || cur.length >= maxParas;
    const hardOver = weight + effectiveLen > maxWeight * 1.12 || cur.length >= maxParas + 1;
    if (cur.length > 0 && overBudget) {
      if (!prevEndsColon && !isHighlight && !isTicket) {
        pages.push(cur);
        cur = [p];
        weight = effectiveLen;
        continue;
      }
      if (hardOver && prevEndsColon && cur.length >= 2) {
        const lead = cur.pop();
        pages.push(cur);
        cur = [lead, p];
        weight = estimateVisualUnits(lead) + paraPad + effectiveLen;
        continue;
      }
      if (hardOver && !prevEndsColon) {
        pages.push(cur);
        cur = [p];
        weight = effectiveLen;
        continue;
      }
    }
    cur.push(p);
    weight += effectiveLen;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

// Original and translated stories share paragraph order, but not page breaks.
// Twelve bunkobon ink-and-watercolor vignettes give every spread one matching plate.
const FOLIO_MARKS = {
  salt: [[0, "porthole"], [13, "anchor"]],
  letter: [[0, "gemina"], [11, "chime"], [18, "bluefish"], [28, "plane"]],
  snow: [[1, "seeds"], [10, "porchlamp"], [16, "cat"], [20, "crossing"], [29, "flower"], [35, "nightlamp"]],
};

function storyMark(key, story, paragraphs) {
  if (!Object.hasOwn(FOLIO_MARKS, key)) return "";
  const hit = FOLIO_MARKS[key].find(([index]) => paragraphs.includes(story.paragraphs[index]));
  return hit ? hit[1] : "";
}

function leafMark(key, story, paragraphs, end) {
  if (!Object.hasOwn(FOLIO_MARKS, key)) return "";
  // Each booklet closes on its final vignette once, across both single and spread layouts.
  const coda = FOLIO_MARKS[key].at(-1)[1];
  const motif = storyMark(key, story, paragraphs);
  if (end && coda) return coda;
  return motif === coda ? "" : motif;
}

function loadFolioArt() {
  const style = el.storySpread.style;
  if (style.getPropertyValue("--folio-art")) return;
  fetchBuiltInArtUri("folios").then(uri => {
    if (uri.startsWith("data:image/webp;base64,")) style.setProperty("--folio-art", `url("${uri}")`);
  }).catch(() => {}); // An older host or a missing plate simply leaves the paper blank.
}

function renderStorySpread({ animate = false } = {}) {
  const st = getStoryByKey(state.activeStoryKey);
  if (!st || !el.storySpread) return;
  const pages = state.storyPages && state.storyPages.length ? state.storyPages : paginateStory(st);
  state.storyPages = pages;
  const totalPages = Math.max(1, pages.length);
  const wideSpread = window.innerWidth >= 820 && totalPages > 1;
  const step = wideSpread ? 2 : 1;

  // Preserve an odd leaf when unfolding a sidebar book and folding it back.
  const leaf = Math.max(0, Math.min(totalPages - 1, Number(state.storyPageIndex || 0)));
  state.storyPageIndex = leaf;
  const startIdx = wideSpread ? leaf - leaf % 2 : leaf;
  try { localStorage.setItem(storyPageKey(state.activeStoryKey), String(leaf)); } catch {}
  const restart = document.getElementById("storyRestart");
  restart.hidden = startIdx === 0;
  restart.textContent = isEn() ? "From start" : "从头朗读";
  el.storySpeakBtn.textContent = startIdx ? (isEn() ? "Listen from here" : "从本页朗读") : t("speakStory");

  const visibleIndices = wideSpread
    ? (startIdx + 1 < totalPages ? [startIdx, startIdx + 1] : [startIdx])
    : [startIdx];

  el.storySpread.classList.toggle("is-two-page", wideSpread);
  if (animate) {
    el.storySpread.classList.remove("is-turning");
    void el.storySpread.offsetWidth;
    el.storySpread.classList.add("is-turning");
  }
  el.storySpread.textContent = "";

  // Sewn-in silk ribbon bookmark peeking from the head of the spine (purely decorative)
  const ribbon = document.createElement("span");
  ribbon.className = "story-ribbon";
  ribbon.setAttribute("aria-hidden", "true");
  el.storySpread.appendChild(ribbon);

  const hlSet = new Set(st.highlightLines || []);
  const ticketSet = new Set(st.ticketLines || []);

  let hasMark = false;
  visibleIndices.forEach((pageIdx, slotPos) => {
    const pageEl = document.createElement("article");
    pageEl.className = "story-page" +
      (wideSpread ? (slotPos === 0 ? " is-left" : " is-right") : " is-single") +
      (pageIdx === 0 ? " is-opening" : "");
    const pm = (Array.isArray(st.pageMeta) && st.pageMeta[pageIdx]) ? st.pageMeta[pageIdx] : null;

    // Top hairline running header (opening page uses a quiet centered series epigraph)
    const hdr = document.createElement("header");
    hdr.className = "story-page-head" + (pageIdx === 0 ? " is-opening-head" : "");
    if (pageIdx === 0 && !pm?.headerLeft && !pm?.headerRight) {
      const ep = document.createElement("span");
      ep.className = "story-opening-eyebrow";
      ep.textContent = st.subtitle || st.colophon || st.dateLabel || "";
      ep.title = ep.textContent;
      hdr.appendChild(ep);
    } else {
      const hLeft = document.createElement("span");
      hLeft.textContent = pm?.headerLeft || (pageIdx === 0 ? (st.subtitle || st.colophon || st.title) : (st.colophon || st.title));
      const hRight = document.createElement("span");
      hRight.textContent = pm?.headerRight || (pageIdx === 0 ? (st.dateLabel || "") : (st.byline || ""));
      hLeft.title = hLeft.textContent;
      hRight.title = hRight.textContent;
      hdr.append(hLeft, hRight);
    }
    pageEl.appendChild(hdr);

    // Body prose
    const body = document.createElement("div");
    body.className = "story-page-body";
    const paras = pages[pageIdx] || [];
    const pageTitle = pm?.title || (pageIdx === 0 ? st.title : "");
    const pageByline = (pm && Object.prototype.hasOwnProperty.call(pm, "byline"))
      ? pm.byline
      : (pageIdx === 0 ? (st.byline || "") : "");
    if (Array.isArray(st.pages) && st.pages.length > 0 && (paras.length >= 6 || (pageTitle && paras.length >= 5))) {
      pageEl.classList.add("is-compact");
    }
    if (pageTitle) {
      const titleWrap = document.createElement("div");
      titleWrap.className = "story-title-block";
      const h = document.createElement("h3");
      h.className = "story-folio-title" + (estimateVisualUnits(pageTitle) > 8.5 ? " is-long" : "");
      h.textContent = pageTitle;
      titleWrap.appendChild(h);
      if (pageByline) {
        const by = document.createElement("div");
        by.className = "story-folio-byline";
        by.textContent = pageByline;
        titleWrap.appendChild(by);
      }
      const rule = document.createElement("span");
      rule.className = "story-title-rule";
      rule.setAttribute("aria-hidden", "true");
      rule.textContent = "✦";
      titleWrap.appendChild(rule);
      body.appendChild(titleWrap);
    }

    for (const para of paras) {
      const p = document.createElement("p");
      if (para.startsWith("## ")) {
        p.className = "story-para is-subhead";
        p.textContent = para.slice(3).trim();
        body.appendChild(p);
        continue;
      }
      const isTicket = ticketSet.has(para);
      const isPullQuote = !isTicket && hlSet.has(para);
      const trimmedPara = para.trim();
      const isZhDlg = /^「.+」$/.test(trimmedPara) && trimmedPara.length <= 36;
      const isEnDlg = /^“[^”]+”$/.test(trimmedPara) && trimmedPara.length <= 92;
      const isDialogue = !isTicket && !isPullQuote && (isZhDlg || isEnDlg);
      p.className = "story-para" + (isTicket ? " is-ticket" : (isPullQuote ? " is-pullquote" : (isDialogue ? " is-dialogue" : "")));
      p.textContent = para;
      body.appendChild(p);
    }

    const pageSig = pm?.signature || (pageIdx === totalPages - 1 && !Array.isArray(st.pageMeta) ? (st.byline || "") : "");
    if (pageSig) {
      const sig = document.createElement("div");
      sig.className = "story-end-signature";
      sig.textContent = pageSig;
      body.appendChild(sig);
    }
    // A single leaf can end on a small coda. Keep the original spread placements.
    const key = state.activeStoryKey;
    const mark = !hasMark && (wideSpread ? storyMark(key, st, paras)
      : leafMark(key, st, paras, pageIdx === totalPages - 1));
    if (mark) {
      const space = document.createElement("div");
      space.className = "folio-space";
      space.setAttribute("aria-hidden", "true");
      const sketch = document.createElement("span");
      sketch.className = "folio-vignette is-" + mark;
      space.appendChild(sketch);
      body.appendChild(space);
      hasMark = true;
    }
    pageEl.appendChild(body);

    // Bottom hairline running footer with Roman numeral folio
    const ftr = document.createElement("footer");
    ftr.className = "story-page-foot";
    const fLeft = document.createElement("span");
    fLeft.className = "story-foot-note";
    const useFooterQuote = Boolean(
      pageIdx === totalPages - 1 &&
      st.footerQuote &&
      !isEn()
    );
    fLeft.textContent = pm?.footerNote || (useFooterQuote
      ? st.footerQuote
      : (st.colophon || st.title));
    const fRight = document.createElement("span");
    fRight.className = "story-folio-num";
    fRight.textContent = toRomanNumeral(pageIdx + 1);
    ftr.append(fLeft, fRight);
    pageEl.appendChild(ftr);

    el.storySpread.appendChild(pageEl);
  });

  if (wideSpread && visibleIndices.length === 1) {
    // Graceful bunkobon colophon back-leaf (奥付) when a story ends on an odd page in wide two-page mode
    const blankLeaf = document.createElement("article");
    blankLeaf.className = "story-page is-right is-colophon-leaf";
    const plate = document.createElement("div");
    plate.className = "story-colophon-plate";
    const mark = document.createElement("div");
    mark.className = "story-colophon-mark";
    const imprint = document.createElement("div");
    imprint.className = "story-colophon-imprint";
    imprint.textContent = isEn() ? "AFTER NIGHTFALL · POCKET EDITION" : "入夜以后 · 伴读口袋书";
    const rule = document.createElement("span");
    rule.className = "story-title-rule";
    rule.setAttribute("aria-hidden", "true");
    rule.textContent = "✦";
    const quote = document.createElement("div");
    quote.className = "story-colophon-quote";
    quote.textContent = st.footerQuote || (isEn() ? st.title : `《${st.title}》`);
    const sub = document.createElement("div");
    sub.className = "story-colophon-sub";
    const metaBits = [st.byline, st.dateLabel].filter(Boolean);
    sub.textContent = metaBits.length ? metaBits.join("  ·  ") : (st.colophon || "");
    const tail = document.createElement("span");
    tail.className = "story-colophon-tail";
    tail.setAttribute("aria-hidden", "true");
    tail.textContent = "◇";
    mark.append(imprint, rule, quote, sub, tail);
    plate.appendChild(mark);
    blankLeaf.appendChild(plate);
    el.storySpread.appendChild(blankLeaf);
  }

  if (hasMark) loadFolioArt();
  if (el.storyBookViewport) el.storyBookViewport.scrollTop = 0;

  const canPrev = startIdx > 0;
  const canNext = startIdx + step < totalPages;
  if (el.storyPrevPageBtn) el.storyPrevPageBtn.disabled = !canPrev;
  if (el.storyNextPageBtn) el.storyNextPageBtn.disabled = !canNext;
  if (el.storyPager) el.storyPager.hidden = totalPages <= step;

  const romanSpan = visibleIndices.length > 1
    ? `${toRomanNumeral(visibleIndices[0] + 1)} – ${toRomanNumeral(visibleIndices[1] + 1)}  /  ${toRomanNumeral(totalPages)}`
    : `${toRomanNumeral(visibleIndices[0] + 1)}  /  ${toRomanNumeral(totalPages)}`;
  if (el.storyPageIndicator) el.storyPageIndicator.textContent = romanSpan;
  if (el.storySpreadStatus) el.storySpreadStatus.textContent = t("storyAria");
}

function stepStoryPage(delta) {
  if (!el.storySheet || el.storySheet.hidden || !state.storyPages?.length) return;
  const totalPages = state.storyPages.length;
  const wideSpread = window.innerWidth >= 820 && totalPages > 1;
  const step = wideSpread ? 2 : 1;
  const next = state.storyPageIndex - state.storyPageIndex % step + (delta > 0 ? step : -step);
  if (next < 0 || next >= totalPages) return;
  state.storyPageIndex = next;
  if (typeof playTactileSound === "function") playTactileSound("page", { direction: delta > 0 ? 1 : -1 });
  renderStorySpread({ animate: true });
}

function openStoryBooklet(storyKey) {
  const st = getStoryByKey(storyKey);
  if (!st || !el.storySheet) return;
  closeArtPlaque();
  closeSceneSheet();
  if (typeof playTactileSound === "function") playTactileSound("tap");
  state.activeStoryKey = storyKey;
  state.storyPages = paginateStory(st);
  state.storyPageIndex = 0;
  try { state.storyPageIndex = Number(localStorage.getItem(storyPageKey(storyKey))) || 0; } catch {}
  renderStorySpread({ animate: false });
  el.storyBackdrop.hidden = false;
  el.storySheet.hidden = false;
}

function closeStoryBooklet() {
  if (el.storyBackdrop) el.storyBackdrop.hidden = true;
  if (el.storySheet) el.storySheet.hidden = true;
}

// ── Cinema / Museum Clause-Level Scenic Whisper Subtitle (Zero Half-Line Clip) ──

let lastSubChunkIdx = -1;
let lastSubChunkText = "";
let cachedSubClauses = [];
let lastDisplayedSubText = "";
let subFadeTimer = null;

function splitSubtitleClauses(rawText) {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const cjkCount = (clean.match(/[\u3400-\u9fff]/g) || []).length;
  const latinCount = (clean.match(/[A-Za-z]/g) || []).length;
  const isLatinDom = latinCount > 0 && cjkCount * 3.5 < latinCount;

  if (isLatinDom) {
    if (clean.length <= 58) return [clean];
    // Protect common abbreviations and decimals before splitting on English sentence periods
    const protectedTxt = clean
      .replace(/\b(Dr|Mr|Mrs|Ms|Prof|Fig|Eq|Sec|No|Vol|vs|St|etc|e\.g|i\.e|al)\./gi, "$1\uE000")
      .replace(/(\d)\.(\d)/g, "$1\uE000$2");
    const restoreDot = (s) => s.replace(/\uE000/g, ".");
    const rough = protectedTxt
      .split(/(?<=[.!?…”"'])\s+(?=[A-Z0-9“"‘'(])/u)
      .map((s) => restoreDot(s).trim())
      .filter(Boolean);
    const refined = [];
    const pushWrapped = (clause) => {
      let rem = clause.trim();
      while (rem.length > 68) {
        const mid = Math.min(58, Math.floor(rem.length / 2) + 8);
        let cut = rem.lastIndexOf(" ", mid);
        if (cut < 24) cut = rem.indexOf(" ", mid);
        if (cut < 0) break;
        refined.push(rem.slice(0, cut).trim());
        rem = rem.slice(cut + 1).trim();
      }
      if (rem) refined.push(rem);
    };
    for (const seg of rough) {
      if (seg.length <= 60) {
        refined.push(seg);
        continue;
      }
      const subParts = seg.split(/(?<=[,;:—–])\s+/u).map((s) => s.trim()).filter(Boolean);
      let buf = "";
      for (const sp of subParts) {
        const merged = buf ? `${buf} ${sp}` : sp;
        if (buf && merged.length > 58) {
          pushWrapped(buf);
          buf = sp;
        } else {
          buf = merged;
        }
      }
      if (buf) pushWrapped(buf);
    }
    const balanced = [];
    for (const item of refined) {
      if (balanced.length > 0 && item.length <= 16 && balanced[balanced.length - 1].length + 1 + item.length <= 66) {
        balanced[balanced.length - 1] += " " + item;
      } else {
        balanced.push(item);
      }
    }
    return balanced.length ? balanced : [clean];
  }

  if ([...clean].length <= 28) return [clean];

  // Split first on primary sentence punctuation, then softly refine long clauses on commas/semicolons
  const rough = clean.split(/(?<=[。！？!?；;…—])\s*/u).map((s) => s.trim()).filter(Boolean);
  const refined = [];
  for (const seg of rough) {
    if ([...seg].length <= 28) {
      refined.push(seg);
      continue;
    }
    const subParts = seg.split(/(?<=[，,、：:])\s*/u).map((s) => s.trim()).filter(Boolean);
    let buf = "";
    for (const sp of subParts) {
      const merged = buf ? (buf + sp) : sp;
      if (buf && [...merged].length > 26) {
        refined.push(buf);
        buf = sp;
      } else {
        buf = merged;
      }
    }
    if (buf) refined.push(buf);
  }
  // Merge orphan ultra-short fragments (<= 6 chars) with neighbor so subtitles feel lyrical
  const balanced = [];
  for (const item of refined) {
    if (balanced.length > 0 && [...item].length <= 6 && [...balanced[balanced.length - 1]].length + [...item].length <= 30) {
      balanced[balanced.length - 1] += item;
    } else {
      balanced.push(item);
    }
  }
  return balanced.length ? balanced : [clean];
}

function getLiveSubtitleClause() {
  const idx = playback.currentIndex;
  const chunkTxt = String(playback.chunks[idx] || "").trim();
  if (!chunkTxt) return "";
  if (idx !== lastSubChunkIdx || chunkTxt !== lastSubChunkText) {
    lastSubChunkIdx = idx;
    lastSubChunkText = chunkTxt;
    cachedSubClauses = splitSubtitleClauses(chunkTxt);
  }
  if (cachedSubClauses.length <= 1) return cachedSubClauses[0] || chunkTxt;

  const dur = Number.isFinite(el.audioEl.duration) && el.audioEl.duration > 0.2
    ? el.audioEl.duration
    : (typeof getChunkDur === "function" ? getChunkDur(idx) : 4);
  const cur = Number.isFinite(el.audioEl.currentTime) ? Math.max(0, el.audioEl.currentTime) : 0;
  const ratio = Math.max(0, Math.min(0.999, cur / Math.max(0.2, dur)));

  let totalWeight = 0;
  const weights = cachedSubClauses.map((c) => {
    const w = Math.max(4, [...c].length + (/[.。！？!?]$/.test(c) ? 3 : 1));
    totalWeight += w;
    return w;
  });
  let acc = 0;
  const target = ratio * totalWeight;
  for (let i = 0; i < cachedSubClauses.length; i++) {
    acc += weights[i];
    if (target <= acc || i === cachedSubClauses.length - 1) return cachedSubClauses[i];
  }
  return cachedSubClauses[0];
}

function updateScenicSubtitle() {
  if (!el.scenicSubtitle) return;
  const isScenic = state.space === "scenic" && state.view === "player";
  const blockedByOverlay = Boolean(state.sceneTreeRoom || state.plaqueOpen);
  const hasActiveChunk =
    isScenic &&
    !blockedByOverlay &&
    state.scenicSubtitles &&
    playback.activeMessageId !== null &&
    !playback.finished &&
    playback.currentIndex >= 0 &&
    !el.audioEl.paused;

  const liveTxt = hasActiveChunk ? getLiveSubtitleClause() : "";
  if (!liveTxt) {
    const wasVisible = !el.scenicSubtitle.hidden;
    el.scenicSubtitle.hidden = true;
    el.scenicSubtitle.classList.remove("is-fading");
    lastDisplayedSubText = "";
    if (wasVisible) {
      if (state.customArtFile) requestScenicLayout();
    }
    return;
  }

  const textNode = el.scenicSubtitleText || el.scenicSubtitle;
  const wasHidden = el.scenicSubtitle.hidden;
  el.scenicSubtitle.hidden = false;

  if (liveTxt !== lastDisplayedSubText) {
    lastDisplayedSubText = liveTxt;
    if (wasHidden) {
      textNode.textContent = liveTxt;
      if (state.customArtFile) requestScenicLayout();
    } else {
      if (subFadeTimer) clearTimeout(subFadeTimer);
      el.scenicSubtitle.classList.add("is-fading");
      subFadeTimer = setTimeout(() => {
        subFadeTimer = null;
        textNode.textContent = liveTxt;
        el.scenicSubtitle.classList.remove("is-fading");
        if (state.customArtFile) requestScenicLayout();
      }, 115);
    }
  }
}

function shortReadingTime(n, words, seconds) {
  const count = Number(n).toLocaleString(getUiLang());
  const sec = Math.max(1, Math.round(seconds));
  if (isEn()) return count + (words ? " word" : " character") + (Number(n) === 1 ? "" : "s") + " · ~" + sec + " sec";
  return count + (words ? " 词" : " 字") + " · 约 " + sec + " 秒";
}

function formatReadingMetaText(msgOrText) {
  if (!msgOrText) return "";
  if (typeof msgOrText === "string") {
    const m = typeof analyzeSpeechMetrics === "function" ? analyzeSpeechMetrics(msgOrText) : null;
    if (!m || (!m.cjkChars && !m.latinWords)) {
      const n = [...msgOrText.trim()].length;
      if (n <= 0) return "";
      return t("metaCharsMin", { n: n.toLocaleString(), mins: Math.max(1, Math.round(n / 260)) });
    }
    if (m.estSeconds < 60) return shortReadingTime(m.lang === "en" ? m.latinWords : [...msgOrText.trim()].length, m.lang === "en", m.estSeconds);
    const mins = Math.max(1, Math.round(m.estSeconds / 60));
    if (m.lang === "en") return t("metaWordsMin", { n: m.latinWords.toLocaleString(), mins });
    return t("metaCharsMin", { n: [...msgOrText.trim()].length.toLocaleString(), mins });
  }
  const msg = msgOrText;
  const lang = msg.speechLang || "";
  if (lang === "en" && Number(msg.wordCount) > 0) {
    const secs = Number(msg.estSeconds) > 0 ? Number(msg.estSeconds) : Number(msg.wordCount) / 2.65;
    if (secs < 60) return shortReadingTime(msg.wordCount, true, secs);
    const mins = Math.max(1, Math.round(secs / 60));
    return t("metaWordsMin", { n: Number(msg.wordCount).toLocaleString(), mins });
  }
  const n = Math.max(0, Number(msg.charCount || (msg.text || "").length) || 0);
  if (n <= 0) return "";
  const secs = Number(msg.estSeconds) > 0 ? Number(msg.estSeconds) : n / 4.3;
  if (secs < 60) return shortReadingTime(n, false, secs);
  const mins = Math.max(1, Math.round(secs / 60));
  return t("metaCharsMin", { n: n.toLocaleString(), mins });
}

function syncBookChromeUI() {
  if (el.bookHeaderMeta) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    el.bookHeaderMeta.textContent = state.pasteMode ? t("pasteHeaderLabel") : `${y} / ${m} / ${d}`;
  }
  if (el.bookColophonBtn) {
    if (typeof isStoryMessageId === "function" && isStoryMessageId(playback.activeMessageId) && state.activeStoryPlayback?.title) {
      el.bookColophonBtn.textContent = t("colophonStory", { title: state.activeStoryPlayback.title });
      el.bookColophonBtn.title = t("colophonStoryTitle");
    } else if (state.pasteMode) {
      const txt = (state.pastedText || "");
      const meta = formatReadingMetaText(txt);
      el.bookColophonBtn.textContent = meta ? t("colophonPaste", { meta }) : t("colophonPasteBare");
      el.bookColophonBtn.title = t("colophonPasteTitle");
    } else {
      const msg = typeof getSelectedMessage === "function" ? getSelectedMessage() : null;
      const meta = formatReadingMetaText(msg);
      el.bookColophonBtn.textContent = meta || t("colophonIdle");
      el.bookColophonBtn.title = t("bookColophonTitle");
    }
  }
}

function storyPageKey(key) {
  return "solis_story_page:" + getUiLang() + ":" + key;
}

function speakCurrentStory(storyKey, fromPage = false) {
  const key = storyKey || state.activeStoryKey || getCurrentStoryKey();
  const st = getStoryByKey(key);
  if (!st) return;
  if (typeof playTactileSound === "function") playTactileSound("play", { forceGesture: true });
  closeStoryBooklet();
  closeArtPlaque();
  const rawParas = (Array.isArray(st.paragraphs) && st.paragraphs.length > 0)
    ? st.paragraphs
    : (Array.isArray(st.pages) ? st.pages.flat() : []);
  const cleanParas = rawParas
    .map((p) => String(p || "").replace(/^##\s+/, "").trim())
    .filter(Boolean);
  if (!cleanParas.length) return;
  const storyId = `__story_${st.id || key || "custom"}`;
  const displayLines = [`# ${st.title}`, ...rawParas.map((p) => String(p || "").trim()).filter(Boolean)];
  const story = {
    id: storyId + ":" + getUiLang(),
    title: st.title,
    rawText: displayLines.join("\n\n"),
  };
  const titleSep = /[\u4e00-\u9fff]/.test(st.title) ? "。\n\n" : ".\n\n";
  const fullText = `${st.title}${titleSep}${cleanParas.join("\n\n")}`;
  if (typeof startPlayback === "function") {
    const start = window.innerWidth >= 820 ? state.storyPageIndex - state.storyPageIndex % 2 : state.storyPageIndex;
    const startLine = fromPage && start > 0
      ? (state.storyPages[start]?.[0] || "").replace(/^##\s+/, "").trim() : "";
    startPlayback(fullText, story.id, false, { ignoreBookmark: true, story, startLine });
    showToast(t("toastStoryStart", { title: st.title }), "info", 2200);
  }
}
