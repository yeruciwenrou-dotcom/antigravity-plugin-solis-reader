// Shared application state, constants, and DOM bindings.
const { App, applyDocumentTheme, applyHostFonts } = __MCP_SDK__;
const app = new App(
  { name: "solis-reader", version: typeof APP_VERSION === "string" ? APP_VERSION : "0.0.0" },
  {},
  { autoResize: false }
);
const INSTANCE_ID = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
  ? crypto.randomUUID()
  : ("vr-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10));

const SVG_PLAY = `<svg class="ico-fill" viewBox="0 0 24 24"><polygon points="7.5 4.2 19.8 12 7.5 19.8 7.5 4.2"/></svg>`;
const SVG_PAUSE = `<svg class="ico-fill" viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/></svg>`;
const SVG_MOON = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>`;
const SVG_SUN = `<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>`;
const SVG_BOKEH = `<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.4"/><path d="m21 15-4.8-4.8a1.2 1.2 0 0 0-1.7 0L6 19"/>`;
const SVG_VOL_ON = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>`;
const SVG_VOL_OFF = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`;

const SCENE_LABELS = {
  "": "无声景",
  "train": "雪夜慢车",
  "rain": "雨夜窗边",
  "fireplace": "深夜篝火",
  "vinyl": "黑胶夜话",
  "salt": "盐海夜航",
  "gemini": "七千年后",
  "study": "灯下书房",
  "pad": "廊灯吉他",
};
const RATES = [0.8, 1.0, 1.25, 1.5, 1.75];

const el = {
  appRoot: document.getElementById("appRoot"),
  sceneArtLayer: document.getElementById("sceneArtLayer"),
  sceneVisualStage: document.getElementById("sceneVisualStage"),
  sceneSinglePanel: document.getElementById("sceneSinglePanel"),
  sceneImgA: document.getElementById("sceneImgA"),
  sceneImgB: document.getElementById("sceneImgB"),
  sceneMotionCanvas: document.getElementById("sceneMotionCanvas"),
  sceneDiptychWrap: document.getElementById("sceneDiptychWrap"),
  diptychLeftPanel: document.getElementById("diptychLeftPanel"),
  diptychLeftImg: document.getElementById("diptychLeftImg"),
  diptychLeftCanvas: document.getElementById("diptychLeftCanvas"),
  diptychRightPanel: document.getElementById("diptychRightPanel"),
  diptychRightImg: document.getElementById("diptychRightImg"),
  diptychRightCanvas: document.getElementById("diptychRightCanvas"),
  sceneFinaleStage: document.getElementById("sceneFinaleStage"),
  auraCanvas: document.getElementById("auraCanvas"),

  stopEverywhere: document.getElementById("stopEverywhere"),
  sessionCurtain: document.getElementById("sessionCurtain"),
  sessionTitle: document.getElementById("sessionTitle"),
  sessionReturn: document.getElementById("sessionReturn"),
  spaceTabs: document.getElementById("spaceTabs"),
  spaceReadBtn: document.getElementById("spaceReadBtn"),
  spaceScenicBtn: document.getElementById("spaceScenicBtn"),
  topbarSpacer: document.getElementById("topbarSpacer"),
  scenicVoicePill: document.getElementById("scenicVoicePill"),
  scenicVoicePosBtn: document.getElementById("scenicVoicePosBtn"),
  scenicVoicePrevBtn: document.getElementById("scenicVoicePrevBtn"),
  scenicVoicePlayBtn: document.getElementById("scenicVoicePlayBtn"),
  scenicVoiceNextBtn: document.getElementById("scenicVoiceNextBtn"),
  scenicVoiceDot: document.getElementById("scenicVoiceDot"),
  scenicVoiceIcon: document.getElementById("scenicVoiceIcon"),
  scenicRemoteWrap: document.getElementById("scenicRemoteWrap"),
  scenicRemoteText: document.getElementById("scenicRemoteText"),
  scenicRemoteJumpBtn: document.getElementById("scenicRemoteJumpBtn"),
  scenicRemotePauseBtn: document.getElementById("scenicRemotePauseBtn"),
  scenicSubtitle: document.getElementById("scenicSubtitle"),
  scenicSubtitleText: document.getElementById("scenicSubtitleText"),
  readSpaceLayer: document.getElementById("readSpaceLayer"),
  scenicSpaceLayer: document.getElementById("scenicSpaceLayer"),
  readStage: document.getElementById("readStage"),
  readSubbar: document.getElementById("readSubbar"),
  bookHeaderMeta: document.getElementById("bookHeaderMeta"),
  bookFolioBar: document.getElementById("bookFolioBar"),
  bookColophonBtn: document.getElementById("bookColophonBtn"),
  prevConvJumpBtn: document.getElementById("prevConvJumpBtn"),
  convTriggerBtn: document.getElementById("convTriggerBtn"),
  convTriggerLabel: document.getElementById("convTriggerLabel"),
  convBackdrop: document.getElementById("convBackdrop"),
  convSheet: document.getElementById("convSheet"),
  convSheetTitle: document.getElementById("convSheetTitle"),
  convSearchInput: document.getElementById("convSearchInput"),
  convList: document.getElementById("convList"),
  convPasteQuickBtn: document.getElementById("convPasteQuickBtn"),
  convCloseBtn: document.getElementById("convCloseBtn"),
  loadMoreConvsWrap: document.getElementById("loadMoreConvsWrap"),
  loadMoreConvsBtn: document.getElementById("loadMoreConvsBtn"),
  followBtn: document.getElementById("followBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  themeIcon: document.getElementById("themeIcon"),
  notesToggleBtn: document.getElementById("notesToggleBtn"),
  notesBadge: document.getElementById("notesBadge"),
  settingsBtn: document.getElementById("settingsBtn"),
  voiceGuideBanner: document.getElementById("voiceGuideBanner"),
  voiceGuideText: document.getElementById("voiceGuideText"),
  voiceGuideActionBtn: document.getElementById("voiceGuideActionBtn"),
  voiceGuideCloseBtn: document.getElementById("voiceGuideCloseBtn"),

  playerView: document.getElementById("playerView"),
  replyNav: document.getElementById("replyNav"),
  prevReplyBtn: document.getElementById("prevReplyBtn"),
  replyPosBtn: document.getElementById("replyPosBtn"),
  nextReplyBtn: document.getElementById("nextReplyBtn"),
  newReplyWrap: document.getElementById("newReplyWrap"),
  newReplyPill: document.getElementById("newReplyPill"),
  newReplyPreview: document.getElementById("newReplyPreview"),
  remoteFocusWrap: document.getElementById("remoteFocusWrap"),
  remoteFocusText: document.getElementById("remoteFocusText"),
  remoteJumpBtn: document.getElementById("remoteJumpBtn"),
  remotePauseBtn: document.getElementById("remotePauseBtn"),
  draftReviewBar: document.getElementById("draftReviewBar"),
  draftReviewDot: document.getElementById("draftReviewDot"),
  draftReviewCount: document.getElementById("draftReviewCount"),
  draftToggleInlineBtn: document.getElementById("draftToggleInlineBtn"),
  draftSendRevisionBtn: document.getElementById("draftSendRevisionBtn"),
  lyricsStage: document.getElementById("lyricsStage"),
  scenicStage: document.getElementById("scenicStage"),
  scenicPrevBtn: document.getElementById("scenicPrevBtn"),
  scenicNextBtn: document.getElementById("scenicNextBtn"),
  scenicCanvasTap: document.getElementById("scenicCanvasTap"),
  readControls: document.getElementById("readControls"),

  scenicDock: document.getElementById("scenicDock"),
  sceneTreePop: document.getElementById("sceneTreePop"),
  sceneTreeHead: document.getElementById("sceneTreeHead"),
  sceneTreeGrid: document.getElementById("sceneTreeGrid"),
  scenicCaptionRow: document.getElementById("scenicCaptionRow"),
  scenicArtTitleBtn: document.getElementById("scenicArtTitleBtn"),
  scenicArtTitle: document.getElementById("scenicArtTitle"),
  scenicSeriesBadge: document.getElementById("scenicSeriesBadge"),
  scenicStoryBtn: document.getElementById("scenicStoryBtn"),
  scenicVariantSeg: document.getElementById("scenicVariantSeg"),
  scenicDiptychBtn: document.getElementById("scenicDiptychBtn"),
  scenicPlaqueBtn: document.getElementById("scenicPlaqueBtn"),
  scenicStrip: document.getElementById("scenicStrip"),
  scenicCustomPill: document.getElementById("scenicCustomPill"),
  scenicSoundBtn: document.getElementById("scenicSoundBtn"),
  scenicSoundIcon: document.getElementById("scenicSoundIcon"),
  scenicVolSlider: document.getElementById("scenicVolSlider"),
  scenicVolVal: document.getElementById("scenicVolVal"),
  scenicMixerBtn: document.getElementById("scenicMixerBtn"),

  artPlaqueCard: document.getElementById("artPlaqueCard"),
  artPlaqueCollection: document.getElementById("artPlaqueCollection"),
  artPlaqueTitle: document.getElementById("artPlaqueTitle"),
  artPlaqueMedium: document.getElementById("artPlaqueMedium"),
  artPlaqueStory: document.getElementById("artPlaqueStory"),
  artPlaqueStage: document.getElementById("artPlaqueStage"),
  artPlaqueActions: document.getElementById("artPlaqueActions"),
  artPlaqueReadBtn: document.getElementById("artPlaqueReadBtn"),
  artPlaqueSpeakBtn: document.getElementById("artPlaqueSpeakBtn"),
  artPlaqueCloseBtn: document.getElementById("artPlaqueCloseBtn"),

  storyBackdrop: document.getElementById("storyBackdrop"),
  storySheet: document.getElementById("storySheet"),
  storySpreadStatus: document.getElementById("storySpreadStatus"),
  storyBookViewport: document.getElementById("storyBookViewport"),
  storySpread: document.getElementById("storySpread"),
  storyPager: document.getElementById("storyPager"),
  storyPrevPageBtn: document.getElementById("storyPrevPageBtn"),
  storyNextPageBtn: document.getElementById("storyNextPageBtn"),
  storyPageIndicator: document.getElementById("storyPageIndicator"),
  storySpeakBtn: document.getElementById("storySpeakBtn"),
  storyCloseBtn: document.getElementById("storyCloseBtn"),

  scrubber: document.getElementById("scrubber"),
  timeCur: document.getElementById("timeCur"),
  speechWait: document.getElementById("speechWait"),
  timeDur: document.getElementById("timeDur"),
  rewindBtn: document.getElementById("rewindBtn"),
  heroPlayBtn: document.getElementById("heroPlayBtn"),
  forwardBtn: document.getElementById("forwardBtn"),
  rateTrigger: document.getElementById("rateTrigger"),
  readAmbientToggleBtn: document.getElementById("readAmbientToggleBtn"),
  sceneTrigger: document.getElementById("sceneTrigger"),
  sceneTriggerLabel: document.getElementById("sceneTriggerLabel"),
  companionLiveDot: document.getElementById("companionLiveDot"),
  engineTrigger: document.getElementById("engineTrigger"),
  engineMenuBackdrop: document.getElementById("engineMenuBackdrop"),
  engineMenu: document.getElementById("engineMenu"),
  voiceSheetStatus: document.getElementById("voiceSheetStatus"),
  voiceEngineTabs: document.getElementById("voiceEngineTabs"),
  voiceSubControls: document.getElementById("voiceSubControls"),
  engineMenuList: document.getElementById("engineMenuList"),
  voiceAutoReadSwitch: document.getElementById("voiceAutoReadSwitch"),
  engineMenuSettingsBtn: document.getElementById("engineMenuSettingsBtn"),

  listView: document.getElementById("listView"),
  repliesBtn: document.getElementById("repliesBtn"),
  replyCount: document.getElementById("replyCount"),
  modeBtn: document.getElementById("modeBtn"),
  backPlayerBtn: document.getElementById("backPlayerBtn"),
  streamWrap: document.getElementById("streamWrap"),
  stream: document.getElementById("stream"),
  loadMoreMsgsWrap: document.getElementById("loadMoreMsgsWrap"),
  loadMoreMsgsBtn: document.getElementById("loadMoreMsgsBtn"),
  pasteSheet: document.getElementById("pasteSheet"),
  pasteInput: document.getElementById("pasteInput"),
  pasteCount: document.getElementById("pasteCount"),
  pasteClearBtn: document.getElementById("pasteClearBtn"),
  pastePlayBtn: document.getElementById("pastePlayBtn"),

  sheetBackdrop: document.getElementById("sheetBackdrop"),
  sceneSheet: document.getElementById("sceneSheet"),
  sceneGrid: document.getElementById("sceneGrid"),
  sceneControls: document.getElementById("sceneControls"),
  sceneVolume: document.getElementById("sceneVolume"),
  scenePercent: document.getElementById("scenePercent"),
  scenePreview: document.getElementById("scenePreview"),
  sceneNotice: document.getElementById("sceneNotice"),
  companionToggleBtn: document.getElementById("companionToggleBtn"),
  companionToggleLabel: document.getElementById("companionToggleLabel"),
  snowAmountRow: document.getElementById("snowAmountRow"),
  snowAmountSeg: document.getElementById("snowAmountSeg"),
  layerSceneSelect: document.getElementById("layerSceneSelect"),
  layerVolRow: document.getElementById("layerVolRow"),
  layerVolume: document.getElementById("layerVolume"),
  layerPercent: document.getElementById("layerPercent"),
  artControlRow: document.getElementById("artControlRow"),
  sheetMotionToggle: document.getElementById("sheetMotionToggle"),
  sheetSubtitleToggle: document.getElementById("sheetSubtitleToggle"),
  crossWindowToggle: document.getElementById("crossWindowToggle"),
  customArtLabel: document.getElementById("customArtLabel"),
  customArtControls: document.getElementById("customArtControls"),
  customArtPrevBtn: document.getElementById("customArtPrevBtn"),
  customArtToggleBtn: document.getElementById("customArtToggleBtn"),
  customArtNextBtn: document.getElementById("customArtNextBtn"),
  customArtEmptyHint: document.getElementById("customArtEmptyHint"),
  openCustomArtConfigBtn: document.getElementById("openCustomArtConfigBtn"),
  musicTrackLabel: document.getElementById("musicTrackLabel"),
  musicControls: document.getElementById("musicControls"),
  musicPrevBtn: document.getElementById("musicPrevBtn"),
  musicPlayBtn: document.getElementById("musicPlayBtn"),
  musicNextBtn: document.getElementById("musicNextBtn"),
  musicVolume: document.getElementById("musicVolume"),
  musicPercent: document.getElementById("musicPercent"),
  musicEmptyHint: document.getElementById("musicEmptyHint"),
  openMusicConfigBtn: document.getElementById("openMusicConfigBtn"),
  sleepTimerRow: document.getElementById("sleepTimerRow"),
  sleepTimerSeg: document.getElementById("sleepTimerSeg"),
  sleepTimerBadge: document.getElementById("sleepTimerBadge"),

  settingsPanel: document.getElementById("settingsPanel"),
  settingsSubtitle: document.getElementById("settingsSubtitle"),
  closeSettingsBtn: document.getElementById("closeSettingsBtn"),
  providerTabs: document.getElementById("providerTabs"),
  geminiSection: document.getElementById("geminiSection"),
  elevenlabsSection: document.getElementById("elevenlabsSection"),
  localSection: document.getElementById("localSection"),
  bailianSection: document.getElementById("bailianSection"),
  openaiSection: document.getElementById("openaiSection"),
  geminiBenefits: document.getElementById("geminiBenefits"),
  bailianBenefits: document.getElementById("bailianBenefits"),
  bailianCreditHint: document.getElementById("bailianCreditHint"),
  openaiCreditsLink: document.getElementById("openaiCreditsLink"),
  geminiModelSelect: document.getElementById("geminiModelSelect"),
  geminiCustomModelInput: document.getElementById("geminiCustomModelInput"),
  geminiVoiceSelect: document.getElementById("geminiVoiceSelect"),
  geminiStyleSelect: document.getElementById("geminiStyleSelect"),
  geminiApiKeyInput: document.getElementById("geminiApiKeyInput"),
  toggleGeminiKeyBtn: document.getElementById("toggleGeminiKeyBtn"),
  clearGeminiKeyBtn: document.getElementById("clearGeminiKeyBtn"),
  geminiKeyHint: document.getElementById("geminiKeyHint"),
  elevenlabsModelSelect: document.getElementById("elevenlabsModelSelect"),
  elevenlabsVoiceSelect: document.getElementById("elevenlabsVoiceSelect"),
  elevenlabsCustomVoiceInput: document.getElementById("elevenlabsCustomVoiceInput"),
  elevenlabsApiKeyInput: document.getElementById("elevenlabsApiKeyInput"),
  toggleElevenlabsKeyBtn: document.getElementById("toggleElevenlabsKeyBtn"),
  clearElevenlabsKeyBtn: document.getElementById("clearElevenlabsKeyBtn"),
  elevenlabsKeyHint: document.getElementById("elevenlabsKeyHint"),
  localVoiceSelect: document.getElementById("localVoiceSelect"),
  bailianModelSelect: document.getElementById("bailianModelSelect"),
  bailianVoiceSelect: document.getElementById("bailianVoiceSelect"),
  bailianCustomVoiceInput: document.getElementById("bailianCustomVoiceInput"),
  bailianLangSelect: document.getElementById("bailianLangSelect"),
  bailianApiKeyInput: document.getElementById("bailianApiKeyInput"),
  toggleBailianKeyBtn: document.getElementById("toggleBailianKeyBtn"),
  clearBailianKeyBtn: document.getElementById("clearBailianKeyBtn"),
  bailianKeyHint: document.getElementById("bailianKeyHint"),
  bailianBaseUrlInput: document.getElementById("bailianBaseUrlInput"),
  openaiPresetSelect: document.getElementById("openaiPresetSelect"),
  openaiVoiceSelect: document.getElementById("openaiVoiceSelect"),
  openaiAdvancedDetails: document.getElementById("openaiAdvancedDetails"),
  openaiBaseUrlInput: document.getElementById("openaiBaseUrlInput"),
  openaiModelInput: document.getElementById("openaiModelInput"),
  openaiVoiceInput: document.getElementById("openaiVoiceInput"),
  openaiApiKeyInput: document.getElementById("openaiApiKeyInput"),
  toggleOpenaiKeyBtn: document.getElementById("toggleOpenaiKeyBtn"),
  clearOpenaiKeyBtn: document.getElementById("clearOpenaiKeyBtn"),
  openaiKeyHint: document.getElementById("openaiKeyHint"),
  localDirsDetails: document.getElementById("localDirsDetails"),
  customArtDirInput: document.getElementById("customArtDirInput"),
  customArtDirHint: document.getElementById("customArtDirHint"),
  musicDirInput: document.getElementById("musicDirInput"),
  musicDirHint: document.getElementById("musicDirHint"),
  notesMirrorDirInput: document.getElementById("notesMirrorDirInput"),
  exportDirInput: document.getElementById("exportDirInput"),
  uiLanguageSelect: document.getElementById("uiLanguageSelect"),
  stepControlModeSelect: document.getElementById("stepControlModeSelect"),
  uiSoundVolume: document.getElementById("uiSoundVolume"),
  uiSoundPercent: document.getElementById("uiSoundPercent"),
  autoReadFollowCheck: document.getElementById("autoReadFollowCheck"),
  reportAutoAdvanceCheck: document.getElementById("reportAutoAdvanceCheck"),
  scenicSubtitlesCheck: document.getElementById("scenicSubtitlesCheck"),
  cleanMdCheck: document.getElementById("cleanMdCheck"),
  skipCodeCheck: document.getElementById("skipCodeCheck"),
  saveBtn: document.getElementById("saveBtn"),
  testBtn: document.getElementById("testBtn"),
  cacheSummary: document.getElementById("cacheSummary"),
  cacheCapSelect: document.getElementById("cacheCapSelect"),
  prune30Btn: document.getElementById("prune30Btn"),
  prune7Btn: document.getElementById("prune7Btn"),
  clearAllCacheBtn: document.getElementById("clearAllCacheBtn"),

  selectionPopover: document.getElementById("selectionPopover"),
  selQuotePreview: document.getElementById("selQuotePreview"),
  selIntentRow: document.getElementById("selIntentRow"),
  selSketchBtn: document.getElementById("selSketchBtn"),
  selCommentInput: document.getElementById("selCommentInput"),
  selCancelBtn: document.getElementById("selCancelBtn"),
  selSaveBtn: document.getElementById("selSaveBtn"),
  selTools: document.getElementById("selTools"),
  selEditor: document.getElementById("selEditor"),
  selHeading: document.getElementById("selHeading"),
  selBackBtn: document.getElementById("selBackBtn"),
  selPaper: document.getElementById("selPaper"),
  selMoreBtn: document.getElementById("selMoreBtn"),
  selAttach: document.getElementById("selAttach"),
  selAttachLabel: document.getElementById("selAttachLabel"),

  notesBackdrop: document.getElementById("notesBackdrop"),
  notesSheet: document.getElementById("notesSheet"),
  notesSheetCount: document.getElementById("notesSheetCount"),
  notesScopeDraftBtn: document.getElementById("notesScopeDraftBtn"),
  notesScopeConvBtn: document.getElementById("notesScopeConvBtn"),
  notesScopeAllBtn: document.getElementById("notesScopeAllBtn"),
  notesCloseBtn: document.getElementById("notesCloseBtn"),
  notesSearchInput: document.getElementById("notesSearchInput"),
  notesAddQuickBtn: document.getElementById("notesAddQuickBtn"),
  notesExportBtn: document.getElementById("notesExportBtn"),
  notesSendAllBtn: document.getElementById("notesSendAllBtn"),
  exportConfirmBox: document.getElementById("exportConfirmBox"),
  exportConfirmText: document.getElementById("exportConfirmText"),
  exportPartialBtn: document.getElementById("exportPartialBtn"),
  exportSynthBtn: document.getElementById("exportSynthBtn"),
  exportCancelBtn: document.getElementById("exportCancelBtn"),
  notesList: document.getElementById("notesList"),

  toast: document.getElementById("toast"),
  toastText: document.getElementById("toastText"),
  toastActionBtn: document.getElementById("toastActionBtn"),
  toastClose: document.getElementById("toastClose"),
  audioEl: document.getElementById("audioEl"),
  previewAudioEl: document.getElementById("previewAudioEl"),
  musicAudioEl: document.getElementById("musicAudioEl"),
};

const state = {
  view: "player",
  space: "scenic",          // "scenic" (沉境默认态) | "read" (听读/批注态)
  lastSyncedSpace: "",
  scenicMutedByUser: false,
  lastNonZeroSceneVol: 20,
  listenMode: "report",
  reportAutoAdvance: false,
  scenicSubtitles: false,
  stepControlMode: "reply",
  language: "auto",
  voiceGuideDismissed: false,
  voiceGuideTriggered: false,
  choosingVoice: false,
  voiceGuideEnvTarget: null,
  chatQueueMsgId: null,
  convSeenTopMsg: new Map(),
  prevConversationId: "",
  prevConversationTitle: "",
  config: null,
  editingProvider: "local",
  catalogs: {
    providers: [],
    geminiModels: [],
    geminiVoices: [],
    geminiStyles: [],
    elevenlabsModels: [],
    elevenlabsVoices: [],
    bailianModels: [],
    bailianVoices: [],
    bailianLanguages: [],
    openaiPresets: [],
    localVoices: [],
  },
  catalogsLoaded: false,
  conversations: [],
  conversationsTotal: 0,
  conversationsHasMore: false,
  convQuery: "",
  selectedConversationId: "",
  boundConversationId: "",
  lastHostConversationId: "",
  userPinnedConv: false,
  messages: [],
  messagesTotal: 0,
  messagesHasMore: false,
  messageTextCache: new Map(),
  messageRawTextCache: new Map(),
  selectedMessageId: null,
  lastRevision: "",
  stateReqSeq: 0,
  latestAppliedSeq: 0,
  sceneSavedThrough: -1,
  cache: { files: 0, totalMb: 0 },
  pasteMode: false,
  customPasteTitle: "",
  sleepTimerMins: 0,
  sleepTimerEndsAt: 0,
  sleepTimerInterval: null,
  backgroundState: { active: false, paused: false },
  lastStreamSig: "",
  lastConvsSig: "",
  // Decoupled Soundscape (audio) vs Artwork (visual) + Custom Local Gallery
  currentScene: "gemini",       // audio track: "" | "train" | "rain" | "fireplace" | "vinyl" | "salt" | "gemini"
  lastScenicScene: "gemini",
  currentArtwork: "gemini",     // 1 of 19 《入夜以后》 artwork IDs
  snowAmount: 2.6,              // 0.45 (微雪) | 1.0 (中雪) | 2.6 (大雪)
  diptychLeft: "bailong",       // "bailong" | "study_bailong" | "daydragon" | "rose"
  diptychRight: "gemini",       // "gemini" | "study_gemini" | "daycat" | "blue"
  studyGeminiVariant: "game",   // "game" | "crunch" | "glance" (3-state study right panel)
  diptychSolo: "right",         // Default solo 《星夜 · 姬美奈》 with wind-chime; "" enables wide side-by-side diptych
  customDiptychSolo: false,     // Custom paired collections default to wide side-by-side diptych at >=820px
  roomLastArtwork: {
    train: "pixel",
    rain: "rain",
    fireplace: "fireplace_camp",
    vinyl: "vinyl",
    salt: "salt",
    gemini: "gemini",
  },
  sceneTreeRoom: "",
  sceneTreeRenderedKey: "",
  sceneTreeDismissedAt: 0,
  plaqueDismissedAt: 0,
  lqipArtKey: "",
  customThumbCache: new Map(),
  sceneVolumeVal: 20,
  layerScene: "",
  layerVolumeVal: 25,
  uiSoundVolumeVal: 50,
  companionActive: true,
  availableSceneArts: [],
  sceneArtCache: new Map(),     // artworkId -> imageDataUri
  localArt: { configured: false, valid: false, directory: "", artworks: [], totalCount: 0 },
  customArtFile: "",            // "" = built-in gallery; non-empty = filename inside customArtDir
  customArtIndex: 0,
  customArtCache: new Map(),    // filename -> imageDataUri
  sceneFrontSlot: "A",
  shownArtKey: "",              // "art:<id>" or "custom:<filename>"
  shownDiptychSig: "",          // "<left>|<right>"
  lastSceneSlideDir: 0,
  visualMode: "scene",
  readBackdrop: "paper",
  sceneMotion: true,
  crossWindowAmbient: true,
  activeStoryKey: "",
  activeStoryPlayback: null,
  storyPageIndex: 0,
  storyPages: [],
  plaqueOpen: false,
  // Global Single-Owner Audio Focus & Hardware Command state
  audioFocus: { seq: 0, voice: {}, ambient: {}, remoteCommands: {}, panel: { open: true } },
  ownsVoiceFocus: false,
  ownsAmbientFocus: false,
  focusWatermarksInit: false,
  lastSeenPauseVoiceSeq: 0,
  lastSeenMuteAmbientSeq: 0,
  lastSeenStopAllSeq: 0,
  skipNextAutoRead: false,
  lastSeenNextTrackSeq: 0,
  lastSeenPrevTrackSeq: 0,
  lastSeenToggleVoiceSeq: 0,
  planBPausedByFocusLoss: false,
  ambientClaimInFlight: false,
  ambientBlockedByAutoplay: false,
  ambientBootTried: false,
  localMusic: { configured: false, valid: false, directory: "", tracks: [], totalCount: 0 },
  musicVolumeVal: 40,
  musicTrackIndex: 0,
  musicPlaying: false,
  musicLoading: false,
  // Bookmarks & PDF-style inline annotations
  bookmarks: {},
  convNotes: [],
  notes: [],
  notesCount: 0,
  notesScope: "draft",
  notesQuery: "",
  showInlineNotes: true,
  selectedIntent: "",
  pendingSelection: null,
  lastSelectionTs: 0,
  exportBusy: false,
};

const playback = {
  sessionId: 0,
  activeMessageId: null,
  sourceText: "",
  chunks: [],
  chunkDurations: [],
  charsPerSec: 4.3,
  wordsPerSec: 2.65,
  currentIndex: -1,
  audioCache: new Map(),
  chunkBakedRates: new Map(),
  synthesizing: false,
  transitioning: false,
  finished: false,
  pendingSeekSec: null,
};

function analyzeSpeechMetrics(text) {
  const s = String(text || "").trim();
  if (!s) return { lang: "zh", cjkChars: 0, latinWords: 0, wordCount: 0, estSeconds: 0 };
  const stripped = s.replace(/\\[A-Za-z]+/g, " ");
  const cjkChars = (stripped.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinChars = (stripped.match(/[A-Za-z]/g) || []).length;
  const latinWords = (s.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*/g) || []).length;
  let lang = "zh";
  if (cjkChars === 0 && latinChars > 0) lang = "en";
  else if (cjkChars > 0 && latinChars > 0) {
    const weightedCjk = cjkChars * 3.5;
    lang = weightedCjk / (weightedCjk + latinChars) >= 0.30 ? "zh" : "en";
  }
  const cjkSpeed = playback.charsPerSec || 4.3;
  const enSpeed = playback.wordsPerSec || 2.65;
  const estSeconds = cjkChars / cjkSpeed + latinWords / enSpeed;
  return { lang, cjkChars, latinWords, wordCount: cjkChars + latinWords, estSeconds };
}

function estimateTextDuration(text, minSec = 1.2) {
  const m = analyzeSpeechMetrics(text);
  if (m.estSeconds > 0) return Math.max(minSec, m.estSeconds);
  const len = [...String(text || "").trim()].length;
  return len ? Math.max(minSec, len / (playback.charsPerSec || 4.3)) : 0;
}

let toastTimer = null;
let isScrubbing = false;
let sceneSaveTimer = null;
let convSearchTimer = null;

function isDarkTheme() {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === "dark") return true;
  if (explicit === "light") return false;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

let toastActionHandler = null;

function sanitizeToastMessage(msg, kind) {
  let txt = String(msg || "").replace(/^Error:\s*/i, "").trim();
  if (kind === "error") {
    if (typeof localizeServerError === "function") txt = localizeServerError(txt);
    // Strip verbose API documentation URLs and raw quota boilerplate for calm editorial notices
    txt = txt
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/For more information[^。\n]*\.?/gi, "")
      .replace(/To monitor your current usage[^。\n]*\.?/gi, "")
      .replace(/\s{2,}/g, " ")
      .replace(/[：:]\s*$/, "")
      .trim();
    if (txt.length > 120) txt = txt.slice(0, 118).trimEnd() + "…";
  }
  return txt;
}

function showToast(msg, kind = "info", durationMs = 2400, action = null) {
  if (toastTimer) clearTimeout(toastTimer);
  const rawMsg = kind === "error" && typeof localizeServerError === "function"
    ? localizeServerError(msg)
    : msg;
  el.toastText.textContent = sanitizeToastMessage(rawMsg, kind);
  el.toast.className = "toast" + (kind === "error" ? " error" : (kind === "warn" ? " warn" : ""));
  if (action && action.label && typeof action.onClick === "function") {
    toastActionHandler = action.onClick;
    el.toastActionBtn.textContent = action.label;
    el.toastActionBtn.hidden = false;
  } else {
    toastActionHandler = null;
    el.toastActionBtn.hidden = true;
  }
  el.toast.hidden = false;
  if (kind !== "error" && durationMs > 0) {
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, durationMs);
  }
}

function hideToast() {
  if (toastTimer) clearTimeout(toastTimer);
  toastActionHandler = null;
  el.toastActionBtn.hidden = true;
  el.toast.hidden = true;
}

async function callTool(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res && res.isError) {
    const errText = res.structuredContent?.error || res.content?.[0]?.text || t("toastRequestFailed");
    throw new Error(errText);
  }
  return res?.structuredContent || {};
}

function populateSelect(selectEl, items, selectedValue) {
  selectEl.textContent = "";
  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = typeof localizeCatalogLabel === "function" ? localizeCatalogLabel(item) : item.label;
    selectEl.appendChild(opt);
  }
  if (selectedValue !== undefined && selectedValue !== null) {
    selectEl.value = String(selectedValue);
  }
}
