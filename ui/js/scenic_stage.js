// 19-Artwork 1:1 Stage Renderer, Finale Responsive Engine, Decode-First Cross-Dissolve & Custom Framing.

let lastSavedArtLs = "";
const MAX_SCENE_ART_CACHE = 10;
const MAX_CUSTOM_ART_CACHE = 8;
let artReqSeq = 0;
let diptychReqSeq = 0;
let customArtReqSeq = 0;
let finaleReqSeq = 0;
const artFetchInFlight = new Set();
const artFetchPromises = new Map();
const customArtFetchPromises = new Map();

const FINALE_SINGLE_IDS = new Set(["fireplace_camp", "bailong", "study_bailong", "study_gemini"]);
let finaleStageState = null; // { mountKey, ids, variant, side, handles, canvases, player, slots, imgs }
let finalePendingKey = "";
let finaleRelayoutTimer = null;

// ── Decoupled Artwork / Diptych / Custom Local Gallery Helpers ──

function effectiveArtworkId() {
  const avail = state.availableSceneArts || [];
  if (state.currentArtwork && ARTWORKS[state.currentArtwork] && (!avail.length || avail.includes(state.currentArtwork))) {
    return state.currentArtwork;
  }
  if (state.currentScene && ARTWORKS[state.currentScene] && (!avail.length || avail.includes(state.currentScene))) {
    return state.currentScene;
  }
  if (avail.includes("gemini")) return "gemini";
  return avail[0] || "gemini";
}

function effectiveArtScene() {
  return state.customArtFile ? `custom:${state.customArtFile}` : effectiveArtworkId();
}

function hasArtForCurrentScene() {
  return Boolean(state.customArtFile || (state.availableSceneArts && state.availableSceneArts.length > 0));
}

function getCustomManifest() {
  return state.localArt?.manifest || null;
}

function getCustomPairs() {
  const m = getCustomManifest();
  return Array.isArray(m?.pairs) ? m.pairs : [];
}

function getCustomItemMeta(filename) {
  const items = state.localArt?.artworks || [];
  return items.find((a) => a.name === filename) || { name: filename, title: String(filename || "").replace(/\.[^.]+$/, "") };
}

function getCustomPairForFile(filename) {
  const pairs = getCustomPairs();
  if (!pairs.length) return null;
  return pairs.find((p) => p.left === filename || p.right === filename) || null;
}

function isCustomDiptychActive() {
  if (state.view !== "player" || !state.customArtFile || state.customDiptychSolo) return false;
  return Boolean(window.innerWidth >= 820 && getCustomPairForFile(state.customArtFile));
}

function getStoryByKey(key) {
  if (key === "__custom__") return getCustomManifest()?.story || null;
  return getLocalizedStory(key);
}

function getCurrentStoryKey() {
  if (state.customArtFile) {
    return getCustomManifest()?.story ? "__custom__" : "";
  }
  return isWideDiptychActive() ? "letter" : (getArtworkMeta(effectiveArtworkId()).storyKey || "");
}

function isWideDiptychActive() {
  if (state.view !== "player") return false;
  if (state.customArtFile) return isCustomDiptychActive();
  if (state.diptychSolo) return false;
  const art = getArtworkMeta(effectiveArtworkId());
  return Boolean(window.innerWidth >= 820 && art.roomId === "gemini");
}

function shouldShowSceneArt() {
  if (state.view !== "player" || !hasArtForCurrentScene()) return false;
  if (state.space === "scenic") return true;
  return state.readBackdrop === "bokeh";
}

function getCurrentDiptychPairObj() {
  return DIPTYCH_PAIRS.find((p) => p.left === state.diptychLeft && p.right === state.diptychRight) || null;
}

function isCurrentArtBright() {
  if (state.customArtFile) {
    if (isCustomDiptychActive()) {
      const pair = getCustomPairForFile(state.customArtFile);
      if (pair) {
        return Boolean(getCustomItemMeta(pair.left).bright || getCustomItemMeta(pair.right).bright);
      }
    }
    return Boolean(getCustomItemMeta(state.customArtFile).bright);
  }
  if (isWideDiptychActive()) {
    return Boolean(getArtworkMeta(state.diptychLeft).bright || getArtworkMeta(state.diptychRight).bright);
  }
  return Boolean(getArtworkMeta(effectiveArtworkId()).bright);
}

function getActiveRoomId() {
  if (state.customArtFile) return "__custom__";
  return getArtworkMeta(effectiveArtworkId()).roomId;
}

function getThumbUri(artId) {
  if (typeof SCENE_THUMBS !== "object" || !SCENE_THUMBS) return "";
  if (artId === "study_gemini" && typeof getStudyGeminiVariantMeta === "function") {
    const vKey = getStudyGeminiVariantMeta(state.studyGeminiVariant).thumbKey;
    if (vKey && SCENE_THUMBS[vKey]) return SCENE_THUMBS[vKey];
  }
  return SCENE_THUMBS[artId] ? SCENE_THUMBS[artId] : "";
}

function getFinaleTargetIds() {
  if (state.customArtFile || state.view !== "player") return null;
  if (isWideDiptychActive()) {
    const leftId = state.diptychLeft || "bailong";
    const rightId = state.diptychRight || "gemini";
    if ((leftId === "bailong" && rightId === "gemini") || (leftId === "study_bailong" && rightId === "study_gemini")) {
      return [leftId, rightId];
    }
    return null;
  }
  const curId = effectiveArtworkId();
  return FINALE_SINGLE_IDS.has(curId) ? [curId] : null;
}

function isFinaleModeActive() {
  return Boolean(
    typeof window.FinaleMotion === "object" && window.FinaleMotion &&
    typeof window.FinaleLayout === "object" && window.FinaleLayout &&
    typeof window.FinaleClock === "object" && window.FinaleClock &&
    shouldShowSceneArt() &&
    getFinaleTargetIds()
  );
}

function getScenicVisibleInsets() {
  if (state.space !== "scenic") return { top: 0, bottom: 0 };
  const topbar = document.querySelector(".topbar");
  const top = Math.max(0, Math.round(topbar ? topbar.getBoundingClientRect().height : 44));
  let bottom = 0;
  if (el.scenicDock) {
    bottom += Math.round(el.scenicDock.getBoundingClientRect().height || 0);
  }
  if (el.scenicSubtitle && !el.scenicSubtitle.hidden) {
    const subH = Math.round(el.scenicSubtitle.getBoundingClientRect().height || 0);
    if (subH > 0) bottom += subH + 10;
  }
  return { top, bottom };
}

function finaleFileToAssetKey(file) {
  if (!file) return "gemini";
  const clean = String(file).replace(/\.png$/i, "");
  if (clean.startsWith("sidebar/")) return `${clean.slice("sidebar/".length)}_side`;
  if (clean.startsWith("alternate/")) return clean.slice("alternate/".length);
  if (clean.startsWith("art/")) return clean.slice("art/".length);
  return clean;
}

function loadDecodedImageObj(uri) {
  return new Promise((resolve, reject) => {
    if (!uri) { reject(new Error("Empty image URI")); return; }
    const im = new Image();
    im.decoding = "async";
    im.onload = () => {
      if (typeof im.decode === "function") im.decode().then(() => resolve(im)).catch(() => resolve(im));
      else resolve(im);
    };
    im.onerror = () => reject(new Error("Failed to decode artwork"));
    im.src = uri;
  });
}

function destroyFinaleStage() {
  if (finaleRelayoutTimer) { clearTimeout(finaleRelayoutTimer); finaleRelayoutTimer = null; }
  finalePendingKey = "";
  finaleReqSeq += 1;
  if (finaleStageState) {
    if (finaleStageState.mountRaf) cancelAnimationFrame(finaleStageState.mountRaf);
    try { finaleStageState.player?.destroy(); } catch {}
    for (const h of finaleStageState.handles || []) { try { h.destroy(); } catch {} }
    for (const c of finaleStageState.canvases || []) { try { c.remove(); } catch {} }
    finaleStageState = null;
  }
  if (el.sceneFinaleStage) {
    el.sceneFinaleStage.replaceChildren();
    el.sceneFinaleStage.hidden = true;
  }
  window.__solisFinaleCoverImg = null;
}

function getFinaleTargetAmount() {
  if (!state.sceneMotion || state.view !== "player" || document.hidden) return 0;
  if (state.space === "scenic") return 1;
  return state.readBackdrop === "bokeh" ? 0.48 : 0;
}

function syncFinaleMotionState() {
  if (!finaleStageState || !finaleStageState.player) return;
  const amt = getFinaleTargetAmount();
  const paused = Boolean(document.hidden || state.view !== "player" || !shouldShowSceneArt() || amt <= 0);
  finaleStageState.player.setAmount(amt);
  finaleStageState.player.setPaused(paused);
}

function scheduleFinaleRelayout(delayMs = 50) {
  if (!isFinaleModeActive()) return;
  if (finaleRelayoutTimer) clearTimeout(finaleRelayoutTimer);
  finaleRelayoutTimer = setTimeout(() => {
    finaleRelayoutTimer = null;
    if (isFinaleModeActive()) renderFinaleStage({ keepClock: true });
  }, Math.max(16, delayMs));
}

async function renderFinaleStage({ keepClock = true } = {}) {
  const ids = getFinaleTargetIds();
  if (!ids || !el.sceneFinaleStage || !el.sceneVisualStage) {
    destroyFinaleStage();
    return;
  }
  const stageW = Math.round(el.sceneVisualStage.clientWidth || window.innerWidth || 0);
  const stageH = Math.round(el.sceneVisualStage.clientHeight || window.innerHeight || 0);
  if (stageW < 8 || stageH < 8) return;

  const variant = state.studyGeminiVariant || "game";
  const prevSide = (finaleStageState && finaleStageState.ids.join("|") === ids.join("|"))
    ? finaleStageState.side
    : undefined;
  const slots = window.FinaleLayout.arrange(ids, stageW, stageH, { variant, prevSide });
  if (!slots.length) return;
  for (const slot of slots) slot.position = scenicPositionFor(slot.scene, slot.position, slot.side);

  const mountKey = `${ids.join("|")}|${variant}|${slots.map((s) => s.file || "gemini").join(";")}`;

  // A rapid A → B → A resize may return to the mounted art while B is decoding.
  if (finalePendingKey && finalePendingKey !== mountKey) {
    finalePendingKey = "";
    finaleReqSeq++;
  }

  // Fast-path: same illustration(s) already mounted -> smoothly update CSS geometry in-place (zero rebuild, zero black flash!)
  if (finaleStageState && finaleStageState.mountKey === mountKey && !el.sceneFinaleStage.hidden) {
    for (let i = 0; i < slots.length; i++) {
      const d = slots[i];
      const cv = finaleStageState.canvases[i];
      const h = finaleStageState.handles[i];
      if (cv) {
        cv.style.left = `${d.x}px`;
        cv.style.top = `${d.y}px`;
        cv.style.width = `${d.w}px`;
        cv.style.height = `${d.h}px`;
      }
      if (h && typeof h.setPosition === "function") h.setPosition(d.position);
    }
    finaleStageState.slots = slots;
    finaleStageState.player?.refresh?.();
    setSceneArtClass(true);
    syncFinaleMotionState();
    return;
  }

  // Deduplicate identical in-flight loads so rapid resize/caption events NEVER cancel a pending switch!
  if (finalePendingKey === mountKey) return;
  finalePendingKey = mountKey;

  const seq = ++finaleReqSeq;
  const assetKeys = slots.map((d) => finaleFileToAssetKey(d.file));

  try {
    const uris = await Promise.all(assetKeys.map((k) => fetchBuiltInArtUri(k)));
    if (seq !== finaleReqSeq || !isFinaleModeActive()) return;
    if (uris.some((u) => !u)) {
      throw new Error(`Missing Finale asset URI for ${assetKeys.join(",")}`);
    }
    const imgs = await Promise.all(uris.map((u) => loadDecodedImageObj(u)));
    if (seq !== finaleReqSeq || !isFinaleModeActive()) return;

    const prevTime = (keepClock && finaleStageState?.player)
      ? finaleStageState.player.time()
      : (typeof getSharedMotionClock === "function" ? getSharedMotionClock() : 0);

    // Tear down legacy DOM engines & previous Finale instance cleanly
    if (typeof destroySingleMotion === "function") destroySingleMotion();
    if (typeof destroyDiptychMotions === "function") destroyDiptychMotions();
    if (finaleStageState) {
      if (finaleStageState.mountRaf) cancelAnimationFrame(finaleStageState.mountRaf);
      try { finaleStageState.player?.destroy(); } catch {}
      for (const h of finaleStageState.handles || []) { try { h.destroy(); } catch {} }
      finaleStageState = null;
    }

    if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = true;
    if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = true;
    el.sceneFinaleStage.replaceChildren();
    el.sceneFinaleStage.hidden = false;
    // Force layout flush so WebKit/WKWebView reports exact non-zero canvas clientWidth/Height on first mount
    void el.sceneFinaleStage.offsetWidth;

    const canvases = [];
    const handles = [];
    let player = null;
    const targetAmt = getFinaleTargetAmount();
    const startPaused = Boolean(document.hidden || state.view !== "player" || targetAmt <= 0);
    let mountFailed = false;

    for (let i = 0; i < slots.length; i++) {
      const d = slots[i];
      const cv = document.createElement("canvas");
      cv.style.left = `${d.x}px`;
      cv.style.top = `${d.y}px`;
      cv.style.width = `${d.w}px`;
      cv.style.height = `${d.h}px`;
      el.sceneFinaleStage.appendChild(cv);
      canvases.push(cv);
      const h = window.FinaleMotion.mount(cv, {
        ...d,
        image: imgs[i],
        sidebar: d.side,
        fit: "cover",
        running: false,
        deferBake: true,
        timeSource: () => (player ? player.time() : prevTime),
        amount: targetAmt,
        onError: () => { mountFailed = true; },
      });
      handles.push(h);
    }

    if (mountFailed) {
      for (const h of handles) { try { h.destroy(); } catch {} }
      throw new Error(`FinaleMotion mount failed for ${ids.join(",")}`);
    }

    finalePendingKey = "";
    const stageRec = { mountKey, ids, variant, side: Boolean(slots[0]?.side), handles, canvases, player: null, mountRaf: 0, slots, imgs };
    finaleStageState = stageRec;
    // Paint the crisp static plate on screen FIRST, then bake & start motion on the next frame
    // so switching into bailong / fireplace_camp never stalls the click feedback!
    stageRec.mountRaf = requestAnimationFrame(() => {
      stageRec.mountRaf = 0;
      if (finaleStageState !== stageRec) return;
      const curAmt = getFinaleTargetAmount();
      const curPaused = Boolean(document.hidden || state.view !== "player" || !shouldShowSceneArt() || curAmt <= 0);
      player = window.FinaleClock.create(handles, {
        host: el.sceneFinaleStage,
        start: prevTime,
        amount: curAmt,
        paused: curPaused,
      });
      stageRec.player = player;
    });
    window.__solisFinaleCoverImg = imgs[imgs.length - 1] || imgs[0] || null;
    if (ids.length === 1) {
      state.shownArtKey = `finale:${ids[0]}:${variant}`;
      try { localStorage.setItem("avr_last_art", ids[0]); } catch {}
    } else {
      state.shownDiptychSig = `finale:${ids.join("|")}:${variant}`;
    }
    setSceneArtClass(true);
    if (el.sceneVisualStage.clientWidth !== stageW || el.sceneVisualStage.clientHeight !== stageH) {
      scheduleFinaleRelayout(16);
    }
    if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
    if (typeof syncMediaSession === "function") syncMediaSession();
    startAuraLoop();
    prefetchNeighborArts();
  } catch (err) {
    if (seq !== finaleReqSeq) return;
    if (finalePendingKey === mountKey) finalePendingKey = "";
    const msg = String(err?.message || err || "");
    if (msg.includes("Unknown tool") || msg.includes("vr_get_scene_art")) {
      showToast(t("toastServerStale"), "error", 5000);
      return;
    }
    // Guaranteed graceful fallback: never leave the stage stuck on an old artwork!
    if (seq === finaleReqSeq && isFinaleModeActive()) {
      try {
        const fbKey = ids[ids.length - 1] || ids[0];
        const fbUri = await fetchBuiltInArtUri(fbKey);
        if (seq === finaleReqSeq && fbUri) {
          if (el.sceneFinaleStage) el.sceneFinaleStage.hidden = true;
          applySingleArtBuffer(`art:${fbKey}`, fbUri, slots[0]?.position || [0.5, 0.3], { lqip: false });
        }
      } catch {}
    }
  }
}

function setStudyGeminiVariant(nextVariant) {
  const clean = (nextVariant === "crunch" || nextVariant === "glance") ? nextVariant : "game";
  if (state.studyGeminiVariant === clean) return;
  state.studyGeminiVariant = clean;
  layoutScenicFrame();
  syncScenicCaptionUI();
  if (isFinaleModeActive()) {
    renderFinaleStage({ keepClock: true });
  }
  if (state.plaqueOpen) renderArtPlaque();
  if (state.sceneTreeRoom === "gemini" && el.sceneTreePop && !el.sceneTreePop.hidden) {
    syncSceneTreeState("gemini");
  }
  persistSceneSettings();
}

// Composition in CSS pixels. Anchors are object-position weights, not crop
// coordinates. The maximum aspect ratio applies to ONE picture in a spread.
function scenicCut(maxAspect, minAspect, x, y, left, right, vertical, light, maxHeight) {
  return { maxAspect, minAspect, x, y, left, right, vertical, light, maxHeight };
}
const SCENIC_CUTS = Object.freeze({
  // Station windows, train bend, heron, umbrella, campfire and three travellers.
  pixel:         scenicCut(.965, .492, .365, .595, .038, .032, .036, .72, 1160),
  train:         scenicCut(1.036,.500, .082, .455, .036, .050, .048, .70, 1210),
  rain:          scenicCut(.974, .448, .432, .512, .083, .079, .080, .76, 1220),
  koi:           scenicCut(.985, .477, .462, .476, .078, .068, .074, .57, 1200),
  fireplace:     scenicCut(1.103,.523, .446, .616, .072, .087, .068, .79, 1180),
  fireplace_camp:scenicCut(1.137,.424, .50,  .513, .053, .046, .064, .75, 1200),
  // Leave room for both the needle and the moon, or the dancer and the record.
  vinyl:         scenicCut(.838, .499, .225, .558, .038, .041, .046, .71, 1170),
  mirror:        scenicCut(.770, .566, .548, .597, .038, .047, .030, .67, 1190),
  // Reveal the ship, follow the portholes, then read the chain from the bow down.
  salt:          scenicCut(.849, .492, .527, .333, .077, .072, .060, .65, 1210),
  salt_helm:     scenicCut(1.075,.546, .423, .49,  .036, .084, .064, .81, 1200),
  salt_anchor:   scenicCut(.777, .633, .488, .056, .033, .042, .025, .66, 1230),
  // Full-length compositions keep the bridge, bells, paper planes and reflections.
  bailong:       scenicCut(.860, .437, .438, .129, .038, .070, .033, .76, 1200),
  gemini:        scenicCut(.778, .632, .692, .218, .048, .034, .029, .74, 1230),
  study_bailong: scenicCut(.806, .510, .523, .545, .041, .056, .022, .77, 1220),
  study_gemini:  scenicCut(.785, .535, .472, .307, .046, .037, .030, .74, 1220),
  study_gemini_crunch:scenicCut(.828,.535,.477,.471,.045,.038, .039, .74, 1220),
  study_gemini_glance:scenicCut(.828,.535,.477,.471,.045,.038, .039, .74, 1220),
  daydragon:     scenicCut(.828, .603, .704, .301, .064, .035, .042, .52, 1210),
  daycat:        scenicCut(.791, .646, .514, .422, .046, .032, .030, .49, 1200),
  rose:          scenicCut(.810, .594, .566, .153, .055, .032, .026, .56, 1220),
  blue:          scenicCut(.842, .604, .100, .213, .029, .053, .036, .69, 1220),
});
const SCENIC_SPREADS = Object.freeze({
  // Adjacent horizon lines and eyelines take precedence over solo framing.
  "bailong|gemini":          {cut:scenicCut(.789,.651,0,0,.039,.035,.025,.75,1220), focus:[[.330,.165],[.721,.186]]},
  "study_bailong|study_gemini":{cut:scenicCut(.781,.653,0,0,.045,.037,.029,.74,1230), focus:[[.348,.410],[.603,.410]]},
  "daydragon|daycat":       {cut:scenicCut(.793,.652,0,0,.054,.026,.032,.51,1210), focus:[[.656,.374],[.488,.374]]},
  "rose|blue":              {cut:scenicCut(.814,.625,0,0,.046,.052,.025,.63,1220), focus:[[.547,.138],[.141,.192]]},
});
function scenicArtCut(id, variant) {
  const key = id === "study_gemini" && (variant === "glance" || variant === "crunch") ? id + "_" + variant : id;
  return SCENIC_CUTS[key];
}
function scenicFocalPoint(id, fallback, ids, variant, side = false) {
  if (side) return fallback; // Dedicated sidebar illustrations use the artist's own anchors.
  const spread = ids.length === 2 && SCENIC_SPREADS[ids.join("|")];
  if (spread && ids.includes(id)) return spread.focus[ids.indexOf(id)].slice();
  const cut = scenicArtCut(id, variant);
  return cut ? [cut.x,cut.y] : fallback;
}
function scenicVisibleCut(ids, paired, variant) {
  const first = scenicArtCut(ids[0], variant) || SCENIC_CUTS.rain;
  if (!paired) return first;
  const spread = SCENIC_SPREADS[ids.join("|")];
  if (spread) return spread.cut;

  // Alt-click mixes two halves. Respect both pictures and sample the outer edges only.
  const second = scenicArtCut(ids[1], variant) || first;
  return {
    maxAspect: Math.min(first.maxAspect, second.maxAspect),
    minAspect: Math.max(.65, first.minAspect, second.minAspect),
    maxHeight: Math.min(first.maxHeight, second.maxHeight),
    vertical: Math.min(first.vertical, second.vertical),
    left: first.left, right: second.right,
    light: (first.light + second.light) / 2,
  };
}
function scenicFrameBox(width, height, paired, ids, variant) {
  const cut = scenicVisibleCut(ids, paired, variant);
  const seam = paired ? 2 : 0, count = paired ? 2 : 1;
  const limit = Math.min(1620, Math.max(cut.maxHeight, Math.round(height * .75)));
  const panel = Math.max(1, Math.floor((width - seam) / count));
  const h = Math.min(height, limit + Math.max(0,1080 - width), Math.round(panel / cut.minAspect));
  const w = Math.min(width, count * Math.round(h * cut.maxAspect) + seam);
  const x = Math.floor((width - w) / 2);
  const y = Math.floor((height - h) / 2);
  const inset = Math.min(y, height - h - y);
  return { w,h,x,y, outerHeight:height, outerWidth:width,
    left:Math.min(x,Math.round(h * cut.left)), right:Math.min(x,Math.round(h * cut.right)),
    featherY:Math.min(inset,Math.round(h * cut.vertical)), light:cut.light };
}

// Local artwork has no curated crop. Fit each original at a common height,
// including mixed-aspect pairs. Only an explicit collection can opt into cropping.
function customFrameBox(width, height, aspects, meta = {}, insets = { top: 0, bottom: 0 }) {
  if (meta.fit === "cover" || !aspects.length || aspects.some(a => !Number.isFinite(a) || a <= 0)) return null;
  const seam = aspects.length === 2 ? 2 : 0;
  const total = aspects.reduce((sum, a) => sum + a, 0);
  const top = Math.min(height - 1, insets.top);
  const available = Math.max(1, height - top - insets.bottom);
  const min = !seam && meta.fit !== "contain" && meta.minAspect > 0 ? Math.min(total, meta.minAspect) : total;
  const h = Math.max(1, Math.round(Math.min(available, (width - seam) / min)));
  const w = Math.min(width, Math.max(aspects.length, Math.round(available * total)) + seam);
  const split = seam ? Math.max(1, Math.min(w - 3, Math.round((w - seam) * aspects[0] / total))) : 0;
  const x = Math.floor((width - w) / 2);
  const y = top + Math.round((available - h) * (meta.topRatio ?? .5));
  const feather = Math.min(x, Math.round(Math.min(h * .042, w * .06)));
  return { w, h, x, y, split, outerHeight: height, outerWidth: width,
    left: feather, right: feather, featherY: Math.min(y, height - h - y, Math.round(h * .042)), light: .66 };
}

function visibleGalleryFrame(width, height, paired) {
  const pair = paired && getCustomPairForFile(state.customArtFile);
  const ids = pair ? [pair.left, pair.right] : [state.customArtFile];
  const key = "custom:" + ids.join("|");
  if ((paired ? state.shownDiptychSig : state.shownArtKey) !== key) return null;
  const imgs = paired ? [el.diptychLeftImg, el.diptychRightImg] :
    [state.sceneFrontSlot === "A" ? el.sceneImgA : el.sceneImgB];
  if (imgs.some(img => !img?.complete || !img.naturalWidth || !img.naturalHeight)) return null;
  const meta = pair || getCustomItemMeta(ids[0]);
  const insets = meta.fit === "contain" || meta.minAspect ? getScenicVisibleInsets() : undefined;
  const box = customFrameBox(width, height, imgs.map(img => img.naturalWidth / img.naturalHeight), meta, insets);
  const sources = imgs.map((img, i) => ({
    img, pos: (pair && (i ? pair.rightPosition : pair.leftPosition)) || getCustomItemMeta(ids[i]).position || [.5, .5]
  }));
  return { box, sources, key: JSON.stringify([ids, ...imgs.map(img => img.naturalWidth)]) };
}

// Two 96 × 64 buffers. No per-frame readback, no second animation or full-screen blur.
function paintScenicEdges(canvas, sources, box) {
  const ww = canvas.width = 96;
  const hh = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  canvas.style.opacity = String(box.light);
  const scratch = document.createElement("canvas");
  scratch.width = ww;
  scratch.height = hh;
  const low = scratch.getContext("2d");
  if (!ctx || !low) return;
  low.imageSmoothingQuality = "high";
  const x = Math.min(ww / 2 - 1, Math.round(ww * box.x / box.outerWidth));
  const y = Math.round(hh * box.y / box.outerHeight);
  const bottom = Math.round(hh * (box.outerHeight - box.h - box.y) / box.outerHeight);
  const span = box.w - (sources.length - 1) * 2;
  const bh = hh - y - bottom;
  for (let i = 0; i < sources.length; i++) {
    const { img, pos } = sources[i];
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const panel = box.split ? (i ? span - box.split : box.split) : span / sources.length;
    const bw = (ww - x * 2) * panel / span;
    const scale = Math.max(panel / iw, box.h / ih);
    const sw = Math.min(iw, panel / scale);
    const sh = Math.min(ih, box.h / scale);
    const sx = (iw - sw) * pos[0], sy = (ih - sh) * pos[1];
    const dx = i ? ww - x - bw : x;
    // Only the outer fifth is spread into the margins. It never crosses the centre seam.
    for (const [ty, th, from, span] of [[y, bh, sy, sh], [0, y, sy, sh * .09], [y + bh, bottom, sy + sh * .91, sh * .09]]) {
      if (!th) continue;
      low.drawImage(img, sx, from, sw, span, dx, ty, bw, th);
      if (!x) continue;
      low.save();
      low.scale(-1, 1);
      if (!i) low.drawImage(img, sx, from, sw * .2, span, -x, ty, x, th);
      if (i === sources.length - 1) low.drawImage(img, sx + sw * .8, from, sw * .2, span, -ww, ty, x, th);
      low.restore();
    }
  }
  if ("filter" in ctx) {
    ctx.filter = "blur(3.7px)";
    ctx.drawImage(scratch, 0, 0);
    ctx.filter = "none";
  } else {
    // Older WebKit has no canvas filter. Resolve colours only.
    canvas.width = 10;
    canvas.height = 7;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(scratch, 0, 0, 10, 7);
  }
}

function activeScenicIds() {
  return isWideDiptychActive() ? [state.diptychLeft || "bailong",state.diptychRight || "gemini"] : [effectiveArtworkId()];
}
function scenicPositionFor(id, original, side = false) {
  if (state.view !== "player" || state.space !== "scenic" || state.customArtFile) return original;
  return scenicFocalPoint(id, original, activeScenicIds(), state.studyGeminiVariant, side);
}

let scenicEdgeCanvas, scenicEdgeKey = "", scenicEdgeTicket = 0;
let scenicBounds = null;
function scenicBoundsChanged() {
  const host = el.sceneArtLayer;
  if (!host || state.view !== "player" || state.space !== "scenic" || document.hidden || !shouldShowSceneArt()) return false;
  const w = host.clientWidth, h = host.clientHeight;
  return w >= 8 && h >= 8 && (!scenicBounds || scenicBounds.width !== w || scenicBounds.height !== h ||
    el.sceneVisualStage.clientWidth !== scenicBounds.w || el.sceneVisualStage.clientHeight !== scenicBounds.h ||
    scenicBounds.paired !== isWideDiptychActive() ||
    scenicBounds.limited !== el.sceneVisualStage.classList.contains("is-limited"));
}
function layoutScenicFrame() {
  const stage = el.sceneVisualStage;
  if (!stage) return;
  const host = stage.parentElement;
  const width = host.clientWidth, height = host.clientHeight;
  const eligible = state.view === "player" && state.space === "scenic" && shouldShowSceneArt();
  el.appRoot.classList.toggle("has-scenic-frame", eligible);
  const paired = eligible && isWideDiptychActive();
  const custom = eligible && Boolean(state.customArtFile);
  const ids = eligible && !custom ? activeScenicIds() : [];
  // A detached WebView can briefly report zero. Keep its last valid crop.
  if (eligible && (width < 8 || height < 8)) return;
  const gallery = custom && visibleGalleryFrame(width, height, paired);
  const box = eligible && (custom ? gallery?.box : scenicFrameBox(width, height, paired, ids, state.studyGeminiVariant));
  const limited = Boolean(box && (width !== box.w || height !== box.h));
  scenicBounds = eligible ? {width, height, w: limited ? box.w : width, h: limited ? box.h : height, paired, limited} : null;
  const ratio = eligible && !custom ? scenicVisibleCut(ids, paired, state.studyGeminiVariant).maxAspect * (paired ? 2 : 1)
    : gallery?.box ? gallery.sources.reduce((sum, {img}) => sum + img.naturalWidth / img.naturalHeight, 0) : 100;
  for (const [key, value] of [["--frame-aspect", String(ratio)], ["--frame-seam", paired ? "2px" : "0px"]]) {
    if (stage.style.getPropertyValue(key) !== value) stage.style.setProperty(key, value);
  }
  const columns = box?.split ? box.split + "px minmax(0px, 1fr)" : "";
  if (el.sceneDiptychWrap && el.sceneDiptychWrap.style.gridTemplateColumns !== columns)
    el.sceneDiptychWrap.style.gridTemplateColumns = columns;
  if (!limited) {
    if (scenicEdgeCanvas) scenicEdgeCanvas.hidden = true;
    if (stage.classList.contains("is-limited")) {
      stage.classList.remove("is-limited");
      for (const name of ["--art-width","--art-height","--art-x","--art-y","--edge-l","--edge-r","--edge-y"])
        el.appRoot.style.removeProperty(name);
    }
    scenicEdgeKey = "";
    return;
  }
  stage.classList.add("is-limited");
  for (const [name, n] of Object.entries({"art-width":box.w, "art-height":box.h, "art-x":box.x,
      "art-y":box.y, "edge-l":box.left,"edge-r":box.right, "edge-y":box.featherY})) {
    const val = n + "px";
    if (el.appRoot.style.getPropertyValue("--" + name) !== val) el.appRoot.style.setProperty("--" + name, val);
  }
  if (!scenicEdgeCanvas) {
    scenicEdgeCanvas = document.createElement("canvas");
    scenicEdgeCanvas.className = "scene-edge-light";
    scenicEdgeCanvas.setAttribute("aria-hidden", "true");
    scenicEdgeCanvas.hidden = true;
    host.insertBefore(scenicEdgeCanvas, stage);
  }
  if (scenicEdgeTicket) cancelAnimationFrame(scenicEdgeTicket);
  scenicEdgeTicket = requestAnimationFrame(() => {
    scenicEdgeTicket = 0;
    if (!stage.classList.contains("is-limited")) return;
    let sources, key;
    if (gallery) {
      ({ sources, key } = gallery);
    } else if (isFinaleModeActive()) {
      const f = finaleStageState;
      if (!f || f.ids.join("|") !== ids.join("|")) return;
      sources = f.imgs.map((img, i) => ({ img, pos:f.slots[i].position }));
      key = f.mountKey;
    } else {
      if (paired ? state.shownDiptychSig !== ids.join("|") : state.shownArtKey !== "art:" + ids[0]) return;
      const imgs = paired ? [el.diptychLeftImg,el.diptychRightImg] : [state.sceneFrontSlot === "A" ? el.sceneImgA : el.sceneImgB];
      sources = imgs.map((img,i) => ({img, pos:getEffectiveArtPosition(ids[i])}));
      key = (paired ? state.shownDiptychSig : state.shownArtKey) + "|" + imgs.map(img => img.naturalWidth).join("|");
    }
    if (sources.some(({img}) => !img?.complete || !img.naturalWidth)) return;
    const sig = [key, ids.join("|"), width, height, box.w, box.h, box.light].join(":");
    if (scenicEdgeKey === sig) return;
    try {
      paintScenicEdges(scenicEdgeCanvas, sources, box);
    } catch {
      scenicEdgeCanvas.hidden = true;
      scenicEdgeKey = "";
      return;
    }
    scenicEdgeKey = sig;
    scenicEdgeCanvas.hidden = false;
  });
}

function isMultiBranchRoom(roomId) {
  if (roomId === "__custom__") return Boolean(state.localArt?.valid && state.localArt.totalCount > 1);
  const room = ROOMS[roomId];
  return Boolean(room && room.artworks.length > 1);
}


function syncScenicFocusUI() {
  const hasArt = el.appRoot.classList.contains("has-scene-art");
  const isScenic = state.space === "scenic" && state.view === "player";
  const artId = effectiveArtworkId();
  const bright = isCurrentArtBright();
  el.appRoot.dataset.space = state.space;
  el.appRoot.dataset.artwork = state.customArtFile ? "custom" : artId;
  el.appRoot.dataset.bright = bright ? "true" : "false";
  el.appRoot.classList.toggle("scenic-focus", isScenic && hasArt);

  if (el.spaceReadBtn && el.spaceScenicBtn) {
    el.spaceReadBtn.classList.toggle("is-on", state.space === "read");
    el.spaceReadBtn.setAttribute("aria-selected", String(state.space === "read"));
    el.spaceScenicBtn.classList.toggle("is-on", state.space === "scenic");
    el.spaceScenicBtn.setAttribute("aria-selected", String(state.space === "scenic"));
  }

  if (el.readSpaceLayer) el.readSpaceLayer.setAttribute("aria-hidden", String(isScenic));
  if (el.scenicSpaceLayer) el.scenicSpaceLayer.setAttribute("aria-hidden", String(!isScenic));

  const activeRoom = getActiveRoomId();
  if (el.scenicStrip) {
    el.scenicStrip.querySelectorAll(".scenic-pill[data-room]").forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.room === activeRoom);
    });
  }
  const hasCustomGallery = Boolean(state.localArt?.valid && state.localArt.totalCount > 0);
  if (el.scenicStrip) {
    el.scenicStrip.classList.toggle("has-custom", hasCustomGallery);
  }
  if (el.scenicCustomPill) {
    el.scenicCustomPill.hidden = !hasCustomGallery;
    el.scenicCustomPill.classList.toggle("is-on", activeRoom === "__custom__");
    if (hasCustomGallery) {
      const m = getCustomManifest();
      const label = m?.pillLabel || t("customPill");
      const txtSpan = el.scenicCustomPill.querySelector(".pill-txt");
      if (txtSpan && txtSpan.textContent !== label) txtSpan.textContent = label;
      el.scenicCustomPill.title = m?.collection ? t("treeCustomHint", { name: m.collection }) : t("customPillTitle");
    }
  }

  syncScenicCaptionUI();

  const soundActive = isEffectiveAmbientOn();
  const awaitingGesture = Boolean(
    state.ambientBlockedByAutoplay &&
    (!sceneContext || sceneContext.state !== "running") &&
    state.companionActive &&
    !state.scenicMutedByUser &&
    !isRemoteAmbientLive()
  );
  if (el.scenicSoundBtn && el.scenicSoundIcon) {
    el.scenicSoundBtn.classList.toggle("is-on", soundActive);
    el.scenicSoundBtn.classList.toggle("is-awaiting-gesture", awaitingGesture);
    el.scenicSoundBtn.setAttribute("aria-pressed", String(soundActive));
    const nextSoundIconKey = (soundActive || awaitingGesture) ? "on" : "off";
    if (el.scenicSoundIcon.dataset.iconKey !== nextSoundIconKey) {
      el.scenicSoundIcon.dataset.iconKey = nextSoundIconKey;
      el.scenicSoundIcon.innerHTML = nextSoundIconKey === "on" ? SVG_VOL_ON : SVG_VOL_OFF;
    }
    el.scenicSoundBtn.title = awaitingGesture
      ? t("scenicSoundWaitTitle")
      : (soundActive
        ? (isRemoteAmbientLive() ? t("scenicSoundRemoteMuteTitle") : t("scenicSoundMuteTitle"))
        : t("scenicSoundUnmuteTitle"));
  }
  if (el.scenicVolSlider) {
    el.scenicVolSlider.value = String(state.sceneVolumeVal);
    el.scenicVolSlider.style.setProperty("--progress", state.sceneVolumeVal + "%");
  }
  if (el.scenicVolVal) el.scenicVolVal.textContent = `${state.sceneVolumeVal}%`;

  if (el.scenicVoicePill) {
    const hasReply = Boolean(state.messages.length || (state.pasteMode && (state.pastedText || "")) || playback.activeMessageId !== null);
    const showPill = isScenic && (hasReply || isRemoteVoiceLive() || state.backgroundState?.active);
    el.scenicVoicePill.hidden = !showPill;
    if (showPill) {
      const hasLocal = playback.activeMessageId !== null && !playback.finished && playback.chunks.length > 0;
      const speaking = (hasLocal && !el.audioEl.paused && !playback.synthesizing) ||
        isRemoteVoiceLive() || (state.backgroundState?.active && !state.backgroundState.paused);
      const busy = playback.activeMessageId !== null && !playback.finished && playback.synthesizing;
      const isChat = state.listenMode === "chat";
      el.scenicVoicePill.classList.toggle("is-playing", speaking);
      el.scenicVoicePill.classList.toggle("is-chat", isChat);
      if (el.scenicVoiceIcon) {
        const nextVoiceIconKey = speaking ? "pause" : "play";
        if (el.scenicVoiceIcon.dataset.iconKey !== nextVoiceIconKey) {
          el.scenicVoiceIcon.dataset.iconKey = nextVoiceIconKey;
          el.scenicVoiceIcon.innerHTML = speaking ? SVG_PAUSE : SVG_PLAY;
        }
      }
      if (el.scenicVoicePlayBtn) {
        el.scenicVoicePlayBtn.classList.toggle("loading", busy);
        el.scenicVoicePlayBtn.title = isRemoteVoiceLive() ? t("remotePauseTitle") : busy ? t("voicePillSynthTitle") : speaking ? t("voicePillPauseTitle") : t("voicePillPlayTitle");
      }
      if (el.scenicVoicePosBtn && typeof getCurrentReplyIndex === "function") {
        const idx = getCurrentReplyIndex();
        const total = Math.max(state.messages.length, state.messagesTotal || 0);
        const msg = state.messages[idx];
        const chrono = msg?.chronoIndex || Math.max(1, total - idx);
        const playingStoryNow = typeof isStoryMessageId === "function" && isStoryMessageId(playback.activeMessageId) && !playback.finished;
        el.scenicVoicePosBtn.textContent = playingStoryNow ? t("voicePillStory") : (state.pasteMode ? t("voicePillPaste") : (total > 1 ? `${chrono}/${total}` : t("voicePillLatest")));
        const isSeek = state.stepControlMode === "seek";
        if (el.scenicVoicePrevBtn) {
          el.scenicVoicePrevBtn.title = isSeek ? t("scenicVoicePrevSeekTitle") : t("scenicVoicePrevReplyTitle");
          el.scenicVoicePrevBtn.disabled = isSeek ? (!hasLocal || busy) : (state.pasteMode || (idx >= state.messages.length - 1 && !state.messagesHasMore));
        }
        if (el.scenicVoiceNextBtn) {
          el.scenicVoiceNextBtn.title = isSeek ? t("scenicVoiceNextSeekTitle") : t("scenicVoiceNextReplyTitle");
          el.scenicVoiceNextBtn.disabled = isSeek ? (!hasLocal || busy) : (state.pasteMode || idx <= 0);
        }
      }
    }
  }

  updateScenicSubtitle();
  syncBookChromeUI();

  if (el.sheetSubtitleToggle) {
    el.sheetSubtitleToggle.classList.toggle("is-on", Boolean(state.scenicSubtitles));
  }
  renderRemoteFocusUI();
}

function setSceneArtClass(active, { skipFocusSync = false } = {}) {
  const on = Boolean(active && state.view === "player");
  layoutScenicFrame();
  const prev = el.appRoot.classList.contains("has-scene-art");
  if (prev !== on) {
    el.appRoot.classList.toggle("has-scene-art", on);
    document.documentElement.classList.toggle("has-scene-art", on);
  }
  if (!skipFocusSync && prev !== on) syncScenicFocusUI();
}

for (const img of [el.sceneImgA, el.sceneImgB, el.diptychLeftImg, el.diptychRightImg]) {
  img?.addEventListener("load", layoutScenicFrame);
}

let artBufferSeq = 0;

function decodeArtUri(uri) {
  return new Promise((resolve) => {
    if (!uri) { resolve(false); return; }
    const probe = new Image();
    probe.decoding = "async";
    probe.src = uri;
    if (typeof probe.decode === "function") {
      probe.decode().then(() => resolve(true)).catch(() => resolve(true));
    } else if (probe.complete) {
      resolve(true);
    } else {
      probe.onload = () => resolve(true);
      probe.onerror = () => resolve(false);
    }
  });
}

function applySingleArtBuffer(artKey, uri, position, { slideDir = 0, pixelated = false, lqip = false } = {}) {
  if (!uri || !el.sceneImgA || !el.sceneImgB) return;
  if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = true;
  if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = false;

  if (artKey.startsWith("art:")) {
    const bareId = artKey.slice(4);
    if (bareId !== lastSavedArtLs) {
      lastSavedArtLs = bareId;
      try { localStorage.setItem("avr_last_art", bareId); } catch {}
    }
  }

  const objPos = Array.isArray(position) ? `${position[0] * 100}% ${position[1] * 100}%` : "50% 25%";
  const frontIsA = state.sceneFrontSlot === "A";
  const frontEl = frontIsA ? el.sceneImgA : el.sceneImgB;
  const backEl = frontIsA ? el.sceneImgB : el.sceneImgA;

  if (state.shownArtKey === artKey && frontEl.getAttribute("src")) {
    // Seamless decode-first LQIP -> Full Retina sharpen in-place (zero flash, zero zoom jump!)
    if (state.lqipArtKey === artKey && !lqip) {
      const seq = ++artBufferSeq;
      const done = decodeArtUri(uri).then(() => {
        if (seq !== artBufferSeq || state.shownArtKey !== artKey) return;
        const curFront = state.sceneFrontSlot === "A" ? el.sceneImgA : el.sceneImgB;
        curFront.src = uri;
        curFront.style.objectPosition = objPos;
        curFront.classList.toggle("is-pixelated", Boolean(pixelated));
        curFront.classList.remove("is-lqip");
        state.lqipArtKey = "";
        if (typeof resizeMotionEngines === "function") resizeMotionEngines();
      });
      setSceneArtClass(true);
      syncMotionEngines();
      startAuraLoop();
      if (typeof syncMediaSession === "function") syncMediaSession();
      return done;
    } else {
      if (frontEl.style.objectPosition !== objPos) frontEl.style.objectPosition = objPos;
      frontEl.classList.toggle("is-pixelated", Boolean(pixelated));
      setSceneArtClass(true);
      syncMotionEngines();
    }
    return Promise.resolve();
  }

  if (!state.shownArtKey || !frontEl.getAttribute("src")) {
    frontEl.src = uri;
    frontEl.style.objectPosition = objPos;
    frontEl.classList.toggle("is-pixelated", Boolean(pixelated));
    frontEl.classList.toggle("is-lqip", Boolean(lqip));
    frontEl.classList.add("is-front");
    backEl.classList.remove("is-front", "is-lqip");
    state.shownArtKey = artKey;
    state.lqipArtKey = lqip ? artKey : "";
    setSceneArtClass(true);
    syncMotionEngines();
    requestAnimationFrame(() => resizeMotionEngines());
    startAuraLoop();
    if (!lqip && typeof syncMediaSession === "function") syncMediaSession();
    return Promise.resolve();
  }

  // Decode-first pure silk opacity cross-dissolve (0px spatial shift -> pixel-locked with motion canvas!)
  const seq = ++artBufferSeq;
  return decodeArtUri(uri).then(() => {
    if (seq !== artBufferSeq || !shouldShowSceneArt()) return;
    const curFrontIsA = state.sceneFrontSlot === "A";
    const curFront = curFrontIsA ? el.sceneImgA : el.sceneImgB;
    const curBack = curFrontIsA ? el.sceneImgB : el.sceneImgA;

    curBack.classList.add("no-trans");
    curBack.classList.remove("is-front", "enter-right", "enter-left", "enter-fade", "is-lqip");
    curBack.src = uri;
    curBack.style.objectPosition = objPos;
    curBack.classList.toggle("is-pixelated", Boolean(pixelated));
    curBack.classList.toggle("is-lqip", Boolean(lqip));
    curBack.classList.add("enter-fade");
    void curBack.offsetWidth;
    curBack.classList.remove("no-trans");

    curFront.classList.remove("is-front");
    curBack.classList.remove("enter-fade");
    curBack.classList.add("is-front");

    state.sceneFrontSlot = curFrontIsA ? "B" : "A";
    state.shownArtKey = artKey;
    state.lqipArtKey = lqip ? artKey : "";
    state.lastSceneSlideDir = 0;
    setSceneArtClass(true);
    syncMotionEngines();
    requestAnimationFrame(() => resizeMotionEngines());
    if (!lqip && typeof syncMediaSession === "function") syncMediaSession();
    startAuraLoop();
  });
}

function setMapLru(map, key, val, limit) {
  map.delete(key);
  map.set(key, val);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

async function fetchBuiltInArtUri(artId) {
  if (state.sceneArtCache.has(artId)) {
    const v = state.sceneArtCache.get(artId);
    setMapLru(state.sceneArtCache, artId, v, MAX_SCENE_ART_CACHE);
    return v;
  }
  if (artFetchPromises.has(artId)) return artFetchPromises.get(artId);
  const p = callTool("vr_get_scene_art", { scene: artId }).then((res) => {
    if (res?.imageDataUri) {
      setMapLru(state.sceneArtCache, artId, res.imageDataUri, MAX_SCENE_ART_CACHE);
      return res.imageDataUri;
    }
    return "";
  }).finally(() => {
    artFetchPromises.delete(artId);
  });
  artFetchPromises.set(artId, p);
  return p;
}

// All chunks except the last contain a multiple of three bytes, so Base64 joins losslessly.
async function readGalleryImage(filename, thumb) {
  const initial = await callTool("vr_load_local_art", { filename, thumb });
  let uri = initial.imageDataUri;
  if (!uri) {
    const {parts, mimeType, revision, bytes} = initial;
    if (!Number.isInteger(parts) || parts < 1 || parts > 43 || initial.part !== 0 ||
        !revision || !["image/jpeg","image/png","image/webp","image/gif"].includes(mimeType) ||
        !Number.isInteger(bytes) || bytes < 1 || bytes > 20 * 1024 * 1024) {
      throw new Error("Invalid gallery response");
    }
    const chunks = [initial.partBase64];
    for (let part = 1; part < parts; ++part) {
      const next = await callTool("vr_load_local_art", { filename, thumb, part, revision });
      if (next.revision !== revision || next.part !== part || next.parts !== parts ||
          next.mimeType !== mimeType || next.bytes !== bytes) throw new Error("Artwork changed while loading");
      chunks.push(next.partBase64);
    }
    const encoded = chunks.join("");
    if (encoded.length !== Math.ceil(bytes / 3) * 4) throw new Error("Incomplete artwork");
    uri = "data:" + mimeType + ";base64," + encoded;
    if (!thumb && mimeType === "image/gif") return {imageDataUri: uri};
  } else if (!thumb) {
    return initial;
  }
  const picture = new Image();
  picture.src = uri;
  await picture.decode();
  const limit = thumb ? 220 : 1600;
  const factor = limit / Math.max(picture.naturalWidth, picture.naturalHeight);
  if (factor >= 1) return {imageDataUri: uri};
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.naturalWidth * factor));
  canvas.height = Math.max(1, Math.round(picture.naturalHeight * factor));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return {imageDataUri: canvas.toDataURL("image/jpeg", thumb ? 0.8 : 0.9)};
}

function resetGalleryCache() {
  customArtReqSeq++;
  artBufferSeq++;
  state.customArtCache.clear();
  state.customThumbCache.clear();
  customArtFetchPromises.clear();
  customThumbFetchPromises.clear();
  if (state.shownArtKey?.startsWith("custom:")) state.shownArtKey = "";
  if (state.shownDiptychSig?.startsWith("custom:")) state.shownDiptychSig = "";
  scenicEdgeKey = "";
  state.sceneTreeRenderedKey = "";
}

async function fetchCustomArtUri(filename) {
  if (state.customArtCache.has(filename)) {
    const v = state.customArtCache.get(filename);
    setMapLru(state.customArtCache, filename, v, MAX_CUSTOM_ART_CACHE);
    return v;
  }
  if (customArtFetchPromises.has(filename)) return customArtFetchPromises.get(filename);
  const p = readGalleryImage(filename, false).then((res) => {
    if (customArtFetchPromises.get(filename) !== p) return "";
    if (res?.imageDataUri) {
      setMapLru(state.customArtCache, filename, res.imageDataUri, MAX_CUSTOM_ART_CACHE);
      return res.imageDataUri;
    }
    return "";
  }).finally(() => {
    if (customArtFetchPromises.get(filename) === p) customArtFetchPromises.delete(filename);
  });
  customArtFetchPromises.set(filename, p);
  return p;
}

// P2 Fix A8: Smart neighbor-only prefetch (max 3 adjacent paintings, never a 14-way burst).
function prefetchNeighborArts() {
  if (state.customArtFile) return;
  const curId = effectiveArtworkId();
  const room = getRoomForArtwork(curId);
  const candidates = [];
  for (const rId of room.artworks) {
    if (rId !== curId && candidates.length < 2) candidates.push(rId);
  }
  const idx = ARTWORK_ORDER.indexOf(curId);
  if (idx >= 0) {
    candidates.push(ARTWORK_ORDER[(idx + 1) % ARTWORK_ORDER.length]);
    candidates.push(ARTWORK_ORDER[(idx - 1 + ARTWORK_ORDER.length) % ARTWORK_ORDER.length]);
  }
  const unique = [...new Set(candidates)]
    .filter((id) => (!state.availableSceneArts.length || state.availableSceneArts.includes(id)) && !state.sceneArtCache.has(id) && !artFetchInFlight.has(id))
    .slice(0, 3);

  unique.forEach((artId, i) => {
    setTimeout(() => {
      if (state.sceneArtCache.has(artId) || artFetchInFlight.has(artId)) return;
      artFetchInFlight.add(artId);
      fetchBuiltInArtUri(artId).catch(() => {}).finally(() => artFetchInFlight.delete(artId));
    }, 260 + i * 200);
  });
}

let lastArtTarget = "";
let stageFadeSeq = 0;
let stageFadingActive = false;

function isStageFading() {
  return stageFadingActive;
}

function setStageFading(fading) {
  stageFadingActive = Boolean(fading);
  if (el.sceneVisualStage) el.sceneVisualStage.classList.toggle("is-stage-fading", stageFadingActive);
  if (scenicEdgeCanvas) scenicEdgeCanvas.classList.toggle("is-stage-fading", stageFadingActive);
}

function revealStageAfterPaint(fadeSeq) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (fadeSeq !== stageFadeSeq) return;
      setStageFading(false);
    });
  });
}

async function syncSceneArt() {
  // A cache hit can supersede an older in-flight decode, even across a breakpoint.
  const canShow = shouldShowSceneArt();
  const nextPaired = isWideDiptychActive();
  const prevPaired = scenicBounds ? Boolean(scenicBounds.paired) : null;
  const target = JSON.stringify([canShow, state.customArtFile, nextPaired, ...activeScenicIds()]);
  if (lastArtTarget !== target) {
    lastArtTarget = target;
    artReqSeq++;
    customArtReqSeq++;
    diptychReqSeq++;
    artBufferSeq++;
  }

  // Smooth fade-through-veil when toggling Single <-> Diptych so the old single image
  // never momentarily stretches/zooms to 2x width before the paired panels finish decoding.
  const isModeFlip = Boolean(
    prevPaired !== null &&
    prevPaired !== nextPaired &&
    canShow &&
    state.space === "scenic" &&
    state.view === "player" &&
    !document.hidden &&
    el.sceneVisualStage &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
  );
  let myFadeSeq = 0;
  if (isModeFlip) {
    myFadeSeq = ++stageFadeSeq;
    setStageFading(true);
    // Warm up target artwork decode in parallel with the 170ms fade-out so latency stays minimal.
    if (state.customArtFile) {
      const pair = nextPaired ? getCustomPairForFile(state.customArtFile) : null;
      const warmFiles = pair ? [pair.left, pair.right] : [state.customArtFile];
      for (const f of warmFiles) {
        if (f && !state.customArtCache.has(f)) fetchCustomArtUri(f).catch(() => {});
      }
    } else {
      for (const id of activeScenicIds()) {
        const key = (id === "study_gemini" && (state.studyGeminiVariant === "crunch" || state.studyGeminiVariant === "glance"))
          ? `study_gemini_${state.studyGeminiVariant}` : id;
        if (key && !state.sceneArtCache.has(key)) fetchBuiltInArtUri(key).catch(() => {});
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 175));
    if (myFadeSeq !== stageFadeSeq) return;
  }

  const liveCanShow = shouldShowSceneArt();
  const livePaired = isWideDiptychActive();
  const liveTarget = JSON.stringify([liveCanShow, state.customArtFile, livePaired, ...activeScenicIds()]);
  if (myFadeSeq && liveTarget !== target) {
    setStageFading(false);
    return;
  }

  try {
  layoutScenicFrame();

  if (el.sheetMotionToggle) el.sheetMotionToggle.classList.toggle("is-on", state.sceneMotion);
  if (el.crossWindowToggle) {
    el.crossWindowToggle.classList.toggle("is-on", state.crossWindowAmbient);
    el.crossWindowToggle.textContent = state.crossWindowAmbient ? t("crossWinOn") : t("crossWinOff");
  }

  if (!liveCanShow) {
    setSceneArtClass(false);
    destroyAllSceneMotions();
    if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
    if (!isAudioPlayingNow()) stopAuraLoop(true);
    else clearAuraCanvas();
    return;
  }

  // Branch A: Custom Local Gallery (Single OR Paired Wide-Screen Diptych via optional collection.json)
  if (state.customArtFile) {
    destroyFinaleStage();
    if (isCustomDiptychActive()) {
      const pair = getCustomPairForFile(state.customArtFile);
      const targetSig = `custom:${pair.left}|${pair.right}`;
      if (
        state.shownDiptychSig === targetSig &&
        el.sceneDiptychWrap && !el.sceneDiptychWrap.hidden &&
        !el.diptychLeftImg.classList.contains("is-lqip") &&
        !el.diptychRightImg.classList.contains("is-lqip") &&
        el.diptychLeftImg.getAttribute("src") && el.diptychRightImg.getAttribute("src")
      ) {
        setSceneArtClass(true);
        syncMotionEngines();
        return;
      }
      const leftMeta = getCustomItemMeta(pair.left);
      const rightMeta = getCustomItemMeta(pair.right);
      const leftPos = pair.fit === "contain"
        ? [1, 0.5]
        : (Array.isArray(pair.leftPosition) ? pair.leftPosition : (Array.isArray(leftMeta.position) ? leftMeta.position : [0.5, 0.22]));
      const rightPos = pair.fit === "contain"
        ? [0, 0.5]
        : (Array.isArray(pair.rightPosition) ? pair.rightPosition : (Array.isArray(rightMeta.position) ? rightMeta.position : [0.5, 0.22]));
      const seq = ++customArtReqSeq;
      const leftPreview = state.customArtCache.get(pair.left) || state.customThumbCache.get(pair.left) || "";
      const rightPreview = state.customArtCache.get(pair.right) || state.customThumbCache.get(pair.right) || "";
      if (!isModeFlip && leftPreview && rightPreview && shouldShowSceneArt()) {
        if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = true;
        if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = false;
        el.diptychLeftImg.src = leftPreview;
        el.diptychLeftImg.classList.toggle("is-lqip", !state.customArtCache.has(pair.left));
        el.diptychLeftImg.style.objectPosition = `${leftPos[0] * 100}% ${leftPos[1] * 100}%`;
        el.diptychRightImg.src = rightPreview;
        el.diptychRightImg.classList.toggle("is-lqip", !state.customArtCache.has(pair.right));
        el.diptychRightImg.style.objectPosition = `${rightPos[0] * 100}% ${rightPos[1] * 100}%`;
        state.shownDiptychSig = `custom:${pair.left}|${pair.right}`;
        setSceneArtClass(true);
        syncMotionEngines();
        requestAnimationFrame(() => resizeMotionEngines({ skipRelayout: true }));
      }
      try {
        const [leftUri, rightUri] = await Promise.all([
          fetchCustomArtUri(pair.left),
          fetchCustomArtUri(pair.right),
        ]);
        if (seq !== customArtReqSeq || !isCustomDiptychActive()) return;
        if (leftUri && rightUri && shouldShowSceneArt()) {
          await Promise.all([decodeArtUri(leftUri), decodeArtUri(rightUri)]);
          if (seq !== customArtReqSeq || !isCustomDiptychActive() || !shouldShowSceneArt()) return;
          if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = true;
          if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = false;
          el.diptychLeftImg.src = leftUri;
          el.diptychLeftImg.classList.remove("is-lqip");
          el.diptychLeftImg.style.objectPosition = `${leftPos[0] * 100}% ${leftPos[1] * 100}%`;
          el.diptychRightImg.src = rightUri;
          el.diptychRightImg.classList.remove("is-lqip");
          el.diptychRightImg.style.objectPosition = `${rightPos[0] * 100}% ${rightPos[1] * 100}%`;
          state.shownDiptychSig = `custom:${pair.left}|${pair.right}`;
          setSceneArtClass(true);
          syncMotionEngines();
          requestAnimationFrame(() => resizeMotionEngines({ skipRelayout: true }));
          if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
        }
      } catch (err) {
        if (seq !== customArtReqSeq) return;
        showToast(t("toastArtLoadErr", { err: String(err?.message || err) }), "error", 3200);
        state.customArtFile = "";
        syncSceneArt();
      }
      return;
    }

    const filename = state.customArtFile;
    const meta = getCustomItemMeta(filename);
    const pos = Array.isArray(meta.position) ? meta.position : [0.5, 0.24];
    const key = `custom:${filename}`;
    const slideDir = state.lastSceneSlideDir || 0;
    if (state.customArtCache.has(filename)) {
      await applySingleArtBuffer(key, state.customArtCache.get(filename), pos, { slideDir });
      requestAnimationFrame(() => resizeMotionEngines({ skipRelayout: true }));
      if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
      return;
    }
    const thumbPreview = state.customThumbCache.get(filename) || "";
    if (!isModeFlip && thumbPreview && shouldShowSceneArt()) {
      applySingleArtBuffer(key, thumbPreview, pos, { slideDir, lqip: true });
    }
    const seq = ++customArtReqSeq;
    try {
      const uri = await fetchCustomArtUri(filename);
      if (seq !== customArtReqSeq || state.customArtFile !== filename || isCustomDiptychActive()) return;
      if (uri && shouldShowSceneArt()) {
        await applySingleArtBuffer(key, uri, pos, { slideDir: 0, lqip: false });
        requestAnimationFrame(() => resizeMotionEngines({ skipRelayout: true }));
        if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
      }
    } catch (err) {
      if (seq !== customArtReqSeq) return;
      showToast(t("toastArtLoadErr", { err: String(err?.message || err) }), "error", 3200);
      state.customArtFile = "";
      syncSceneArt();
    }
    return;
  }

  // Branch F: Finale Responsive Stage (fireplace_camp, new bailong, Act 4 study_bailong / study_gemini, & paired bailong+gemini)
  if (isFinaleModeActive()) {
    await renderFinaleStage({ keepClock: true });
    return;
  }
  destroyFinaleStage();

  // Branch B: Wide Diptych Mode (>=820px on 《七千年后》)
  if (isWideDiptychActive()) {
    const leftId = state.diptychLeft || "bailong";
    const rightId = state.diptychRight || "gemini";
    for (const [img, id] of [[el.diptychLeftImg, leftId], [el.diptychRightImg, rightId]]) {
      const [x,y] = getEffectiveArtPosition(id);
      img.style.objectPosition = `${x * 100}% ${y * 100}%`;
    }
    const targetSig = `${leftId}|${rightId}`;
    if (
      state.shownDiptychSig === targetSig &&
      el.sceneDiptychWrap && !el.sceneDiptychWrap.hidden &&
      !el.diptychLeftImg.classList.contains("is-lqip") &&
      !el.diptychRightImg.classList.contains("is-lqip") &&
      el.diptychLeftImg.getAttribute("src") && el.diptychRightImg.getAttribute("src")
    ) {
      setSceneArtClass(true, { skipFocusSync: true });
      syncMotionEngines();
      return;
    }
    const seq = ++diptychReqSeq;
    // Instant 0ms LQIP preview for diptych panels before Retina arrives (skip during mode-flip fade veil)
    const leftPreview = state.sceneArtCache.get(leftId) || getThumbUri(leftId);
    const rightPreview = state.sceneArtCache.get(rightId) || getThumbUri(rightId);
    if (!isModeFlip && leftPreview && rightPreview && shouldShowSceneArt()) {
      if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = true;
      if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = false;
      el.diptychLeftImg.src = leftPreview;
      el.diptychLeftImg.classList.toggle("is-lqip", !state.sceneArtCache.has(leftId));
      el.diptychRightImg.src = rightPreview;
      el.diptychRightImg.classList.toggle("is-lqip", !state.sceneArtCache.has(rightId));
      state.shownDiptychSig = `${leftId}|${rightId}`;
      setSceneArtClass(true);
      syncMotionEngines();
      requestAnimationFrame(() => resizeMotionEngines());
      startAuraLoop();
    }
    try {
      const [leftUri, rightUri] = await Promise.all([
        fetchBuiltInArtUri(leftId),
        fetchBuiltInArtUri(rightId),
      ]);
      if (seq !== diptychReqSeq || !isWideDiptychActive()) return;
      if (leftUri && rightUri && shouldShowSceneArt()) {
        await Promise.all([decodeArtUri(leftUri), decodeArtUri(rightUri)]);
        if (seq !== diptychReqSeq || !isWideDiptychActive() || !shouldShowSceneArt()) return;
        if (el.sceneSinglePanel) el.sceneSinglePanel.hidden = true;
        if (el.sceneDiptychWrap) el.sceneDiptychWrap.hidden = false;
        el.diptychLeftImg.src = leftUri;
        el.diptychLeftImg.classList.remove("is-lqip");
        el.diptychRightImg.src = rightUri;
        el.diptychRightImg.classList.remove("is-lqip");
        state.shownDiptychSig = `${leftId}|${rightId}`;
        setSceneArtClass(true);
        syncMotionEngines();
        requestAnimationFrame(() => resizeMotionEngines());
        startAuraLoop();
        if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
        prefetchNeighborArts();
      }
    } catch (err) {
      const msg = String(err?.message || err || "");
      if (msg.includes("Unknown tool") || msg.includes("vr_get_scene_art")) {
        showToast(t("toastServerStale"), "error", 5000);
      }
    }
    return;
  }

  // Branch C: Single Built-in Artwork (all 8 入夜八景, narrow/solo 七千年后)
  const targetId = effectiveArtworkId();
  const meta = getArtworkMeta(targetId);
  const effPos = typeof getEffectiveArtPosition === "function" ? getEffectiveArtPosition(targetId) : meta.position;
  const slideDir = state.lastSceneSlideDir || 0;
  if (state.sceneArtCache.has(targetId)) {
    await applySingleArtBuffer(`art:${targetId}`, state.sceneArtCache.get(targetId), effPos, {
      slideDir,
      pixelated: Boolean(meta.pixelated),
      lqip: false,
    });
    if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
    prefetchNeighborArts();
    return;
  }

  // 0ms Instant LQIP paint before full 816x1088 Retina JPEG resolves (skip during mode-flip veil)
  const thumbUri = getThumbUri(targetId);
  if (!isModeFlip && thumbUri && shouldShowSceneArt()) {
    applySingleArtBuffer(`art:${targetId}`, thumbUri, effPos, {
      slideDir,
      pixelated: Boolean(meta.pixelated),
      lqip: true,
    });
    if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
  }

  const seq = ++artReqSeq;
  try {
    const uri = await fetchBuiltInArtUri(targetId);
    if (seq !== artReqSeq || targetId !== effectiveArtworkId() || state.customArtFile || isWideDiptychActive()) return;
    if (uri && shouldShowSceneArt()) {
      await applySingleArtBuffer(`art:${targetId}`, uri, effPos, {
        slideDir: 0,
        pixelated: Boolean(meta.pixelated),
        lqip: false,
      });
      if (typeof syncAppearanceBtn === "function") syncAppearanceBtn();
      prefetchNeighborArts();
    }
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (msg.includes("Unknown tool") || msg.includes("vr_get_scene_art")) {
      showToast(t("toastServerStale"), "error", 5000);
    }
  }
  } finally {
    if (myFadeSeq) revealStageAfterPaint(myFadeSeq);
  }
}


function updateCustomArtUI() {
  const la = state.localArt || { artworks: [] };
  const items = la.artworks || [];
  const hasItems = Boolean(la.valid && items.length > 0);
  if (el.customArtControls) el.customArtControls.hidden = !hasItems;
  if (el.customArtEmptyHint) el.customArtEmptyHint.hidden = hasItems;

  if (!hasItems) {
    if (el.customArtLabel) el.customArtLabel.textContent = la.configured ? t("dirNoImages") : t("dirUnset");
    if (el.customArtDirHint) {
      el.customArtDirHint.textContent = la.configured
        ? t("customArtDirEmptyHint")
        : t("customArtDirDefaultHint");
    }
  } else {
    const curIdx = state.customArtFile
      ? Math.max(0, items.findIndex((a) => a.name === state.customArtFile))
      : ((state.customArtIndex % items.length) + items.length) % items.length;
    const cur = items[curIdx];
    const title = cur?.title || cur?.name || "";
    if (el.customArtLabel) {
      el.customArtLabel.textContent = state.customArtFile
        ? t("customArtShowing", { name: `${title} (${curIdx + 1}/${items.length})` })
        : t("customArtScanned", { n: items.length });
    }
    if (el.customArtToggleBtn) {
      el.customArtToggleBtn.textContent = state.customArtFile ? t("customArtBack") : t("customArtUse");
      el.customArtToggleBtn.classList.toggle("primary", Boolean(state.customArtFile));
    }
    if (el.customArtDirHint) {
      el.customArtDirHint.textContent = t("customArtDirScannedHint", { n: items.length });
    }
  }
}

function updateSceneUI({ skipArt = false } = {}) {
  el.appRoot.dataset.scene = state.currentScene;
  const remoteAmb = isRemoteAmbientLive();
  const soundOn = isEffectiveAmbientOn();
  const displayScene = remoteAmb ? (state.audioFocus?.ambient?.scene || state.currentScene) : effectivePrimaryAudio();
  const primaryLabel = getSceneDisplayLabel(displayScene) || t("sceneLabelDefault");
  const hasLayer = Boolean(state.layerScene && state.layerScene !== displayScene && !remoteAmb);
  const sleepRem = (state.sleepTimerMins && state.sleepTimerEndsAt > Date.now())
    ? (() => {
        const s = Math.max(0, Math.ceil((state.sleepTimerEndsAt - Date.now()) / 1000));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      })()
    : "";
  const baseSceneLbl = !displayScene
    ? t("sceneLabelDefault")
    : hasLayer ? `${primaryLabel}+` : primaryLabel;
  el.sceneTriggerLabel.textContent = sleepRem ? `${baseSceneLbl} · ${sleepRem}` : baseSceneLbl;
  if (el.scenicMixerBtn) {
    el.scenicMixerBtn.textContent = sleepRem ? t("mixerBtnTimer", { rem: sleepRem }) : t("mixerBtn");
    el.scenicMixerBtn.title = sleepRem ? t("mixerBtnTimerTitle", { rem: sleepRem }) : t("mixerBtnTitle");
  }
  el.sceneTrigger.classList.toggle("is-active", soundOn);
  if (el.readAmbientToggleBtn) {
    el.readAmbientToggleBtn.classList.toggle("is-on", soundOn);
    el.readAmbientToggleBtn.setAttribute("aria-pressed", String(soundOn));
    el.readAmbientToggleBtn.title = remoteAmb
      ? t("readAmbientRemoteTitle")
      : (soundOn ? t("readAmbientMuteTitle") : t("readAmbientUnmuteTitle"));
  }
  el.companionLiveDot.classList.toggle("is-on", soundOn && !remoteAmb);
  el.companionLiveDot.classList.toggle("is-remote", remoteAmb);

  el.companionToggleBtn.classList.toggle("is-on", soundOn);
  el.companionToggleBtn.setAttribute("aria-pressed", String(soundOn));
  el.companionToggleLabel.textContent = remoteAmb ? t("companionMuteAll") : (soundOn ? t("companionOn") : t("companionOff"));

  el.sceneGrid.querySelectorAll(".scene-chip").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.scene === state.currentScene);
    btn.setAttribute("aria-pressed", String(btn.dataset.scene === state.currentScene));
  });

  if (el.snowAmountRow && el.snowAmountSeg) {
    const isSnow = !state.customArtFile && getArtworkMeta(effectiveArtworkId()).roomId === "train";
    el.snowAmountRow.hidden = !isSnow;
    el.snowAmountSeg.querySelectorAll(".snow-chip").forEach((btn) => {
      btn.classList.toggle("is-on", Math.abs(Number(btn.dataset.snow) - Number(state.snowAmount || 2.6)) < 0.1);
    });
  }

  el.sceneControls.hidden = !state.currentScene;
  el.scenePreview.hidden = !state.currentScene || state.companionActive;
  el.scenePreview.textContent = previewing ? t("stopPreview") : t("preview");
  el.sceneVolume.style.setProperty("--progress", state.sceneVolumeVal + "%");
  el.scenePercent.textContent = state.sceneVolumeVal + "%";

  el.layerSceneSelect.value = state.layerScene || "";
  el.layerVolRow.hidden = !state.layerScene;
  el.layerVolume.value = String(state.layerVolumeVal);
  el.layerVolume.style.setProperty("--progress", state.layerVolumeVal + "%");
  el.layerPercent.textContent = state.layerVolumeVal + "%";

  el.sceneNotice.textContent = sceneStatusText();
  updateCustomArtUI();
  syncScenicFocusUI();
  if (!skipArt) syncSceneArt();
}

// ── Decoupled Navigation Actions (Rooms, Artworks, Diptychs, Snow, Custom Gallery) ──

function selectArtwork(artId, { autoStartSound = true, slideDir = null, keepAudio = false } = {}) {
  const meta = getArtworkMeta(artId);
  const prevIdx = ARTWORK_ORDER.indexOf(state.currentArtwork);
  const nextIdx = ARTWORK_ORDER.indexOf(meta.id);
  if (slideDir !== null) {
    state.lastSceneSlideDir = slideDir;
  } else if (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
    state.lastSceneSlideDir = nextIdx > prevIdx ? 1 : -1;
  } else {
    state.lastSceneSlideDir = 0;
  }

  const prevArt = state.currentArtwork;
  state.customArtFile = "";
  state.currentArtwork = meta.id;
  if (prevArt && prevArt !== meta.id && typeof playTactileSound === "function") playTactileSound("tap");
  state.roomLastArtwork[meta.roomId] = meta.id;
  if (meta.roomId === "gemini") {
    const canonPair = DIPTYCH_PAIRS.find((p) => p.left === meta.id || p.right === meta.id);
    if (canonPair) {
      state.diptychLeft = canonPair.left;
      state.diptychRight = canonPair.right;
    } else {
      if (meta.side === "left") state.diptychLeft = meta.id;
      if (meta.side === "right") state.diptychRight = meta.id;
    }
  }

  const targetAudio = meta.audio;
  const audioChanged = !keepAudio && state.currentScene !== targetAudio;
  if (!keepAudio) {
    state.currentScene = targetAudio;
    state.lastScenicScene = targetAudio;
    if (state.layerScene && state.layerScene === targetAudio) {
      state.layerScene = "";
    }
  }

  if (autoStartSound && !state.scenicMutedByUser) {
    state.companionActive = true;
    if (audioChanged || !state.ownsAmbientFocus) {
      claimAmbientFocus({ ifUnclaimedOnly: false });
    }
  } else if (state.ownsAmbientFocus && audioChanged) {
    claimAmbientFocus({ ifUnclaimedOnly: false });
  }

  cancelPreview();
  // Paint the target artwork & caption synchronously BEFORE AudioContext cold-init so clicks feel instant!
  updateSceneUI();
  const shouldWakeAudio = Boolean(autoStartSound && !state.scenicMutedByUser);
  if (sceneContext && sceneContext.state === "running") {
    unlockScene({ force: shouldWakeAudio });
    syncScene({ skipUI: true });
  } else {
    setTimeout(() => {
      unlockScene({ force: shouldWakeAudio });
      syncScene({ skipUI: true });
    }, 0);
  }
  persistSceneSettings();
}

function selectRoom(roomId, { autoStartSound = true } = {}) {
  const room = ROOMS[roomId];
  if (!room) return;
  // Clicking the already-active room effortlessly cycles to its twin artwork without touching audio!
  if (!state.customArtFile && getActiveRoomId() === roomId) {
    alternateArtworkInRoom();
    return;
  }
  const prevRoomIdx = ROOM_ORDER.indexOf(getActiveRoomId());
  const nextRoomIdx = ROOM_ORDER.indexOf(roomId);
  const slideDir = (prevRoomIdx >= 0 && nextRoomIdx >= 0 && prevRoomIdx !== nextRoomIdx)
    ? (nextRoomIdx > prevRoomIdx ? 1 : -1)
    : 0;
  const preferred = state.roomLastArtwork[roomId] || room.defaultArtwork;
  selectArtwork(preferred, { autoStartSound, slideDir });
}

function alternateArtworkInRoom() {
  if (state.customArtFile) {
    stepCustomArt(+1);
    return;
  }
  const curId = effectiveArtworkId();
  const art = getArtworkMeta(curId);
  const room = ROOMS[art.roomId];
  if (!room) return;

  if (art.roomId === "gemini") {
    if (isWideDiptychActive()) {
      cycleDiptychPair(+1);
    } else {
      const targetId = art.side === "left" ? state.diptychRight : state.diptychLeft;
      selectArtwork(targetId, { autoStartSound: true, keepAudio: true, slideDir: art.side === "left" ? 1 : -1 });
    }
    return;
  }

  if (room.artworks.length <= 1) return;
  const idx = room.artworks.indexOf(curId);
  const nextId = room.artworks[(idx + 1) % room.artworks.length];
  selectArtwork(nextId, { autoStartSound: true, keepAudio: true, slideDir: 1 });
}

function cycleDiptychPair(delta = 1) {
  const curIdx = DIPTYCH_PAIRS.findIndex((p) => p.left === state.diptychLeft && p.right === state.diptychRight);
  const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + DIPTYCH_PAIRS.length) % DIPTYCH_PAIRS.length;
  const pair = DIPTYCH_PAIRS[nextIdx];
  state.diptychLeft = pair.left;
  state.diptychRight = pair.right;
  const curArt = getArtworkMeta(effectiveArtworkId());
  const nextSingle = curArt.side === "left" ? pair.left : pair.right;
  state.currentArtwork = nextSingle;
  state.roomLastArtwork.gemini = nextSingle;
  state.customArtFile = "";

  const targetAudio = getArtworkMeta(nextSingle).audio;
  const audioChanged = Boolean(targetAudio && state.currentScene !== targetAudio);
  if (audioChanged) {
    state.currentScene = targetAudio;
    state.lastScenicScene = targetAudio;
    if (state.layerScene && state.layerScene === targetAudio) {
      state.layerScene = "";
    }
    if (!state.scenicMutedByUser) {
      state.companionActive = true;
      claimAmbientFocus({ ifUnclaimedOnly: false });
    }
    cancelPreview();
    updateSceneUI();
    unlockScene({ force: !state.scenicMutedByUser });
    syncScene({ skipUI: true });
  } else {
    syncSceneArt();
    syncScenicCaptionUI();
  }
  persistSceneSettings();
}

function toggleDiptychSolo() {
  if (window.innerWidth < 820) return;
  if (state.customArtFile) {
    state.customDiptychSolo = !state.customDiptychSolo;
  } else if (state.diptychSolo) {
    state.diptychSolo = "";
  } else {
    const curArt = getArtworkMeta(effectiveArtworkId());
    state.diptychSolo = curArt.side === "left" ? "left" : "right";
    state.currentArtwork = state.diptychSolo === "left" ? state.diptychLeft : state.diptychRight;
  }
  syncSceneArt();
  syncScenicCaptionUI();
  // Only explicit user choices persist. A narrow pane must not overwrite them.
  const patch = state.customArtFile
    ? { wideCustomDiptych: !state.customDiptychSolo }
    : { wideDiptych: !state.diptychSolo, ...(state.currentArtwork ? { artwork: state.currentArtwork } : {}) };
  sceneSaveInFlight++;
  callTool("vr_save_settings", patch).then(() => {
    state.sceneSavedThrough = state.stateReqSeq;
  }).catch(() => {
    state.lastRevision = "";
  }).finally(() => { sceneSaveInFlight--; });
}

function setSnowAmount(val) {
  const nearest = SNOW_PRESETS.reduce((best, cur) => (Math.abs(cur.value - val) < Math.abs(best.value - val) ? cur : best), SNOW_PRESETS[1]);
  state.snowAmount = nearest.value;
  syncMotionEngines();
  updateSceneUI();
  persistSceneSettings();
}

function stepScenicScene(delta) {
  if (state.customArtFile) {
    stepCustomArt(delta);
    return;
  }
  // In wide diptych mode, treat the 4 《七千年后》 pairs as unified gallery stops (15 stops total)
  if (window.innerWidth >= 820 && !state.diptychSolo) {
    const stops = [
      { kind: "single", id: "pixel" },
      { kind: "single", id: "train" },
      { kind: "single", id: "rain" },
      { kind: "single", id: "koi" },
      { kind: "single", id: "fireplace" },
      { kind: "single", id: "fireplace_camp" },
      { kind: "single", id: "vinyl" },
      { kind: "single", id: "mirror" },
      { kind: "single", id: "salt" },
      { kind: "single", id: "salt_helm" },
      { kind: "single", id: "salt_anchor" },
      { kind: "pair", left: "rose", right: "blue" },
      { kind: "pair", left: "daydragon", right: "daycat" },
      { kind: "pair", left: "bailong", right: "gemini" },
      { kind: "pair", left: "study_bailong", right: "study_gemini" },
    ];
    const curArt = effectiveArtworkId();
    const curRoomId = getArtworkMeta(curArt).roomId;
    let curStop = stops.findIndex((s) =>
      s.kind === "single" ? s.id === curArt : (curRoomId === "gemini" && s.left === state.diptychLeft && s.right === state.diptychRight)
    );
    if (curStop < 0) curStop = stops.length - 1;
    const nextStop = stops[(curStop + delta + stops.length) % stops.length];
    if (nextStop.kind === "pair") {
      state.diptychLeft = nextStop.left;
      state.diptychRight = nextStop.right;
      selectArtwork(nextStop.right, { autoStartSound: true, slideDir: delta >= 0 ? 1 : -1 });
    } else {
      selectArtwork(nextStop.id, { autoStartSound: true, slideDir: delta >= 0 ? 1 : -1 });
    }
    return;
  }

  const curIdx = ARTWORK_ORDER.indexOf(effectiveArtworkId());
  const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + ARTWORK_ORDER.length) % ARTWORK_ORDER.length;
  selectArtwork(ARTWORK_ORDER[nextIdx], { autoStartSound: true, slideDir: delta >= 0 ? 1 : -1 });
}

function selectCustomArtAt(index, slideDir = 0) {
  const items = state.localArt?.artworks || [];
  if (!items.length) {
    showToast(t("toastNoCustomArtDir"), "info", 2200);
    return;
  }
  const prevPrimary = effectivePrimaryAudio();
  failedCustomAudios.clear();
  const idx = ((index % items.length) + items.length) % items.length;
  state.customArtIndex = idx;
  state.customArtFile = items[idx].name;
  state.lastSceneSlideDir = slideDir;
  const manifest = getCustomManifest();
  const pair = isCustomDiptychActive() ? getCustomPairForFile(state.customArtFile) : null;
  const targetAudio = pair?.audio || items[idx]?.audio || manifest?.defaultAudio || "";
  if (targetAudio && targetAudio !== state.currentScene) {
    state.currentScene = targetAudio;
    state.lastScenicScene = targetAudio;
    if (state.layerScene === targetAudio) state.layerScene = "";
  }
  const nextPrimary = effectivePrimaryAudio();
  const audioChanged = nextPrimary !== prevPrimary;
  if (!state.scenicMutedByUser) {
    state.companionActive = true;
    if (audioChanged || !state.ownsAmbientFocus) {
      claimAmbientFocus({ ifUnclaimedOnly: false });
    }
  } else if (state.ownsAmbientFocus && audioChanged) {
    claimAmbientFocus({ ifUnclaimedOnly: false });
  }
  closeArtPlaque();
  cancelPreview();
  unlockScene({ force: !state.scenicMutedByUser });
  syncScene();
  persistSceneSettings();
}

function stepCustomArt(delta) {
  const items = state.localArt?.artworks || [];
  if (!items.length) return;
  const pairs = getCustomPairs();
  if (window.innerWidth >= 820 && !state.customDiptychSolo && pairs.length) {
    const stops = [...pairs.map(p => p.left), ...items.filter(a => !getCustomPairForFile(a.name)).map(a => a.name)];
    const current = getCustomPairForFile(state.customArtFile)?.left || state.customArtFile;
    const next = stops[(stops.indexOf(current) + delta + stops.length) % stops.length];
    const targetIdx = items.findIndex(a => a.name === next);
    selectCustomArtAt(targetIdx >= 0 ? targetIdx : 0, delta >= 0 ? 1 : -1);
    return;
  }
  const curIdx = items.findIndex((a) => a.name === state.customArtFile);
  const base = curIdx >= 0 ? curIdx : state.customArtIndex;
  selectCustomArtAt(base + delta, delta >= 0 ? 1 : -1);
}

function toggleCustomArtMode() {
  if (state.customArtFile) {
    state.customArtFile = "";
    syncScene();
    persistSceneSettings();
  } else {
    selectCustomArtAt(state.customArtIndex || 0, 0);
  }
}
