// Calibrated Dual-Scene Web Audio DSP, Procedural Soundscapes, Idle Suspend & Local Focus Music.

const DUCK_FACTOR = 0.3981072; // Exact -8.0 dB ducking during active speech

const sceneBuffers = new Map();
const scenePositions = new Map();
let sceneContext = null;
let ambientMasterInput = null;
let ambientMasterCtx = null;
let voiceMix = null;
let voiceMixLoading = null;
let mediaSource = null;
let analyser = null;
let analyserData = null;

// Two independent ambient channels: primary scene + secondary soft-mix layer
let primaryChannel = null;
let layerChannel = null;
let primaryGen = 0;
let layerGen = 0;
let primaryReq = "";
let layerReq = "";
const dyingChannels = { primary: new Set(), layer: new Set() };
let sceneSaveInFlight = 0;

let previewTimer = null;
let sceneStopTimer = null;
let idleAudioSuspendTimer = null;
const MAX_SCENE_BUFFERS = 3;
let previewing = false;
let voiceAudible = false;
const failedCustomAudios = new Set();
const warnedCustomAudioErrors = new Set();
const customAudioTrims = new Map();

function clearCustomAudioCaches() {
  failedCustomAudios.clear();
  warnedCustomAudioErrors.clear();
  customAudioTrims.clear();
  for (const key of [...sceneBuffers.keys()]) {
    if (typeof key === "string" && key.startsWith("custom_audio:")) {
      sceneBuffers.delete(key);
    }
  }
}

function computeBufferAutoTrim(buffer) {
  if (!buffer || !buffer.length || !buffer.numberOfChannels) return 1.0;
  const sr = Number(buffer.sampleRate) || 48000;
  const len = buffer.length;
  const chCount = Math.min(2, buffer.numberOfChannels);
  // Skip 100 ms AAC periodic pre/post-roll edges when present so the loop body drives loudness
  const edge = len > sr * 2 ? Math.round(0.1 * sr) : 0;
  const bodyLen = Math.max(1, len - 2 * edge);
  const maxSamples = Math.min(bodyLen, Math.round(sr * 90));
  const scanStart = edge + Math.floor((bodyLen - maxSamples) / 2);

  // ITU-R BS.1770-4 exact two-stage K-weighting biquad filters for buffer.sampleRate
  const k1 = Math.tan((Math.PI * 1681.974450955533) / sr);
  const vh = Math.pow(10, 3.999843853973347 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const q1 = 0.7071752369554196;
  const a10 = 1 + k1 / q1 + k1 * k1;
  const b10 = (vh + (vb * k1) / q1 + k1 * k1) / a10;
  const b11 = (2 * (k1 * k1 - vh)) / a10;
  const b12 = (vh - (vb * k1) / q1 + k1 * k1) / a10;
  const a11 = (2 * (k1 * k1 - 1)) / a10;
  const a12 = (1 - k1 / q1 + k1 * k1) / a10;

  const k2 = Math.tan((Math.PI * 38.13547087602444) / sr);
  const q2 = 0.5003270373238773;
  const a20 = 1 + k2 / q2 + k2 * k2;
  const b20 = 1 / a20;
  const b21 = -2 / a20;
  const b22 = 1 / a20;
  const a21 = (2 * (k2 * k2 - 1)) / a20;
  const a22 = (1 - k2 / q2 + k2 * k2) / a20;

  // O(N) 100 ms sub-block accumulation -> overlapping 400 ms BS.1770 gated blocks
  const hop = Math.max(1, Math.round(0.1 * sr));
  const subCount = Math.floor(maxSamples / hop);
  const chWeight = chCount === 1 ? 2.0 : 1.0; // WebAudio speakers up-mix copies mono onto L & R
  if (subCount < 4) {
    let eSum = 0;
    for (let c = 0; c < chCount; c++) {
      const data = buffer.getChannelData(c);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, v1 = 0, v2 = 0;
      let chE = 0;
      for (let i = 0; i < maxSamples; i++) {
        const x0 = data[scanStart + i];
        const y0 = b10 * x0 + b11 * x1 + b12 * x2 - a11 * y1 - a12 * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
        const v0 = b20 * y0 + b21 * u1 + b22 * u2 - a21 * v1 - a22 * v2;
        u2 = u1; u1 = y0; v2 = v1; v1 = v0;
        chE += v0 * v0;
      }
      eSum += (chE / maxSamples) * chWeight;
    }
    if (!Number.isFinite(eSum) || eSum < 1e-11) return 1.0;
    const lufs = -0.691 + 10 * Math.log10(eSum);
    const trim = Math.pow(10, (-22.0 - lufs) / 20) / 0.40;
    return Number.isFinite(trim) ? Math.max(0.18, Math.min(6.0, trim)) : 1.0;
  }

  const subEnergy = new Float64Array(subCount);
  for (let c = 0; c < chCount; c++) {
    const data = buffer.getChannelData(c);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, v1 = 0, v2 = 0;
    for (let b = 0; b < subCount; b++) {
      const off = scanStart + b * hop;
      let acc = 0;
      for (let j = 0; j < hop; j++) {
        const x0 = data[off + j];
        const y0 = b10 * x0 + b11 * x1 + b12 * x2 - a11 * y1 - a12 * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
        const v0 = b20 * y0 + b21 * u1 + b22 * u2 - a21 * v1 - a22 * v2;
        u2 = u1; u1 = y0; v2 = v1; v1 = v0;
        acc += v0 * v0;
      }
      subEnergy[b] += (acc / hop) * chWeight;
    }
  }

  const absThresh = Math.pow(10, (-70.0 + 0.691) / 10);
  const g1 = [];
  let g1Sum = 0;
  for (let b = 0; b <= subCount - 4; b++) {
    const blockE = 0.25 * (subEnergy[b] + subEnergy[b + 1] + subEnergy[b + 2] + subEnergy[b + 3]);
    if (blockE > absThresh) {
      g1.push(blockE);
      g1Sum += blockE;
    }
  }
  if (!g1.length) return 1.0;
  const relThresh = (g1Sum / g1.length) * 0.1; // -10 LU relative gate
  const g2 = [];
  let g2Sum = 0;
  for (let i = 0; i < g1.length; i++) {
    if (g1[i] > relThresh) {
      g2.push(g1[i]);
      g2Sum += g1[i];
    }
  }
  const active = g2.length ? g2 : g1;
  const activeMean = g2.length ? g2Sum / g2.length : g1Sum / g1.length;
  active.sort((a, b) => a - b);
  const lufsI = -0.691 + 10 * Math.log10(Math.max(activeMean, 1e-12));
  const p50 = -0.691 + 10 * Math.log10(Math.max(active[Math.floor(active.length / 2)], 1e-12));
  const blended = 0.65 * lufsI + 0.35 * p50;
  // Unify to exact built-in target: -22.0 LUFS @ 50% (ANCHOR_50 = 0.40), -14.0 LUFS @ 100%
  const trim = Math.pow(10, (-22.0 - blended) / 20) / 0.40;
  if (!Number.isFinite(trim)) return 1.0;
  return Math.max(0.18, Math.min(6.0, trim));
}

function getCalibratedTrim(name) {
  if (typeof name === "string" && name.startsWith("custom_audio:")) {
    return customAudioTrims.get(name) ?? 1.0;
  }
  const rec = (typeof CALIBRATED_SCENES === "object" && CALIBRATED_SCENES) ? CALIBRATED_SCENES[name] : null;
  if (rec && Number.isFinite(Number(rec.trimLinear))) return Number(rec.trimLinear);
  const fallback = { rain: 1.766, fireplace: 3.124, vinyl: 2.921, train: 2.913, salt: 5.133, gemini: 2.570, study: 2.673, pad: 2.483 };
  return fallback[name] || 1.0;
}

function getSaltAudioClockSeconds() {
  if (primaryChannel && primaryChannel.name === "salt" && sceneContext && sceneContext.state === "running") {
    return (primaryChannel.offset + Math.max(0, sceneContext.currentTime - primaryChannel.started)) % 32;
  }
  return NaN;
}


// another window claiming ambient focus or global close immediately preempts & silences this one).
function isAnySoundscapeActive() {
  if (state.choosingVoice) return false;
  if (sessionClosed()) return false;
  if (previewing) return !document.hidden;
  if (document.hidden && !state.crossWindowAmbient && !isSpeechSessionActive()) return false;
  if (isRemoteAmbientLive()) return false;
  if (state.planBPausedByFocusLoss && !isSpeechSessionActive()) return false;
  if (!state.ownsAmbientFocus) return false;
  const hasVol = Number(state.sceneVolumeVal || 0) > 0 || (Boolean(state.layerScene) && Number(state.layerVolumeVal || 0) > 0);
  const primaryAudio = typeof effectivePrimaryAudio === "function" ? effectivePrimaryAudio() : state.currentScene;
  return Boolean(state.companionActive && hasVol && (primaryAudio || state.layerScene));
}

// Perceptual broadcast-fader volume curve unified across all built-in and custom scenes:
// - 20%–30%: -32.2 to -28.8 LUFS (immediately audible, cozy quiet presence)
// - 50% (ANCHOR_50 = 0.40): -22.0 LUFS standalone / -30.0 LUFS ducked (-8.0 dB) during TTS speech
// - 100% (+8.0 dB): -14.0 LUFS pure-listening loudness, safeguarded by the C2 ambient master limiter
function sliderToBaseGain(sliderVal) {
  const s = Math.max(0, Math.min(100, Number(sliderVal || 0)));
  if (s <= 0) return 0;
  const ANCHOR_50 = 0.40;
  if (s >= 50) {
    return ANCHOR_50 * Math.pow(10, ((s - 50) * 0.16) / 20);
  }
  if (s >= 10) {
    return ANCHOR_50 * Math.pow(10, ((s - 50) * 0.34) / 20);
  }
  const gainAt10 = ANCHOR_50 * Math.pow(10, -13.6 / 20);
  const t = s / 10;
  return gainAt10 * (0.35 * t + 0.65 * t * t);
}

function computeChannelGain(sceneName, sliderVal, isLayer = false) {
  const effSlider = (previewing && !isLayer && Number(sliderVal || 0) <= 0) ? 50 : sliderVal;
  const base = sliderToBaseGain(effSlider);
  const trim = getCalibratedTrim(sceneName);
  const duck = (voiceAudible && !previewing) ? DUCK_FACTOR : 1.0;
  const layerScale = isLayer ? 0.72 : 1.0;
  return Math.min(7.5, base * trim * duck * layerScale) * sleepGain;
}

function cancelSceneStop() {
  if (sceneStopTimer) { clearTimeout(sceneStopTimer); sceneStopTimer = null; }
}

function scheduleSceneStop(immediate = false) {
  cancelSceneStop();
  if (immediate) {
    voiceAudible = false;
    syncScene();
    syncMusicDucking();
    return;
  }
  sceneStopTimer = setTimeout(() => {
    sceneStopTimer = null;
    if (!hasSpeechWork()) {
      voiceAudible = false;
      evaluatePlanBAmbientFocus();
      syncScene();
      syncMusicDucking();
    }
  }, 360);
}

function persistSceneSettings() {
  if (sceneSaveTimer) clearTimeout(sceneSaveTimer);
  sceneSaveTimer = setTimeout(() => {
    sceneSaveTimer = null;
    sceneSaveInFlight += 1;
    callTool("vr_save_settings", {
      scene: state.currentScene,
      artwork: state.currentArtwork,
      snowAmount: state.snowAmount,
      diptychLeft: state.diptychLeft,
      diptychRight: state.diptychRight,
      studyGeminiVariant: state.studyGeminiVariant,
      customArtFile: state.customArtFile,
      sceneVolume: state.sceneVolumeVal,
      layerScene: state.layerScene,
      layerVolume: state.layerVolumeVal,
      uiSoundVolume: Number.isFinite(Number(state.uiSoundVolumeVal)) ? Number(state.uiSoundVolumeVal) : 50,
      companionActive: state.companionActive,
      scenicMuted: state.scenicMutedByUser,
      musicVolume: state.musicVolumeVal,
      activeSpace: state.space,
      visualMode: state.visualMode,
      readBackdrop: state.readBackdrop,
      sceneMotion: state.sceneMotion,
      scenicSubtitles: state.scenicSubtitles,
      crossWindowAmbient: state.crossWindowAmbient,
    }).then((res) => {
      if (res?.config) state.sceneSavedThrough = state.stateReqSeq;
      if (res?.config && state.config && sceneSaveInFlight <= 1 && sceneSaveTimer === null) {
        Object.assign(state.config, res.config);
      }
    }).catch(() => {}).finally(() => {
      sceneSaveInFlight = Math.max(0, sceneSaveInFlight - 1);
    });
  }, 240);
}

// ── Procedural Audio Generators (Vinyl Patina, Warm Pad & 32s Salt Gorge) ──

function createVinylPatinaBuffer(ctx) {
  const sr = ctx.sampleRate;
  const secs = 8;
  const len = sr * secs;
  const buf = ctx.createBuffer(2, len, sr);
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp = 0;
    for (let i = 0; i < len; i++) {
      const w = rand();
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.026;
      b6 = w * 0.115926;
      lp += 0.28 * (pink - lp);
      out[i] = lp;
    }
    const tickCount = Math.floor(secs * 4.5);
    for (let t = 0; t < tickCount; t++) {
      const pos = Math.floor(((rand() + 1) * 0.5) * (len - 200));
      let amp = (0.032 + ((rand() + 1) * 0.5) * 0.095) * (rand() > 0 ? 1 : -1);
      const decay = 0.84 + ((rand() + 1) * 0.5) * 0.07;
      for (let k = 0; k < 90 && pos + k < len; k++) {
        out[pos + k] += amp;
        amp *= (k % 3 === 0 ? -decay : decay);
      }
    }
  }
  return Promise.resolve(buf);
}

// One 32-second turn through the Salt Gorge: stereo wind + 7 distant anchor-chain links with echoes.
// Async-sliced across channels/stages so first synthesis never stalls 60fps canvas motion.
async function createSaltGorgeBuffer(ctx) {
  const sr = 24000;
  const duration = 32;
  const frames = sr * duration;
  const buf = ctx.createBuffer(2, frames, sr);
  const tau = 2 * Math.PI;
  const pitches = [98.9, 169.3, 240.2, 397.4, 643.2, 805.8, 1458, 1903];
  const yieldFrame = () => new Promise((r) => setTimeout(r, 0));
  for (let ch = 0; ch < 2; ch++) {
    let seed = 2934582 + 589 * ch;
    let lo = 0, mid = 0, top = 0, bass = 0;
    const out = buf.getChannelData(ch);
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2147483648 - 1;
    };
    const chunkFrames = 192000; // 8s slice (~40ms work)
    for (let base = 0; base < frames; base += chunkFrames) {
      const end = Math.min(frames, base + chunkFrames);
      for (let j = base; j < end; j++) {
        const t = j / sr;
        const w = random();
        const f = (t * tau) / 32;
        lo += 0.022 * (w - lo);
        mid += 0.068 * (w - mid);
        top += 0.27 * (w - top);
        bass += 0.003 * (lo - bass);
        const v = 0.63 + 0.17 * Math.sin(4 * f + 0.56 * ch) + 0.12 * Math.sin(7 * f + 1.4) + 0.08 * Math.sin(f * 13 + ch);
        const air = (0.76 * (lo - bass) + 0.09 * (mid - lo) + 0.018 * (top - mid)) * v;
        const hum = 0.011 * Math.sin(59.625 * t * tau + 0.88 * Math.sin(f * 4)) + 0.005 * Math.sin(126.75 * t * tau + 2 * Math.sin(7 * f) - ch * 0.28);
        out[j] = air * Math.min(1, j / 1100, (frames - 1 - j) / 1100) + hum * (0.63 + 0.27 * Math.sin(3 * f));
      }
      await yieldFrame();
    }
    const times = [10.24, 11.63, 12.81, 13.86, 14.77, 15.65, 16.43];
    const linkAmp = [0.64, 0.83, 0.74, 0.96, 0.78, 0.71, 0.55];
    const echoDelay = [0, 0.289, 0.59];
    const echoAmp = [1, 0.35, 0.18];
    const harmonics = [0.05, 0.053, 0.035, 0.031, 0.013, 0.012, 0.007, 0.004];
    const strikeDecay = Math.exp(-21 / sr);
    const attackFrames = Math.round(0.005 * sr); // 120 samples
    const invAttack = 1 / attackFrames;
    // Pre-allocate small typed arrays for zero-GC damped complex phasor recurrence (identical acoustics, >15x faster)
    const re = new Float64Array(8);
    const im = new Float64Array(8);
    const cr = new Float64Array(8);
    const ci = new Float64Array(8);
    for (let i = 0; i < times.length; i++) {
      for (let echo = 0; echo < 3; echo++) {
        const start = Math.floor(sr * (times[i] + echoDelay[echo] + 0.0042 * (echo === 1 ? 1 - ch : ch)));
        const level = linkAmp[i] * echoAmp[echo] * (ch ? 0.9 : 1);
        const span = Math.min(Math.floor(sr * 3.25), frames - start);
        const pitchScale = 1 + 0.004 * i - 0.0012 * echo;
        for (let k = 0; k < 8; k++) {
          const omega = (tau * pitches[k] * pitchScale) / sr;
          const damp = Math.exp(-(2.2 + k * 0.68) / sr);
          re[k] = harmonics[k];
          im[k] = 0;
          cr[k] = damp * Math.cos(omega);
          ci[k] = damp * Math.sin(omega);
        }
        let strikeEnv = 0.038;
        for (let j = 0; j < span; j++) {
          let wave = im[0] + im[1] + im[2] + im[3] + im[4] + im[5] + im[6] + im[7];
          for (let k = 0; k < 8; k++) {
            const r0 = re[k], i0 = im[k], c = cr[k], s = ci[k];
            re[k] = r0 * c - i0 * s;
            im[k] = r0 * s + i0 * c;
          }
          const att = j < attackFrames ? j * invAttack : 1;
          out[start + j] += level * (wave + random() * strikeEnv) * att;
          strikeEnv *= strikeDecay;
        }
      }
    }
    for (let j = 0; j < frames; j++) out[j] = Math.tanh(out[j] * 1.24) * 0.82;
    await yieldFrame();
  }
  return buf;
}

function createWarmPadBuffer(ctx) {
  const sr = ctx.sampleRate;
  const secs = 12;
  const len = sr * secs;
  const buf = ctx.createBuffer(2, len, sr);
  const freqs = [
    [[73.42, 0.34], [110.0, 0.28], [164.81, 0.16], [220.0, 0.09]],
    [[73.58, 0.34], [109.85, 0.28], [165.05, 0.16], [219.75, 0.09]],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    const fset = freqs[ch];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const lfo = 0.86 + 0.14 * Math.sin((2 * Math.PI * t) / secs);
      let s = 0;
      for (let k = 0; k < fset.length; k++) {
        s += fset[k][1] * Math.sin(2 * Math.PI * fset[k][0] * t);
      }
      out[i] = s * 0.18 * lfo;
    }
  }
  return Promise.resolve(buf);
}

function touchSceneBufferLru(name, promise) {
  sceneBuffers.delete(name);
  sceneBuffers.set(name, promise);
  if (sceneBuffers.size > MAX_SCENE_BUFFERS) {
    const protectedKeys = new Set([name, primaryChannel?.name, layerChannel?.name, primaryReq, layerReq].filter(Boolean));
    for (const k of sceneBuffers.keys()) {
      if (sceneBuffers.size <= MAX_SCENE_BUFFERS) break;
      if (!protectedKeys.has(k)) sceneBuffers.delete(k);
    }
  }
}

function getSceneBuffer(name) {
  if (sceneBuffers.has(name)) {
    const existing = sceneBuffers.get(name);
    touchSceneBufferLru(name, existing);
    return existing;
  }
  if (name === "salt") {
    const p = createSaltGorgeBuffer(sceneContext);
    touchSceneBufferLru("salt", p);
    return p;
  }
  const node = document.getElementById("recording-" + name);
  if (node) {
    const encoded = node.textContent.trim();
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    touchSceneBufferLru(name, sceneContext.decodeAudioData(bytes.buffer).catch((error) => {
      sceneBuffers.delete(name);
      throw error;
    }));
  } else if (["rain", "fireplace", "vinyl", "train", "gemini", "study", "pad"].includes(name)) {
    const promise = callTool("vr_get_scene_audio", { scene: name }).then((res) => {
      const b64 = res?.audioBase64 || "";
      if (!b64) throw new Error("Missing lazy scene audio: " + name);
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return sceneContext.decodeAudioData(bytes.buffer.slice(0));
    }).catch((error) => {
      if (name === "vinyl") return createVinylPatinaBuffer(sceneContext);
      if (name === "pad") return createWarmPadBuffer(sceneContext);
      sceneBuffers.delete(name);
      throw error;
    });
    touchSceneBufferLru(name, promise);
  } else if (typeof name === "string" && name.startsWith("custom_audio:")) {
    const filename = name.slice("custom_audio:".length);
    const loadAudio = async () => {
      try {
        // Reuse already-registered vr_load_local_art ({ filename }) so host tool allowlists never block custom loops.
        const res = await callTool("vr_load_local_art", { filename });
        if (res?.audioBase64) return res;
      } catch (primaryErr) {
        try {
          const res2 = await callTool("vr_load_local_art_audio", { filename });
          if (res2?.audioBase64) return res2;
        } catch {}
        throw primaryErr;
      }
      return await callTool("vr_load_local_art_audio", { filename });
    };
    const promise = loadAudio().then((res) => {
      const b64 = res?.audioBase64 || "";
      if (!b64) throw new Error("Missing custom audio: " + filename);
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return sceneContext.decodeAudioData(bytes.buffer.slice(0));
    }).then((decoded) => {
      customAudioTrims.set(name, computeBufferAutoTrim(decoded));
      return decoded;
    }).catch((error) => {
      sceneBuffers.delete(name);
      throw error;
    });
    touchSceneBufferLru(name, promise);
  } else {
    return Promise.reject(new Error("Missing recording " + name));
  }
  return sceneBuffers.get(name);
}

// ── Voice Spatialization & Analog Warmth Chain ──

function makeAnalogWarmthCurve() {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * 1.15) / 1.15;
  }
  return curve;
}

function makeVoiceMix(context, kernel) {
  const input = context.createGain();
  analyser = context.createAnalyser();
  analyser.fftSize = 64;
  analyser.smoothingTimeConstant = 0.84;
  analyserData = new Uint8Array(analyser.frequencyBinCount);
  input.connect(analyser);

  const dry = context.createGain();
  const wet = context.createGain();
  const vinylGain = context.createGain();
  dry.gain.value = 1;
  wet.gain.value = 0;
  vinylGain.gain.value = 0;

  const mono = context.createGain();
  mono.channelCount = 1;
  mono.channelCountMode = "explicit";
  const room = context.createConvolver();
  room.normalize = false;
  room.buffer = kernel;
  input.connect(dry).connect(context.destination);
  input.connect(mono).connect(room).connect(wet).connect(context.destination);

  const lowShelf = context.createBiquadFilter();
  lowShelf.type = "lowshelf";
  lowShelf.frequency.value = 240;
  lowShelf.gain.value = 2.2;
  const highShelf = context.createBiquadFilter();
  highShelf.type = "highshelf";
  highShelf.frequency.value = 6400;
  highShelf.gain.value = -3.2;
  const shaper = context.createWaveShaper();
  shaper.curve = makeAnalogWarmthCurve();
  shaper.oversample = "2x";
  input.connect(lowShelf).connect(highShelf).connect(shaper).connect(vinylGain).connect(context.destination);

  let mode = "dry";
  return {
    input,
    setMode(nextMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      const now = context.currentTime;
      dry.gain.setTargetAtTime(nextMode === "dry" ? 1 : 0, now, 0.035);
      wet.gain.setTargetAtTime(nextMode === "rain" ? 1 : 0, now, 0.035);
      vinylGain.gain.setTargetAtTime(nextMode === "vinyl" ? 1 : 0, now, 0.035);
    },
  };
}

function updateVoiceRoute() {
  if (!voiceMix) return;
  const ambientLive = isAnySoundscapeActive();
  const mode = !ambientLive ? "dry" : state.currentScene === "rain" ? "rain" : state.currentScene === "vinyl" ? "vinyl" : "dry";
  // Binding an element to Web Audio is permanent. Only bind for a real effect.
  if (mode !== "dry" && !el.audioEl.paused && sceneContext?.state === "running" && !mediaSource) {
    if (el.audioEl.src.startsWith("data:audio/")) {
      try {
        mediaSource = sceneContext.createMediaElementSource(el.audioEl);
        mediaSource.connect(voiceMix.input);
      } catch {}
    }
  }
  voiceMix.setMode(mode);
}

function prepareVoiceMix() {
  if (!voiceMixLoading) {
    voiceMixLoading = getSceneBuffer("near-voice").then((decoded) => {
      const kernel = sceneContext.createBuffer(2, decoded.length, decoded.sampleRate);
      const scale = 48000 / decoded.sampleRate;
      for (let ear = 0; ear < 2; ear++) {
        const samples = kernel.getChannelData(ear);
        samples.set(decoded.getChannelData(ear));
        for (let i = 0; i < samples.length; i++) samples[i] *= scale;
      }
      voiceMix = makeVoiceMix(sceneContext, kernel);
      updateVoiceRoute();
      return voiceMix;
    }).catch((err) => { voiceMixLoading = null; throw err; });
  }
  return voiceMixLoading;
}

function ensureSceneContext() {
  if (!sceneContext) {
    sceneContext = new AudioContext();
    sceneContext.addEventListener("statechange", () => {
      if (sceneContext && sceneContext.state === "running") {
        state.ambientBlockedByAutoplay = false;
        updateVoiceRoute();
        if (
          !document.hidden &&
          state.companionActive &&
          !state.scenicMutedByUser &&
          !state.ownsAmbientFocus &&
          !isRemoteAmbientLive() &&
          !state.planBPausedByFocusLoss &&
          (effectivePrimaryAudio() || state.layerScene)
        ) {
          claimAmbientFocus({ ifUnclaimedOnly: true });
        } else {
          syncScene();
        }
      } else if (
        sceneContext &&
        sceneContext.state !== "running" &&
        state.ownsAmbientFocus &&
        state.companionActive &&
        !state.scenicMutedByUser &&
        !sessionClosed() &&
        (primaryChannel || layerChannel)
      ) {
        // macOS CoreAudio / AirPods route change or WebKit interrupt suspended a playing context:
        // attempt a gentle resume when visible, otherwise reflect blocked state honestly.
        setTimeout(() => {
          if (!sceneContext || sceneContext.state === "running" || sessionClosed() || !state.ownsAmbientFocus || !state.companionActive || state.scenicMutedByUser) return;
          if (typeof readerVisible === "function" && readerVisible()) {
            sceneContext.resume?.().catch(() => {});
          }
          setTimeout(() => {
            if (sceneContext && sceneContext.state !== "running" && state.ownsAmbientFocus && state.companionActive && !state.scenicMutedByUser) {
              state.ambientBlockedByAutoplay = true;
              updateSceneUI({ skipArt: true });
            }
          }, 260);
        }, 180);
      }
    });
  }
  return sceneContext;
}

let autoStartAmbientTimer = null;
function scheduleAutoStartAmbient(delayMs = 90) {
  if (autoStartAmbientTimer) return;
  autoStartAmbientTimer = setTimeout(() => {
    autoStartAmbientTimer = null;
    tryAutoStartAmbient();
  }, Math.max(0, delayMs));
}

function tryAutoStartAmbient() {
  if (state.choosingVoice) return false;
  if (!readerVisible() || sessionClosed() || state.audioFocus?.panel?.quiet || state.view !== "player") return;
  if (!state.companionActive || state.scenicMutedByUser) return;
  if (state.audioFocus?.panel?.open === false || state.planBPausedByFocusLoss) return;
  if (isRemoteAmbientLive()) return;
  const primary = effectivePrimaryAudio();
  if (!primary && !state.layerScene) return;
  if (Number(state.sceneVolumeVal || 0) <= 0 && (!state.layerScene || Number(state.layerVolumeVal || 0) <= 0)) return;
  const hasLiveChannel = Boolean(primaryChannel || layerChannel || primaryReq || layerReq);
  if (state.ownsAmbientFocus && sceneContext && sceneContext.state === "running" && hasLiveChannel) {
    state.ambientBlockedByAutoplay = false;
    return;
  }
  if (state.ambientBootTried && sceneContext && sceneContext.state !== "running") return;
  state.ambientBootTried = true;

  try {
    const ctx = ensureSceneContext();
    // Pre-fetch & decode active scene audio immediately even if AudioContext starts suspended
    // under strict iframe autoplay policy, so the very first click plays with 0ms decode latency.
    if (primary && !sceneBuffers.has(primary)) {
      getSceneBuffer(primary).catch(() => {});
    }
    const finishRunning = () => {
      if (!sceneContext || sceneContext.state !== "running") return;
      if (document.hidden || state.scenicMutedByUser || !state.companionActive || isRemoteAmbientLive()) return;
      state.ambientBlockedByAutoplay = false;
      if (!state.ownsAmbientFocus) {
        claimAmbientFocus({ ifUnclaimedOnly: true });
      } else {
        syncScene();
      }
    };
    if (ctx.state === "running") {
      finishRunning();
      return;
    }
    const resPromise = ctx.resume();
    if (resPromise && typeof resPromise.then === "function") {
      resPromise.then(finishRunning).catch(() => {});
    }
    setTimeout(() => {
      if (
        sceneContext &&
        sceneContext.state !== "running" &&
        state.companionActive &&
        !state.scenicMutedByUser &&
        !isRemoteAmbientLive()
      ) {
        state.ambientBlockedByAutoplay = true;
        updateSceneUI();
      }
    }, 240);
  } catch {}
}

function cancelIdleAudioSuspend() {
  if (idleAudioSuspendTimer) {
    clearTimeout(idleAudioSuspendTimer);
    idleAudioSuspendTimer = null;
  }
}

function scheduleIdleAudioSuspend() {
  cancelIdleAudioSuspend();
  if (!sceneContext || sceneContext.state !== "running") return;
  idleAudioSuspendTimer = setTimeout(() => {
    idleAudioSuspendTimer = null;
    if (!sceneContext || sceneContext.state !== "running") return;
    const busy = Boolean(
      primaryChannel ||
      layerChannel ||
      primaryReq ||
      layerReq ||
      dyingChannels.primary.size ||
      dyingChannels.layer.size ||
      previewing ||
      (typeof _sketchAudio !== "undefined" && Boolean(_sketchAudio)) ||
      (mediaSource && isSpeechSessionActive())
    );
    if (!busy) {
      sceneContext.suspend().catch(() => {});
    }
  }, 450);
}

function unlockScene({ force = false } = {}) {
  if (state.choosingVoice) return false;
  if (sessionClosed()) return;
  const wantsAutoClaim = Boolean(
    !document.hidden &&
    state.companionActive &&
    !state.scenicMutedByUser &&
    !state.ownsAmbientFocus &&
    !isRemoteAmbientLive() &&
    !state.planBPausedByFocusLoss &&
    ((typeof effectivePrimaryAudio === "function" ? effectivePrimaryAudio() : (state.currentScene || "")) || state.layerScene)
  );
  // Ordinary narration uses the browser's media element. Do not open a second
  // audio stream for a silent mixer, or interrupt its pending idle suspension.
  const needsVoiceBus = mediaSource && hasSpeechWork();
  if (!force && !isAnySoundscapeActive() && !wantsAutoClaim && !needsVoiceBus && !state.ambientBlockedByAutoplay) return;
  state.ambientBootTried = false;
  cancelIdleAudioSuspend();
  if (sceneContext && sceneContext.state === "running" && !wantsAutoClaim) {
    state.ambientBlockedByAutoplay = false;
    if (isAnySoundscapeActive()) {
      const wantP = typeof effectivePrimaryAudio === "function" ? effectivePrimaryAudio() : (state.currentScene || "");
      const wantL = state.layerScene && state.layerScene !== wantP ? state.layerScene : "";
      const missingP = Boolean(wantP && typeof primaryChannel !== "undefined" && !primaryChannel && !primaryReq);
      const missingL = Boolean(wantL && typeof layerChannel !== "undefined" && !layerChannel && !layerReq);
      if (missingP || missingL) syncScene();
    }
    return;
  }
  try {
    const ctx = ensureSceneContext();
    if (ctx.state !== "running") {
      const p = ctx.resume();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (sceneContext && sceneContext.state === "running") {
            state.ambientBlockedByAutoplay = false;
            if (wantsAutoClaim && !state.ownsAmbientFocus && !isRemoteAmbientLive()) {
              claimAmbientFocus({ ifUnclaimedOnly: true });
            } else {
              updateVoiceRoute();
              syncScene();
            }
          }
        }).catch(() => {});
      }
    } else {
      state.ambientBlockedByAutoplay = false;
    }
    if (wantsAutoClaim) {
      claimAmbientFocus({ ifUnclaimedOnly: true });
    }
  } catch {
    el.sceneNotice.textContent = t("sceneNoticeUnavailable");
  }
}

function hardKillChannel(channel) {
  if (!channel) return;
  if (channel.stopTimer) { clearTimeout(channel.stopTimer); channel.stopTimer = null; }
  try { channel.gain.disconnect(); } catch {}
  for (const n of channel.nodes || []) { try { n.disconnect(); } catch {} }
  try { channel.source.stop(); } catch {}
}

function flushDyingChannels(slot) {
  const bucket = dyingChannels[slot];
  if (!bucket) return;
  for (const ch of bucket) hardKillChannel(ch);
  bucket.clear();
}

function stopSceneChannel(channel, immediately = false, slot = "primary") {
  if (!channel || !sceneContext) return;
  const now = sceneContext.currentTime;
  if (channel.name && channel.source.buffer) {
    const pos = (channel.offset + Math.max(0, now - channel.started)) % channel.source.buffer.duration;
    scenePositions.set(channel.name, pos);
    if (channel.name === "salt" && (state.currentArtwork === "salt" || state.currentArtwork === "salt_helm" || state.currentArtwork === "salt_anchor")) {
      motionEpochMs = performance.now() - pos * 1000;
    }
  }
  if (immediately) {
    hardKillChannel(channel);
    return;
  }
  const bucket = dyingChannels[slot];
  if (bucket) bucket.add(channel);
  try {
    const param = channel.gain.gain;
    const curVal = Number.isFinite(param.value) ? param.value : 0;
    param.cancelScheduledValues(now);
    param.setValueAtTime(curVal, now);
    param.linearRampToValueAtTime(0, now + 0.048);
    channel.source.stop(now + 0.058);
  } catch {
    hardKillChannel(channel);
    if (bucket) bucket.delete(channel);
    return;
  }
  channel.stopTimer = setTimeout(() => {
    channel.stopTimer = null;
    if (bucket) bucket.delete(channel);
  }, 90);
}

// Two-stage C2-smooth transparent brickwall safety limiter for the ambient master bus:
// - Stage 1 (2x oversampled): bit-exact 1.0x linear below 0.68 (-3.35 dBFS), anti-aliased soft-knee to 0.89
// - Stage 2 (1x sample guard): bit-exact linear below 0.90, catches any 2x downsampling overshoot <= 0.95 (-0.45 dBFS)
// Zero hidden makeup gain, zero pumping, identical across Chromium & WebKit, and never touches TTS voiceMix.
function makeSoftLimiterCurve(threshold = 0.68, ceiling = 0.89, maxInput = 4.0) {
  const n = 8193; // odd length -> exact midpoint zero (zero DC offset)
  const curve = new Float32Array(n);
  const span = ceiling - threshold;
  for (let i = 0; i < n; i++) {
    const u = (2 * i) / (n - 1) - 1;
    const x = u * maxInput;
    const ax = Math.abs(x);
    if (ax <= threshold) {
      curve[i] = x;
    } else {
      const y = threshold + span * Math.tanh((ax - threshold) / span);
      curve[i] = x < 0 ? -y : y;
    }
  }
  return curve;
}

function getAmbientDestination() {
  if (!sceneContext) return null;
  if (ambientMasterInput && ambientMasterCtx === sceneContext) return ambientMasterInput;
  const preGain = sceneContext.createGain();
  preGain.gain.value = 0.25; // maps [-4.0, +4.0] (+12 dBFS headroom) cleanly onto WaveShaper [-1, +1]
  const softStage = sceneContext.createWaveShaper();
  softStage.curve = makeSoftLimiterCurve(0.68, 0.89, 4.0);
  softStage.oversample = "2x";
  const guardStage = sceneContext.createWaveShaper();
  guardStage.curve = makeSoftLimiterCurve(0.90, 0.95, 1.0);
  guardStage.oversample = "none";
  preGain.connect(softStage).connect(guardStage).connect(sceneContext.destination);
  ambientMasterInput = preGain;
  ambientMasterCtx = sceneContext;
  return ambientMasterInput;
}

function buildFilteredChannel(name, buffer, gainValue, isPreview) {
  const gain = sceneContext.createGain();
  const source = sceneContext.createBufferSource();
  gain.gain.value = 0;
  source.buffer = buffer;
  source.loop = true;

  const calRec = (typeof CALIBRATED_SCENES === "object" && CALIBRATED_SCENES) ? CALIBRATED_SCENES[name] : null;
  const calStart = Number(calRec?.loopStart);
  const calEnd = Number(calRec?.loopEnd);
  let loopStart = 0;
  let loopEnd = buffer.duration;
  if (Number.isFinite(calStart) && Number.isFinite(calEnd) && calStart >= 0 && calEnd > calStart + 0.5 && calEnd <= buffer.duration - 0.005) {
    loopStart = calStart;
    loopEnd = calEnd;
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;
  } else if (typeof name === "string" && name.startsWith("custom_audio:") && buffer.duration > 1.0) {
    const manifest = typeof getCustomManifest === "function" ? getCustomManifest() : null;
    const fname = name.slice("custom_audio:".length);
    const audioMeta = manifest?.audioLoops?.[fname];
    const mStart = Number(audioMeta?.loopStart);
    const mEnd = Number(audioMeta?.loopEnd);
    if (Number.isFinite(mStart) && Number.isFinite(mEnd) && mStart >= 0 && mEnd > mStart + 0.5 && mEnd <= buffer.duration - 0.005) {
      loopStart = mStart;
      loopEnd = mEnd;
    } else {
      loopStart = 0.08;
      loopEnd = buffer.duration - 0.08;
    }
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;
  }

  const nodes = [];
  let tail = source;
  // W3C WebAudio lowpass/highpass Q is resonance in dB: -3.0103 dB = exact maximally-flat Butterworth (Q_lin = 0.7071)
  const BUTTERWORTH_Q_DB = -3.0103;
  const filterSpec = {
    fireplace: { hp: 55, lp: 10500, q: BUTTERWORTH_Q_DB },
    vinyl:     { hp: 45, lp: 10500, q: BUTTERWORTH_Q_DB },
    train:     { hp: 45, lp: 9500,  q: BUTTERWORTH_Q_DB },
    gemini:    { hp: 40, lp: 11000, q: BUTTERWORTH_Q_DB },
    study:     { hp: 40, lp: 10500, q: BUTTERWORTH_Q_DB },
    pad:       { hp: 45, lp: 10000, q: BUTTERWORTH_Q_DB },
  }[name];

  if (filterSpec) {
    if (filterSpec.hp > 0) {
      const hp = sceneContext.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = filterSpec.hp;
      hp.Q.value = BUTTERWORTH_Q_DB;
      tail.connect(hp);
      tail = hp;
      nodes.push(hp);
    }
    if (filterSpec.lp > 0) {
      const lp = sceneContext.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = filterSpec.lp;
      lp.Q.value = filterSpec.q;
      tail.connect(lp);
      tail = lp;
      nodes.push(lp);
    }
  }
  tail.connect(gain).connect(getAmbientDestination() || sceneContext.destination);
  source.onended = () => {
    source.disconnect();
    for (const n of nodes) { try { n.disconnect(); } catch {} }
    gain.disconnect();
  };

  const started = sceneContext.currentTime;
  const loopDur = Math.max(0.5, loopEnd - loopStart);
  let offset = isPreview ? loopStart : loopStart + ((scenePositions.get(name) || 0) % loopDur);
  if (name === "salt" && !isPreview && typeof getSharedMotionClock === "function") {
    offset = getSharedMotionClock() % 32;
  }
  source.start(started, offset);
  gain.gain.cancelScheduledValues(started);
  gain.gain.setValueAtTime(0, started);
  gain.gain.linearRampToValueAtTime(gainValue, started + 0.08);
  return { name, source, gain, nodes, offset, started, stopTimer: null };
}

async function syncSingleSlot({ slot, wanted, sliderVal, isLayer }) {
  const current = slot === "primary" ? primaryChannel : layerChannel;
  const reqName = slot === "primary" ? primaryReq : layerReq;

  if (!wanted) {
    if (slot === "primary") { ++primaryGen; primaryReq = ""; primaryChannel = null; }
    else { ++layerGen; layerReq = ""; layerChannel = null; }
    stopSceneChannel(current, document.hidden, slot);
    return;
  }

  if (!sceneContext || sceneContext.state !== "running") return;

  const targetGain = computeChannelGain(wanted, sliderVal, isLayer);
  if (current?.name === wanted) {
    if (reqName && reqName !== wanted) {
      if (slot === "primary") { ++primaryGen; primaryReq = ""; }
      else { ++layerGen; layerReq = ""; }
    }
    const now = sceneContext.currentTime;
    const tc = voiceAudible ? 0.10 : 0.18;
    const param = current.gain.gain;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(targetGain, now, tc);
    return;
  }
  if (reqName === wanted) return;

  let gen;
  if (slot === "primary") { primaryReq = wanted; gen = ++primaryGen; }
  else { layerReq = wanted; gen = ++layerGen; }

  try {
    const needsVoiceMix = slot === "primary" && (wanted === "rain" || wanted === "vinyl");
    const [buffer] = await Promise.all([
      getSceneBuffer(wanted),
      needsVoiceMix ? prepareVoiceMix().catch(() => null) : null,
    ]);
    const latestGen = slot === "primary" ? primaryGen : layerGen;
    if (gen !== latestGen) return;
    if (!sceneContext || sceneContext.state !== "running") return;

    flushDyingChannels(slot);
    const prevCh = slot === "primary" ? primaryChannel : layerChannel;
    if (prevCh) stopSceneChannel(prevCh, true, slot);

    // A mix adjustment may have arrived while this same buffer was pending.
    const currentVolume = isLayer ? state.layerVolumeVal : state.sceneVolumeVal;
    const nextCh = buildFilteredChannel(wanted, buffer, computeChannelGain(wanted, currentVolume, isLayer), previewing);
    if (slot === "primary") primaryChannel = nextCh;
    else layerChannel = nextCh;
  } catch (err) {
    const latestGen = slot === "primary" ? primaryGen : layerGen;
    if (gen !== latestGen) return;
    if (slot === "primary" && typeof wanted === "string" && wanted.startsWith("custom_audio:")) {
      failedCustomAudios.add(wanted);
      if (!warnedCustomAudioErrors.has(wanted)) {
        warnedCustomAudioErrors.add(wanted);
        const reason = String(err?.message || err || t("errDecode")).slice(0, 80);
        showToast(t("toastCustomMusicFallback", { err: reason }), "error", 3600);
      }
      const fallbackScene = state.currentScene || "rain";
      if (fallbackScene && fallbackScene !== wanted) {
        try {
          const fbBuf = await getSceneBuffer(fallbackScene);
          if (gen === primaryGen && sceneContext && sceneContext.state === "running") {
            flushDyingChannels(slot);
            if (primaryChannel) stopSceneChannel(primaryChannel, true, slot);
            primaryChannel = buildFilteredChannel(
              fallbackScene,
              fbBuf,
              computeChannelGain(fallbackScene, state.sceneVolumeVal, isLayer),
              previewing
            );
            return;
          }
        } catch {}
      }
    }
    if (slot === "primary") { stopSceneChannel(primaryChannel, true, slot); primaryChannel = null; }
    else { stopSceneChannel(layerChannel, true, slot); layerChannel = null; }
  } finally {
    const latestGen = slot === "primary" ? primaryGen : layerGen;
    if (gen === latestGen) {
      if (slot === "primary") primaryReq = "";
      else layerReq = "";
    }
  }
}

function cancelPreview() {
  clearTimeout(previewTimer);
  previewing = false;
}

function endAudition() {
  if (!previewing) return;
  cancelPreview();
  syncScene();
}

function getCustomAudioSpec() {
  if (!state.customArtFile) return { file: "", label: "" };
  const manifest = getCustomManifest();
  const item = getCustomItemMeta(state.customArtFile);
  const pair = isCustomDiptychActive() ? getCustomPairForFile(state.customArtFile) : null;
  const file = (pair?.audioFile || item?.audioFile || manifest?.defaultAudioFile || "").trim();
  const label = (pair?.audioLabel || item?.audioLabel || manifest?.defaultAudioLabel || (file ? file.replace(/\.[^.]+$/, "") : "")).trim();
  return { file, label };
}

function effectivePrimaryAudio() {
  if (state.customArtFile) {
    const spec = getCustomAudioSpec();
    if (spec.file) {
      const key = "custom_audio:" + spec.file;
      if (!failedCustomAudios.has(key)) return key;
    }
  }
  return state.currentScene || "";
}

function getSceneDisplayLabel(sceneKey) {
  if (!sceneKey) return "";
  if (typeof sceneKey === "string" && sceneKey.startsWith("custom_audio:")) {
    const spec = getCustomAudioSpec();
    return spec.label || sceneKey.slice("custom_audio:".length).replace(/\.[^.]+$/, "");
  }
  return getSceneLabel(sceneKey);
}

function sceneStatusText() {
  if (previewing) return t("sceneNoticePreview");
  if (isRemoteAmbientLive()) {
    const a = state.audioFocus?.ambient || {};
    const who = remoteChatTitle(a.conversationTitle, 8);
    return who ? t("sceneNoticeRemote", { who }) : t("sceneElsewhere");
  }
  if (state.planBPausedByFocusLoss && state.companionActive) {
    return t("sceneNoticeBlur");
  }
  if (state.ambientBlockedByAutoplay && (!sceneContext || sceneContext.state !== "running") && state.companionActive && !state.scenicMutedByUser) {
    return t("sceneNoticeGesture");
  }
  const activePrimary = effectivePrimaryAudio();
  if (state.companionActive && (activePrimary || state.layerScene)) {
    const p = getSceneDisplayLabel(activePrimary);
    const l = state.layerScene && state.layerScene !== activePrimary ? getSceneDisplayLabel(state.layerScene) : "";
    const label = p && l ? `${p} + ${l}` : (p || l);
    return voiceAudible ? t("sceneNoticeDucked", { label }) : t("sceneNoticePlaying", { label });
  }
  return t("sceneNoticeMuted");
}


function isEffectiveAmbientOn() {
  if (isRemoteAmbientLive()) return true;
  if (state.ambientBlockedByAutoplay && (!sceneContext || sceneContext.state !== "running") && !state.musicPlaying) return false;
  if (state.planBPausedByFocusLoss && !isSpeechSessionActive()) return false;
  const hasVol =
    Number(state.sceneVolumeVal || 0) > 0 ||
    (Boolean(state.layerScene) && Number(state.layerVolumeVal || 0) > 0) ||
    Boolean(state.musicPlaying);
  const primaryAudio = typeof effectivePrimaryAudio === "function" ? effectivePrimaryAudio() : state.currentScene;
  return Boolean(state.companionActive && hasVol && (primaryAudio || state.layerScene || state.musicPlaying));
}


function toggleAmbientSound({ fromScenic = false } = {}) {
  if (isRemoteAmbientLive()) {
    muteAmbientGlobally();
    showToast(t("toastAmbientMuted"), "info", 1800);
    return;
  }
  const blockedByGate = Boolean(
    state.ambientBlockedByAutoplay &&
    (!sceneContext || sceneContext.state !== "running") &&
    !state.musicPlaying
  );
  const effectivelyOn = Boolean(
    !blockedByGate &&
    state.companionActive &&
    (Number(state.sceneVolumeVal || 0) > 0 || (Boolean(state.layerScene) && Number(state.layerVolumeVal || 0) > 0) || state.musicPlaying)
  );
  const next = !effectivelyOn;
  state.companionActive = next;
  state.scenicMutedByUser = !next;
  state.planBPausedByFocusLoss = false;

  if (next) {
    failedCustomAudios.clear();
    if (!effectivePrimaryAudio() && !state.layerScene) {
      state.currentScene = getArtworkMeta(effectiveArtworkId()).audio || state.lastScenicScene || "gemini";
    }
    if (Number(state.sceneVolumeVal || 0) <= 0) {
      state.sceneVolumeVal = Math.max(10, Number(state.lastNonZeroSceneVol || 20));
      if (el.sceneVolume) el.sceneVolume.value = String(state.sceneVolumeVal);
      if (el.scenicVolSlider) el.scenicVolSlider.value = String(state.sceneVolumeVal);
    }
    cancelPreview();
    if (el.musicAudioEl) el.musicAudioEl.muted = false;
    claimAmbientFocus({ ifUnclaimedOnly: false });
    unlockScene({ force: true });
    syncScene();
    persistSceneSettings();
  } else {
    muteAmbientGlobally();
  }
}

async function syncScene({ skipUI = false } = {}) {
  if (!skipUI) updateSceneUI();
  updateVoiceRoute();
  const active = isAnySoundscapeActive();
  const primary = effectivePrimaryAudio();
  const wantedPrimary = active ? primary : "";
  const wantedLayer = (active && state.layerScene && state.layerScene !== primary) ? state.layerScene : "";
  if (wantedPrimary || wantedLayer) {
    cancelIdleAudioSuspend();
    if ((!sceneContext || sceneContext.state !== "running") && !document.hidden && !sessionClosed()) {
      try {
        const ctx = ensureSceneContext();
        if (ctx.state !== "running") {
          const rp = ctx.resume?.();
          if (rp && typeof rp.then === "function") {
            rp.then(() => {
              if (sceneContext && sceneContext.state === "running" && isAnySoundscapeActive()) {
                state.ambientBlockedByAutoplay = false;
                syncScene({ skipUI: true });
              }
            }).catch(() => {});
          }
          setTimeout(() => {
            if (sceneContext && sceneContext.state !== "running" && isAnySoundscapeActive()) {
              state.ambientBlockedByAutoplay = true;
              updateSceneUI({ skipArt: true });
            }
          }, 260);
        }
      } catch {}
    }
  }

  await Promise.all([
    syncSingleSlot({ slot: "primary", wanted: wantedPrimary, sliderVal: state.sceneVolumeVal, isLayer: false }),
    syncSingleSlot({ slot: "layer", wanted: wantedLayer, sliderVal: state.layerVolumeVal, isLayer: true }),
  ]);

  if (!wantedPrimary && !wantedLayer) scheduleIdleAudioSuspend();
  el.sceneNotice.textContent = sceneStatusText();
  syncMotionEngines();
  if (shouldShowSceneArt() && state.sceneMotion) {
    startAuraLoop();
  }
}

// ── Local Focus Music Mini-Player (Sandboxed via MCP tool) ──

let musicRequest = 0;
function syncMusicDucking() {
  const base = Math.max(0, Math.min(1, (state.musicVolumeVal ?? 40) / 100));
  const duck = voiceAudible ? DUCK_FACTOR : 1.0;
  el.musicAudioEl.volume = Math.max(0, Math.min(1, base * duck * 0.85 * sleepGain));
}

function updateMusicUI() {
  const lm = state.localMusic || { tracks: [] };
  const tracks = lm.tracks || [];
  const hasTracks = Boolean(lm.valid && tracks.length > 0);
  el.musicControls.hidden = !hasTracks;
  el.musicEmptyHint.hidden = hasTracks;
  el.musicVolume.value = String(state.musicVolumeVal);
  el.musicVolume.style.setProperty("--progress", state.musicVolumeVal + "%");
  el.musicPercent.textContent = state.musicVolumeVal + "%";

  if (!hasTracks) {
    el.musicTrackLabel.textContent = lm.configured ? t("dirNoAudio") : t("dirUnset");
    el.musicDirHint.textContent = lm.configured
      ? t("musicDirEmptyHint")
      : t("musicDirDefaultHint");
  } else {
    const idx = ((state.musicTrackIndex % tracks.length) + tracks.length) % tracks.length;
    const cur = tracks[idx];
    const displayTitle = cur.title || (cur.name ? cur.name.replace(/\.[^.]+$/, "") : t("musicUnnamed"));
    el.musicTrackLabel.textContent = state.musicLoading ? t("musicLoading") : `${displayTitle} (${idx + 1}/${tracks.length})`;
    el.musicPlayBtn.textContent = state.musicPlaying ? t("pause") : t("musicPlay");
    el.musicDirHint.textContent = t("musicScanned", { n: tracks.length });
  }
  syncMusicDucking();
  const soundOn = isEffectiveAmbientOn();
  el.companionLiveDot.classList.toggle("is-on", soundOn);
  if (el.readAmbientToggleBtn) el.readAmbientToggleBtn.classList.toggle("is-on", soundOn);
}

async function playLocalTrackAt(index) {
  if (sessionClosed()) return;
  const tracks = state.localMusic?.tracks || [];
  if (!tracks.length) return;
  const idx = ((index % tracks.length) + tracks.length) % tracks.length;
  const request = ++musicRequest;
  state.musicTrackIndex = idx;
  state.musicLoading = true;
  updateMusicUI();
  try {
    const res = await callTool("vr_load_local_track", { filename: tracks[idx].name });
    if (request !== musicRequest) return;
    el.musicAudioEl.src = res.audioDataUri;
    el.musicAudioEl.muted = false;
    state.scenicMutedByUser = false;
    syncMusicDucking();
    await el.musicAudioEl.play();
    if (request !== musicRequest) return;
    state.musicPlaying = true;
    state.companionActive = true;
    claimAmbientFocus({ ifUnclaimedOnly: false });
    updateSceneUI();
  } catch (err) {
    if (request !== musicRequest) return;
    state.musicPlaying = false;
    showToast(String(err.message || err), "error");
  } finally {
    if (request === musicRequest) {
      state.musicLoading = false;
      updateMusicUI();
    }
  }
}

async function toggleLocalMusic() {
  if (sessionClosed()) return;
  const tracks = state.localMusic?.tracks || [];
  if (!tracks.length) return;
  if (state.musicPlaying && !el.musicAudioEl.paused) {
    el.musicAudioEl.pause();
    state.musicPlaying = false;
    updateMusicUI();
    return;
  }
  if (el.musicAudioEl.src && el.musicAudioEl.paused) {
    const request = ++musicRequest;
    try {
      el.musicAudioEl.muted = false;
      state.scenicMutedByUser = false;
      syncMusicDucking();
      await el.musicAudioEl.play();
      if (request !== musicRequest || sessionClosed()) return;
      state.musicPlaying = true;
      state.companionActive = true;
      claimAmbientFocus({ ifUnclaimedOnly: false });
      updateSceneUI();
      updateMusicUI();
      return;
    } catch { if (request !== musicRequest) return; }
  }
  await playLocalTrackAt(state.musicTrackIndex);
}

// Tactile Paper, Writing & Damped Detent Foley (page / highlight / pen / tap + live sketch stroke)
let _tactileNoiseBuf = null, _tactileNoiseCtx = null, _lastTactileMs = 0, _tactileIdleTimer = null;
let _sketchAudio = null;

function _getTactileNoiseBuffer(ctx) {
  if (_tactileNoiseBuf && _tactileNoiseCtx === ctx) return _tactileNoiseBuf;
  const sr = ctx.sampleRate || 48000, len = Math.max(sr, Math.round(sr * 1.4));
  const buf = ctx.createBuffer(1, len, sr), out = buf.getChannelData(0);
  let seed = 0x51a7c391, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp = 0;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const w = (seed / 4294967296) * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.36;
    b6 = w * 0.115926; lp += 0.45 * (pink - lp); out[i] = Math.max(-0.95, Math.min(0.95, lp));
  }
  _tactileNoiseBuf = buf; _tactileNoiseCtx = ctx;
  return buf;
}

function _tactileContextAndScale({ forceGesture = false } = {}) {
  if (sessionClosed() || document.hidden || sleepGain <= 0.01) return null;
  const uiVol = Number.isFinite(Number(state.uiSoundVolumeVal)) ? Number(state.uiSoundVolumeVal) : 50;
  if (uiVol <= 0) return null;
  const speaking = Boolean(voiceAudible || (typeof isSpeechSessionActive === "function" && isSpeechSessionActive()));
  if (!forceGesture && speaking && (!sceneContext || sceneContext.state !== "running")) return null;
  // Scale purely from independent uiSoundVolume (50% = calibrated ~0.70 baseline, 0% = silent, 100% = 1.15)
  const norm = Math.min(1, uiVol / 100);
  const base = (0.25 + 0.90 * norm) * sleepGain * (speaking && !forceGesture ? 0.35 : 1.0);
  const ctx = (speaking && !forceGesture) ? sceneContext : ensureSceneContext();
  return ctx ? { ctx, base, speaking } : null;
}

function _scheduleTactileSuspend(delayMs) {
  if (_tactileIdleTimer) clearTimeout(_tactileIdleTimer);
  _tactileIdleTimer = setTimeout(() => {
    _tactileIdleTimer = null;
    if (!_sketchAudio && !isAnySoundscapeActive() && !previewing) scheduleIdleAudioSuspend();
  }, delayMs);
}

function _renderTactileBurst(ctx, kind, level, direction) {
  const dest = getAmbientDestination() || ctx.destination, noiseBuf = _getTactileNoiseBuffer(ctx);
  const now = ctx.currentTime + 0.003, jitter = 0.95 + Math.random() * 0.10;
  const maxOff = Math.max(0.05, noiseBuf.duration - 0.35), outGain = ctx.createGain();
  outGain.gain.value = level;
  let tail = outGain;
  const isDetent = kind === "tap" || kind === "play" || kind === "pause";
  if (!isDetent && typeof ctx.createStereoPanner === "function") {
    const pan = ctx.createStereoPanner(), dir = direction >= 0 ? 1 : -1;
    const [p0, p1, pd] = kind === "page" ? [-0.18 * dir, 0.18 * dir, 0.17]
      : kind === "highlight" ? [-0.20, 0.20, 0.16] : [-0.08, 0.10, 0.22];
    pan.pan.setValueAtTime(p0, now); pan.pan.linearRampToValueAtTime(p1, now + pd);
    outGain.connect(pan); tail = pan;
  }
  tail.connect(dest);
  const layer = (st, dur, f0, f1, f2, q, lpF, pts) => {
    const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), env = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    bp.type = "bandpass"; bp.Q.value = q; bp.frequency.setValueAtTime(f0 * jitter, st);
    bp.frequency.exponentialRampToValueAtTime(f1 * jitter, st + dur * 0.48);
    bp.frequency.exponentialRampToValueAtTime(f2 * jitter, st + dur);
    lp.type = "lowpass"; lp.frequency.value = lpF; lp.Q.value = -3.0103;
    env.gain.setValueAtTime(0.0001, st);
    for (const [fr, v] of pts) env.gain.linearRampToValueAtTime(Math.max(0.0001, v), st + dur * fr);
    env.gain.linearRampToValueAtTime(0.0001, st + dur);
    src.connect(bp).connect(lp).connect(env).connect(outGain);
    src.start(st, Math.random() * maxOff); src.stop(st + dur + 0.02);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); lp.disconnect(); env.disconnect(); } catch {} };
  };
  let ms = 280;
  if (isDetent) {
    // Warm damped wooden/book-clasp detent: play (crisp engage), pause (soft settle), tap (neutral)
    const [f0, f1, dur, tickF, tickG] = kind === "play" ? [232, 112, 0.036, 1450, 0.36]
      : kind === "pause" ? [174, 76, 0.042, 1020, 0.24] : [215, 88, 0.036, 1350, 0.32];
    const osc = ctx.createOscillator(), oEnv = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f0 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(f1 * jitter, now + dur);
    oEnv.gain.setValueAtTime(0.0001, now);
    oEnv.gain.linearRampToValueAtTime(kind === "pause" ? 0.58 : 0.68, now + 0.003);
    oEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.008);
    osc.connect(oEnv).connect(outGain);
    osc.start(now); osc.stop(now + dur + 0.016);
    osc.onended = () => { try { osc.disconnect(); oEnv.disconnect(); } catch {} };
    layer(now, 0.017, tickF * 0.9, tickF * 1.1, tickF * 0.68, 1.5, 2500, [[0.18, tickG]]);
    ms = 85;
  } else if (kind === "page") {
    const fwd = direction >= 0;
    layer(now, 0.175, fwd ? 580 : 940, fwd ? 1320 : 1420, fwd ? 460 : 520, 1.05, 3100, [[0.22, 0.85], [0.42, 0.56], [0.64, 1.0], [0.85, 0.34]]);
    layer(now + 0.014, 0.115, 2200, 2650, 1750, 1.85, 4200, [[0.28, 0.24], [0.62, 0.16]]);
    ms = 240;
  } else if (kind === "highlight") {
    layer(now, 0.165, 940, 1680, 1240, 1.55, 3400, [[0.11, 0.90], [0.45, 0.82], [0.76, 0.94]]);
    layer(now, 0.155, 370, 430, 340, 1.6, 1400, [[0.14, 0.34], [0.72, 0.28]]);
    ms = 220;
  } else {
    layer(now, 0.098, 1850, 2520, 1960, 2.35, 4300, [[0.12, 0.95], [0.48, 0.68], [0.74, 0.82]]);
    layer(now, 0.092, 680, 760, 620, 1.7, 1900, [[0.15, 0.30], [0.70, 0.22]]);
    layer(now + 0.122, 0.096, 2280, 1920, 1580, 2.1, 4000, [[0.14, 0.78], [0.58, 0.54]]);
  }
  setTimeout(() => { try { outGain.disconnect(); if (tail !== outGain) tail.disconnect(); } catch {} }, ms + 90);
  return ms;
}

function playTactileSound(kind = "page", { direction = 1, forceGesture = false } = {}) {
  try {
    const nowMs = performance.now();
    const isDetent = kind === "tap" || kind === "play" || kind === "pause";
    if (nowMs - _lastTactileMs < (isDetent ? 65 : 95)) return;
    const ready = _tactileContextAndScale({ forceGesture });
    if (!ready) return;
    _lastTactileMs = nowMs;
    const { ctx, base, speaking } = ready;
    const mult = isDetent ? 0.25 : kind === "pen" ? 0.62 : kind === "highlight" ? 0.52 : 0.48;
    const level = Math.min(0.85, mult * base);
    if (level <= 0.002) return;
    const fire = () => {
      if (!ctx || ctx.state !== "running" || sessionClosed() || document.hidden) return;
      cancelIdleAudioSuspend();
      const durMs = _renderTactileBurst(ctx, kind, level, direction);
      _scheduleTactileSuspend(durMs + 150);
    };
    if (ctx.state === "running") fire();
    else if (!speaking || forceGesture) ctx.resume?.().then(fire).catch(() => {});
  } catch {}
}

// Live velocity-modulated pen-on-cotton-paper rustle while sketching
let _sketchAudioSeq = 0;
let _sketchStrokeActive = false;
function startSketchStrokeSound() {
  try {
    endSketchStrokeSound();
    const ready = _tactileContextAndScale();
    if (!ready) return;
    const { ctx, base, speaking } = ready;
    const seq = ++_sketchAudioSeq;
    _sketchStrokeActive = true;
    const mount = () => {
      if (!_sketchStrokeActive || seq !== _sketchAudioSeq || !ctx || ctx.state !== "running" || sessionClosed() || document.hidden) return;
      cancelIdleAudioSuspend();
      const dest = getAmbientDestination() || ctx.destination;
      const noiseBuf = _getTactileNoiseBuffer(ctx);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.Q.value = 2.15; bp.frequency.value = 2050;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = 4300; lp.Q.value = -3.0103;
      const bodyBp = ctx.createBiquadFilter();
      bodyBp.type = "bandpass"; bodyBp.Q.value = 1.5; bodyBp.frequency.value = 640;
      const bodyGain = ctx.createGain(); bodyGain.gain.value = 0.24;
      const master = ctx.createGain();
      const now = ctx.currentTime;
      const maxGain = Math.min(0.68, 0.50 * base);
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(maxGain * 0.22, now + 0.012);
      master.gain.setTargetAtTime(0.0001, now + 0.025, 0.028);
      src.connect(bp).connect(lp).connect(master);
      src.connect(bodyBp).connect(bodyGain).connect(master);
      master.connect(dest);
      src.start(now, Math.random() * Math.max(0.05, noiseBuf.duration - 0.5));
      _sketchAudio = { ctx, src, bp, lp, bodyBp, bodyGain, master, maxGain, idleTimer: null, lastT: performance.now() };
    };
    if (ctx.state === "running") mount();
    else if (!speaking) ctx.resume?.().then(() => { if (_sketchStrokeActive && seq === _sketchAudioSeq && !_sketchAudio) mount(); }).catch(() => {});
  } catch {}
}

function moveSketchStrokeSound(distPx, pressure = 0.5) {
  const s = _sketchAudio;
  if (!s || s.ctx.state !== "running") return;
  try {
    const nowMs = performance.now();
    const dt = Math.max(6, nowMs - s.lastT);
    s.lastT = nowMs;
    const speed = Math.min(2.6, (Number(distPx) || 0) / dt);
    const pFactor = 0.72 + Math.min(1, Math.max(0, Number(pressure) || 0.5)) * 0.45;
    const target = s.maxGain * Math.min(1, 0.14 + Math.pow(speed / 2.2, 0.72) * 0.86) * pFactor;
    const freq = 1850 + Math.min(1150, speed * 480);
    const t0 = s.ctx.currentTime;
    s.master.gain.setTargetAtTime(Math.max(0.0001, target), t0, 0.018);
    s.bp.frequency.setTargetAtTime(freq, t0, 0.022);
    if (s.idleTimer) clearTimeout(s.idleTimer);
    s.idleTimer = setTimeout(() => {
      if (_sketchAudio === s && s.ctx.state === "running") {
        s.master.gain.setTargetAtTime(0.0001, s.ctx.currentTime, 0.024);
      }
    }, 55);
  } catch {}
}

function endSketchStrokeSound() {
  _sketchStrokeActive = false;
  ++_sketchAudioSeq;
  const s = _sketchAudio;
  if (!s) return;
  _sketchAudio = null;
  if (s.idleTimer) clearTimeout(s.idleTimer);
  try {
    const t0 = s.ctx.currentTime;
    s.master.gain.cancelScheduledValues(t0);
    s.master.gain.setTargetAtTime(0.0001, t0, 0.014);
    s.src.stop(t0 + 0.055);
    setTimeout(() => {
      try { s.src.disconnect(); s.bp.disconnect(); s.lp.disconnect(); s.bodyBp.disconnect(); s.bodyGain.disconnect(); s.master.disconnect(); } catch {}
    }, 90);
    _scheduleTactileSuspend(240);
  } catch {}
}
