// Dual-Engine Motion Stage Orchestrator (NightMotion + LetterMotion) & Read-Space Voice Silk Horizon.
// - Single & Wide Diptych canvases sit inside the 1:1 `.scene-visual-stage` BELOW `.scene-art-scrim`,
//   so Reading Mode blurs and dims artwork + motion together (zero bright sparks piercing prose).
// - Salt Gorge (`salt`) locks its 32s porthole clock directly to the live Web Audio `saltSound` buffer.
// - Vinyl (`vinyl`) smoothly coasts down its 33⅓ RPM platter clock when muted and ramps back up on unmute.
// - Wide Diptych (`七千年后` at >=820px) runs both left & right `LetterMotion` panels on one shared 16s clock.
// - True 0% idle CPU when hidden, static, or in paper mode.

let auraRaf = null;
let auraEnergy = 0;

let motionEpochMs = performance.now();
let motionHiddenAtMs = null;

// Vinyl inertia flywheel clock (coasts down smoothly on mute, locks to 33⅓ RPM when sound is active)
let vinylClockSec = 0;
let vinylSpeed = 0;
let vinylLastTickMs = performance.now();

// Active NightMotion / LetterMotion handles
let singleMotionHandle = null;
let singleMotionArtId = "";
let diptychLeftHandle = null;
let diptychLeftArtId = "";
let diptychRightHandle = null;
let diptychRightArtId = "";

function getSharedMotionClock() {
  const now = motionHiddenAtMs ?? performance.now();
  return Math.max(0, (now - motionEpochMs) / 1000);
}

function getArtworkMotionClock(artId) {
  if (artId === "salt" || artId === "salt_helm" || artId === "salt_anchor") {
    if (typeof getSaltAudioClockSeconds === "function") {
      const locked = getSaltAudioClockSeconds();
      if (Number.isFinite(locked)) return locked;
    }
    return getSharedMotionClock() % 32;
  }
  if (artId === "vinyl") {
    const now = motionHiddenAtMs ?? performance.now();
    const dt = Math.max(0, Math.min(0.12, (now - vinylLastTickMs) / 1000));
    vinylLastTickMs = now;
    const soundActive = typeof isEffectiveAmbientOn === "function" && isEffectiveAmbientOn();
    const targetSpeed = soundActive ? 1.0 : 0.0;
    vinylSpeed += (targetSpeed - vinylSpeed) * Math.min(1, dt * (targetSpeed > 0 ? 3.2 : 1.9));
    if (vinylSpeed < 0.004 && targetSpeed === 0) {
      vinylSpeed = 0;
      if (singleMotionHandle && singleMotionArtId === "vinyl") {
        // Freeze rAF completely once platter coasts to a halt; syncMotionEngines() resumes on unmute.
        singleMotionHandle.setPlaying(false);
      }
    }
    vinylClockSec += dt * vinylSpeed;
    return vinylClockSec;
  }
  return getSharedMotionClock();
}

function getTargetMotionAmount(artId) {
  if (!state.sceneMotion || state.view !== "player" || document.hidden) return 0;
  const scenic = state.space === "scenic";
  if (!scenic && state.readBackdrop !== "bokeh") return 0;
  if (state.customArtFile) return scenic ? 1.0 : 0.45;
  const base = (artId === "pixel" || artId === "train") ? Number(state.snowAmount || 2.6) : 1.0;
  return scenic ? base : base * 0.48;
}

function getTargetMotionFps() {
  return state.space === "scenic" ? 18 : 10;
}

function destroySingleMotion() {
  if (singleMotionHandle) {
    try { singleMotionHandle.destroy(); } catch {}
    singleMotionHandle = null;
  }
  singleMotionArtId = "";
}

function destroyDiptychMotions() {
  if (diptychLeftHandle) {
    try { diptychLeftHandle.destroy(); } catch {}
    diptychLeftHandle = null;
  }
  if (diptychRightHandle) {
    try { diptychRightHandle.destroy(); } catch {}
    diptychRightHandle = null;
  }
  diptychLeftArtId = "";
  diptychRightArtId = "";
}

function destroyAllSceneMotions() {
  destroySingleMotion();
  destroyDiptychMotions();
  if (typeof destroyFinaleStage === "function") destroyFinaleStage();
}

function getEffectiveArtPosition(artId) {
  const meta = getArtworkMeta(artId);
  if (!meta) return [0.5, 0.35];
  if (state.view === "player" && state.space === "scenic" && !state.customArtFile) {
    return scenicPositionFor(artId, meta.position || [0.5, 0.35]);
  }
  // In wide solo mode, gently raise vertical framing on 《星夜 · 姬美奈》 so both the hanging
  // glass fish wind-chime (top-left) and Gemini-chan's face & cat ears stay gracefully in frame.
  const wideSolo =
    window.innerWidth >= 820 &&
    !(typeof isWideDiptychActive === "function" && isWideDiptychActive());
  if (artId === "gemini" && wideSolo) {
    return [0.55, 0.03];
  }
  return meta.position || [0.5, 0.35];
}

function getSourceImgForCanvas(canvasEl) {
  if (canvasEl === el.diptychRightCanvas) return el.diptychRightImg;
  if (canvasEl === el.diptychLeftCanvas) return el.diptychLeftImg;
  return state.sceneFrontSlot === "A" ? el.sceneImgA : el.sceneImgB;
}

function mountOrUpdateMotion(canvasEl, existingHandle, existingId, artId) {
  const meta = getArtworkMeta(artId);
  if (!canvasEl || !meta) return { handle: null, id: "" };
  const engine =
    meta.renderer === "SupplementMotion" ? window.SupplementMotion
    : meta.renderer === "LetterMotion" ? window.LetterMotion
    : window.NightMotion;
  if (!engine || !engine.presets || !engine.presets[artId]) return { handle: null, id: "" };

  const amount = getTargetMotionAmount(artId);
  const fps = getTargetMotionFps();
  const vinylIdleStopped = artId === "vinyl" && vinylSpeed === 0 && !(typeof isEffectiveAmbientOn === "function" && isEffectiveAmbientOn());
  const running = Boolean(amount > 0 && !vinylIdleStopped && !document.hidden && state.view === "player" && shouldShowSceneArt());
  const pos = getEffectiveArtPosition(artId);

  if (existingHandle && existingId === artId) {
    if (typeof existingHandle.setPosition === "function") existingHandle.setPosition(pos);
    existingHandle.setFPS(fps);
    existingHandle.setAmount(amount);
    existingHandle.setPlaying(running);
    if ((canvasEl.width < 8 || canvasEl.height < 8) && canvasEl.clientWidth >= 8 && typeof existingHandle.resize === "function") {
      existingHandle.resize();
    }
    return { handle: existingHandle, id: artId };
  }

  if (existingHandle) {
    try { existingHandle.destroy(); } catch {}
  }
  const changedArt = Boolean(existingId && existingId !== artId);
  if (changedArt) {
    canvasEl.classList.add("is-switching");
  }
  const opts = {
    scene: artId,
    position: pos,
    fps,
    amount,
    running,
    timeSource: () => getArtworkMotionClock(artId),
  };
  if (artId === "gemini" && typeof window.GeminiLive === "object" && window.GeminiLive) {
    opts.beforeFrame = (ctx, clock, amt) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.GeminiLive.drawBase(ctx, img, clock, amt);
    };
    opts.afterFrame = (ctx, clock, amt) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.GeminiLive.drawOverlay(ctx, img, clock, amt);
    };
  } else if (meta.renderer === "NightMotion" && typeof window.SceneLive === "object" && window.SceneLive) {
    opts.beforeFrame = (ctx, clock, amt, k) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.SceneLive.drawNightBefore(ctx, img, clock, amt, k);
    };
    opts.afterFrame = (ctx, clock, amt, k) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.SceneLive.drawNightAfter(ctx, img, clock, amt, k);
    };
  } else if (meta.renderer === "SupplementMotion" && typeof window.SceneLive === "object" && window.SceneLive) {
    opts.beforeFrame = (ctx, clock, amt, k) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.SceneLive.drawSupplementBefore(ctx, img, clock, amt, k);
    };
    opts.afterFrame = (ctx, clock, amt, k) => {
      const img = getSourceImgForCanvas(canvasEl);
      window.SceneLive.drawSupplementAfter(ctx, img, clock, amt, k);
    };
  }
  const handle = engine.mount(canvasEl, opts);
  if (changedArt) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => canvasEl.classList.remove("is-switching"));
    });
  }
  return { handle, id: artId };
}

function mountOrUpdateCustomMotion(canvasEl, existingHandle, existingId, customKey, meta, fitOverride, posOverride) {
  const layers = Array.isArray(meta?.motion) ? meta.motion : [];
  if (!canvasEl || !layers.length || typeof window.CustomMotion !== "object" || !window.CustomMotion) {
    if (existingHandle) {
      try { existingHandle.destroy(); } catch {}
    }
    return { handle: null, id: "" };
  }
  const amount = getTargetMotionAmount(customKey);
  const fps = getTargetMotionFps();
  const running = Boolean(amount > 0 && !document.hidden && state.view === "player" && shouldShowSceneArt());
  const fit = fitOverride === "contain" || meta?.fit === "contain" ? "contain" : "cover";
  const pos = fit === "contain"
    ? [0.5, 0.5]
    : (Array.isArray(posOverride) ? posOverride : (Array.isArray(meta?.position) ? meta.position : [0.5, 0.24]));

  if (existingHandle && existingId === customKey) {
    if (typeof existingHandle.setPosition === "function") existingHandle.setPosition(pos);
    if (typeof existingHandle.setFit === "function") existingHandle.setFit(fit);
    existingHandle.setFPS(fps);
    existingHandle.setAmount(amount);
    existingHandle.setPlaying(running);
    if ((canvasEl.width < 8 || canvasEl.height < 8) && canvasEl.clientWidth >= 8 && typeof existingHandle.resize === "function") {
      existingHandle.resize();
    }
    return { handle: existingHandle, id: customKey };
  }
  if (existingHandle) {
    try { existingHandle.destroy(); } catch {}
  }
  const changedArt = Boolean(existingId && existingId !== customKey);
  if (changedArt) canvasEl.classList.add("is-switching");
  const handle = window.CustomMotion.mount(canvasEl, {
    layers,
    position: pos,
    fit,
    fps,
    amount,
    running,
    timeSource: () => getSharedMotionClock(),
    getSourceImage: () => getSourceImgForCanvas(canvasEl),
  });
  if (changedArt) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => canvasEl.classList.remove("is-switching"));
    });
  }
  return { handle, id: customKey };
}

function syncMotionEngines() {
  const shouldExist =
    state.view === "player" &&
    typeof shouldShowSceneArt === "function" &&
    shouldShowSceneArt();
  const canRun = Boolean(shouldExist && !document.hidden);

  if (!canRun || !state.sceneMotion) {
    destroySingleMotion();
    destroyDiptychMotions();
    if (shouldExist && typeof isFinaleModeActive === "function" && isFinaleModeActive()) {
      if (typeof syncFinaleMotionState === "function") syncFinaleMotionState();
    } else if (typeof destroyFinaleStage === "function") {
      destroyFinaleStage();
    }
    return;
  }

  if (typeof isFinaleModeActive === "function" && isFinaleModeActive()) {
    destroySingleMotion();
    destroyDiptychMotions();
    if (typeof syncFinaleMotionState === "function") syncFinaleMotionState();
    return;
  }

  if (state.customArtFile) {
    const useCustomDiptych = typeof isCustomDiptychActive === "function" && isCustomDiptychActive();
    if (useCustomDiptych) {
      destroySingleMotion();
      const pair = getCustomPairForFile(state.customArtFile);
      if (!pair) { destroyDiptychMotions(); return; }
      const leftMeta = getCustomItemMeta(pair.left);
      const rightMeta = getCustomItemMeta(pair.right);
      const pairFit = pair.fit === "contain" ? "contain" : undefined;
      const resL = mountOrUpdateCustomMotion(el.diptychLeftCanvas, diptychLeftHandle, diptychLeftArtId, `custom:${pair.left}`, leftMeta, pairFit, pair.leftPosition);
      diptychLeftHandle = resL.handle;
      diptychLeftArtId = resL.id;
      const resR = mountOrUpdateCustomMotion(el.diptychRightCanvas, diptychRightHandle, diptychRightArtId, `custom:${pair.right}`, rightMeta, pairFit, pair.rightPosition);
      diptychRightHandle = resR.handle;
      diptychRightArtId = resR.id;
    } else {
      destroyDiptychMotions();
      const curMeta = getCustomItemMeta(state.customArtFile);
      const res = mountOrUpdateCustomMotion(el.sceneMotionCanvas, singleMotionHandle, singleMotionArtId, `custom:${state.customArtFile}`, curMeta);
      singleMotionHandle = res.handle;
      singleMotionArtId = res.id;
    }
    return;
  }

  const useDiptych = typeof isWideDiptychActive === "function" && isWideDiptychActive();
  if (useDiptych) {
    destroySingleMotion();
    const leftId = state.diptychLeft || "bailong";
    const rightId = state.diptychRight || "gemini";
    const resL = mountOrUpdateMotion(el.diptychLeftCanvas, diptychLeftHandle, diptychLeftArtId, leftId);
    diptychLeftHandle = resL.handle;
    diptychLeftArtId = resL.id;
    const resR = mountOrUpdateMotion(el.diptychRightCanvas, diptychRightHandle, diptychRightArtId, rightId);
    diptychRightHandle = resR.handle;
    diptychRightArtId = resR.id;
  } else {
    destroyDiptychMotions();
    const artId = typeof effectiveArtworkId === "function" ? effectiveArtworkId() : (state.currentArtwork || "gemini");
    const res = mountOrUpdateMotion(el.sceneMotionCanvas, singleMotionHandle, singleMotionArtId, artId);
    singleMotionHandle = res.handle;
    singleMotionArtId = res.id;
  }
}

function resizeMotionEngines({ skipRelayout = false } = {}) {
  try { singleMotionHandle?.resize(); } catch {}
  try { diptychLeftHandle?.resize(); } catch {}
  try { diptychRightHandle?.resize(); } catch {}
  if (!skipRelayout) {
    if (typeof scheduleFinaleRelayout === "function") scheduleFinaleRelayout(80);
  }
}

function pauseMotionClockOnHide() {
  if (motionHiddenAtMs === null) motionHiddenAtMs = performance.now();
  try { singleMotionHandle?.setPlaying(false); } catch {}
  try { diptychLeftHandle?.setPlaying(false); } catch {}
  try { diptychRightHandle?.setPlaying(false); } catch {}
  if (typeof syncFinaleMotionState === "function") syncFinaleMotionState();
}

function resumeMotionClockOnShow() {
  if (motionHiddenAtMs !== null) {
    motionEpochMs += performance.now() - motionHiddenAtMs;
    motionHiddenAtMs = null;
    vinylLastTickMs = performance.now();
  }
  syncMotionEngines();
  resizeMotionEngines();
}

// ── Lightweight Read-Space Voice Silk Horizon & Pure-Paper Acoustic Glow ──

function clearAuraCanvas() {
  if (!el.auraCanvas) return;
  if (el.auraCanvas.width || el.auraCanvas.height) {
    el.auraCanvas.width = 0;
    el.auraCanvas.height = 0;
  }
}

function stopAuraLoop(clearCanvas = true) {
  if (auraRaf) {
    cancelAnimationFrame(auraRaf);
    auraRaf = null;
  }
  if (clearCanvas) clearAuraCanvas();
}

function isAudioPlayingNow() {
  return (
    playback.activeMessageId !== null &&
    !playback.synthesizing &&
    !playback.finished &&
    !el.audioEl.paused
  );
}

function startAuraLoop() {
  syncMotionEngines();
  if (auraRaf || state.view !== "player" || document.hidden) return;
  if (!isAudioPlayingNow() && auraEnergy <= 0.004) return;
  if (state.space === "scenic" || !el.appRoot.classList.contains("has-scene-art")) {
    clearAuraCanvas();
    return;
  }

  let lastFrame = 0;
  const ctx = el.auraCanvas ? el.auraCanvas.getContext("2d") : null;
  if (!ctx) return;

  const draw = (ts) => {
    if (state.view !== "player" || document.hidden || state.space === "scenic" || !el.appRoot.classList.contains("has-scene-art")) {
      auraRaf = null;
      clearAuraCanvas();
      return;
    }
    if (ts - lastFrame >= 34) {
      lastFrame = ts;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = el.auraCanvas.clientWidth || 440;
      const h = el.auraCanvas.clientHeight || 800;
      if (el.auraCanvas.width !== Math.round(w * dpr) || el.auraCanvas.height !== Math.round(h * dpr)) {
        el.auraCanvas.width = Math.round(w * dpr);
        el.auraCanvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isPlaying = isAudioPlayingNow();
      let targetEnergy = 0;
      if (isPlaying) {
        if (analyser && analyserData && mediaSource) {
          analyser.getByteFrequencyData(analyserData);
          let sum = 0;
          for (let i = 1; i < 16; i++) sum += analyserData[i];
          targetEnergy = Math.min(1, sum / (15 * 140));
        } else {
          targetEnergy = 0.25 + 0.15 * Math.sin(ts * 0.0022) + 0.09 * Math.sin(ts * 0.0051);
        }
      }
      auraEnergy += (targetEnergy - auraEnergy) * 0.14;

      if (!isPlaying && auraEnergy <= 0.004) {
        auraEnergy = 0;
        auraRaf = null;
        return; // True 0% CPU idle freeze!
      }

      if (auraEnergy > 0.008) {
        const sc = state.currentScene || "";
        const hasArt = el.appRoot.classList.contains("has-scene-art");
        // In pure cotton-paper / night-paper Read mode, keep the book page completely calm
        // with zero colored waves cutting across serif typography!
        if (!hasArt) {
          auraRaf = null;
          return;
        }
        const rgb =
          sc === "fireplace" ? "245, 152, 78" :
          sc === "vinyl"     ? "244, 178, 126" :
          sc === "rain"      ? "132, 206, 238" :
          sc === "train"     ? "162, 208, 244" :
          sc === "salt"      ? "242, 198, 124" :
          sc === "gemini"    ? "196, 174, 248" :
          sc === "study"     ? "236, 198, 138" :
                               "148, 198, 182";

        const baseY = h - 224;
        const margin = Math.max(32, (w - 436) / 2);
        ctx.beginPath();
        for (let x = margin; x <= w - margin; x += 6) {
          const norm = (x - margin) / Math.max(1, w - margin * 2);
          const env = Math.sin(norm * Math.PI);
          const y = baseY + Math.sin(norm * 7.5 + ts * 0.0036) * (2 + auraEnergy * 10) * env;
          if (x === margin) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const waveAlpha = 0.10 + auraEnergy * 0.24;
        ctx.strokeStyle = `rgba(${rgb}, ${waveAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    auraRaf = requestAnimationFrame(draw);
  };
  auraRaf = requestAnimationFrame(draw);
}
