// Zero-dependency bilingual (zh / en) localization engine and static DOM binder.

// Native zh / en localization engine, museum gallery catalog, and literary English story transcreations.
// Note: never name local variables `el` in this file (reserved for global DOM binding checks).

let _uiLangPref = "auto";
let _hostLocale = "";
let _activeUiLang = "zh";
let _appliedStaticLang = "";
let _appliedFullLang = "";

function markFullI18nApplied() {
  _appliedFullLang = _activeUiLang;
}

function needsFullI18nRefresh() {
  return _appliedFullLang !== _activeUiLang || _appliedStaticLang !== _activeUiLang;
}

function resolveUiLang(pref, hostLocale) {
  const p = String(pref || "auto").trim().toLowerCase();
  if (p === "en" || p.startsWith("en-")) return "en";
  if (p === "zh" || p.startsWith("zh-")) return "zh";
  const candidate = String(
    hostLocale ||
    (typeof navigator !== "undefined" ? (navigator.language || (navigator.languages && navigator.languages[0]) || "") : "")
  ).trim().toLowerCase();
  if (!candidate) return "en";
  return candidate.startsWith("zh") ? "zh" : "en";
}

function getUiLang() {
  return _activeUiLang === "en" ? "en" : "zh";
}

function isEn() {
  return _activeUiLang === "en";
}

function setHostLocaleHint(locale) {
  const next = String(locale || "").trim();
  if (!next || next === _hostLocale) return false;
  _hostLocale = next;
  if (_uiLangPref === "auto") {
    const resolved = resolveUiLang("auto", _hostLocale);
    if (resolved !== _activeUiLang) {
      _activeUiLang = resolved;
      syncDocumentLangAttr();
      return true;
    }
  }
  return false;
}

function setUiLangPreference(pref) {
  const norm = (pref === "zh" || pref === "en") ? pref : "auto";
  _uiLangPref = norm;
  const resolved = resolveUiLang(norm, _hostLocale);
  const changed = resolved !== _activeUiLang;
  _activeUiLang = resolved;
  syncDocumentLangAttr();
  return changed;
}

function syncDocumentLangAttr() {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = _activeUiLang === "en" ? "en" : "zh-CN";
  }
}

// Initialize immediately before first paint using browser locale (refined once host context / config arrives)
_activeUiLang = resolveUiLang("auto", "");
syncDocumentLangAttr();


function t(key, vars) {
  const table = I18N_DICT[_activeUiLang] || I18N_DICT.zh;
  let effKey = key;
  if (_activeUiLang === "en" && vars && typeof vars === "object") {
    const rawCount = vars.n !== undefined ? vars.n : vars.files;
    if (rawCount !== undefined && rawCount !== null) {
      const numVal = Number(String(rawCount).replace(/,/g, ""));
      if (numVal === 1 && Object.prototype.hasOwnProperty.call(table, key + "One")) {
        effKey = key + "One";
      }
    }
  }
  let str = Object.prototype.hasOwnProperty.call(table, effKey)
    ? table[effKey]
    : (Object.prototype.hasOwnProperty.call(I18N_DICT.zh, key) ? I18N_DICT.zh[key] : key);
  if (vars && typeof vars === "object") {
    str = str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ""));
  }
  return str;
}

function localizeFallbackConvTitle(title) {
  const s = String(title || "").trim();
  if (!s) return "";
  if (s === "Current Chat" || s === "当前对话") return t("fallbackCurrentChat");
  if (s === "Current Chat (waiting for replies…)" || s === "当前对话（等待回复…）") {
    return t("fallbackWaitingChat");
  }
  const mEn = s.match(/^Chat ([A-Za-z0-9_-]{6,12})$/);
  if (mEn) return t("fallbackChatId", { id: mEn[1] });
  const mZh = s.match(/^对话 ([A-Za-z0-9_-]{6,12})$/);
  if (mZh) return t("fallbackChatId", { id: mZh[1] });
  return s;
}

// A generic title refers to the sender's window, never the one viewing the banner.
function remoteChatTitle(raw, limit) {
  const title = localizeFallbackConvTitle(raw);
  if (!title || title === t("fallbackCurrentChat") || title === t("fallbackWaitingChat")) return "";
  const chars = [...title];
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : title;
}

function localizeCatalogLabel(item) {
  if (!item) return "";
  if (isEn() && item.labelEn) return item.labelEn;
  return item.label || item.id || "";
}

function localizeProviderShort(id, fallback) {
  if (id === "gemini") return "Gemini";
  if (id === "openai_compat") return "OpenAI";
  if (id === "elevenlabs") return "11Labs";
  if (id === "bailian") return t("providerBailianShort");
  if (id === "local") return t("providerLocalShort");
  return fallback || id || "";
}

function getSceneLabel(sceneId) {
  const key = String(sceneId || "");
  if (!isEn()) {
    const zhMap = {
      "": "无声景",
      train: "雪夜慢车",
      rain: "雨夜窗边",
      fireplace: "深夜篝火",
      vinyl: "黑胶夜话",
      salt: "盐海夜航",
      gemini: "七千年后",
      study: "灯下书房",
      pad: "廊灯吉他",
    };
    return zhMap[key] || key || "声景";
  }
  const enMap = {
    "": "None",
    train: "Snow Train",
    rain: "Rain Window",
    fireplace: "Campfire",
    vinyl: "Vinyl Night",
    salt: "Salt Sea",
    gemini: "7,000 Years",
    study: "Under One Lamp",
    pad: "Porch Guitar",
  };
  return enMap[key] || key || "Sound";
}

function getIntentLabel(intent) {
  const k = String(intent || "");
  if (k === "rewrite") return t("intentRewrite");
  if (k === "cut") return t("intentCut");
  if (k === "expand") return t("intentExpand");
  if (k === "verify") return t("intentVerify");
  if (k === "keep") return t("intentKeep");
  return t("intentNote");
}

function localizeServerError(raw) {
  const s = String(raw || "").trim();
  if (!s) return s;
  if (isEn()) {
    if (/待合成文本为空/.test(s)) return "No text to synthesize.";
    if (/尚未配置\s*Gemini/i.test(s)) return t("toastMissingGeminiKey");
    if (/尚未配置\s*OpenAI/i.test(s)) return t("toastMissingOpenaiKey");
    if (/尚未配置\s*ElevenLabs/i.test(s)) return t("toastMissingElevenKey");
    if (/尚未配置.*百炼/.test(s)) return t("toastMissingBailianKey");
    if (/Gemini.*限流|Gemini rate limit|HTTP 429/i.test(s)) return t("toastGemini429");
    if (/密钥无效|无权限|Invalid or unauthorized|HTTP 401|HTTP 403/i.test(s)) return t("toastAuthErr");
    if (/无法连接|网络请求.*失败/.test(s)) return "Network error reaching the TTS endpoint.";
    if (/当前回复没有可导出的正文段落/.test(s)) return t("toastNoTextExport");
    if (/未找到指定回复/.test(s)) return "Could not locate the requested reply.";
    if (/笔记摘录不能为空/.test(s)) return "Note excerpt cannot be empty.";
    return s;
  }
  // Chinese UI localization for English-first backend messages
  if (/^No playable audio was returned/i.test(s)) return "没有收到可播放的音频，请换一个声音或检查音频设置。";
  if (/^The speech service returned a document/i.test(s)) return "语音服务返回了文档，请检查服务地址和模型设置。";
  if (/^No text to synthesize\.?$/i.test(s)) return "待合成文本为空。";
  if (/Gemini API key not configured/i.test(s)) return t("toastMissingGeminiKey");
  if (/OpenAI(?:-compatible)? API key not configured/i.test(s)) return t("toastMissingOpenaiKey");
  if (/ElevenLabs API key not configured/i.test(s)) return t("toastMissingElevenKey");
  if (/Alibaba Bailian API key not configured/i.test(s)) return t("toastMissingBailianKey");
  if (/Invalid or unauthorized Gemini API key/i.test(s)) return "Gemini 密钥无效或无权限，请在设置页检查 API Key。";
  if (/Gemini rate limit reached/i.test(s)) return t("toastGemini429");
  const gm404 = s.match(/Gemini model (\S+) is unavailable/i);
  if (gm404) return `Gemini 模型 ${gm404[1]} 当前不可用，可改选 3.8 Flash 或 3.8 Lite。`;
  if (/Network error reaching Gemini TTS/i.test(s)) return "无法连接 Gemini TTS 接口，请检查网络或代理设置。";
  if (/Network error connecting to OpenAI Realtime/i.test(s)) return "无法连接 OpenAI Realtime 接口，请检查网络或代理设置。";
  if (/OpenAI Realtime handshake failed/i.test(s)) {
    if (/401|403/.test(s)) return "OpenAI Realtime 鉴权失败，请检查 OpenAI API Key 或账单/赠额状态。";
    if (/429/.test(s)) return t("toastOpenaiRateLimit");
    return `OpenAI Realtime 握手失败：${s}`;
  }
  if (/Network error reaching ElevenLabs/i.test(s)) return "无法连接 ElevenLabs 服务，请检查网络设置。";
  if (/Network error reaching Bailian TTS/i.test(s)) return "无法连接阿里云百炼接口，请检查网络设置。";
  if (/Network error reaching TTS endpoint/i.test(s)) return "无法连接语音服务接口，请检查地址与网络。";
  if (/No offline system TTS engine detected/i.test(s)) return "找不到本机语音。请安装系统音色，或在设置里选择云端语音。";
  if (/No exportable text segments/i.test(s)) return t("toastNoTextExport");
  if (/Could not locate reply:/i.test(s)) return "未找到指定的对话回复。";
  if (/Note excerpt cannot be empty/i.test(s)) return "笔记摘录不能为空。";
  if (/Note not found:/i.test(s)) return "未找到该条笔记。";
  if (/No valid custom local gallery folder/i.test(s)) return "请检查画夹路径。";
  if (/No valid local focus music folder/i.test(s)) return "请检查音乐文件夹的路径。";
  if (/Image resizing tool \(macOS sips\) unavailable/i.test(s)) return "当前系统无缩图工具，单张自定义图片请先压缩至 720 KB 以内（推荐 JPEG）后再载入。";
  if (/Unsupported image format/i.test(s)) return "不支持的图片格式（支持 JPG / PNG / WebP / GIF）。";
  if (/Image exceeds the 20 MB limit/i.test(s)) return "图片体积超过 20 MB 限制或为空。";
  if (/Unsupported audio format/i.test(s)) return "不支持的音频格式（支持 M4A / MP3 / WAV / OGG / AAC）。";
  if (/Audio file exceeds the 2 MB limit/i.test(s)) return "场景配乐体积超过 2 MB 限制或为空。";
  if (/Audio track exceeds the 25 MB limit/i.test(s)) return "单曲体积超过 25 MB 限制。";
  if (/does not exist or is outside the allowed folder/i.test(s)) return "所选本地文件不存在或超出允许目录。";
  return s;
}


function getLocalizedRoom(roomId) {
  const base = ROOMS[roomId] || ROOMS.gemini;
  if (!isEn() || !EN_ROOMS[base.id]) return base;
  return { ...base, ...EN_ROOMS[base.id] };
}

function getLocalizedDiptychPair(pair) {
  if (!pair || !isEn() || !EN_DIPTYCH_PAIRS[pair.id]) return pair;
  return { ...pair, ...EN_DIPTYCH_PAIRS[pair.id] };
}

function getStudyGeminiVariantMeta(variantId) {
  const key = (variantId === "crunch" || variantId === "glance") ? variantId : "game";
  const zhVar = (typeof STUDY_GEMINI_VARIANTS === "object" && STUDY_GEMINI_VARIANTS[key]) || STUDY_GEMINI_VARIANTS.game;
  if (isEn() && typeof EN_STUDY_GEMINI_VARIANTS === "object" && EN_STUDY_GEMINI_VARIANTS[key]) {
    return { ...zhVar, ...EN_STUDY_GEMINI_VARIANTS[key] };
  }
  return zhVar;
}

function getLocalizedArtwork(artOrId) {
  const base = typeof artOrId === "string" ? getArtworkMeta(artOrId) : artOrId;
  if (!base) return base;
  let merged = (isEn() && EN_ARTWORKS[base.id]) ? { ...base, ...EN_ARTWORKS[base.id] } : { ...base };
  if (merged.id === "study_gemini") {
    const vKey = (typeof state === "object" && state && state.studyGeminiVariant) || "game";
    const vMeta = getStudyGeminiVariantMeta(vKey);
    if (vMeta) {
      merged = {
        ...merged,
        title: vMeta.title || merged.title,
        shortTitle: vMeta.shortTitle || merged.shortTitle,
        story: vMeta.story || merged.story,
        stage: vMeta.stage || merged.stage,
      };
    }
  }
  return merged;
}

function getLocalizedStory(storyKey) {
  if (isEn() && EN_STORIES[storyKey]) return EN_STORIES[storyKey];
  return STORIES[storyKey] || null;
}

// ── Static DOM Localization Binder (Hot-swaps entire HTML without reload) ──

function _setTxt(id, key, vars) {
  const node = document.getElementById(id);
  if (node) node.textContent = t(key, vars);
}

function _setAttr(id, attr, key, vars) {
  const node = document.getElementById(id);
  if (node) node.setAttribute(attr, t(key, vars));
}

function _setQ(sel, key, vars) {
  const node = document.querySelector(sel);
  if (node) node.textContent = t(key, vars);
}

function _setTxtIfInitial(id, zhDefault, enDefault, key, vars) {
  const node = document.getElementById(id);
  if (!node) return;
  const cur = (node.textContent || "").trim();
  if (!cur || cur === zhDefault || cur === enDefault) {
    node.textContent = t(key, vars);
  }
}

function _setAttrIfInitial(id, attr, zhDefault, enDefault, key, vars) {
  const node = document.getElementById(id);
  if (!node) return;
  const cur = (node.getAttribute(attr) || "").trim();
  if (!cur || cur === zhDefault || cur === enDefault) {
    node.setAttribute(attr, t(key, vars));
  }
}

function applyStaticI18n() {
  const reopen = document.getElementById("welcomeReopen");
  if (reopen) reopen.textContent = t("welcomeReopen");
  syncDocumentLangAttr();
  _appliedStaticLang = _activeUiLang;
  _setAttr("spaceTabs", "aria-label", "spaceTabsAria");
  _setTxt("spaceScenicBtn", "spaceScenic");
  _setTxt("spaceReadBtn", "spaceRead");
  _setAttr("spaceScenicBtn", "title", "spaceScenicTitle");
  _setAttr("spaceReadBtn", "title", "spaceReadTitle");
  _setAttr("topbarSpacer", "title", "topbarSpacerTitle");
  _setAttr("scenicVoicePosBtn", "title", "scenicVoicePosTitle");
  _setAttr("scenicVoicePrevBtn", "title", "prevReplyTitle");
  _setAttr("scenicVoicePlayBtn", "title", "playPauseTitle");
  _setAttr("scenicVoiceNextBtn", "title", "nextReplyTitle");
  _setAttrIfInitial("themeToggleBtn", "title", "切换书页外观：暖棉纸 / 夜炭纸 / 氛围", I18N_DICT.en.themeTitleLight, "themeTitleLight");
  _setAttr("notesToggleBtn", "title", "notesToggleTitle");
  _setAttr("settingsBtn", "title", "settingsBtnTitle");
  _setQ("#stopEverywhere span", "stopEverywhere");
  _setAttr("stopEverywhere", "title", "stopEverywhereHint");
  _setAttr("stopEverywhere", "aria-label", "stopEverywhereHint");
  _setAttr("voiceGuideCloseBtn", "title", "voiceGuideDismissTitle");
  _setAttr("voiceGuideCloseBtn", "aria-label", "close");

  _setAttrIfInitial("prevConvJumpBtn", "title", I18N_DICT.zh.prevConvDefaultTitle, I18N_DICT.en.prevConvDefaultTitle, "prevConvDefaultTitle");
  const prevJumpEl = document.getElementById("prevConvJumpBtn");
  if (prevJumpEl && prevJumpEl.getAttribute("title") === "返回上一个对话") prevJumpEl.setAttribute("title", t("prevConvDefaultTitle"));
  _setAttr("convTriggerBtn", "title", "convTriggerTitle");
  _setTxtIfInitial("convTriggerLabel", "加载中…", "Loading…", "loading");
  _setTxt("followBtn", "followCurrent");
  _setAttr("followBtn", "title", "followCurrentTitle");
  _setAttr("bookHeaderMeta", "title", "bookHeaderMetaTitle");
  _setQ("#newReplyPill .new-pill-cta", "newReplyCta");
  _setTxtIfInitial("remoteFocusText", "正在另一窗口朗读", I18N_DICT.en.remoteFocusDefault, "remoteFocusDefault");
  _setTxtIfInitial("scenicRemoteText", "正在另一窗口朗读", I18N_DICT.en.remoteFocusDefault, "remoteFocusDefault");
  _setTxt("remoteJumpBtn", "jumpBack");
  _setAttr("remoteJumpBtn", "title", "remoteJumpTitle");
  _setTxt("remotePauseBtn", "pause");
  _setAttr("remotePauseBtn", "title", "remotePauseTitle");
  _setTxt("scenicRemoteJumpBtn", "jumpBack");
  _setTxt("scenicRemotePauseBtn", "pause");
  _setTxtIfInitial("draftReviewCount", "本稿 0 处待改", "0 open", "draftOpenCount", { open: 0 });
  _setTxtIfInitial("draftToggleInlineBtn", "收起便签", I18N_DICT.en.hideInlineNotes, "hideInlineNotes");
  _setAttr("draftToggleInlineBtn", "title", "draftToggleInlineTitle");
  _setTxtIfInitial("draftSendRevisionBtn", "添加待改批注 ↗", I18N_DICT.en.sendRevisionBtn, "sendRevisionBtn");
  _setAttr("draftSendRevisionBtn", "title", "draftSendRevisionTitle");
  _setAttr("readStage", "title", "readStageTitle");
  _setAttr("bookColophonBtn", "title", "bookColophonTitle");
  _setAttr("prevReplyBtn", "title", "prevReplyStepTitle");
  _setAttrIfInitial("replyPosBtn", "title", "打开本对话全部历史回复与粘贴文稿", I18N_DICT.en.replyPosDefaultTitle, "replyPosDefaultTitle");
  _setAttr("nextReplyBtn", "title", "nextReplyStepTitle");
  _setAttr("scrubber", "aria-label", "scrubberAria");
  _setAttr("rewindBtn", "title", "rewindTitle");
  _setAttr("heroPlayBtn", "title", "playPauseSpaceTitle");
  _setAttr("forwardBtn", "title", "forwardTitle");
  _setAttr("rateTrigger", "title", "rateTriggerTitle");
  _setAttr("readAmbientToggleBtn", "title", "ambientToggleTitle");
  _setAttr("sceneTrigger", "title", "sceneTriggerTitle");
  _setTxtIfInitial("sceneTriggerLabel", "声景", I18N_DICT.en.sceneLabelDefault, "sceneLabelDefault");
  _setAttr("engineTrigger", "title", "engineTriggerTitle");
  _setTxtIfInitial("engineTrigger", "本机", I18N_DICT.en.providerLocalShort, "providerLocalShort");

  // Scenic layer & 6 room pills
  _setAttr("scenicPrevBtn", "title", "scenicPrevTitle");
  _setAttr("scenicNextBtn", "title", "scenicNextTitle");
  _setAttr("scenicCanvasTap", "title", "scenicTapTitle");
  _setAttr("scenicSubtitle", "title", "scenicSubtitleTitle");
  _setAttr("artPlaqueCard", "aria-label", "plaqueAria");
  _setAttr("artPlaqueCloseBtn", "title", "plaqueCloseTitle");
  _setTxtIfInitial("artPlaqueCollection", "卷一 · 入夜八景", I18N_DICT.en.artPlaqueDefaultCollection, "artPlaqueDefaultCollection");
  _setTxtIfInitial("artPlaqueReadBtn", "读故事", I18N_DICT.en.readStory, "readStory");
  _setTxtIfInitial("artPlaqueSpeakBtn", "朗读这篇故事 ▶", I18N_DICT.en.speakStory, "speakStory");
  _setTxtIfInitial("scenicDiptychBtn", "双幅", I18N_DICT.en.diptychChip, "diptychChip");
  _setAttrIfInitial("scenicDiptychBtn", "title", "切换单幅和双幅", I18N_DICT.en.diptychDefaultTitle, "diptychDefaultTitle");
  document.querySelectorAll("#scenicVariantSeg .scenic-var-btn[data-variant]").forEach((btn) => {
    const vm = typeof getStudyGeminiVariantMeta === "function" ? getStudyGeminiVariantMeta(btn.dataset.variant || "game") : null;
    if (vm && vm.chipLabel) btn.textContent = vm.chipLabel;
  });
  _setTxt("scenicStoryBtn", "readStory");
  _setAttr("scenicPlaqueBtn", "title", "scenicPlaqueTitle");
  _setAttr("sceneTreePop", "aria-label", "sceneTreeAria");
  _setAttr("scenicStrip", "aria-label", "scenicStripAria");
  _setAttrIfInitial("scenicCustomPill", "title", "展开本机自定义画夹", I18N_DICT.en.customPillTitle, "customPillTitle");
  _setTxtIfInitial("scenicMixerBtn", "调音", I18N_DICT.en.mixerBtn, "mixerBtn");
  _setAttrIfInitial("scenicMixerBtn", "title", "双景柔混、雪量与本地画夹/轻音乐", I18N_DICT.en.mixerBtnTitle, "mixerBtnTitle");
  document.querySelectorAll("#scenicStrip .scenic-pill[data-room]").forEach((btn) => {
    const rid = btn.dataset.room || "";
    const txtSpan = btn.querySelector(".pill-txt");
    if (!txtSpan) return;
    if (rid === "__custom__") {
      txtSpan.textContent = t("customPill");
    } else {
      const rm = getLocalizedRoom(rid);
      if (rm) txtSpan.textContent = rm.label;
    }
  });
  _setAttr("scenicVolSlider", "aria-label", "scenicVolAria");

  // List & Paste view
  _setAttr("listView", "aria-label", "listViewAria");
  const listTabs = document.querySelector("#listView .tabs");
  if (listTabs) listTabs.setAttribute("aria-label", t("sourceAria"));
  const repliesBtnNode = document.getElementById("repliesBtn");
  if (repliesBtnNode) {
    const cntNode = document.getElementById("replyCount");
    const cntVal = cntNode ? cntNode.textContent : "0";
    repliesBtnNode.textContent = t("tabReplies") + " ";
    if (cntNode) {
      cntNode.textContent = cntVal;
      repliesBtnNode.appendChild(cntNode);
    }
  }
  _setTxt("modeBtn", "tabPaste");
  _setTxt("backPlayerBtn", "backPlayer");
  document.querySelectorAll(".lyric-empty").forEach((node) => {
    const cur = (node.textContent || "").trim();
    if (cur === "加载中…" || cur === "Loading…") node.textContent = t("loading");
  });
  _setTxtIfInitial("loadMoreMsgsBtn", "加载更早回复", I18N_DICT.en.loadMoreMsgs, "loadMoreMsgs");
  _setTxtIfInitial("pasteCount", "0 字", "0 chars", "unitChars", { n: 0 });
  _setAttr("pasteInput", "aria-label", "pasteTextareaAria");
  _setAttr("pasteInput", "placeholder", "pastePlaceholder");
  _setTxt("pasteClearBtn", "clear");
  _setTxt("openPasteBtn", "pasteDirect");
  _setTxt("pasteReadBtn", "pasteSilent");
  _setTxt("pasteCancelBtn", "cancel");
  _setAttr("mixCloseBtn", "aria-label", "closeMix");
  _setAttr("voiceCloseBtn", "aria-label", "close");
  _setAttr("scenicVariantSeg", "aria-label", "variantPages");
  _setTxt("pastePlayBtn", "startReading");

  // Conversation switcher sheet
  _setAttr("convSheet", "aria-label", "convSheetTitle");
  _setTxtIfInitial("convSheetTitle", "切换对话", I18N_DICT.en.convSheetTitle, "convSheetTitle");
  _setTxtIfInitial("loadMoreConvsBtn", "加载更多对话", I18N_DICT.en.loadMoreConvs, "loadMoreConvs");
  _setTxt("convPasteQuickBtn", "convPasteQuick");
  _setAttr("convPasteQuickBtn", "title", "convPasteQuickTitle");
  _setAttr("convCloseBtn", "title", "close");
  _setAttr("convSearchInput", "placeholder", "convSearchPlaceholder");

  // Soundscape & Focus sheet
  _setAttr("sceneSheet", "aria-label", "sceneSheetTitle");
  _setQ("#sceneSheet .sheet-title", "sceneSheetTitle");
  _setAttr("companionToggleBtn", "title", "companionToggleTitle");
  _setTxtIfInitial("companionToggleLabel", I18N_DICT.zh.companionOn, I18N_DICT.en.companionOn, "companionOn");
  const compLblEl = document.getElementById("companionToggleLabel");
  if (compLblEl && compLblEl.textContent.trim() === "专注常驻") compLblEl.textContent = t("companionOn");
  document.querySelectorAll("#sceneGrid .scene-chip").forEach((chip) => {
    chip.textContent = getSceneLabel(chip.dataset.scene || "");
  });
  _setQ("#sceneControls > span:first-child", "mainScene");
  _setAttr("sceneVolume", "aria-label", "mainSceneVolAria");
  _setTxtIfInitial("scenePreview", "试听", I18N_DICT.en.preview, "preview");
  _setQ("#snowAmountRow .layer-label", "snowAmount");
  document.querySelectorAll("#snowAmountSeg .snow-chip").forEach((chip) => {
    const v = Number(chip.dataset.snow);
    chip.textContent = v <= 0.6 ? t("snowLight") : (v >= 2.0 ? t("snowHeavy") : t("snowMedium"));
  });
  _setQ("#sceneSheet .layer-block .layer-label", "layerMix");
  _setAttr("layerSceneSelect", "aria-label", "layerSelectAria");
  const layerOpts = {
    "": t("layerNone"),
    pad: t("layerPad"),
    train: getSceneLabel("train"),
    rain: getSceneLabel("rain"),
    fireplace: getSceneLabel("fireplace"),
    vinyl: getSceneLabel("vinyl"),
    salt: t("layerSalt"),
    gemini: t("layerGemini"),
    study: t("layerStudy"),
  };
  const layerSel = document.getElementById("layerSceneSelect");
  if (layerSel) {
    for (const opt of Array.from(layerSel.options)) {
      if (Object.prototype.hasOwnProperty.call(layerOpts, opt.value)) {
        opt.textContent = layerOpts[opt.value];
      }
    }
  }
  _setQ("#layerVolRow > span:first-child", "layerVol");
  _setAttr("layerVolume", "aria-label", "layerVolAria");
  _setQ("#artControlRow .layer-label", "effectsLabel");
  _setTxt("sheetMotionToggle", "motionBtn");
  _setAttr("sheetMotionToggle", "title", "motionTitle");
  _setTxt("sheetSubtitleToggle", "subtitleBtn");
  _setAttr("sheetSubtitleToggle", "title", "subtitleTitle");
  _setAttr("crossWindowToggle", "title", "crossWinTitle");
  _setTxtIfInitial("crossWindowToggle", "跨窗续播", I18N_DICT.en.crossWinOn, "crossWinOn");

  const musicBlocks = document.querySelectorAll("#sceneSheet .music-block");
  if (musicBlocks[0]) {
    const lbl = musicBlocks[0].querySelector(".layer-label");
    if (lbl) lbl.textContent = t("customArtTitle");
    const hint = musicBlocks[0].querySelector(".s-hint");
    if (hint) hint.textContent = t("customArtPairHint");
  }
  _setTxtIfInitial("customArtLabel", "未设置目录", I18N_DICT.en.dirUnset, "dirUnset");
  _setTxtIfInitial("customArtToggleBtn", "切至画夹", I18N_DICT.en.customArtUse, "customArtUse");
  _setAttr("customArtPrevBtn", "title", "customArtPrevTitle");
  _setAttr("customArtNextBtn", "title", "customArtNextTitle");
  _setTxt("openCustomArtConfigBtn", "customArtConfigBtn");

  if (musicBlocks[1]) {
    const lbl = musicBlocks[1].querySelector(".layer-label");
    if (lbl) lbl.textContent = t("localMusicTitle");
  }
  _setTxtIfInitial("musicTrackLabel", "未设置目录", I18N_DICT.en.dirUnset, "dirUnset");
  _setTxtIfInitial("musicPlayBtn", "播放", I18N_DICT.en.musicPlay, "musicPlay");
  _setAttr("musicPrevBtn", "title", "musicPrevTitle");
  _setAttr("musicPlayBtn", "title", "musicPlayTitle");
  _setAttr("musicNextBtn", "title", "musicNextTitle");
  _setAttr("musicVolume", "aria-label", "musicVolAria");
  _setTxt("openMusicConfigBtn", "musicConfigBtn");

  const sleepLbl = document.querySelector("#sleepTimerRow .layer-label");
  const sleepBadge = document.getElementById("sleepTimerBadge");
  if (sleepLbl) {
    sleepLbl.textContent = t("sleepTimerLabel") + " ";
    if (sleepBadge) sleepLbl.appendChild(sleepBadge);
  }
  const sleepOffChip = document.querySelector('#sleepTimerSeg .sleep-chip[data-mins="0"]');
  if (sleepOffChip) sleepOffChip.textContent = t("sleepOff");

  // Voice Studio sheet
  _setAttr("engineMenu", "aria-label", "voiceSheetAria");
  _setQ("#engineMenu .sheet-title", "voiceSheetTitle");
  _setTxt("engineMenuSettingsBtn", "voiceSheetConfigBtn");
  _setAttr("engineMenuSettingsBtn", "title", "voiceSheetConfigTitle");
  _setAttr("voiceEngineTabs", "aria-label", "voiceEngineTabsAria");
  _setAttr("engineMenuList", "aria-label", "engineMenuListAria");
  _setQ("#engineMenu .voice-foot-title", "voiceAutoReadTitle");
  _setQ("#engineMenu .voice-foot-desc", "voiceAutoReadDesc");

  // Settings overlay
  _setAttr("settingsPanel", "aria-label", "settingsAria");
  _setQ("#settingsPanel .settings-head h2", "settingsTitle");
  _setAttr("closeSettingsBtn", "title", "settingsCloseTitle");
  _setAttr("providerTabs", "aria-label", "providerTabsAria");
  const kickers = document.querySelectorAll("#settingsPanel .s-kicker");
  if (kickers[0]) kickers[0].textContent = t("kickerEngine");
  if (kickers[1]) kickers[1].textContent = t("kickerListening");
  if (kickers[2]) kickers[2].textContent = t("kickerCache");

  document.querySelectorAll("#providerTabs .provider-tab").forEach((tab) => {
    const pid = tab.dataset.provider || "";
    tab.textContent = localizeProviderShort(pid, tab.textContent);
  });

  // Provider section copy & labels
  _setQ("#geminiSection .s-note-text", "cloudVoiceNote");
  for (const id of ["geminiNoteLink", "geminiCreditsLink", "geminiCreditHint",
      "bailianNoteLink", "bailianCreditsLink", "bailianCreditHint", "openaiCreditsLink"]) {
    _setTxt(id, id);
  }
  _setQ('label[for="geminiModelSelect"]', "labelModel");
  _setQ('label[for="geminiVoiceSelect"]', "labelVoice");
  _setQ('label[for="geminiStyleSelect"]', "labelStyle");
  _setQ('label[for="geminiApiKeyInput"]', "labelApiKey");
  _setTxt("clearGeminiKeyBtn", "clearBtn");
  _setQ("#geminiSection .s-submore summary", "geminiCustomSummary");
  _setAttr("geminiCustomModelInput", "placeholder", "geminiCustomPlaceholder");
  _setAttrIfInitial("geminiApiKeyInput", "placeholder", "密钥保存在本机配置文件中（兼容环境变量 GEMINI_API_KEY）", I18N_DICT.en.geminiKeyPlaceholder, "geminiKeyPlaceholder");

  _setQ("#openaiSection .s-note-text", "openaiNote");
  _setQ('label[for="openaiPresetSelect"]', "labelOpenaiPreset");
  _setQ('label[for="openaiVoiceSelect"]', "labelOpenaiVoice");
  _setQ('label[for="openaiApiKeyInput"]', "labelApiKey");
  _setAttrIfInitial("openaiApiKeyInput", "placeholder", "sk-...（本机 Kokoro / MLX 可留空）", I18N_DICT.en.openaiKeyPlaceholder, "openaiKeyPlaceholder");
  _setTxt("clearOpenaiKeyBtn", "clearBtn");
  _setQ("#openaiAdvancedDetails > summary", "openaiAdvSummary");
  _setQ('label[for="openaiBaseUrlInput"]', "labelBaseUrl");
  _setQ('label[for="openaiModelInput"]', "labelModelId");
  _setQ('label[for="openaiVoiceInput"]', "labelCustomVoiceId");

  _setQ('label[for="elevenlabsModelSelect"]', "labelModel");
  _setQ('label[for="elevenlabsVoiceSelect"]', "labelElevenVoice");
  _setQ('label[for="elevenlabsApiKeyInput"]', "labelApiKey");
  _setAttrIfInitial("elevenlabsApiKeyInput", "placeholder", "sk_...（或环境变量 ELEVENLABS_API_KEY）", I18N_DICT.en.elevenKeyPlaceholder, "elevenKeyPlaceholder");
  _setTxt("clearElevenlabsKeyBtn", "clearBtn");
  _setQ("#elevenlabsSection .s-submore summary", "elevenCustomSummary");
  _setAttr("elevenlabsCustomVoiceInput", "placeholder", "elevenCustomPlaceholder");

  _setQ("#bailianSection .s-note-text", "cloudVoiceNote");
  _setQ('label[for="bailianModelSelect"]', "labelModel");
  _setQ('label[for="bailianVoiceSelect"]', "labelVoice");
  _setQ('label[for="bailianApiKeyInput"]', "labelApiKey");
  _setAttrIfInitial("bailianApiKeyInput", "placeholder", "粘贴 DashScope / 百炼 API Key", I18N_DICT.en.bailianKeyPlaceholder, "bailianKeyPlaceholder");
  _setTxt("clearBailianKeyBtn", "clearBtn");
  _setQ("#bailianSection .s-submore summary", "bailianAdvSummary");
  _setQ('label[for="bailianCustomVoiceInput"]', "labelBailianCustomVoice");
  _setAttr("bailianCustomVoiceInput", "placeholder", "bailianCustomVoicePlaceholder");
  _setQ('label[for="bailianLangSelect"]', "labelBailianLang");
  _setQ('label[for="bailianBaseUrlInput"]', "labelBailianBaseUrl");

  _setQ("#localSection .s-note-text", "localNote");
  _setQ('label[for="localVoiceSelect"]', "labelLocalVoice");

  // Chapter 2: Interface language, step control & switches
  _setQ('label[for="uiLanguageSelect"]', "labelUiLang");
  const langSel = document.getElementById("uiLanguageSelect");
  if (langSel) {
    for (const opt of Array.from(langSel.options)) {
      if (opt.value === "auto") opt.textContent = t("uiLangAuto");
      else if (opt.value === "zh") opt.textContent = t("uiLangZh");
      else if (opt.value === "en") opt.textContent = t("uiLangEn");
    }
  }
  _setQ('label[for="stepControlModeSelect"]', "labelStepControl");
  const stepSel = document.getElementById("stepControlModeSelect");
  if (stepSel) {
    for (const opt of Array.from(stepSel.options)) {
      if (opt.value === "reply") opt.textContent = t("stepReplyOpt");
      else if (opt.value === "seek") opt.textContent = t("stepSeekOpt");
    }
  }
  _setQ('label[for="uiSoundVolume"]', "labelUiSound");
  _setAttr("uiSoundVolume", "aria-label", "uiSoundVolAria");
  const setSwitchCopy = (inputId, titleKey, descKey) => {
    const inp = document.getElementById(inputId);
    const row = inp ? inp.closest(".s-switch-row") : null;
    if (!row) return;
    const ttl = row.querySelector(".s-switch-title");
    const dsc = row.querySelector(".s-switch-desc");
    if (ttl && titleKey) ttl.textContent = t(titleKey);
    if (dsc && descKey) dsc.textContent = t(descKey);
  };
  setSwitchCopy("autoReadFollowCheck", "switchAutoReadTitle", "switchAutoReadDesc");
  setSwitchCopy("reportAutoAdvanceCheck", "switchAutoAdvanceTitle", "switchAutoAdvanceDesc");
  setSwitchCopy("scenicSubtitlesCheck", "switchSubtitleTitle", "switchSubtitleDesc");
  setSwitchCopy("cleanMdCheck", "switchCleanMdTitle", "switchCleanMdDesc");
  setSwitchCopy("skipCodeCheck", "switchSkipCodeTitle", null);

  // Chapter 3: Cache, folders, advanced, footer
  _setQ("#settingsPanel .cache-top .s-label", "cacheLabel");
  _setTxtIfInitial("cacheSummary", "0 段 · 0 MB", "0 clips · 0 MB", "cacheSummary", { files: 0, mb: 0 });
  _setAttr("cacheCapSelect", "aria-label", "cacheCapAria");
  const capSel = document.getElementById("cacheCapSelect");
  if (capSel) {
    for (const opt of Array.from(capSel.options)) {
      if (opt.value === "0") opt.textContent = t("cacheForever");
      else if (opt.value === "500") opt.textContent = t("cache500");
      else if (opt.value === "1024") opt.textContent = t("cache1024");
    }
  }
  _setTxt("prune30Btn", "prune30");
  _setTxt("prune7Btn", "prune7");
  _setTxt("clearAllCacheBtn", "clear");
  _setQ("#localDirsDetails > summary", "dirsSummary");
  _setQ('label[for="customArtDirInput"]', "labelCustomArtDir");
  _setAttr("customArtDirInput", "placeholder", "customArtDirPh");
  _setQ('label[for="musicDirInput"]', "labelMusicDir");
  _setAttr("musicDirInput", "placeholder", "musicDirPh");
  _setQ('label[for="notesMirrorDirInput"]', "labelNotesMirrorDir");
  _setAttr("notesMirrorDirInput", "placeholder", "notesMirrorDirPh");
  _setQ('label[for="exportDirInput"]', "labelExportDir");
  _setAttr("exportDirInput", "placeholder", "exportDirPh");
  _setQ("#advancedSettings > summary", "advSummary");
  _setTxtIfInitial("testBtn", "独立试听", I18N_DICT.en.testVoice, "testVoice");
  _setTxt("saveBtn", "saveSettings");

  // Credits block
  const creditLines = document.querySelectorAll("#advancedSettings .scene-credit > div");
  if (creditLines.length >= 5) {
    if (isEn()) {
      creditLines[0].innerHTML = 'Rain Window · <a data-ext-link href="https://freesound.org/people/alex36917/sounds/524605/">rain ambience — alex36917</a> · <a data-ext-link href="https://github.com/rafaelmardojai/blanket/blob/master/SOUNDS_LICENSING.md">Porrumentzio / Blanket</a> · Edited loop · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[1].innerHTML = '7,000 Years · <a data-ext-link href="https://matthewcwright.com/iwt10">Waiting and Waiting</a> / Under One Lamp · <a data-ext-link href="https://matthewcwright.com/5ojgy">Soft Stillness</a> / Porch Guitar · <a data-ext-link href="https://matthewcwright.com/2uogn">Porch Light</a> — <a data-ext-link href="https://www.matthewcwright.com">Matthew C. Wright</a> · Edited loops · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[2].innerHTML = 'Vinyl Night · <a data-ext-link href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1900045">Deep Relaxation</a> — Kevin MacLeod (incompetech.com) · Edited loop · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[3].innerHTML = 'Snow Train (Kinoton / simgo) &amp; Campfire (AugustSandberg / apintofmild) · <a data-ext-link href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>';
      creditLines[4].innerHTML = 'Code, animation and synthesized sounds · MIT. Art, stories and logo by HongZheng Liu (docs/ASSETS_LICENSE.md). Bailong and Gemina designed by <a data-ext-link href="https://www.pixiv.net/artworks/148186519">ZipZipPipe</a> · credit required, noncommercial use only.';
    } else {
      creditLines[0].innerHTML = '雨夜窗边 · <a data-ext-link href="https://freesound.org/people/alex36917/sounds/524605/">rain ambience — alex36917</a> · <a data-ext-link href="https://github.com/rafaelmardojai/blanket/blob/master/SOUNDS_LICENSING.md">Porrumentzio / Blanket</a> · 循环剪辑 · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[1].innerHTML = '七千年后 · <a data-ext-link href="https://matthewcwright.com/iwt10">Waiting and Waiting</a> / 灯下书房 · <a data-ext-link href="https://matthewcwright.com/5ojgy">Soft Stillness</a> / 廊灯吉他 · <a data-ext-link href="https://matthewcwright.com/2uogn">Porch Light</a> — <a data-ext-link href="https://www.matthewcwright.com">Matthew C. Wright</a> · 循环剪辑 · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[2].innerHTML = '黑胶夜话 · <a data-ext-link href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1900045">Deep Relaxation</a> — Kevin MacLeod (incompetech.com) · 循环剪辑 · <a data-ext-link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
      creditLines[3].innerHTML = '雪夜慢车（Kinoton / simgo）与深夜篝火（AugustSandberg / apintofmild）· <a data-ext-link href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>';
      creditLines[4].innerHTML = '代码、动效和程序合成音效采用 MIT 许可。画作、故事和标识由刘洪政创作，许可见 docs/ASSETS_LICENSE.md。白龙娘与姬美奈的原设作者是 <a data-ext-link href="https://www.pixiv.net/artworks/148186519">ZipZipPipe</a>，须署名，限非商业使用。';
    }
  }

  // Storybook modal
  _setAttr("storySheet", "aria-label", "storyAria");
  const storyRestartEl = document.getElementById("storyRestart");
  if (storyRestartEl) storyRestartEl.textContent = isEn() ? "From start" : "从头朗读";
  _setTxt("storySpeakBtn", "speakStory");
  _setAttr("storyCloseBtn", "title", "closeEsc");
  _setTxt("storyPrevPageBtn", "storyPrevPage");
  _setAttr("storyPrevPageBtn", "title", "storyPrevTitle");
  _setTxt("storyNextPageBtn", "storyNextPage");
  _setAttr("storyNextPageBtn", "title", "storyNextTitle");

  // Selection annotation popover
  _setAttr("selectionPopover", "aria-label", "selPopoverAria");
  _setAttr("selIntentRow", "aria-label", "selIntentAria");
  document.querySelectorAll("#selIntentRow .intent-chip").forEach((chip) => {
    chip.textContent = getIntentLabel(chip.dataset.intent || "");
  });
  _setAttr("selCommentInput", "aria-label", "writeNote");
  _setAttr("selBackBtn", "aria-label", "selBack");
  _setAttr("selCancelBtn", "aria-label", "close");
  _setTxt("selMoreLabel", "reviseText");
  _setTxtIfInitial("selInkLabel", I18N_DICT.zh.addInk, I18N_DICT.en.addInk, "addInk");
  _setTxtIfInitial("selSaveBtn", I18N_DICT.zh.saveNote, I18N_DICT.en.saveNote, "saveNote");
  _setAttr("convSearchInput", "aria-label", "convSearchPlaceholder");
  _setAttr("notesSearchInput", "aria-label", "notesSearchPh");
  for (const btn of el.selTools.querySelectorAll("button")) {
    btn.querySelector("span").textContent = t(selectionLabels[btn.dataset.tool]);
  }
  if (!el.selectionPopover.hidden) syncSelectionEditor();

  // Notes drawer
  _setAttr("notesSheet", "aria-label", "notesSheetAria");
  _setQ("#notesSheet .sheet-title", "notesTitle");
  _setTxtIfInitial("notesSheetCount", "0 条", "0", "notesCountUnit", { n: 0 });
  const scopeTabs = document.querySelector("#notesSheet .notes-scope-tabs");
  if (scopeTabs) scopeTabs.setAttribute("aria-label", t("notesScopeAria"));
  _setTxt("notesScopeDraftBtn", "scopeDraft");
  _setTxt("notesScopeConvBtn", "scopeConv");
  _setTxt("notesScopeAllBtn", "scopeAll");
  _setAttr("notesCloseBtn", "title", "close");
  _setAttr("notesSearchInput", "placeholder", "notesSearchPh");
  _setTxt("notesAddQuickBtn", "pinCurrentBtn");
  _setAttr("notesAddQuickBtn", "title", "pinCurrentTitle");
  _setTxt("notesExportBtn", "exportAudioBtn");
  _setAttr("notesExportBtn", "title", "exportAudioTitle");
  _setTxtIfInitial("notesSendAllBtn", "添加到对话", I18N_DICT.en.sendToChat, "sendToChat");
  _setAttr("notesSendAllBtn", "title", "sendNotesTitle");
  _setTxt("exportPartialBtn", "exportPartialBtn");
  _setTxt("exportSynthBtn", "exportSynthBtn");
  _setTxt("exportCancelBtn", "cancel");
  _setAttr("toastClose", "title", "close");

  // Password show/hide buttons
  [
    ["geminiApiKeyInput", "toggleGeminiKeyBtn"],
    ["elevenlabsApiKeyInput", "toggleElevenlabsKeyBtn"],
    ["bailianApiKeyInput", "toggleBailianKeyBtn"],
    ["openaiApiKeyInput", "toggleOpenaiKeyBtn"],
  ].forEach(([inpId, btnId]) => {
    const inp = document.getElementById(inpId);
    const btn = document.getElementById(btnId);
    if (inp && btn) btn.textContent = inp.type === "password" ? t("show") : t("hide");
  });
}
