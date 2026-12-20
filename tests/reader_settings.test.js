// Offline tests for the real settings controller and its input and playback events.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const noop = () => {};

function settings(lang) {
  const calls = [], played = [], notices = [], pending = [];
  function control() {
    return {
      value: "", hidden: false, textContent: "", paused: true,
      classList: { toggle: noop, remove: noop }, style: { setProperty: noop },
      querySelectorAll: () => [], setAttribute: noop, getAttribute: () => null,
      addEventListener(name, cb) { this[name + "Handler"] = cb; },
      removeAttribute(name) { delete this[name]; },
      hasAttribute(name) { return !!this[name]; },
      load: noop,
      async play() { played.push(this.src); this.paused = false; },
      pause() { this.paused = true; },
    };
  }
  const el = new Proxy({}, {
    get(obj, prop) {
      if (prop === "geminiBaseUrlInput" || prop === "elevenlabsBaseUrlInput") return undefined;
      return obj[prop] ??= control();
    },
  });
  const state = {
    config: {
      provider: "local", rate: 1, hasOpenaiApiKey: true,
      openaiBaseUrl: "https://api.openai.com/v1",
      geminiBaseUrl: "https://generativelanguage.googleapis.com",
      elevenlabsBaseUrl: "https://api.elevenlabs.io",
    },
    editingProvider: "local", sleepEpoch: 0, language: lang,
    catalogs: { openaiPresets: [{ id: "kokoro-local", baseUrl: "http://127.0.0.1:8880/v1", model: "kokoro" }] },
  };
  const context = vm.createContext({
    el, state, URL, setTimeout: noop, document: { addEventListener: noop, querySelectorAll: () => [] },
    showToast: (text, type) => notices.push({ text, type }),
    callTool(name, args) {
      calls.push({ name, args });
      return new Promise(resolve => pending.push(uri => resolve({ audioDataUri: uri })));
    },
  });
  const run = src => vm.runInContext(src, context);
  for (const name of ["i18n_dict", "i18n_core", "settings_studio"]) {
    run(fs.readFileSync(path.join(__dirname, "../ui/js", name + ".js"), "utf8"));
  }
  run("_activeUiLang = state.language");
  run("populateSettingsForm(state.config)");
  const select = provider => context.setEditingProvider(provider);
  const input = (id, value) => {
    el[id].value = value;
    el[id].inputHandler?.();
    el.settingsPanel.inputHandler();
  };
  return { el, run, select, input, pending, played, notices, calls, state };
}

test("voice list arrows move focus without selecting a voice or paying for a preview", () => {
  const { el, calls } = settings("en");
  let active = 0;
  const rows = [0,1,2].map(i=>({tabIndex:i ? -1 : 0,focus(){active=i;}}));
  el.engineMenuList.querySelectorAll = () => rows;
  const press = key => el.engineMenuList.keydownHandler({target:rows[active],key,preventDefault:noop,stopPropagation:noop});
  for (const [key, expected] of [["ArrowDown",1],["End",2],["ArrowDown",2],["ArrowUp",1],["Home",0]]) {
    press(key);
    assert.equal(active,expected);
    assert.deepEqual(rows.filter(row=>row.tabIndex===0),[rows[expected]]);
  }
  assert.equal(calls.length,0);
});

for (const lang of ["en", "zh"]) {
  test(lang + " • remote playback never calls a different window the current chat", () => {
    const {run} = settings(lang);
    assert.equal(run('remoteChatTitle("Current Chat",14)'), "");
    assert.equal(run('remoteChatTitle("当前对话（等待回复…）",14)'), "");
    assert.equal(run('remoteChatTitle("Chat abcdef",14)'), lang === "zh" ? "对话 abcdef" : "Chat abcdef");
    assert.equal(run('remoteChatTitle("雪夜🌙书房",3)'), "雪夜🌙…");
  });

  test(lang + " • distinguish system default from automatic language selection", () => {
    const { run } = settings(lang);
    const automatic = lang === "zh" ? "本机 · 自动" : "Local · Auto";
    assert.equal(run("getEngineBadgeText({})"), automatic);
    assert.equal(run('getEngineBadgeText({localVoice:"auto"})'), automatic);
    assert.equal(run('getEngineBadgeText({localVoice:""})'), lang === "zh" ? "本机 · 系统默认" : "Local · System Default");
    assert.match(run('getEngineBadgeText({localVoice:"Daniel"})'), /Daniel/);
  });

  test(lang + " • show credit links only for matching voice services and quotas", () => {
    const { el, input, run, state, calls } = settings(lang);
    assert.equal(el.geminiBenefits.hidden, false);
    state.config.geminiBaseUrl = "https://proxy.example.org";
    run("syncKeyHintsUI(state.config)");
    assert.equal(el.geminiBenefits.hidden, true);

    assert.equal(el.bailianBenefits.hidden, false);
    assert.equal(el.bailianCreditHint.hidden, false);
    el.bailianModelSelect.value = "qwen-audio-3.1-tts-plus";
    el.bailianModelSelect.changeHandler();
    assert.equal(el.bailianCreditHint.hidden, true);
    input("bailianBaseUrlInput", "https://dashscope-intl.aliyuncs.com");
    assert.equal(el.bailianBenefits.hidden, true);
    input("bailianBaseUrlInput", "https://dashscope.aliyuncs.com/");
    assert.equal(el.bailianBenefits.hidden, false);

    assert.equal(el.openaiCreditsLink.hidden, false);
    input("openaiBaseUrlInput", "https://proxy.example.org/v1");
    assert.equal(el.openaiCreditsLink.hidden, true);
    input("openaiBaseUrlInput", "https://api.openai.com/v1");
    state.catalogs.openaiPresets.push({ id: "custom" },
      { id: "openai-realtime-pro", baseUrl: "https://api.openai.com/v1" });
    for (const [preset, hidden] of [["custom", true], ["openai-realtime-pro", false], ["kokoro-local", true]]) {
      el.openaiPresetSelect.value = preset;
      el.openaiPresetSelect.changeHandler();
      assert.equal(el.openaiCreditsLink.hidden, hidden);
    }
    assert.equal(calls.length, 0);
  });

  test(lang + " • a new key pins its endpoint on preview and save", async () => {
    const { el, select, input, run, pending, calls, state } = settings(lang);
    for (const prefix of ["gemini", "elevenlabs"]) {
      select(prefix);
      input(prefix + "ApiKeyInput", "fixture");
      const preview = el.testBtn.clickHandler();
      const base = prefix + "BaseUrl";
      assert.equal(calls.at(-1).args.baseUrl, state.config[base]);
      assert.equal(calls.at(-1).args.apiKey, "fixture");
      pending.shift()("preview");
      await preview;
      assert.equal(run("collectSettingsPatch()")[base], state.config[base]);
      state.config[base] = "https://changed.example.org";
      assert.throws(() => run("collectSettingsPatch()"));
      assert.equal(el[prefix + "ApiKeyInput"].value, "");
    }
    for (const prefix of ["openai", "bailian"]) {
      select(prefix === "openai" ? "openai_compat" : prefix);
      input(prefix + "BaseUrlInput", "");
      input(prefix + "ApiKeyInput", "fixture");
      assert.throws(() => run("collectSettingsPatch()"));
    }
  });

  test(lang + " • changing endpoints discards old credentials and permits a new key", async () => {
    const { el, select, input, run, pending, calls } = settings(lang);
    select("openai_compat");
    input("openaiApiKeyInput", "fixture-1");
    el.openaiPresetSelect.value = "kokoro-local";
    el.openaiPresetSelect.changeHandler();
    assert.equal(el.openaiApiKeyInput.value, "");
    assert.equal(el.openaiKeyHint.textContent, run('t("keyLocalOptional")'));
    const preview = el.testBtn.clickHandler();
    assert.equal(calls[0].args.apiKey, undefined);
    assert.match(calls[0].args.baseUrl, /127\.0\.0\.1/);
    pending.shift()("preview");
    await preview;
    input("openaiApiKeyInput", "fixture-2");
    input("openaiBaseUrlInput", "https://voice.example.org/v1");
    assert.equal(el.openaiApiKeyInput.value, "");
    input("openaiApiKeyInput", "fixture-3");
    assert.equal(run("collectSettingsPatch()").openaiApiKey, "fixture-3");
    el.openaiBaseUrlInput.value = "https://other.example.org/v1";
    assert.throws(() => run("collectSettingsPatch()"));
    select("bailian");
    input("bailianApiKeyInput", "fixture-4");
    input("bailianBaseUrlInput", "https://voice.example.org");
    assert.equal(el.bailianApiKeyInput.value, "");
  });

  test(lang + " • close and switch discard hidden credentials and reveal state", () => {
    const { el, select, input, run } = settings(lang);
    for (const provider of ["openai_compat", "gemini", "bailian", "elevenlabs"]) {
      select(provider);
      const prefix = provider.split("_")[0];
      const id = prefix + "ApiKeyInput";
      input(id, "fixture");
      el[id].type = "text";
      run("showSettings(false)");
      assert.equal(el[id].type, "password");
      assert.equal(el[id].value, "");
      el.settingsPanel.hidden = false;
      select(provider);
      input(id, "fixture");
      select("local");
      assert.equal(el[id].value, "");
      const patch = run("collectSettingsPatch()");
      assert.equal(patch.provider, "local");
      assert.ok(!Object.keys(patch).some(k => /^(gemini|bailian|elevenlabs|openai)/.test(k)));
    }
  });

  test(lang + " • late preview cannot replace a new one or report success after cancel", async () => {
    const { el, pending, played, notices, run, select, input } = settings(lang);
    const old = el.testBtn.clickHandler();
    run("showSettings(false)");
    el.settingsPanel.hidden = false;
    input("localVoiceSelect", "Daniel");
    const current = el.testBtn.clickHandler();
    pending.pop()("current");
    await current;
    pending.shift()("stale");
    await old;
    assert.deepEqual(played, ["current"]);
    assert.equal(notices.length, 1);
    assert.equal(el.testBtn.textContent, run('t("stopTestVoice")'));
    await el.testBtn.clickHandler();
    for (const cancel of [() => el.testBtn.clickHandler(), () => input("localVoiceSelect", "Alex"),
                          () => select("gemini")]) {
      const wait = el.testBtn.clickHandler();
      cancel();
      pending.shift()("cancelled");
      await wait;
    }
    assert.deepEqual(played, ["current"]);
    assert.equal(notices.length, 1);
  });

  test(lang + " • playback rejection shows a localized error without a success toast", async () => {
    const { el, pending, notices, run } = settings(lang);
    el.previewAudioEl.play = async () => { throw new Error("NotAllowedError"); };
    const request = el.testBtn.clickHandler();
    assert.equal(notices.length, 0);
    pending.shift()("blocked");
    await request;
    assert.deepEqual(notices, [{ type: "error", text: run('t("previewPlaybackError")') }]);
    assert.equal(el.testBtn.textContent, run('t("testVoice")'));
  });
}

test("a launch must match both the host metadata and the selected conversation", () => {
  const src = fs.readFileSync(path.join(__dirname, "../ui/js/app.js"), "utf8");
  const match = vm.runInNewContext(src.slice(src.indexOf("function confirmedLaunchSource("),
      src.indexOf("async function loadReader(")) + "\nconfirmedLaunchSource");
  const launch = { initialSourceToken: "a" };
  const state = { hostSourceToken: "a", hostConversationId: "Alpha", selectedConversationId: "Alpha" };
  assert.equal(match(launch, state), true);
  assert.equal(match({}, state), false);
  assert.equal(match(launch, { ...state, hostSourceToken: "b" }), false);
  assert.equal(match(launch, { ...state, selectedConversationId: "Beta" }), false);
  assert.equal(match(launch, { boundConversationId: "Beta", selectedConversationId: "Beta" }), false);
});
