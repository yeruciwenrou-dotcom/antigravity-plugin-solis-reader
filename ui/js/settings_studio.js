// Appearance, TTS catalogs, Voice Studio quick-sheet, Settings overlay, Corner status & i18n refresh.

function getCurrentAppearanceMode() {
  if (state.readBackdrop === "bokeh" && effectiveArtScene()) return "bokeh";
  return isDarkTheme() ? "dark" : "light";
}

function syncAppearanceBtn() {
  if (!el.themeIcon || !el.themeToggleBtn) return;
  const mode = getCurrentAppearanceMode();
  if (mode === "bokeh") {
    el.themeIcon.innerHTML = SVG_BOKEH;
    el.themeToggleBtn.title = t("themeTitleBokeh");
    el.themeToggleBtn.setAttribute("aria-label", t("themeTitleBokeh"));
  } else if (mode === "dark") {
    el.themeIcon.innerHTML = SVG_MOON;
    el.themeToggleBtn.title = t("themeTitleDark");
    el.themeToggleBtn.setAttribute("aria-label", t("themeTitleDark"));
  } else {
    el.themeIcon.innerHTML = SVG_SUN;
    el.themeToggleBtn.title = t("themeTitleLight");
    el.themeToggleBtn.setAttribute("aria-label", t("themeTitleLight"));
  }
}

function applyPaneTheme(theme, persistToServer = false) {
  if (!theme) return;
  const changed = document.documentElement.dataset.theme !== theme;
  if (changed) {
    document.documentElement.dataset.theme = theme;
    syncAppearanceBtn();
    try { localStorage.setItem("avr_pane_theme", theme); } catch {}
  }
  if (persistToServer) {
    if (state.config) state.config.theme = theme;
    callTool("vr_save_settings", { theme }).catch(() => {});
  }
}

function cycleReadingAppearance() {
  if (typeof playTactileSound === "function") playTactileSound("tap");
  const mode = getCurrentAppearanceMode();
  const hasArt = Boolean(effectiveArtScene());
  if (mode === "light") {
    state.readBackdrop = "paper";
    applyPaneTheme("dark", true);
    syncSceneArt();
    persistSceneSettings();
    showToast(t("toastThemeDark"), "info", 1300);
  } else if (mode === "dark" && hasArt) {
    state.readBackdrop = "bokeh";
    syncAppearanceBtn();
    syncSceneArt();
    persistSceneSettings();
    showToast(t("toastThemeBokeh"), "info", 1300);
  } else {
    state.readBackdrop = "paper";
    applyPaneTheme("light", true);
    syncSceneArt();
    persistSceneSettings();
    showToast(t("toastThemeLight"), "info", 1300);
  }
}

function splitVoiceLabel(rawLabel, fallbackId = "") {
  const txt = String(rawLabel || fallbackId || "").trim();
  const idx = txt.indexOf("（");
  if (idx > 0) {
    const name = txt.slice(0, idx).trim();
    const desc = txt.slice(idx + 1).replace(/）\s*$/, "").trim();
    return { name, desc };
  }
  const pIdx = txt.indexOf("(");
  if (pIdx > 0) {
    const name = txt.slice(0, pIdx).trim();
    const desc = txt.slice(pIdx + 1).replace(/\)\s*$/, "").trim();
    return { name, desc };
  }
  return { name: txt || fallbackId, desc: "" };
}

function resolveCatalogShortVoice(list, voiceId, fallback) {
  const id = String(voiceId || "").trim();
  const found = (list || []).find((v) => v.id === id);
  if (found) return splitVoiceLabel(localizeCatalogLabel(found), id).name;
  if (id) return id.length > 10 ? id.slice(0, 10) + "…" : id;
  return fallback;
}

function getEngineBadgeText(cfg) {
  const p = cfg?.provider || "local";
  if (p === "gemini") {
    const v = cfg.geminiVoice || "Aoede";
    return `Gemini · ${v}`;
  }
  if (p === "elevenlabs") {
    const v = cfg.elevenlabsCustomVoice
      ? t("customBadge")
      : resolveCatalogShortVoice(state.catalogs.elevenlabsVoices, cfg.elevenlabsVoice, "Rachel");
    return `11Labs · ${v}`;
  }
  if (p === "bailian") {
    const v = cfg.bailianCustomVoice
      ? t("customBadge")
      : resolveCatalogShortVoice(state.catalogs.bailianVoices, cfg.bailianVoice, "Flash");
    const shortV = isEn() ? v : v.replace(/^龙安/, "").replace(/^龙/, "");
    return `${localizeProviderShort("bailian")} · ${shortV || v}`;
  }
  if (p === "openai_compat") {
    const base = (cfg.openaiBaseUrl || "").toLowerCase();
    if (base.includes("8880") || (cfg.openaiModel || "").toLowerCase().includes("kokoro")) return "Kokoro";
    if (base.includes("8000")) return "MLX";
    const rawV = String(cfg.openaiVoice || "marin").trim();
    const capV = rawV ? rawV[0].toUpperCase() + rawV.slice(1) : "Marin";
    return `OpenAI · ${capV}`;
  }
  const lv = cfg?.localVoice ?? "auto";
  if (lv === "") return t("localSystemBadge");
  return lv === "auto" ? t("localAutoBadge") : `${localizeProviderShort("local")} · ${lv}`;
}

// A draft belongs to one service and one endpoint for the lifetime of this form.
const voicePrefixes = { gemini: "gemini", elevenlabs: "elevenlabs", openai_compat: "openai", bailian: "bailian", local: "local" };
const keyDrafts = new Map();
function draftEndpoint(prefix) {
  return String(el[prefix + "BaseUrlInput"]?.value ?? state.config?.[prefix + "BaseUrl"] ?? "").trim();
}

function sameVoiceService(prefix, cfg) {
  const saved = cfg?.[prefix + "BaseUrl"];
  if (!saved) return true;
  try {
    return new URL(draftEndpoint(prefix)).origin === new URL(saved).origin;
  } catch {
    return false;
  }
}

function forgetDraft(prefix) {
  const input = el[prefix + "ApiKeyInput"];
  if (!input) return;
  keyDrafts.delete(prefix);
  input.value = "";
  input.type = "password";
  const toggle = el["toggle" + prefix[0].toUpperCase() + prefix.slice(1) + "KeyBtn"];
  if (toggle) toggle.textContent = t("show");
}

function currentDraft(prefix) {
  const value = el[prefix + "ApiKeyInput"]?.value.trim();
  if (!value) return "";
  const endpoint = draftEndpoint(prefix);
  if (!endpoint || keyDrafts.get(prefix) !== endpoint) {
    forgetDraft(prefix);
    throw new Error(t("reenterVoiceKey"));
  }
  return value;
}

let previewGeneration = 0;
let previewPending = false;
function cancelVoicePreview() {
  if (typeof stopWelcomeSample === "function") stopWelcomeSample();
  ++previewGeneration;
  previewPending = false;
  const audio = el.previewAudioEl;
  if (audio && (!audio.paused || audio.hasAttribute("src"))) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  if (el.testBtn) el.testBtn.textContent = t("testVoice");
}

function setEditingProvider(provider) {
  const eff = Object.hasOwn(voicePrefixes, provider) ? provider : "local";
  if (eff !== state.editingProvider) {
    cancelVoicePreview();
    if (state.editingProvider) forgetDraft(voicePrefixes[state.editingProvider]);
  }
  state.editingProvider = eff;
  el.providerTabs.querySelectorAll(".provider-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.provider === eff);
    btn.setAttribute(btn.getAttribute("role") === "tab" ? "aria-selected" : "aria-pressed", String(btn.dataset.provider === eff));
  });
  if (el.geminiSection) el.geminiSection.hidden = eff !== "gemini";
  if (el.elevenlabsSection) el.elevenlabsSection.hidden = eff !== "elevenlabs";
  el.localSection.hidden = eff !== "local";
  el.bailianSection.hidden = eff !== "bailian";
  el.openaiSection.hidden = eff !== "openai_compat";
}

function populateCatalogs(catalogs, cfg) {
  if (!catalogs) return;
  state.catalogs = { ...state.catalogs, ...catalogs };
  state.catalogsLoaded = true;
  if (el.geminiModelSelect) {
    populateSelect(el.geminiModelSelect, state.catalogs.geminiModels || [], cfg?.geminiModel || "gemini-3.8-flash-tts");
  }
  if (el.geminiVoiceSelect) {
    populateSelect(el.geminiVoiceSelect, state.catalogs.geminiVoices || [], cfg?.geminiVoice || "Aoede");
  }
  if (el.geminiStyleSelect) {
    populateSelect(el.geminiStyleSelect, state.catalogs.geminiStyles || [], cfg?.geminiStyle || "");
  }
  if (el.elevenlabsModelSelect) {
    populateSelect(el.elevenlabsModelSelect, state.catalogs.elevenlabsModels || [], cfg?.elevenlabsModel || "eleven_flash_v2_5");
  }
  if (el.elevenlabsVoiceSelect) {
    populateSelect(el.elevenlabsVoiceSelect, state.catalogs.elevenlabsVoices || [], cfg?.elevenlabsVoice || "21m00Tcm4TlvDq8ikWAM");
  }
  populateSelect(el.localVoiceSelect, state.catalogs.localVoices || [], cfg?.localVoice ?? "auto");
  populateSelect(el.bailianModelSelect, state.catalogs.bailianModels || [], cfg?.bailianModel || "qwen-audio-3.1-tts-flash");
  populateSelect(el.bailianVoiceSelect, state.catalogs.bailianVoices || [], cfg?.bailianVoice || "longanlingxin_v3.1");
  populateSelect(el.bailianLangSelect, state.catalogs.bailianLanguages || [], cfg?.bailianLanguageHint || "");
  populateSelect(el.openaiPresetSelect, state.catalogs.openaiPresets || [], cfg?.openaiPreset || "openai");
  if (el.openaiVoiceSelect) {
    const oVoices = [
      ...(state.catalogs.openaiVoices || []),
      { id: "__custom__", label: t("openaiCustomVoiceOpt") },
    ];
    populateSelect(el.openaiVoiceSelect, oVoices, cfg?.openaiVoice || "marin");
    syncOpenaiVoiceDropdown(cfg?.openaiVoice || "marin");
  }
}

function syncOpenaiVoiceDropdown(voiceId) {
  if (!el.openaiVoiceSelect) return;
  const v = String(voiceId || "").trim();
  const known = (state.catalogs.openaiVoices || []).some((item) => item.id === v);
  el.openaiVoiceSelect.value = known ? v : "__custom__";
}

function isOpenaiProviderReady(cfg) {
  if (!cfg) return false;
  if (cfg.hasOpenaiApiKey) return true;
  const base = String(cfg.openaiBaseUrl || "").toLowerCase();
  return base.includes("127.0.0.1") || base.includes("localhost") || base.includes("::1");
}

function syncSettingsHeaderAndTabs(cfg) {
  if (!cfg) return;
  if (el.settingsSubtitle) {
    el.settingsSubtitle.textContent = t("settingsSubtitlePrefix", { badge: getEngineBadgeText(cfg) });
  }
  if (el.providerTabs) {
    const readyMap = {
      gemini: Boolean(cfg.hasGeminiApiKey),
      openai_compat: isOpenaiProviderReady(cfg),
      elevenlabs: Boolean(cfg.hasElevenlabsApiKey),
      bailian: Boolean(cfg.hasBailianApiKey),
      local: true,
    };
    el.providerTabs.querySelectorAll(".provider-tab").forEach((tab) => {
      tab.classList.toggle("is-ready", Boolean(readyMap[tab.dataset.provider]));
    });
  }
}

function syncListenModeUI() {
  const isChat = state.listenMode === "chat";
  if (el.voiceAutoReadSwitch) el.voiceAutoReadSwitch.checked = isChat;
  if (el.autoReadFollowCheck) el.autoReadFollowCheck.checked = isChat;
}

function updatePrevConvJumpBtn() {
  if (!el.prevConvJumpBtn) return;
  const canJump = Boolean(state.prevConversationId && state.prevConversationId !== state.selectedConversationId);
  el.prevConvJumpBtn.hidden = !canJump;
  if (canJump) {
    const prevTitle = state.prevConversationTitle || t("prevConvDefaultTitle");
    el.prevConvJumpBtn.title = t("prevConvJumpTitle", { title: prevTitle });
  }
}

// Provider benefits apply to the service currently being edited, not the saved voice.
function syncVoiceBenefits() {
  const endpoint = prefix => draftEndpoint(prefix).replace(/\/+$/, "");
  el.geminiBenefits.hidden = endpoint("gemini") !== "https://generativelanguage.googleapis.com";
  el.bailianBenefits.hidden = endpoint("bailian") !== "https://dashscope.aliyuncs.com";
  el.bailianCreditHint.hidden = el.bailianModelSelect.value !== "qwen-audio-3.1-tts-flash";
  el.openaiCreditsLink.hidden = endpoint("openai") !== "https://api.openai.com/v1" ||
    !["openai", "openai-realtime-pro"].includes(el.openaiPresetSelect.value);
}

function syncKeyHintsUI(cfg) {
  if (!cfg) return;
  syncVoiceBenefits();
  if (el.geminiKeyHint && el.geminiApiKeyInput) {
    el.geminiKeyHint.classList.toggle("is-ready", Boolean(cfg.hasGeminiApiKey));
    if (cfg.hasGeminiApiKey) {
      const srcTag = cfg.geminiKeySource && cfg.geminiKeySource.startsWith("env:") ? t("keyReadyEnv") : "";
      el.geminiKeyHint.textContent = t("keyReadyMask", { mask: cfg.geminiApiKeyMasked || "" }) + srcTag;
      el.geminiApiKeyInput.placeholder = t("keySavedPlaceholder");
    } else {
      el.geminiKeyHint.textContent = t("keyUnset");
      el.geminiApiKeyInput.placeholder = t("geminiKeyPlaceholder");
    }
  }
  if (el.elevenlabsKeyHint && el.elevenlabsApiKeyInput) {
    el.elevenlabsKeyHint.classList.toggle("is-ready", Boolean(cfg.hasElevenlabsApiKey));
    if (cfg.hasElevenlabsApiKey) {
      el.elevenlabsKeyHint.textContent = t("keyReadyMask", { mask: cfg.elevenlabsApiKeyMasked || "" });
      el.elevenlabsApiKeyInput.placeholder = t("keySavedPlaceholder");
    } else {
      el.elevenlabsKeyHint.textContent = t("keyUnset");
      el.elevenlabsApiKeyInput.placeholder = t("elevenKeyPlaceholder");
    }
  }
  if (el.bailianKeyHint && el.bailianApiKeyInput) {
    const ready = cfg.hasBailianApiKey && sameVoiceService("bailian", cfg);
    el.bailianKeyHint.classList.toggle("is-ready", Boolean(ready));
    if (ready) {
      el.bailianKeyHint.textContent = t("keyReadyMask", { mask: cfg.bailianApiKeyMasked || "" });
      el.bailianApiKeyInput.placeholder = t("keySavedPlaceholder");
    } else {
      el.bailianKeyHint.textContent = t("keyUnset");
      el.bailianApiKeyInput.placeholder = t("bailianKeyPlaceholder");
    }
  }
  if (el.openaiKeyHint && el.openaiApiKeyInput) {
    const ready = cfg.hasOpenaiApiKey && sameVoiceService("openai", cfg);
    el.openaiKeyHint.classList.toggle("is-ready", Boolean(ready));
    if (ready) {
      el.openaiKeyHint.textContent = t("keyReadyMask", { mask: cfg.openaiApiKeyMasked || "" });
      el.openaiApiKeyInput.placeholder = t("keySavedPlaceholder");
    } else {
      const local = ["kokoro-local", "mlx-audio"].includes(el.openaiPresetSelect.value);
      el.openaiKeyHint.textContent = local ? t("keyLocalOptional") : t("keyUnset");
      el.openaiApiKeyInput.placeholder = t("openaiKeyPlaceholder");
    }
  }
}

function refreshLocalizedUI() {
  if (typeof applyStaticI18n === "function") applyStaticI18n();
  if (typeof markFullI18nApplied === "function") markFullI18nApplied();
  const cfg = state.config || {};
  if (state.catalogsLoaded) {
    // Relabel the current choices without resetting unsaved presets or quota hints.
    const selections = el.settingsPanel.hidden ? cfg : {
      ...cfg,
      geminiModel: el.geminiModelSelect.value,
      geminiVoice: el.geminiVoiceSelect.value,
      geminiStyle: el.geminiStyleSelect.value,
      elevenlabsModel: el.elevenlabsModelSelect.value,
      elevenlabsVoice: el.elevenlabsVoiceSelect.value,
      localVoice: el.localVoiceSelect.value,
      bailianModel: el.bailianModelSelect.value,
      bailianVoice: el.bailianVoiceSelect.value,
      bailianLanguageHint: el.bailianLangSelect.value,
      openaiPreset: el.openaiPresetSelect.value,
      openaiVoice: el.openaiVoiceInput.value,
    };
    populateCatalogs(state.catalogs, selections);
  }
  syncAppearanceBtn();
  syncSettingsHeaderAndTabs(cfg);
  if (el.engineTrigger) el.engineTrigger.textContent = getEngineBadgeText(cfg);
  if (state.cache) updateCacheDisplay(state.cache);
  syncKeyHintsUI(cfg);
  updatePrevConvJumpBtn();
  syncVoiceGuideBanner();
  if (el.testBtn && !el.testBtn.disabled) {
    const previewPlaying = Boolean(el.previewAudioEl && !el.previewAudioEl.paused);
    el.testBtn.textContent = previewPending ? t("testingVoice") : previewPlaying ? t("stopTestVoice") : t("testVoice");
  }
  state.lastConvsSig = "";
  state.lastStreamSig = "";
  state.sceneTreeRenderedKey = "";
  lastMediaMetaSig = "";
  if (el.lyricsStage) {
    delete el.lyricsStage.dataset.fastSig;
    delete el.lyricsStage.dataset.sig;
    delete el.lyricsStage.dataset.prefix;
  }
  renderRemoteFocusUI();
  renderConversations(true);
  renderStream(true);
  syncPlayerUI();
  updateSceneUI();
  updateMusicUI();
  if (typeof syncNotesSendActionLabels === "function") syncNotesSendActionLabels();
  if (el.engineMenu && !el.engineMenu.hidden) {
    renderVoiceStudio(state.voiceSheetProvider);
  }
  if (el.notesSheet && !el.notesSheet.hidden && typeof renderNotesList === "function") {
    renderNotesList();
  }
  if (state.plaqueOpen && typeof renderArtPlaque === "function") {
    renderArtPlaque();
  }
  if (state.sceneTreeRoom && el.sceneTreePop && !el.sceneTreePop.hidden && typeof renderSceneTree === "function") {
    renderSceneTree(state.sceneTreeRoom, { forceRebuild: true });
  }
  if (el.storySheet && !el.storySheet.hidden && state.activeStoryKey && typeof getStoryByKey === "function") {
    const st = getStoryByKey(state.activeStoryKey);
    if (st) {
      state.storyPages = paginateStory(st);
      try { state.storyPageIndex = Number(localStorage.getItem(storyPageKey(state.activeStoryKey))) || 0; }
      catch { state.storyPageIndex = 0; }
      renderStorySpread({ animate: false });
    }
  }
}

function recordConversationVisit(prevId, prevTitle) {
  if (prevId && prevId !== state.selectedConversationId) {
    state.prevConversationId = prevId;
    state.prevConversationTitle = prevTitle || "";
  }
  updatePrevConvJumpBtn();
}

function populateSettingsForm(cfg) {
  if (el.customArtDirInput) el.customArtDirInput.value = cfg.customArtDir || "";
  el.musicDirInput.value = cfg.musicDir || "";
  el.notesMirrorDirInput.value = cfg.notesMirrorDir || "";
  el.exportDirInput.value = cfg.exportDir || "";

  setEditingProvider(cfg.provider || "local");
  if (el.geminiModelSelect) el.geminiModelSelect.value = cfg.geminiModel || "gemini-3.8-flash-tts";
  if (el.geminiCustomModelInput) el.geminiCustomModelInput.value = cfg.geminiCustomModel || "";
  if (el.geminiVoiceSelect) el.geminiVoiceSelect.value = cfg.geminiVoice || "Aoede";
  if (el.geminiStyleSelect) el.geminiStyleSelect.value = cfg.geminiStyle || "";
  if (el.elevenlabsModelSelect) el.elevenlabsModelSelect.value = cfg.elevenlabsModel || "eleven_flash_v2_5";
  if (el.elevenlabsVoiceSelect) el.elevenlabsVoiceSelect.value = cfg.elevenlabsVoice || "21m00Tcm4TlvDq8ikWAM";
  if (el.elevenlabsCustomVoiceInput) el.elevenlabsCustomVoiceInput.value = cfg.elevenlabsCustomVoice || "";
  el.localVoiceSelect.value = cfg.localVoice ?? "auto";
  el.bailianModelSelect.value = cfg.bailianModel || "qwen-audio-3.1-tts-flash";
  el.bailianVoiceSelect.value = cfg.bailianVoice || "longanlingxin_v3.1";
  el.bailianCustomVoiceInput.value = cfg.bailianCustomVoice || "";
  el.bailianLangSelect.value = cfg.bailianLanguageHint || "";
  el.bailianBaseUrlInput.value = cfg.bailianBaseUrl || "https://dashscope.aliyuncs.com";

  el.openaiPresetSelect.value = cfg.openaiPreset || "openai";
  el.openaiBaseUrlInput.value = cfg.openaiBaseUrl || "https://api.openai.com/v1";
  el.openaiModelInput.value = cfg.openaiModel || "gpt-realtime-2.1-mini";
  el.openaiVoiceInput.value = cfg.openaiVoice || "marin";
  syncOpenaiVoiceDropdown(el.openaiVoiceInput.value);
  if (el.openaiAdvancedDetails) {
    const customPreset = ["kokoro-local", "mlx-audio", "custom"].includes(cfg.openaiPreset || "");
    const customVoice = el.openaiVoiceSelect && el.openaiVoiceSelect.value === "__custom__";
    el.openaiAdvancedDetails.open = Boolean(customPreset || customVoice);
  }

  if (el.uiLanguageSelect) el.uiLanguageSelect.value = state.language;
  if (el.stepControlModeSelect) el.stepControlModeSelect.value = state.stepControlMode;
  if (el.uiSoundVolume) {
    const uiVol = Math.max(0, Math.min(100, Number.isFinite(Number(state.uiSoundVolumeVal)) ? Number(state.uiSoundVolumeVal) : 50));
    el.uiSoundVolume.value = String(uiVol);
    el.uiSoundVolume.style.setProperty("--progress", uiVol + "%");
    if (el.uiSoundPercent) el.uiSoundPercent.textContent = uiVol + "%";
  }
  if (el.autoReadFollowCheck) el.autoReadFollowCheck.checked = state.listenMode === "chat";
  if (el.reportAutoAdvanceCheck) el.reportAutoAdvanceCheck.checked = state.reportAutoAdvance;
  if (el.scenicSubtitlesCheck) el.scenicSubtitlesCheck.checked = state.scenicSubtitles;
  el.cleanMdCheck.checked = cfg.cleanMarkdown !== false;
  el.skipCodeCheck.checked = cfg.skipCodeBlocks !== false;
  el.cacheCapSelect.value = String(cfg.maxCacheMb ?? 0);

  syncKeyHintsUI(cfg);
}

function applyConfigToUI(cfg, { silent = false, skipSceneSync = false } = {}) {
  if (!cfg) return;
  const resuming = setPlaybackConfig(cfg, { silent });

  const langPref = (cfg.language === "zh" || cfg.language === "en") ? cfg.language : "auto";
  const langChanged = setUiLangPreference(langPref);
  state.language = langPref;
  if (el.uiLanguageSelect && (!silent || el.settingsPanel.hidden)) {
    el.uiLanguageSelect.value = langPref;
  }

  if (cfg.theme === "light" || cfg.theme === "dark") {
    applyPaneTheme(cfg.theme, false);
  }

  state.listenMode = cfg.listenMode === "chat" ? "chat" : (cfg.listenMode === "report" ? "report" : (cfg.autoRead ? "chat" : "report"));
  state.reportAutoAdvance = Boolean(cfg.reportAutoAdvance);
  state.scenicSubtitles = Boolean(cfg.scenicSubtitles);
  state.stepControlMode = cfg.stepControlMode === "seek" ? "seek" : "reply";
  if (cfg.voiceGuideDismissed) state.voiceGuideDismissed = true;
  syncListenModeUI();

  el.engineTrigger.textContent = getEngineBadgeText(cfg);
  el.engineTrigger.classList.toggle("is-active", Boolean(el.engineMenu && !el.engineMenu.hidden));

  const rate = Number(cfg.rate || 1.0);
  if (cfg.provider === "local") {
    const curBaked = playback.currentIndex >= 0
      ? (playback.chunkBakedRates.get(playback.currentIndex) || rate || 1.0)
      : (rate || 1.0);
    el.audioEl.playbackRate = Math.max(0.6, Math.min(2.0, rate / curBaked));
  } else {
    el.audioEl.playbackRate = rate;
  }
  el.rateTrigger.textContent = (Number.isInteger(rate) ? rate.toFixed(1) : String(rate)) + "×";

  if (!skipSceneSync && sceneSaveTimer === null && sceneSaveInFlight === 0) {
    const savedScene = typeof cfg.scene === "string" && cfg.scene in SCENE_LABELS ? cfg.scene : "gemini";
    state.currentScene = savedScene;
    if (ROOMS[savedScene] || savedScene === "study") state.lastScenicScene = savedScene;
    const savedArt = typeof cfg.artwork === "string" && ARTWORKS[cfg.artwork]
      ? cfg.artwork
      : (savedScene === "study" ? "study_gemini" : (ARTWORKS[savedScene] ? savedScene : "gemini"));
    state.currentArtwork = savedArt;
    if (typeof cfg.wideDiptych === "boolean") {
      state.diptychSolo = cfg.wideDiptych ? "" : (getArtworkMeta(savedArt).side || "right");
    }
    if (typeof cfg.wideCustomDiptych === "boolean") state.customDiptychSolo = !cfg.wideCustomDiptych;
    const artRoom = getRoomForArtwork(savedArt);
    state.roomLastArtwork[artRoom.id] = savedArt;
    if (Number.isFinite(Number(cfg.snowAmount))) state.snowAmount = Number(cfg.snowAmount);
    if (typeof cfg.diptychLeft === "string" && DIPTYCH_LEFT_IDS.includes(cfg.diptychLeft)) {
      state.diptychLeft = cfg.diptychLeft;
    }
    if (typeof cfg.diptychRight === "string" && DIPTYCH_RIGHT_IDS.includes(cfg.diptychRight)) {
      state.diptychRight = cfg.diptychRight;
    }
    if (cfg.studyGeminiVariant === "crunch" || cfg.studyGeminiVariant === "glance" || cfg.studyGeminiVariant === "game") {
      state.studyGeminiVariant = cfg.studyGeminiVariant;
    }
    if (typeof cfg.customArtFile === "string") {
      state.customArtFile = cfg.customArtFile;
    }
    const savedVol = Number.isFinite(Number(cfg.sceneVolume)) ? Number(cfg.sceneVolume) : 20;
    state.sceneVolumeVal = Math.max(0, Math.min(100, savedVol));
    if (state.sceneVolumeVal > 0) state.lastNonZeroSceneVol = state.sceneVolumeVal;
    el.sceneVolume.value = String(state.sceneVolumeVal);

    state.layerScene = typeof cfg.layerScene === "string" ? cfg.layerScene : "";
    state.layerVolumeVal = Math.max(0, Math.min(100, Number.isFinite(Number(cfg.layerVolume)) ? Number(cfg.layerVolume) : 25));
    const savedUiVol = Number.isFinite(Number(cfg.uiSoundVolume)) ? Number(cfg.uiSoundVolume) : 50;
    state.uiSoundVolumeVal = Math.max(0, Math.min(100, savedUiVol));
    if (el.uiSoundVolume && (!silent || el.settingsPanel.hidden)) {
      el.uiSoundVolume.value = String(state.uiSoundVolumeVal);
      el.uiSoundVolume.style.setProperty("--progress", state.uiSoundVolumeVal + "%");
      if (el.uiSoundPercent) el.uiSoundPercent.textContent = state.uiSoundVolumeVal + "%";
    }
    state.companionActive = Boolean(cfg.companionActive);
    state.scenicMutedByUser = Boolean(cfg.scenicMuted);
    state.musicVolumeVal = Math.max(0, Math.min(100, Number.isFinite(Number(cfg.musicVolume)) ? Number(cfg.musicVolume) : 40));
    state.visualMode = cfg.visualMode === "minimal" ? "minimal" : "scene";
    state.readBackdrop = cfg.readBackdrop === "bokeh" ? "bokeh" : "paper";
    state.sceneMotion = cfg.sceneMotion !== false;
    state.crossWindowAmbient = cfg.crossWindowAmbient !== false;

    const wantSpace = cfg.activeSpace === "read" ? "read" : "scenic";
    const holdingSelection = Boolean(window.getSelection && window.getSelection().toString().trim());
    if (wantSpace !== state.lastSyncedSpace && (!silent || (!holdingSelection && el.selectionPopover.hidden && el.settingsPanel.hidden && !document.querySelector("dialog[open]")))) {
      state.lastSyncedSpace = wantSpace;
      state.space = wantSpace;
      if (wantSpace === "scenic") {
        if (!ROOMS[state.currentScene] && state.currentScene !== "study" && !state.customArtFile) {
          state.currentScene = getArtworkMeta(effectiveArtworkId()).audio || "gemini";
        }
        prefetchNeighborArts();
        if (typeof bumpScenicIdle === "function") bumpScenicIdle();
      } else {
        requestAnimationFrame(() => {
          if (typeof syncActiveLyricProgress === "function") {
            syncActiveLyricProgress({ forceScroll: true, smooth: false });
          }
        });
      }
    }
    updateSceneUI();
  }

  // Only overwrite Settings form inputs when Settings overlay is closed (prevents clobbering active edits)
  if (!silent || el.settingsPanel.hidden) {
    populateSettingsForm(cfg);
  }
  syncSettingsHeaderAndTabs(cfg);
  if (state.space === "read") state.voiceGuideTriggered = true;
  syncVoiceGuideBanner();

  if (langChanged || (typeof needsFullI18nRefresh === "function" && needsFullI18nRefresh())) {
    refreshLocalizedUI();
    if (typeof voiceWelcome !== "undefined" && voiceWelcome.open) { cancelVoicePreview(); renderWelcome(); }
  } else {
    syncPlayerUI();
  }
  return resuming;
}


function showSettings(open, targetProvider = "", saved = false) {
  if (open) {
    closeEngineMenu();
    closeSceneTree({ immediate: true });
    closeArtPlaque();
    closeStoryBooklet();
    closeSceneSheet();
    closeConvSheet();
    closeNotesSheet();
    closeSelectionPopover();
  }
  el.settingsPanel.hidden = !open;
  el.settingsBtn.classList.toggle("on", open);
  if (!open) {
    cancelVoicePreview();
    Object.values(voicePrefixes).forEach(forgetDraft);
    if (state.config) populateSettingsForm(state.config);
    if (typeof welcomeSettings !== "undefined" && welcomeSettings) {
      welcomeSettings = false;
      if (!saved && !sessionClosed()) openWelcome();
      else if (saved) { welcomeFromPrefs = false; welcomeFinish(false); }
      else state.choosingVoice = false;
    }
  }
  if (open) {
    syncSettingsHeaderAndTabs(state.config);
    const desired = targetProvider || (state.config ? (state.config.provider || "local") : "gemini");
    setEditingProvider(desired);
    const keyFocusMap = {
      gemini: [!state.config?.hasGeminiApiKey, el.geminiApiKeyInput],
      openai_compat: [!state.config?.hasOpenaiApiKey, el.openaiApiKeyInput],
      elevenlabs: [!state.config?.hasElevenlabsApiKey, el.elevenlabsApiKeyInput],
      bailian: [!state.config?.hasBailianApiKey, el.bailianApiKeyInput],
    };
    const focusEntry = targetProvider ? keyFocusMap[targetProvider] : null;
    if (focusEntry && focusEntry[0] && focusEntry[1]) {
      setTimeout(() => {
        if (!el.settingsPanel.hidden && state.editingProvider === targetProvider &&
            !document.querySelector("dialog[open]")) focusEntry[1].focus();
      }, 110);
    }
  }
}


function closeEngineMenu() {
  if (!el.engineMenu) return;
  el.engineMenu.hidden = true;
  if (el.engineMenuBackdrop) el.engineMenuBackdrop.hidden = true;
  if (el.engineTrigger) {
    el.engineTrigger.setAttribute("aria-expanded", "false");
    el.engineTrigger.classList.remove("is-active");
  }
}

function getReadyVoiceProviders(cfg) {
  const all = [
    { id: "gemini", label: "Gemini", ready: Boolean(cfg?.hasGeminiApiKey) },
    { id: "openai_compat", label: "OpenAI", ready: isOpenaiProviderReady(cfg) },
    { id: "elevenlabs", label: "11Labs", ready: Boolean(cfg?.hasElevenlabsApiKey) },
    { id: "bailian", label: localizeProviderShort("bailian"), ready: Boolean(cfg?.hasBailianApiKey) },
    { id: "local", label: localizeProviderShort("local"), ready: true },
  ];
  return all.filter((p) => p.ready);
}

async function applyVoiceStudioPatch(patch, toastMsg, { keepOpen = true } = {}) {
  try {
    const res = await callTool("vr_save_settings", patch);
    let resuming = false;
    if (res.config) {
      resuming = applyConfigToUI(res.config, { skipSceneSync: true });
      if (keepOpen && el.engineMenu && !el.engineMenu.hidden) {
        renderVoiceStudio(res.config.provider || state.voiceSheetProvider);
      }
    }
    if (resuming) {
      showToast(t("toastVoiceResuming", { msg: toastMsg }), "info", 1800);
    } else if (toastMsg) {
      showToast(toastMsg, "info", 1500);
    }
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}

function renderVoiceStudio(activeTabProvider) {
  const cfg = state.config || {};
  const readyProviders = getReadyVoiceProviders(cfg);
  const curProvider = cfg.provider || "local";
  let viewProvider = activeTabProvider || state.voiceSheetProvider || curProvider;
  if (!readyProviders.some((p) => p.id === viewProvider)) {
    viewProvider = readyProviders[0]?.id || "local";
  }
  state.voiceSheetProvider = viewProvider;

  if (el.voiceSheetStatus) {
    el.voiceSheetStatus.textContent = viewProvider === curProvider ? getEngineBadgeText(cfg)
      : (isEn() ? "Select a voice to switch" : "选中声音后切换");
  }
  if (el.voiceAutoReadSwitch) {
    el.voiceAutoReadSwitch.checked = state.listenMode === "chat";
  }

  // 1) Ready Engine Tabs
  if (el.voiceEngineTabs) {
    el.voiceEngineTabs.replaceChildren();
    el.voiceEngineTabs.hidden = readyProviders.length <= 1;
    for (const p of readyProviders) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.className = "voice-eng-tab" + (p.id === viewProvider ? " is-on" : "");
      btn.setAttribute("aria-selected", String(p.id === viewProvider));
      btn.textContent = p.label;
      btn.addEventListener("click", () => {
        state.voiceSheetProvider = p.id;
        renderVoiceStudio(p.id);
      });
      el.voiceEngineTabs.appendChild(btn);
    }
  }

  // 2) Engine-Specific Model / Style Sub-Controls
  if (el.voiceSubControls) {
    el.voiceSubControls.replaceChildren();
    const makeChip = (label, isOn, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "voice-sub-chip" + (isOn ? " is-on" : "");
      b.textContent = label;
      b.addEventListener("click", onClick);
      return b;
    };

    if (viewProvider === "gemini") {
      const curModel = (cfg.geminiCustomModel || cfg.geminiModel || "gemini-3.8-flash-tts").toLowerCase();
      const curStyle = cfg.geminiStyle || "";
      const modGrp = document.createElement("div");
      modGrp.className = "voice-sub-group";
      if (cfg.geminiCustomModel) {
        const tag = document.createElement("span");
        tag.className = "voice-sub-tag";
        tag.textContent = t("modelPrefix", { model: cfg.geminiCustomModel });
        modGrp.appendChild(tag);
      } else {
        modGrp.append(
          makeChip("3.8 Flash", curProvider === "gemini" && !curModel.includes("lite"), () =>
            applyVoiceStudioPatch({ provider: "gemini", geminiModel: "gemini-3.8-flash-tts" }, t("toastVoiceSwitched", { label: "Gemini 3.8 Flash" }))
          ),
          makeChip("3.8 Lite", curProvider === "gemini" && curModel.includes("lite"), () =>
            applyVoiceStudioPatch({ provider: "gemini", geminiModel: "gemini-3.8-flash-lite-tts" }, t("toastVoiceSwitched", { label: "Gemini 3.8 Lite" }))
          )
        );
      }
      const styGrp = document.createElement("div");
      styGrp.className = "voice-sub-group";
      const shortStyles = [
        { id: "", label: t("voiceStyleNatural") },
        { id: "warm_night", label: t("voiceStyleNight") },
        { id: "crisp_study", label: t("voiceStyleStudy") },
        { id: "podcast", label: t("voiceStylePodcast") },
      ];
      for (const s of shortStyles) {
        styGrp.appendChild(
          makeChip(s.label, curProvider === "gemini" && curStyle === s.id, () =>
            applyVoiceStudioPatch({ provider: "gemini", geminiStyle: s.id }, t("toastStyleSwitched", { label: s.label }))
          )
        );
      }
      el.voiceSubControls.append(modGrp, styGrp);
      el.voiceSubControls.hidden = false;
    } else if (viewProvider === "openai_compat") {
      const base = (cfg.openaiBaseUrl || "").toLowerCase();
      const isOfficial = !base || base.includes("api.openai.com");
      const curModel = (cfg.openaiModel || "gpt-realtime-2.1-mini").toLowerCase();
      if (isOfficial) {
        const modGrp = document.createElement("div");
        modGrp.className = "voice-sub-group";
        modGrp.append(
          makeChip("2.1 Mini", curProvider === "openai_compat" && curModel.includes("mini"), () =>
            applyVoiceStudioPatch({ provider: "openai_compat", openaiModel: "gpt-realtime-2.1-mini", openaiPreset: "openai" }, t("toastVoiceSwitched", { label: "OpenAI 2.1 Mini" }))
          ),
          makeChip(t("openaiProChip"), curProvider === "openai_compat" && !curModel.includes("mini"), () =>
            applyVoiceStudioPatch({ provider: "openai_compat", openaiModel: "gpt-realtime-2.1", openaiPreset: "openai-realtime-pro" }, t("toastVoiceSwitched", { label: `OpenAI ${t("openaiProChip")}` }))
          )
        );
        el.voiceSubControls.appendChild(modGrp);
        el.voiceSubControls.hidden = false;
      } else {
        const tag = document.createElement("span");
        tag.className = "voice-sub-tag";
        tag.textContent = t("localCustomEndpoint", { model: cfg.openaiModel || "tts" });
        el.voiceSubControls.appendChild(tag);
        el.voiceSubControls.hidden = false;
      }
    } else if (viewProvider === "bailian") {
      const curModel = (cfg.bailianModel || "qwen-audio-3.1-tts-flash").toLowerCase();
      const modGrp = document.createElement("div");
      modGrp.className = "voice-sub-group";
      modGrp.append(
        makeChip("3.1 Flash", curProvider === "bailian" && !curModel.includes("plus"), () =>
          applyVoiceStudioPatch({ provider: "bailian", bailianModel: "qwen-audio-3.1-tts-flash" }, t("toastVoiceSwitched", { label: `${localizeProviderShort("bailian")} 3.1 Flash` }))
        ),
        makeChip("3.1 Plus", curProvider === "bailian" && curModel.includes("plus"), () =>
          applyVoiceStudioPatch({ provider: "bailian", bailianModel: "qwen-audio-3.1-tts-plus" }, t("toastVoiceSwitched", { label: `${localizeProviderShort("bailian")} 3.1 Plus` }))
        )
      );
      el.voiceSubControls.appendChild(modGrp);
      el.voiceSubControls.hidden = false;
    } else {
      el.voiceSubControls.hidden = true;
    }
  }

  // 3) Curated Voice List for Active Engine Tab
  if (el.engineMenuList) {
    const keepListFocus = el.engineMenuList.contains(document.activeElement);
    el.engineMenuList.replaceChildren();
    let voiceCatalog = [];
    let selectedVoiceId = "";
    let buildPatch = (id) => ({ provider: viewProvider });

    if (viewProvider === "gemini") {
      voiceCatalog = state.catalogs.geminiVoices || [];
      selectedVoiceId = curProvider === "gemini" ? (cfg.geminiVoice || "Aoede") : "";
      buildPatch = (id) => ({ provider: "gemini", geminiVoice: id });
    } else if (viewProvider === "openai_compat") {
      voiceCatalog = state.catalogs.openaiVoices || [];
      selectedVoiceId = curProvider === "openai_compat" ? (cfg.openaiVoice || "marin") : "";
      buildPatch = (id) => ({ provider: "openai_compat", openaiVoice: id });
    } else if (viewProvider === "elevenlabs") {
      voiceCatalog = state.catalogs.elevenlabsVoices || [];
      selectedVoiceId = curProvider === "elevenlabs" ? (cfg.elevenlabsVoice || "") : "";
      buildPatch = (id) => ({ provider: "elevenlabs", elevenlabsVoice: id, elevenlabsCustomVoice: "" });
    } else if (viewProvider === "bailian") {
      voiceCatalog = state.catalogs.bailianVoices || [];
      selectedVoiceId = curProvider === "bailian" ? (cfg.bailianVoice || "longanlingxin_v3.1") : "";
      buildPatch = (id) => ({ provider: "bailian", bailianVoice: id, bailianCustomVoice: "" });
    } else {
      voiceCatalog = state.catalogs.localVoices || [];
      selectedVoiceId = curProvider === "local" ? (cfg.localVoice ?? "auto") : "";
      buildPatch = (id) => ({ provider: "local", localVoice: id });
    }

    for (const v of voiceCatalog) {
      const { name, desc } = splitVoiceLabel(localizeCatalogLabel(v), v.id);
      const isSelected = Boolean(curProvider === viewProvider && v.id === selectedVoiceId);
      const row = document.createElement("button");
      row.type = "button";
      row.role = "option";
      row.tabIndex = isSelected || (viewProvider !== curProvider && v === voiceCatalog[0]) ? 0 : -1;
      row.setAttribute("aria-label", desc ? name + " · " + desc : name);
      row.setAttribute("aria-selected", String(isSelected));
      row.className = "voice-item" + (isSelected ? " is-selected" : "");

      const left = document.createElement("span");
      left.className = "voice-item-left";
      const chk = document.createElement("span");
      chk.className = "voice-item-check";
      chk.textContent = isSelected ? "✓" : "";
      const nm = document.createElement("span");
      nm.className = "voice-item-name";
      nm.textContent = name;
      left.append(chk, nm);

      const ds = document.createElement("span");
      ds.className = "voice-item-desc";
      ds.textContent = desc;

      row.append(left, ds);
      row.addEventListener("click", () => {
        if (isSelected) return;
        applyVoiceStudioPatch(buildPatch(v.id), t("toastVoicePicked", { name }), { keepOpen: true });
      });
      el.engineMenuList.appendChild(row);
    }
    const focusRow = el.engineMenuList.querySelector('.voice-item[tabindex="0"]') ||
      el.engineMenuList.querySelector(".voice-item");
    if (focusRow) {
      focusRow.tabIndex = 0;
      if (keepListFocus) focusRow.focus();
    }

    // Gentle unlock prompt ONLY if no cloud engine is configured yet
    if (readyProviders.length === 1 && readyProviders[0].id === "local") {
      const unlockBtn = document.createElement("button");
      unlockBtn.type = "button";
      unlockBtn.className = "voice-unlock-hint";
      unlockBtn.textContent = t("unlockCloudVoices");
      unlockBtn.addEventListener("click", () => {
        closeEngineMenu();
        showSettings(true, isEn() ? "gemini" : "bailian");
      });
      el.engineMenuList.appendChild(unlockBtn);
    }
  }
}

// ── Non-blocking First-Use Voice Onboarding Ribbon (3-Beat Product Logic) ──
// Scenario A (env key on fresh install): 1-click enable delight on open.
// Scenario B (blank keyless install): quiet in Scenic; nudges gently on first Read or Play.
// Scenario C (dismissed or any cloud key ready): permanently silent.

function detectReadyEnvVoiceGuide(cfg) {
  if (!cfg || cfg.hasSavedConfig || cfg.voiceGuideDismissed || state.voiceGuideDismissed) return null;
  if ((cfg.provider || "local") !== "local") return null;
  const order = isEn()
    ? [
        ["gemini", "geminiKeySource", "Gemini 3.8 TTS", "Gemini"],
        ["openai_compat", "openaiKeySource", "OpenAI Realtime 2.1", "OpenAI"],
        ["elevenlabs", "elevenlabsKeySource", "ElevenLabs", "11Labs"],
        ["bailian", "bailianKeySource", "Alibaba Bailian", "Bailian"],
      ]
    : [
        ["bailian", "bailianKeySource", "阿里云百炼 Qwen 3.1", "百炼"],
        ["gemini", "geminiKeySource", "Gemini 3.8 TTS", "Gemini"],
        ["openai_compat", "openaiKeySource", "OpenAI Realtime 2.1", "OpenAI"],
        ["elevenlabs", "elevenlabsKeySource", "ElevenLabs", "11Labs"],
      ];
  for (const [provider, srcKey, name, shortName] of order) {
    const src = String(cfg[srcKey] || "");
    if (src.startsWith("env:")) {
      return { mode: "env", provider, envVar: src.slice(4), name, shortName };
    }
  }
  return null;
}

function isBlankLocalUser(cfg) {
  if (!cfg || cfg.voiceGuideDismissed || state.voiceGuideDismissed) return false;
  if ((cfg.provider || "local") !== "local") return false;
  if (
    cfg.hasGeminiApiKey ||
    cfg.hasOpenaiApiKey ||
    cfg.hasElevenlabsApiKey ||
    cfg.hasBailianApiKey ||
    isOpenaiProviderReady(cfg)
  ) {
    return false;
  }
  return true;
}

function syncVoiceGuideBanner() {
  if (!el.voiceGuideBanner || !el.voiceGuideText || !el.voiceGuideActionBtn) return;
  const cfg = state.config;
  if (!cfg || cfg.voiceGuideDismissed || state.voiceGuideDismissed) {
    state.voiceGuideEnvTarget = null;
    el.voiceGuideBanner.hidden = true;
    return;
  }
  const envTarget = detectReadyEnvVoiceGuide(cfg);
  if (envTarget) {
    state.voiceGuideEnvTarget = envTarget;
    el.voiceGuideText.textContent = t("voiceGuideEnvText", {
      envVar: envTarget.envVar,
      name: envTarget.name,
    });
    el.voiceGuideActionBtn.textContent = t("voiceGuideEnvCta", { short: envTarget.shortName });
    el.voiceGuideBanner.hidden = false;
    return;
  }
  state.voiceGuideEnvTarget = null;
  if (state.voiceGuideTriggered && isBlankLocalUser(cfg)) {
    el.voiceGuideText.textContent = t("voiceGuideBlankText");
    el.voiceGuideActionBtn.textContent = t("voiceGuideBlankCta");
    el.voiceGuideBanner.hidden = false;
    return;
  }
  el.voiceGuideBanner.hidden = true;
}

function triggerVoiceOnboardingHint() {
  if (state.voiceGuideDismissed) return;
  state.voiceGuideTriggered = true;
  syncVoiceGuideBanner();
}

function dismissVoiceGuide({ persist = true } = {}) {
  state.voiceGuideDismissed = true;
  state.voiceGuideEnvTarget = null;
  if (el.voiceGuideBanner) el.voiceGuideBanner.hidden = true;
  if (state.config) state.config.voiceGuideDismissed = true;
  if (persist) {
    callTool("vr_save_settings", { voiceGuideDismissed: true }).catch(() => {});
  }
}

if (el.voiceGuideCloseBtn) {
  el.voiceGuideCloseBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    dismissVoiceGuide({ persist: true });
  });
}

if (el.voiceGuideActionBtn) {
  el.voiceGuideActionBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const envTarget = state.voiceGuideEnvTarget;
    if (envTarget && envTarget.mode === "env") {
      dismissVoiceGuide({ persist: false });
      applyVoiceStudioPatch(
        { provider: envTarget.provider, voiceGuideDismissed: true },
        t("toastVoiceGuideEnabled", { name: envTarget.name }),
        { keepOpen: false }
      );
      return;
    }
    dismissVoiceGuide({ persist: true });
    showSettings(true, "local");
  });
}

el.engineMenuList?.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  const rows = Array.from(el.engineMenuList.querySelectorAll(".voice-item"));
  const index = rows.indexOf(event.target);
  if (index < 0) return;
  const next = { ArrowUp: Math.max(0, index - 1), ArrowDown: Math.min(rows.length - 1, index + 1),
    Home: 0, End: rows.length - 1 }[event.key];
  if (!Number.isInteger(next)) return;
  event.preventDefault();
  event.stopPropagation();
  rows[index].tabIndex = -1;
  rows[next].tabIndex = 0;
  rows[next].focus();
});

function openEngineMenu() {
  if (!el.engineMenu || !el.engineMenuList) {
    showSettings(true);
    return;
  }
  closeSceneTree({ immediate: true });
  closeArtPlaque();
  closeSceneSheet();
  closeConvSheet();
  closeNotesSheet();
  closeSelectionPopover();
  state.voiceSheetProvider = state.config?.provider || "local";
  renderVoiceStudio(state.voiceSheetProvider);
  if (el.engineMenuBackdrop) el.engineMenuBackdrop.hidden = false;
  el.engineMenu.hidden = false;
  el.engineTrigger.setAttribute("aria-expanded", "true");
  el.engineTrigger.classList.add("is-active");
}

el.engineTrigger.addEventListener("click", () => {
  if (el.engineMenu && !el.engineMenu.hidden) {
    closeEngineMenu();
  } else {
    openEngineMenu();
  }
});

if (el.engineMenuBackdrop) {
  el.engineMenuBackdrop.addEventListener("click", closeEngineMenu);
}
if (el.engineMenuSettingsBtn) {
  el.engineMenuSettingsBtn.addEventListener("click", () => {
    const tab = state.voiceSheetProvider || state.config?.provider || "gemini";
    closeEngineMenu();
    showSettings(true, tab);
  });
}
if (el.voiceAutoReadSwitch) {
  el.voiceAutoReadSwitch.addEventListener("change", () => toggleListenMode());
}


// Multi-Engine Settings Wiring
el.providerTabs.querySelectorAll(".provider-tab").forEach((btn) => {
  btn.addEventListener("click", () => setEditingProvider(btn.dataset.provider));
});

for (const prefix of Object.values(voicePrefixes)) {
  const key = el[prefix + "ApiKeyInput"];
  if (!key) continue;
  key.addEventListener("input", () => keyDrafts.set(prefix, draftEndpoint(prefix)));
  const base = el[prefix + "BaseUrlInput"];
  const discardIfMoved = () => {
    if (keyDrafts.get(prefix) !== draftEndpoint(prefix)) forgetDraft(prefix);
    syncKeyHintsUI(state.config);
  };
  base?.addEventListener("input", discardIfMoved);
  base?.addEventListener("change", discardIfMoved);
}
el.settingsPanel.addEventListener("input", cancelVoicePreview);
el.settingsPanel.addEventListener("change", cancelVoicePreview);
el.bailianModelSelect.addEventListener("change", syncVoiceBenefits);

el.openaiPresetSelect.addEventListener("change", () => {
  forgetDraft("openai");
  cancelVoicePreview();
  const preset = (state.catalogs.openaiPresets || []).find((p) => p.id === el.openaiPresetSelect.value);
  if (!preset) return syncVoiceBenefits();
  const isCustomOrLocal = ["kokoro-local", "mlx-audio", "custom"].includes(preset.id);
  if (el.openaiAdvancedDetails) el.openaiAdvancedDetails.open = isCustomOrLocal;
  if (preset.baseUrl) el.openaiBaseUrlInput.value = preset.baseUrl;
  syncKeyHintsUI(state.config);
  if (preset.id === "custom") return;
  if (preset.model) el.openaiModelInput.value = preset.model;
  if (preset.voice) {
    el.openaiVoiceInput.value = preset.voice;
    syncOpenaiVoiceDropdown(preset.voice);
  }
});

if (el.openaiVoiceSelect) {
  el.openaiVoiceSelect.addEventListener("change", () => {
    const val = el.openaiVoiceSelect.value;
    if (val === "__custom__") {
      if (el.openaiAdvancedDetails) el.openaiAdvancedDetails.open = true;
      if (el.openaiVoiceInput) el.openaiVoiceInput.focus();
    } else if (val) {
      el.openaiVoiceInput.value = val;
    }
  });
}
if (el.openaiVoiceInput) {
  el.openaiVoiceInput.addEventListener("input", () => {
    syncOpenaiVoiceDropdown(el.openaiVoiceInput.value);
  });
}

function wireSecretToggle(inputEl, btnEl) {
  btnEl.addEventListener("click", () => {
    const isPwd = inputEl.type === "password";
    inputEl.type = isPwd ? "text" : "password";
    btnEl.textContent = isPwd ? t("hide") : t("show");
  });
}
if (el.uiLanguageSelect) {
  el.uiLanguageSelect.addEventListener("change", () => {
    const nextLang = el.uiLanguageSelect.value || "auto";
    state.language = nextLang;
    setUiLangPreference(nextLang);
    refreshLocalizedUI();
    callTool("vr_save_settings", { language: nextLang }).then((res) => {
      if (res?.config) applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
    }).catch(() => {});
  });
}
if (el.geminiApiKeyInput && el.toggleGeminiKeyBtn) {
  wireSecretToggle(el.geminiApiKeyInput, el.toggleGeminiKeyBtn);
}
if (el.elevenlabsApiKeyInput && el.toggleElevenlabsKeyBtn) {
  wireSecretToggle(el.elevenlabsApiKeyInput, el.toggleElevenlabsKeyBtn);
}
wireSecretToggle(el.bailianApiKeyInput, el.toggleBailianKeyBtn);
wireSecretToggle(el.openaiApiKeyInput, el.toggleOpenaiKeyBtn);

function collectSettingsPatch() {
  const patch = {
    provider: state.editingProvider,
    customArtDir: el.customArtDirInput ? el.customArtDirInput.value.trim() : "",
    musicDir: el.musicDirInput.value.trim(),
    notesMirrorDir: el.notesMirrorDirInput.value.trim(),
    exportDir: el.exportDirInput.value.trim(),
    stepControlMode: el.stepControlModeSelect ? el.stepControlModeSelect.value : state.stepControlMode,
    uiSoundVolume: el.uiSoundVolume ? Math.max(0, Math.min(100, Number(el.uiSoundVolume.value))) : (state.uiSoundVolumeVal ?? 50),
    language: el.uiLanguageSelect ? el.uiLanguageSelect.value : state.language,
    listenMode: el.autoReadFollowCheck ? (el.autoReadFollowCheck.checked ? "chat" : "report") : state.listenMode,
    autoRead: el.autoReadFollowCheck ? el.autoReadFollowCheck.checked : (state.listenMode === "chat"),
    reportAutoAdvance: el.reportAutoAdvanceCheck ? el.reportAutoAdvanceCheck.checked : state.reportAutoAdvance,
    scenicSubtitles: el.scenicSubtitlesCheck ? el.scenicSubtitlesCheck.checked : state.scenicSubtitles,
    cleanMarkdown: el.cleanMdCheck.checked,
    skipCodeBlocks: el.skipCodeCheck.checked,
    maxCacheMb: Number(el.cacheCapSelect.value || 0),
  };
  const prefix = voicePrefixes[patch.provider];
  if (prefix === "gemini") {
    Object.assign(patch, {
      geminiModel: el.geminiModelSelect ? el.geminiModelSelect.value : "gemini-3.8-flash-tts",
      geminiCustomModel: el.geminiCustomModelInput ? el.geminiCustomModelInput.value.trim() : "",
      geminiVoice: el.geminiVoiceSelect ? el.geminiVoiceSelect.value : "Aoede",
      geminiStyle: el.geminiStyleSelect ? el.geminiStyleSelect.value : "",
    });
  } else if (prefix === "elevenlabs") {
    Object.assign(patch, {
      elevenlabsModel: el.elevenlabsModelSelect ? el.elevenlabsModelSelect.value : "eleven_flash_v2_5",
      elevenlabsVoice: el.elevenlabsVoiceSelect ? el.elevenlabsVoiceSelect.value : "21m00Tcm4TlvDq8ikWAM",
      elevenlabsCustomVoice: el.elevenlabsCustomVoiceInput ? el.elevenlabsCustomVoiceInput.value.trim() : "",
    });
  } else if (prefix === "local") {
    Object.assign(patch, {
      localVoice: el.localVoiceSelect.value,
    });
  } else if (prefix === "bailian") {
    Object.assign(patch, {
      bailianModel: el.bailianModelSelect.value,
      bailianVoice: el.bailianVoiceSelect.value,
      bailianCustomVoice: el.bailianCustomVoiceInput.value.trim(),
      bailianLanguageHint: el.bailianLangSelect.value,
      bailianBaseUrl: el.bailianBaseUrlInput.value.trim(),
    });
  } else if (prefix === "openai") {
    Object.assign(patch, {
      openaiPreset: el.openaiPresetSelect.value,
      openaiBaseUrl: el.openaiBaseUrlInput.value.trim(),
      openaiModel: el.openaiModelInput.value.trim(),
      openaiVoice: (el.openaiVoiceSelect && el.openaiVoiceSelect.value && el.openaiVoiceSelect.value !== "__custom__"
        ? el.openaiVoiceSelect.value
        : el.openaiVoiceInput.value.trim()),
    });
  }
  const key = currentDraft(prefix);
  if (key) {
    // A second panel may have updated the saved endpoint since this panel opened.
    patch[prefix + "ApiKey"] = key;
    patch[prefix + "BaseUrl"] = draftEndpoint(prefix);
  }
  if (patch.provider !== "local") patch.voiceGuideDismissed = true;
  return patch;
}

el.saveBtn.addEventListener("click", async () => {
  cancelVoicePreview();
  el.saveBtn.disabled = true;
  try {
    const patch = collectSettingsPatch();
    const firstSetup = typeof welcomeSettings !== "undefined" && welcomeSettings;
    if (firstSetup) patch.voiceGuideDismissed = true;
    if (firstSetup && patch.provider !== "local") {
      const provider = patch.provider;
      const prefix = voicePrefixes[provider];
      const ready = getReadyVoiceProviders(state.config).some(item => item.id === provider);
      const customLocal = provider === "openai_compat" && isOpenaiProviderReady({openaiBaseUrl: patch.openaiBaseUrl});
      if (!patch[prefix + "ApiKey"] && !(ready && sameVoiceService(prefix, state.config)) && !customLocal) {
        showToast(isEn() ? "Enter your API key or choose Local." : "请填写 API 密钥，或先选本机语音。","info",3600);
        el[prefix + "ApiKeyInput"]?.focus();
        return;
      }
    }
    const res = await callTool("vr_save_settings", patch);
    Object.values(voicePrefixes).forEach(forgetDraft);
    if (res.config) applyConfigToUI(res.config);
    if (res.localArt) {
      state.localArt = res.localArt;
      resetGalleryCache();
      if (state.customArtFile && !(res.localArt.artworks || []).some((a) => a.name === state.customArtFile)) {
        state.customArtFile = "";
      }
      updateCustomArtUI();
      syncScenicFocusUI();
    }
    if (res.localMusic) { state.localMusic = res.localMusic; updateMusicUI(); }
    showToast(t("toastSettingsSaved"), "info", 1500);
    showSettings(false, "", true);
    pollState(true, true);
  } catch (err) {
    showToast(String(err.message || err), "error");
  } finally {
    el.saveBtn.disabled = false;
  }
});

// A late reply must not start playback in a different settings session.
function resetPreviewButton() {
  if (!previewPending && el.previewAudioEl.paused) el.testBtn.textContent = t("testVoice");
}
for (const event of ["ended", "pause", "error"]) {
  el.previewAudioEl.addEventListener(event, resetPreviewButton);
}

el.testBtn.addEventListener("click", async () => {
  if (previewPending || !el.previewAudioEl.paused) {
    cancelVoicePreview();
    return;
  }
  const generation = ++previewGeneration;
  const epoch = state.sleepEpoch;
  const p = state.editingProvider;
  const current = () => generation === previewGeneration && epoch === state.sleepEpoch &&
    !el.settingsPanel.hidden && p === state.editingProvider;
  previewPending = true;
  el.testBtn.textContent = t("testingVoice");
  try {
    const args = { provider: p, rate: Number(state.config?.rate || 1.0) };
    const key = currentDraft(voicePrefixes[p]);
    if (key) {
      args.apiKey = key;
      args.baseUrl = draftEndpoint(voicePrefixes[p]);
    }
    if (p === "gemini") {
      args.model = el.geminiModelSelect ? el.geminiModelSelect.value : "gemini-3.8-flash-tts";
      args.customModel = el.geminiCustomModelInput ? el.geminiCustomModelInput.value.trim() : "";
      args.voice = el.geminiVoiceSelect ? el.geminiVoiceSelect.value : "Aoede";
      args.style = el.geminiStyleSelect ? el.geminiStyleSelect.value : "";
    } else if (p === "elevenlabs") {
      args.model = el.elevenlabsModelSelect ? el.elevenlabsModelSelect.value : "eleven_flash_v2_5";
      args.voice = el.elevenlabsVoiceSelect ? el.elevenlabsVoiceSelect.value : "21m00Tcm4TlvDq8ikWAM";
      args.customVoice = el.elevenlabsCustomVoiceInput ? el.elevenlabsCustomVoiceInput.value.trim() : "";
    } else if (p === "bailian") {
      args.model = el.bailianModelSelect.value;
      args.voice = el.bailianVoiceSelect.value;
      args.customVoice = el.bailianCustomVoiceInput.value.trim();
      args.languageHint = el.bailianLangSelect.value;
      args.baseUrl = el.bailianBaseUrlInput.value.trim();
    } else if (p === "openai_compat") {
      args.model = el.openaiModelInput.value.trim();
      args.voice = (el.openaiVoiceSelect && el.openaiVoiceSelect.value !== "__custom__"
        ? el.openaiVoiceSelect.value
        : el.openaiVoiceInput.value.trim());
      args.baseUrl = el.openaiBaseUrlInput.value.trim();
    } else {
      args.voice = el.localVoiceSelect.value;
    }
    args.uiLanguage = getUiLang();

    const res = await callTool("vr_test_connection", args);
    if (!current()) return;
    const audio = el.previewAudioEl;
    audio.src = res.audioDataUri;
    audio.playbackRate = p === "local" ? 1.0 : Number(state.config?.rate || 1.0);
    try {
      await audio.play();
      if (audio.paused) throw new Error();
    } catch {
      throw new Error(t("previewPlaybackError"));
    }
    if (!current()) return;
    el.testBtn.textContent = t("stopTestVoice");
    showToast(t("toastPreviewOkSaveHint", { ms: res.latencyMs || 0 }), "info", 2600);
  } catch (err) {
    if (!current()) return;
    cancelVoicePreview();
    showToast(String(err.message || err), "error");
  } finally {
    if (generation === previewGeneration) previewPending = false;
  }
});

if (el.clearGeminiKeyBtn) {
  el.clearGeminiKeyBtn.addEventListener("click", async () => {
    cancelVoicePreview();
    try {
      const res = await callTool("vr_save_settings", { clearGeminiApiKey: true });
      forgetDraft("gemini");
      if (el.geminiApiKeyInput) el.geminiApiKeyInput.value = "";
      if (res.config) {
        applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
        syncKeyHintsUI(res.config);
        syncSettingsHeaderAndTabs(res.config);
      }
      showToast(t("toastKeyCleared", { name: "Gemini" }), "info", 1600);
    } catch (err) {
      showToast(String(err.message || err), "error");
    }
  });
}

if (el.clearElevenlabsKeyBtn) {
  el.clearElevenlabsKeyBtn.addEventListener("click", async () => {
    cancelVoicePreview();
    try {
      const res = await callTool("vr_save_settings", { clearElevenlabsApiKey: true });
      forgetDraft("elevenlabs");
      if (el.elevenlabsApiKeyInput) el.elevenlabsApiKeyInput.value = "";
      if (res.config) {
        applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
        syncKeyHintsUI(res.config);
        syncSettingsHeaderAndTabs(res.config);
      }
      showToast(t("toastKeyCleared", { name: "ElevenLabs" }), "info", 1600);
    } catch (err) {
      showToast(String(err.message || err), "error");
    }
  });
}

el.clearBailianKeyBtn.addEventListener("click", async () => {
  cancelVoicePreview();
  try {
    const res = await callTool("vr_save_settings", { clearBailianApiKey: true });
    forgetDraft("bailian");
    el.bailianApiKeyInput.value = "";
    if (res.config) {
      applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
      syncKeyHintsUI(res.config);
      syncSettingsHeaderAndTabs(res.config);
    }
    showToast(t("toastKeyCleared", { name: localizeProviderShort("bailian") }), "info", 1600);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
});

el.clearOpenaiKeyBtn.addEventListener("click", async () => {
  cancelVoicePreview();
  try {
    const res = await callTool("vr_save_settings", { clearOpenaiApiKey: true });
    forgetDraft("openai");
    el.openaiApiKeyInput.value = "";
    if (res.config) {
      applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
      syncKeyHintsUI(res.config);
      syncSettingsHeaderAndTabs(res.config);
    }
    showToast(t("toastKeyCleared", { name: "OpenAI" }), "info", 1600);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
});

async function runCacheClean(olderThanDays = null) {
  try {
    const res = await callTool("vr_clear_cache", olderThanDays ? { olderThanDays } : {});
    if (res.cache) updateCacheDisplay(res.cache);
    showToast(t("toastCacheCleanedResult", { files: res.removedFiles || 0, mb: res.freedMb || 0 }), "info", 2200);
    pollState(true, true);
  } catch (err) {
    showToast(String(err.message || err), "error");
  }
}
el.prune30Btn.addEventListener("click", () => runCacheClean(30));
el.prune7Btn.addEventListener("click", () => runCacheClean(7));
el.clearAllCacheBtn.addEventListener("click", () => runCacheClean(null));
el.cacheCapSelect.addEventListener("change", async () => {
  try {
    const res = await callTool("vr_save_settings", { maxCacheMb: Number(el.cacheCapSelect.value || 0) });
    if (res.config) applyConfigToUI(res.config, { silent: true, skipSceneSync: true });
  } catch {}
});
if (el.uiSoundVolume) {
  el.uiSoundVolume.addEventListener("input", () => {
    const val = Math.max(0, Math.min(100, Number(el.uiSoundVolume.value || 0)));
    state.uiSoundVolumeVal = val;
    el.uiSoundVolume.style.setProperty("--progress", val + "%");
    if (el.uiSoundPercent) el.uiSoundPercent.textContent = val + "%";
  });
  el.uiSoundVolume.addEventListener("change", () => {
    const val = Math.max(0, Math.min(100, Number(el.uiSoundVolume.value || 0)));
    state.uiSoundVolumeVal = val;
    if (val > 0 && typeof playTactileSound === "function") playTactileSound("tap", { forceGesture: true });
    if (typeof persistSceneSettings === "function") persistSceneSettings();
  });
}
