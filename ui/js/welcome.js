// Native modal. Playing a recording never changes the provider or sends text.
const voiceWelcome = document.getElementById("voiceWelcome");
const welcomeButton = document.getElementById("welcomeReopen");
let welcomeStarted = false;
let welcomeSettings = false;
let welcomeActive = "";
let welcomeFromPrefs = false;
const introNode = id => document.getElementById("welcome" + id);
const introText = (cn, en) => isEn() ? en : cn;

function wantsWelcome(data, launch) {
  return data.config?.hasSavedConfig === false && !data.config.voiceGuideDismissed &&
    data.config.provider === "local" && !launch.initialAutoPlay && !launch.initialText &&
    !launch.initialOpenSettings && !data.backgroundPlaying && !data.audioFocus?.voice?.playing && !data.audioFocus?.ambient?.active &&
    data.audioFocus?.panel?.open !== false && !data.audioFocus?.panel?.quiet;
}

function stopWelcomeSample() {
  if (!welcomeActive) return;
  introNode("Status").hidden = true;
  const active = voiceWelcome.querySelector('[aria-pressed="true"]');
  welcomeActive = "";
  if (active) {
    active.setAttribute("aria-pressed", "false");
    active.setAttribute("aria-label", active.title = active.dataset.label);
    active.querySelector("i").innerHTML = SVG_PLAY;
  }
}

async function welcomeSample(id, control) {
  if (hasSpeechWork() || isRemoteVoiceLive() || state.backgroundState?.active) {
    introNode("Status").textContent = introText("请先暂停正在朗读的内容。","Pause the current reading first.");
    introNode("Status").hidden = false;
    return;
  }
  const wasPlaying = welcomeActive === id;
  cancelVoicePreview();
  const status = introNode("Status");
  status.hidden = true;
  if (wasPlaying || sessionClosed()) return;
  const seq = previewGeneration;
  const current = () => voiceWelcome.open && seq === previewGeneration && !sessionClosed() && !document.hidden;
  welcomeActive = id;
  if (typeof scheduleNextPoll === "function") scheduleNextPoll(true);
  control.setAttribute("aria-pressed","true");
  control.setAttribute("aria-label", control.title = introText("停止试听","Stop sample"));
  control.querySelector("i").innerHTML = SVG_PAUSE;
  try {
    const sample = id === "local"
      ? await callTool("vr_test_connection", {provider:"local", voice:"auto", uiLanguage:getUiLang()})
      : await callTool("vr_get_scene_audio", {scene:id === "gemini" ? "sample-en" : "sample-zh"});
    if (!current()) return;
    const src = sample.audioDataUri || (sample.audioBase64 && "data:audio/mpeg;base64," + sample.audioBase64);
    if (!src) throw new Error();
    const audio = el.previewAudioEl;
    audio.src = src;
    audio.playbackRate = 1;
    await audio.play();
    if (!current()) return;
    if (audio.paused) throw new Error();
    status.textContent = id === "gemini" ? "Some people already know which book they want to borrow. Let them search right from the homepage."
      : id === "bailian" ? "有些读者早就想好了要借哪本书。图书馆的首页，应该能直接搜书。"
      : introText("正在试听这台电脑的声音。","Playing a sample on this device.");
    status.hidden = false;
  } catch {
    if (!current()) return;
    cancelVoicePreview();
    status.textContent = id === "local" ? introText("本机语音暂不可用。请检查系统语音，或先听下面的录音。","Check your system voices or try a recorded sample below.")
      : introText("录音暂时无法播放，请重试或使用本机语音。","Couldn’t play this sample. Try again or use a device voice.");
    status.hidden = false;
  }
}

function renderWelcome() {
  const word = introText;
  introNode("Title").textContent = word("选个声音，听听看","Choose a voice");
  introNode("Lang").textContent = word("English","简体中文");
  const noSystemVoice = state.catalogs?.localTtsAvailable === false;
  introNode("Info").textContent = noSystemVoice
    ? word("本机语音暂不可用。可先听两段内置录音，设置云端声音，或直接默读。","No system voice found. Try a recording, set up a cloud voice or read silently.")
    : word("先听听本机语音和两段 AI 录音。试听都不用密钥。","Try a system voice and two AI recordings, all without an API key.");
  introNode("Scene").textContent = word("先去赏景","Explore scenes");
  introNode("More").textContent = word("其他声音","More voices");
  introNode("Read").textContent = welcomeFromPrefs ? word("返回设置","Back to settings")
    : noSystemVoice ? word("先默读","Read silently") : word("打开阅读器","Open reader");
  const voices = introNode("Voices");
  voices.replaceChildren();
  const local = ["local",word("本机语音","Device voice"),noSystemVoice ?
    word("需安装系统语音","System voice required") : word("用电脑上的声音朗读","Read aloud with a system voice")];
  const gemini = ["gemini","Aoede",word("Google Gemini · 英语","Google Gemini · English")];
  const bailian = ["bailian",word("龙安灵心","Lingxin"),word("阿里云百炼 · 中文","Bailian · Mandarin")];
  for (const [id,name,detail] of (isEn() ? [local,gemini,bailian] : [local,bailian,gemini])) {
    const row = document.createElement("div");
    row.className = "intro-voice";
    const play = document.createElement("button");
    play.type = "button";
    play.dataset.voice = id;
    play.className = "intro-preview";
    play.innerHTML = "<i aria-hidden='true'>" + SVG_PLAY + "</i><span><b></b><small></small></span>";
    play.querySelector("b").textContent = name;
    play.querySelector("small").textContent = detail;
    play.title = play.dataset.label = word("试听","Play ") + name + " · " + detail;
    play.setAttribute("aria-label",play.title);
    play.setAttribute("aria-pressed","false");
    if (id === "local" && noSystemVoice) {
      play.disabled = true;
      play.querySelector("i").textContent = "—";
      play.setAttribute("aria-label",detail);
    }
    play.onclick = () => welcomeSample(id,play);
    const setup = document.createElement("button");
    setup.type = "button";
    setup.className = "intro-setup";
    setup.dataset.setup = id;
    setup.textContent = word("设置","Set up");
    setup.setAttribute("aria-label",word("设置","Set up ") + name);
    setup.onclick = () => welcomeSetup(id);
    row.append(play,setup);
    voices.append(row);
  }
}
function openWelcome(fromPrefs=false) {
  if (sessionClosed() || voiceWelcome.open) return;
  welcomeFromPrefs = fromPrefs;
  introNode("Scene").hidden = fromPrefs;
  voiceWelcome.querySelector(".intro-foot i").hidden = fromPrefs;
  cancelVoicePreview();
  renderWelcome();
  introNode("Status").hidden = true;
  const img = introNode("Art");
  if (!img.src) {
    img.src = getThumbUri("train");
    fetchBuiltInArtUri("train").then(url => { if (url) img.src = url; }).catch(()=>{});
  }
  voiceWelcome.showModal();
  introNode("Title").focus({preventScroll:true});
  voiceWelcome.scrollTop = 0;
}

function closeWelcome() {
  cancelVoicePreview();
  voiceWelcome.close();
}
function welcomeSetup(id) {
  closeWelcome();
  if (!welcomeFromPrefs) welcomeSettings = true;
  if (welcomeFromPrefs) {
    setEditingProvider(id);
    el.providerTabs.querySelector('.provider-tab.active')?.focus({preventScroll:true});
  }
  else {
    showSettings(true,id);
    if (id === "gemini" && !state.config?.geminiStyle) el.geminiStyleSelect.value = "warm_night";
  }
  el.settingsPanel.querySelector(".settings-body").scrollTop = 0;
}
function welcomeFinish(scene) {
  closeWelcome();
  if (welcomeFromPrefs && !scene) { welcomeButton.focus(); return; }
  state.choosingVoice = false;

  if (!state.config?.voiceGuideDismissed) dismissVoiceGuide();
  if (!scene) state.companionActive = false;
  setSpace(scene ? "scenic" : "read");
  if (!scene) {
    el.heroPlayBtn.focus({preventScroll:true});
    if (!state.messages.length && !state.pasteMode)
      showToast(introText("打开一段有回复的对话，或粘贴文字试读。","Open a chat with a reply or paste text to try the reader."),"info",5200);
  }
}

introNode("Read").onclick = () => welcomeFinish(false);
introNode("Scene").onclick = () => welcomeFinish(true);
introNode("More").onclick = () => welcomeSetup("openai_compat");
introNode("Lang").onclick = () => {
  cancelVoicePreview();
  introNode("Status").hidden = true;
  el.uiLanguageSelect.value = isEn() ? "zh" : "en";
  el.uiLanguageSelect.dispatchEvent(new Event("change"));
  renderWelcome();
};
voiceWelcome.addEventListener("cancel", ev => {
  ev.preventDefault();
  welcomeFinish(false);
});
el.previewAudioEl.addEventListener("ended", () => {
  if (!welcomeActive) return;
  stopWelcomeSample();
  introNode("Status").hidden = true;
});
welcomeButton.onclick = () => openWelcome(true);
