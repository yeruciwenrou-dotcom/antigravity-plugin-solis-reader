// Generic, Display-P3-Safe Declarative Live Motion Engine for Custom Local Collections.
// Reads optional sanitized `motion` layer descriptors from user's local `collection.json`,
// maps normalized [0..1, 0..1] artwork coordinates 1:1 with `object-fit: cover`, and draws
// exclusively via pre-baked radial sprites + `source-over` blending (zero P3 clipping artifacts).

(function () {
  "use strict";

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smoothstep(t) { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); }

  function makeRng(seed) {
    let s = (seed >>> 0) || 133791;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function hashLayers(layers) {
    let h = 2166136261 >>> 0;
    const str = JSON.stringify(layers || []);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 424242;
  }

  // Pre-baked soft radial sprites (preserves exact warm RGB hue ratios; optional hollow-core corona)
  const glowSpriteCache = new Map();
  function getGlowSprite(rgbStr, corona = false) {
    const rawKey = rgbStr || "248,214,162";
    const parts = rawKey.split(",").map((v) => Math.min(255, Math.max(0, parseInt(v.trim(), 10) || 220)));
    const rgb = parts.length === 3 ? parts.join(",") : "248,214,162";
    const key = (corona ? "C:" : "S:") + rgb;
    if (glowSpriteCache.has(key)) return glowSpriteCache.get(key);
    const sz = 96;
    const c = document.createElement("canvas");
    c.width = sz;
    c.height = sz;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
    if (corona) {
      grad.addColorStop(0.0, `rgba(${rgb}, 0.04)`);
      grad.addColorStop(0.30, `rgba(${rgb}, 0.24)`);
      grad.addColorStop(0.64, `rgba(${rgb}, 0.12)`);
      grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    } else {
      grad.addColorStop(0.0, `rgba(${rgb}, 0.88)`);
      grad.addColorStop(0.36, `rgba(${rgb}, 0.44)`);
      grad.addColorStop(0.70, `rgba(${rgb}, 0.12)`);
      grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, sz, sz);
    glowSpriteCache.set(key, c);
    return c;
  }

  function computeArtBox(cw, ch, img, position, fitMode) {
    const iw = (img && img.naturalWidth > 0) ? img.naturalWidth : 768;
    const ih = (img && img.naturalHeight > 0) ? img.naturalHeight : 1024;
    const px = Array.isArray(position) ? clamp(Number(position[0]), 0, 1) : 0.5;
    const py = Array.isArray(position) ? clamp(Number(position[1]), 0, 1) : 0.24;
    const scale = fitMode === "contain" ? Math.min(cw / iw, ch / ih) : Math.max(cw / iw, ch / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const offX = (cw - drawW) * px;
    const offY = (ch - drawH) * py;
    return { drawW, drawH, offX, offY, iw, ih };
  }

  // Natural asymmetric blink envelope: 85ms close + 28ms dwell + 165ms soft open
  function sampleBlinkAmount(clock, phaseOffset) {
    const cycleLen = 5.4;
    const shifted = Math.max(0, clock + phaseOffset);
    const cycleIdx = Math.floor(shifted / cycleLen);
    const localT = shifted - cycleIdx * cycleLen;
    // Slight pseudo-random jitter in trigger moment per cycle so blinking feels truly alive
    const r = makeRng((cycleIdx * 7919 + Math.floor(phaseOffset * 1000) + 17) >>> 0);
    const fireAt = 1.6 + r() * 2.4;
    const hasDouble = r() < 0.22;

    function evalOne(dt) {
      if (dt < 0 || dt > 0.28) return 0;
      if (dt < 0.085) return smoothstep(dt / 0.085);
      if (dt < 0.115) return 1;
      return 1 - smoothstep((dt - 0.115) / 0.165);
    }

    let b = evalOne(localT - fireAt);
    if (hasDouble) {
      b = Math.max(b, evalOne(localT - (fireAt + 0.34)));
    }
    return b;
  }

  function prepareLayerState(layer, seed) {
    const rng = makeRng(seed);
    const type = String(layer.type || "");
    const state = { layer, type, items: [] };

    if (type === "snow") {
      const count = clamp(Number(layer.count || 36), 8, 90);
      const vxBias = Number.isFinite(Number(layer.vx)) ? Number(layer.vx) : 0;
      for (let i = 0; i < count; i++) {
        state.items.push({
          x: rng(),
          y: rng(),
          r: 0.9 + rng() * 2.1,
          vy: 0.032 + rng() * 0.055,
          vx: vxBias + (-0.012 + rng() * 0.026),
          swayA: vxBias ? (0.004 + rng() * 0.008) : (0.008 + rng() * 0.018),
          swayF: 0.5 + rng() * 0.9,
          phase: rng() * Math.PI * 2,
          alpha: 0.36 + rng() * 0.52,
        });
      }
    } else if (type === "rain") {
      const count = clamp(Number(layer.count || 28), 8, 70);
      for (let i = 0; i < count; i++) {
        state.items.push({
          x: rng(),
          y: rng(),
          len: 0.025 + rng() * 0.065,
          vy: 0.09 + rng() * 0.14,
          w: 0.8 + rng() * 1.1,
          alpha: 0.22 + rng() * 0.42,
          drop: rng() < 0.45,
          phase: rng() * Math.PI * 2,
        });
      }
    } else if (type === "steam") {
      const count = clamp(Number(layer.count || 5), 3, 10);
      for (let i = 0; i < count; i++) {
        state.items.push({
          offset: i / count,
          drift: (rng() - 0.5) * 0.016,
          amp: 0.006 + rng() * 0.010,
          rad: 0.012 + rng() * 0.014,
          phase: rng() * Math.PI * 2,
        });
      }
    } else if (type === "water") {
      const count = clamp(Number(layer.count || 26), 8, 64);
      for (let i = 0; i < count; i++) {
        state.items.push({
          x: rng(),
          y: rng(),
          w: 0.014 + rng() * 0.040,
          h: 0.0025 + rng() * 0.0045,
          freq: 0.65 + rng() * 1.4,
          phase: rng() * Math.PI * 2,
          alpha: 0.28 + rng() * 0.56,
        });
      }
    } else if (type === "petals") {
      const count = clamp(Number(layer.count || 10), 4, 24);
      for (let i = 0; i < count; i++) {
        state.items.push({
          x0: rng(),
          y0: rng(),
          vx: 0.020 + rng() * 0.028,
          vy: 0.026 + rng() * 0.032,
          swayA: 0.018 + rng() * 0.024,
          swayF: 0.65 + rng() * 0.75,
          spinF: 0.9 + rng() * 1.4,
          size: 3.4 + rng() * 3.6,
          phase: rng() * Math.PI * 2,
          tint: rng() < 0.5 ? "255,198,220" : "255,222,235",
          alpha: 0.48 + rng() * 0.36,
        });
      }
    } else if (type === "fireworks") {
      const count = clamp(Number(layer.count || 3), 2, 6);
      const palettes = ["244,206,144", "244,162,154", "244,224,180", "232,178,244"];
      for (let i = 0; i < count; i++) {
        const rays = [];
        const nRays = 20 + Math.floor(rng() * 8);
        for (let k = 0; k < nRays; k++) {
          const ang = (k / nRays) * Math.PI * 2 + (rng() - 0.5) * 0.18;
          rays.push({ ang, spd: 0.65 + rng() * 0.40, tw: rng() * Math.PI * 2 });
        }
        state.items.push({
          cx: 0.22 + rng() * 0.56,
          cy: 0.22 + rng() * 0.42,
          period: 4.8 + rng() * 2.2,
          offset: (i / count) * 4.8 + rng() * 0.8,
          radius: 0.26 + rng() * 0.14,
          color: palettes[i % palettes.length],
          rays,
        });
      }
    } else if (type === "motes") {
      const count = clamp(Number(layer.count || 18), 6, 42);
      for (let i = 0; i < count; i++) {
        state.items.push({
          x: rng(),
          y: rng(),
          vx: (rng() - 0.5) * 0.008,
          vy: -0.004 - rng() * 0.008,
          r: 1.3 + rng() * 2.6,
          freq: 0.45 + rng() * 0.95,
          phase: rng() * Math.PI * 2,
          alpha: 0.22 + rng() * 0.46,
        });
      }
    } else if (type === "fireflies") {
      const count = clamp(Number(layer.count || 8), 1, 24);
      const vxBias = Number.isFinite(Number(layer.vx)) ? Number(layer.vx) : 0;
      for (let i = 0; i < count; i++) {
        state.items.push({
          x: rng(),
          y: rng(),
          vx: vxBias + (rng() - 0.5) * 0.012,
          vy: (rng() - 0.5) * 0.009,
          ampX: 0.018 + rng() * 0.032,
          ampY: 0.014 + rng() * 0.024,
          fx: 0.26 + rng() * 0.34,
          fy: 0.32 + rng() * 0.42,
          pulseF: 0.38 + rng() * 0.46,
          r: 2.2 + rng() * 2.4,
          phase: rng() * Math.PI * 2,
          alpha: 0.48 + rng() * 0.44,
        });
      }
    } else if (type === "ripples") {
      const count = clamp(Number(layer.count || 4), 2, 8);
      for (let i = 0; i < count; i++) {
        state.items.push({
          offset: i / count,
          wobble: rng() * Math.PI * 2,
        });
      }
    }
    return state;
  }

  function mount(canvas, opts) {
    const ctx = canvas.getContext("2d");
    const layers = Array.isArray(opts?.layers) ? opts.layers : [];
    let position = Array.isArray(opts?.position) ? opts.position.slice(0, 2) : [0.5, 0.24];
    let fitMode = opts?.fit === "contain" ? "contain" : "cover";
    let fps = Math.max(4, Number(opts?.fps || 24));
    let amount = Number.isFinite(Number(opts?.amount)) ? Number(opts.amount) : 1.0;
    let running = opts?.running !== false;
    const timeSource = typeof opts?.timeSource === "function" ? opts.timeSource : (() => performance.now() / 1000);
    const getSourceImage = typeof opts?.getSourceImage === "function" ? opts.getSourceImage : (() => null);

    const baseSeed = hashLayers(layers);
    const prepared = layers.map((ly, idx) => prepareLayerState(ly, baseSeed + idx * 9973));

    // Tiny reusable offscreen canvas for smooth eyelid blink blending
    let lidCanvas = null;
    let lidCtx = null;

    let cw = 0;
    let ch = 0;
    let dpr = 1;
    let rafId = null;
    let lastDrawMs = 0;
    let destroyed = false;

    function resize() {
      if (destroyed || !canvas) return false;
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width || canvas.clientWidth || 0);
      const h = Math.round(rect.height || canvas.clientHeight || 0);
      if (w < 8 || h < 8) {
        cw = 0;
        ch = 0;
        if (ctx && canvas.width > 0 && canvas.height > 0) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        return false;
      }
      const rawDpr = Math.min(1.5, window.devicePixelRatio || 1);
      dpr = Math.min(rawDpr, 1200 / Math.max(w, h, 1));
      cw = w;
      ch = h;
      const pw = Math.round(cw * dpr);
      const ph = Math.round(ch * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      return true;
    }

    function drawFrame(clock) {
      if (destroyed || !ctx) return;
      const liveW = Math.round(canvas.clientWidth || 0);
      const liveH = Math.round(canvas.clientHeight || 0);
      if (liveW < 8 || liveH < 8) return;
      const curDpr = Math.min(Math.min(1.5, window.devicePixelRatio || 1), 1200 / Math.max(liveW, liveH, 1));
      if (cw !== liveW || ch !== liveH || Math.abs(dpr - curDpr) > 0.01 || canvas.width < 8 || canvas.height < 8) {
        if (!resize()) return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      if (amount <= 0.005 || !prepared.length) return;

      const img = getSourceImage();
      const box = computeArtBox(cw, ch, img, position, fitMode);
      const { drawW, drawH, offX, offY } = box;
      const nx = (u) => offX + u * drawW;
      const ny = (v) => offY + v * drawH;
      const scaleUnit = Math.min(drawW, drawH);

      ctx.globalCompositeOperation = "source-over";

      for (const st of prepared) {
        const ly = st.layer;
        const layerAlpha = clamp(Number(ly.alpha ?? 1), 0.05, 1) * clamp(amount, 0, 1.5);

        if (st.type === "glow") {
          const cx = nx(Number(ly.cx ?? 0.5));
          const cy = ny(Number(ly.cy ?? 0.5));
          const baseR = Number(ly.r ?? 0.16) * scaleUnit;
          const speed = Number(ly.speed ?? 0.35);
          const pulse = 0.65 + 0.35 * Math.sin(clock * speed * Math.PI * 2 + Number(ly.phase ?? 0));
          const r = baseR * (0.94 + 0.10 * pulse);
          const sprite = getGlowSprite(ly.color || "226,196,148", true);
          ctx.save();
          ctx.globalAlpha = clamp(layerAlpha * 0.28 * pulse, 0, 0.32);
          ctx.drawImage(sprite, cx - r, cy - r, r * 2, r * 2);
          ctx.restore();
        } else if (st.type === "snow") {
          const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0, 0, 1, 1];
          const x0 = nx(reg[0]), y0 = ny(reg[1]);
          const rw = (reg[2] - reg[0]) * drawW;
          const rh = (reg[3] - reg[1]) * drawH;
          if (rw <= 2 || rh <= 2) continue;
          const sprite = getGlowSprite(ly.color || "232,244,255");
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y0, rw, rh);
          ctx.clip();
          for (const f of st.items) {
            const fy = (f.y + clock * f.vy) % 1;
            const fx = (((f.x + clock * f.vx + Math.sin(clock * f.swayF + f.phase) * f.swayA) % 1) + 1) % 1;
            const px = x0 + fx * rw;
            const py = y0 + fy * rh;
            const rad = f.r * (scaleUnit / 520);
            ctx.globalAlpha = clamp(f.alpha * layerAlpha, 0, 0.9);
            ctx.drawImage(sprite, px - rad * 2.2, py - rad * 2.2, rad * 4.4, rad * 4.4);
          }
          ctx.restore();
        } else if (st.type === "rain") {
          const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0, 0, 1, 1];
          const x0 = nx(reg[0]), y0 = ny(reg[1]);
          const rw = (reg[2] - reg[0]) * drawW;
          const rh = (reg[3] - reg[1]) * drawH;
          if (rw <= 2 || rh <= 2) continue;
          const col = ly.color || "220,236,255";
          const sprite = getGlowSprite(col);
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y0, rw, rh);
          ctx.clip();
          ctx.strokeStyle = `rgb(${col})`;
          ctx.lineCap = "round";
          for (const d of st.items) {
            const fy = (d.y + clock * d.vy) % 1;
            const px = x0 + d.x * rw;
            const py = y0 + fy * rh;
            const streakH = d.len * rh;
            const fade = Math.sin(fy * Math.PI);
            const a = clamp(d.alpha * fade * layerAlpha, 0, 0.85);
            if (a < 0.01) continue;
            // Tapered 2-segment alpha stroke replaces 70 per-frame createLinearGradient allocations
            const midY = py - streakH * 0.48;
            ctx.lineWidth = d.w;
            ctx.globalAlpha = a * 0.34;
            ctx.beginPath();
            ctx.moveTo(px, py - streakH);
            ctx.lineTo(px, midY);
            ctx.stroke();
            ctx.globalAlpha = a * 0.86;
            ctx.beginPath();
            ctx.moveTo(px, midY);
            ctx.lineTo(px, py);
            ctx.stroke();
            if (d.drop) {
              const dr = (1.8 + d.w) * (scaleUnit / 560);
              ctx.globalAlpha = clamp(a * 1.15, 0, 0.9);
              ctx.drawImage(sprite, px - dr * 2, py - dr * 2, dr * 4, dr * 4);
            }
          }
          ctx.globalAlpha = 1;
          ctx.restore();
        } else if (st.type === "steam") {
          const cx = nx(Number(ly.cx ?? 0.5));
          const cy = ny(Number(ly.cy ?? 0.9));
          const hPx = Number(ly.height ?? 0.12) * drawH;
          const sprite = getGlowSprite(ly.color || "250,245,238");
          ctx.save();
          for (const p of st.items) {
            const prog = (clock * 0.17 + p.offset) % 1;
            const env = Math.sin(prog * Math.PI) * (1 - prog * 0.25);
            const px = cx + Math.sin(clock * 0.9 + p.phase + prog * 3.8) * (p.amp * drawW) + p.drift * drawW * prog;
            const py = cy - prog * hPx;
            const rad = (p.rad * scaleUnit) * (0.65 + prog * 1.35);
            ctx.globalAlpha = clamp(env * 0.28 * layerAlpha, 0, 0.42);
            ctx.drawImage(sprite, px - rad, py - rad, rad * 2, rad * 2);
          }
          ctx.restore();
        } else if (st.type === "water") {
          const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0, 0.5, 1, 1];
          const x0 = nx(reg[0]), y0 = ny(reg[1]);
          const rw = (reg[2] - reg[0]) * drawW;
          const rh = (reg[3] - reg[1]) * drawH;
          if (rw <= 2 || rh <= 2) continue;
          const sprite = getGlowSprite(ly.color || "255,244,214");
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y0, rw, rh);
          ctx.clip();
          for (const s of st.items) {
            const tw = 0.5 + 0.5 * Math.sin(clock * s.freq * Math.PI + s.phase);
            const gl = tw * tw * tw;
            if (gl < 0.06) continue;
            const px = x0 + (s.x + Math.sin(clock * 0.5 + s.phase) * 0.008) * rw;
            const py = y0 + s.y * rh;
            const sw = s.w * drawW * (0.7 + 0.5 * tw);
            const sh = Math.max(2, s.h * drawH * (0.7 + 0.5 * tw));
            ctx.globalAlpha = clamp(gl * s.alpha * layerAlpha, 0, 0.85);
            ctx.drawImage(sprite, px - sw, py - sh * 2.2, sw * 2, sh * 4.4);
          }
          ctx.restore();
        } else if (st.type === "petals") {
          const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0, 0, 1, 1];
          const x0 = nx(reg[0]), y0 = ny(reg[1]);
          const rw = (reg[2] - reg[0]) * drawW;
          const rh = (reg[3] - reg[1]) * drawH;
          ctx.save();
          for (const p of st.items) {
            const progY = (p.y0 + clock * p.vy) % 1;
            const progX = (p.x0 + clock * p.vx + Math.sin(clock * p.swayF + p.phase) * p.swayA) % 1;
            const px = x0 + ((progX + 1) % 1) * rw;
            const py = y0 + progY * rh;
            const edgeFade = Math.sin(progY * Math.PI);
            const sz = p.size * (scaleUnit / 540);
            const spin = clock * p.spinF + p.phase;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(Math.sin(spin * 0.7) * 0.9 + 0.45);
            ctx.scale(1, 0.42 + 0.58 * Math.abs(Math.cos(spin)));
            ctx.globalAlpha = clamp(p.alpha * edgeFade * layerAlpha, 0, 0.85);
            ctx.fillStyle = `rgba(${p.tint}, 0.92)`;
            ctx.beginPath();
            ctx.ellipse(0, 0, sz, sz * 0.56, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        } else if (st.type === "fireworks") {
          const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0.15, 0.0, 0.55, 0.35];
          const x0 = nx(reg[0]), y0 = ny(reg[1]);
          const rw = (reg[2] - reg[0]) * drawW;
          const rh = (reg[3] - reg[1]) * drawH;
          if (rw <= 2 || rh <= 2) continue;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y0, rw, rh);
          ctx.clip();
          for (const fw of st.items) {
            const tCycle = (clock + fw.offset) % fw.period;
            const burstDur = 3.1;
            if (tCycle > burstDur) continue;
            const p = tCycle / burstDur;
            const easeOut = 1 - Math.pow(1 - p, 2.6);
            const fade = p < 0.14 ? smoothstep(p / 0.14) : Math.pow(1 - (p - 0.14) / 0.86, 1.45);
            const bx = x0 + fw.cx * rw;
            const by = y0 + fw.cy * rh;
            const maxR = fw.radius * Math.min(rw, rh);
            const sprite = getGlowSprite(fw.color);

            // Soft sky bloom
            const bloomR = maxR * (0.45 + 0.85 * easeOut);
            ctx.globalAlpha = clamp(fade * 0.32 * layerAlpha, 0, 0.55);
            ctx.drawImage(sprite, bx - bloomR, by - bloomR, bloomR * 2, bloomR * 2);

            // Trailing golden/rose spark arcs with gentle gravity droop
            const droop = p * p * maxR * 0.28;
            for (const ray of fw.rays) {
              const dist = maxR * easeOut * ray.spd;
              const prevDist = maxR * Math.max(0, easeOut - 0.24) * ray.spd;
              const sx = bx + Math.cos(ray.ang) * dist;
              const sy = by + Math.sin(ray.ang) * dist + droop;
              const ex = bx + Math.cos(ray.ang) * prevDist;
              const ey = by + Math.sin(ray.ang) * prevDist + droop * 0.55;
              const tw = 0.65 + 0.35 * Math.sin(clock * 14 + ray.tw);
              const a = clamp(fade * tw * 0.72 * layerAlpha, 0, 0.9);
              ctx.strokeStyle = `rgba(${fw.color}, ${a.toFixed(3)})`;
              ctx.lineWidth = Math.max(1, scaleUnit / 560);
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(ex, ey);
              ctx.lineTo(sx, sy);
              ctx.stroke();
              const tipR = Math.max(2.2, scaleUnit / 210);
              ctx.globalAlpha = clamp(a * 0.95, 0, 0.95);
              ctx.drawImage(sprite, sx - tipR, sy - tipR, tipR * 2, tipR * 2);
            }
          }
          ctx.restore();
        } else if (st.type === "sparkle") {
          const cx = nx(Number(ly.cx ?? 0.5));
          const cy = ny(Number(ly.cy ?? 0.5));
          const period = Math.max(2.2, Number(ly.period ?? 4.8));
          const phase = Number(ly.phase ?? 0);
          const local = ((clock + phase) % period) / period;
          const glint = local < 0.26 ? Math.sin((local / 0.26) * Math.PI) : 0;
          const breath = 0.22 + 0.14 * Math.sin(clock * 1.4 + phase) + 0.78 * glint * glint;
          const rad = Number(ly.r ?? 0.035) * scaleUnit * (0.75 + 0.45 * glint);
          const col = ly.color || "255,238,186";
          const sprite = getGlowSprite(col);
          ctx.save();
          ctx.globalAlpha = clamp(breath * layerAlpha * 0.78, 0, 0.92);
          ctx.drawImage(sprite, cx - rad, cy - rad, rad * 2, rad * 2);
          if (glint > 0.08) {
            // Crisp 4-point starlight cross shimmer
            const arm = rad * 0.92 * glint;
            ctx.strokeStyle = `rgba(${col}, ${(glint * layerAlpha * 0.85).toFixed(3)})`;
            ctx.lineWidth = Math.max(1, scaleUnit / 520);
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(cx - arm, cy); ctx.lineTo(cx + arm, cy);
            ctx.moveTo(cx, cy - arm); ctx.lineTo(cx, cy + arm);
            ctx.stroke();
          }
          ctx.restore();
        } else if (st.type === "motes") {
          const sprite = getGlowSprite(ly.color || "255,234,196");
          ctx.save();
          for (const m of st.items) {
            const mx = (((m.x + clock * m.vx + Math.sin(clock * 0.35 + m.phase) * 0.014) % 1) + 1) % 1;
            const my = (((m.y + clock * m.vy) % 1) + 1) % 1;
            const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * m.freq + m.phase));
            const px = nx(mx);
            const py = ny(my);
            const rad = m.r * (scaleUnit / 480) * (0.85 + 0.3 * tw);
            ctx.globalAlpha = clamp(m.alpha * tw * layerAlpha * 0.72, 0, 0.8);
            ctx.drawImage(sprite, px - rad * 2.2, py - rad * 2.2, rad * 4.4, rad * 4.4);
          }
          ctx.restore();
        } else if (st.type === "fireflies") {
          const col = ly.color || "255,234,146";
          const sprite = getGlowSprite(col);
          ctx.save();
          if (ly.hover) {
            // Single anchored hovering hero firefly preserving delicate air gap above a fingertip
            const baseX = nx(Number(ly.cx ?? 0.5));
            const baseY = ny(Number(ly.cy ?? 0.5));
            const phase = Number(ly.phase ?? 0);
            const spd = Number(ly.speed ?? 0.55);
            const px = baseX + Math.sin(clock * spd * 1.35 + phase) * (drawW * 0.0042);
            const py = baseY + Math.sin(clock * spd * 2.1 + phase * 1.4) * (drawH * 0.0032);
            const pulse = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(clock * 2.1 + phase));
            const haloR = Number(ly.r ?? 0.036) * scaleUnit * (0.86 + 0.26 * pulse);
            ctx.globalAlpha = clamp(0.68 * pulse * layerAlpha, 0, 0.88);
            ctx.drawImage(sprite, px - haloR, py - haloR, haloR * 2, haloR * 2);
            ctx.globalAlpha = clamp(0.95 * (0.75 + 0.25 * pulse) * layerAlpha, 0, 0.98);
            ctx.fillStyle = "#fff9da";
            ctx.beginPath();
            ctx.arc(px, py, Math.max(1.8, scaleUnit * 0.0046), 0, Math.PI * 2);
            ctx.fill();
          } else {
            const reg = Array.isArray(ly.rect) && ly.rect.length === 4 ? ly.rect : [0, 0, 1, 1];
            const x0 = nx(reg[0]), y0 = ny(reg[1]);
            const rw = (reg[2] - reg[0]) * drawW;
            const rh = (reg[3] - reg[1]) * drawH;
            if (rw > 2 && rh > 2) {
              ctx.beginPath();
              ctx.rect(x0, y0, rw, rh);
              ctx.clip();
              for (const f of st.items) {
                const u = (((f.x + clock * f.vx + Math.sin(clock * f.fx + f.phase) * f.ampX) % 1) + 1) % 1;
                const v = (((f.y + clock * f.vy + Math.cos(clock * f.fy + f.phase) * f.ampY) % 1) + 1) % 1;
                const px = x0 + u * rw;
                const py = y0 + v * rh;
                const glowEnv = Math.pow(0.5 + 0.5 * Math.sin(clock * f.pulseF * Math.PI + f.phase), 1.8);
                const rad = f.r * (scaleUnit / 430) * (0.8 + 0.4 * glowEnv);
                ctx.globalAlpha = clamp((0.18 + 0.72 * glowEnv) * f.alpha * layerAlpha, 0, 0.9);
                ctx.drawImage(sprite, px - rad * 3.0, py - rad * 3.0, rad * 6.0, rad * 6.0);
                ctx.globalAlpha = clamp((0.35 + 0.65 * glowEnv) * f.alpha * layerAlpha, 0, 0.96);
                ctx.fillStyle = "#fff8d6";
                ctx.beginPath();
                ctx.arc(px, py, Math.max(1.1, rad * 0.42), 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
          ctx.restore();
        } else if (st.type === "ripples") {
          const cx = nx(Number(ly.cx ?? 0.5));
          const cy = ny(Number(ly.cy ?? 0.96));
          const maxRx = Number(ly.rx ?? 0.14) * drawW;
          const maxRy = Number(ly.ry ?? 0.026) * drawH;
          const period = Math.max(2.0, Number(ly.period ?? 5.6));
          const col = ly.color || "176,216,255";
          ctx.save();
          if (Array.isArray(ly.rect) && ly.rect.length === 4) {
            const x0 = nx(ly.rect[0]), y0 = ny(ly.rect[1]);
            const rw = (ly.rect[2] - ly.rect[0]) * drawW;
            const rh = (ly.rect[3] - ly.rect[1]) * drawH;
            if (rw > 2 && rh > 2) {
              ctx.beginPath();
              ctx.rect(x0, y0, rw, rh);
              ctx.clip();
            }
          }
          ctx.lineWidth = Math.max(1.0, scaleUnit / 520);
          for (const rp of st.items) {
            const prog = ((clock / period) + rp.offset) % 1;
            const easeR = Math.pow(prog, 0.78);
            const rx = maxRx * (0.14 + 0.86 * easeR);
            const ry = maxRy * (0.14 + 0.86 * easeR);
            const env = Math.sin(prog * Math.PI) * (1 - prog * 0.45);
            const a = clamp(env * 0.56 * layerAlpha, 0, 0.65);
            if (a < 0.01) continue;
            ctx.strokeStyle = `rgba(${col}, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        } else if (st.type === "trainGlint") {
          const x1 = nx(Number(ly.x1 ?? 0.17)), y1 = ny(Number(ly.y1 ?? 0.214));
          const x2 = nx(Number(ly.x2 ?? 0.26)), y2 = ny(Number(ly.y2 ?? 0.218));
          const count = clamp(Number(ly.count || 6), 3, 12);
          const sprite = getGlowSprite(ly.color || "255,212,148");
          ctx.save();
          for (let i = 0; i < count; i++) {
            const t = i / Math.max(1, count - 1);
            const px = x1 + (x2 - x1) * t;
            const py = y1 + (y2 - y1) * t;
            const pulse = 0.55 + 0.45 * Math.sin(clock * 2.1 - i * 0.55);
            const rad = clamp(scaleUnit * 0.011, 1.5, 16);
            ctx.globalAlpha = clamp(pulse * 0.56 * layerAlpha, 0, 0.8);
            ctx.drawImage(sprite, px - rad, py - rad, rad * 2, rad * 2);
          }
          ctx.restore();
        } else if (st.type === "blink" && img && img.complete && img.naturalWidth > 0 && Array.isArray(ly.eyes)) {
          const blinkAmt = sampleBlinkAmount(clock, Number(ly.phase ?? 0));
          if (blinkAmt <= 0.015) continue;
          if (!lidCanvas) {
            lidCanvas = document.createElement("canvas");
            lidCanvas.width = 96;
            lidCanvas.height = 64;
            lidCtx = lidCanvas.getContext("2d");
          }
          const lidRgb = typeof ly.lidColor === "string" && ly.lidColor.includes(",") ? ly.lidColor : "";
          for (const eye of ly.eyes) {
            const ecx = Number(eye.cx ?? 0.5);
            const ecy = Number(eye.cy ?? 0.2);
            const erx = Number(eye.rx ?? 0.032);
            const ery = Number(eye.ry ?? 0.015);
            const ang = Number(eye.angle ?? 0);

            const px = nx(ecx);
            const py = ny(ecy);
            const rxPx = erx * drawW;
            const ryPx = ery * drawH;
            if (rxPx < 3 || ryPx < 2) continue;

            // Paint luminous skin-matched eyelid gradient onto reusable offscreen buffer
            lidCtx.clearRect(0, 0, 96, 64);
            lidCtx.save();
            if (lidRgb) {
              const parts = lidRgb.split(",").map((v) => clamp(parseInt(v.trim(), 10) || 216, 0, 255));
              const [r, g, b] = parts.length === 3 ? parts : [230, 176, 184];
              const lg = lidCtx.createLinearGradient(0, 4, 0, 60);
              lg.addColorStop(0.0, `rgb(${Math.max(0, r - 18)},${Math.max(0, g - 22)},${Math.max(0, b - 14)})`);
              lg.addColorStop(0.42, `rgb(${r},${g},${b})`);
              lg.addColorStop(0.84, `rgb(${Math.min(255, r + 6)},${Math.min(255, g + 4)},${Math.min(255, b + 3)})`);
              lg.addColorStop(1.0, `rgb(${Math.max(0, r - 6)},${Math.max(0, g - 10)},${Math.max(0, b - 6)})`);
              lidCtx.fillStyle = lg;
              lidCtx.fillRect(0, 0, 96, 64);
            } else {
              const srcX = clamp((ecx - erx * 0.72) * box.iw, 0, box.iw - 4);
              const srcY = clamp((ecy - ery * 1.95) * box.ih, 0, box.ih - 4);
              const srcW = clamp(erx * 1.44 * box.iw, 4, box.iw - srcX);
              const srcH = clamp(ery * 1.05 * box.ih, 4, box.ih - srcY);
              lidCtx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, 96, 64);
            }
            // Keep center 84% opaque so dark iris & original upper lashes are cleanly veiled, feathering only the very rim
            lidCtx.globalCompositeOperation = "destination-in";
            if (!lidCtx._solisMaskGrad) {
              const mg = lidCtx.createRadialGradient(48, 32, 18, 48, 32, 47);
              mg.addColorStop(0, "rgba(0,0,0,1)");
              mg.addColorStop(0.78, "rgba(0,0,0,0.98)");
              mg.addColorStop(1, "rgba(0,0,0,0)");
              lidCtx._solisMaskGrad = mg;
            }
            lidCtx.fillStyle = lidCtx._solisMaskGrad;
            lidCtx.fillRect(0, 0, 96, 64);
            lidCtx.restore();

            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(ang);

            // 1. Descending skin eyelid covering both iris AND original upper lash band (zero double-lash artifact!)
            const coverTop = -ryPx * (1.42 + 0.34 * blinkAmt);
            const lidEndY = -ryPx * 0.14 + blinkAmt * (ryPx * 0.40);
            const lidMidY = -ryPx * 0.92 + blinkAmt * (ryPx * 1.94);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(-rxPx * 1.02, lidEndY);
            ctx.quadraticCurveTo(0, coverTop, rxPx * 1.02, lidEndY);
            ctx.quadraticCurveTo(0, ryPx * 1.14, -rxPx * 1.02, lidEndY);
            ctx.closePath();
            ctx.clip();

            ctx.beginPath();
            ctx.moveTo(-rxPx * 1.12, coverTop - ryPx * 0.35);
            ctx.lineTo(rxPx * 1.12, coverTop - ryPx * 0.35);
            ctx.lineTo(rxPx * 1.06, lidEndY);
            ctx.quadraticCurveTo(0, lidMidY, -rxPx * 1.06, lidEndY);
            ctx.closePath();
            ctx.clip();

            ctx.globalAlpha = clamp(0.99 * smoothstep(blinkAmt * 1.35), 0, 1.0);
            ctx.drawImage(lidCanvas, -rxPx * 1.16, coverTop - ryPx * 0.14, rxPx * 2.32, (ryPx * 1.30 - coverTop) * 1.10);
            ctx.restore();

            // 2. Subtle upper-lid crease fold
            if (blinkAmt > 0.25) {
              const foldY = -ryPx * 1.16 + blinkAmt * (ryPx * 0.52);
              ctx.strokeStyle = `rgba(128, 62, 86, ${(0.24 * smoothstep((blinkAmt - 0.25) / 0.75)).toFixed(3)})`;
              ctx.lineWidth = Math.max(0.75, ryPx * 0.065);
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(-rxPx * 0.62, lidEndY - ryPx * 0.56);
              ctx.quadraticCurveTo(0, foldY, rxPx * 0.62, lidEndY - ryPx * 0.56);
              ctx.stroke();
            }

            // 3. Tapered slender Galgame eyelash crescent (warm deep plum-brown, strictly inside eye corners!)
            const lashEndY = -ryPx * 0.14 + blinkAmt * (ryPx * 0.36);
            const lashMidY = -ryPx * 0.84 + blinkAmt * (ryPx * 1.60);
            const lashThick = clamp(ryPx * (0.175 - 0.03 * blinkAmt), 1.15, 2.55);
            const lashAlpha = (0.54 + 0.36 * blinkAmt);
            ctx.fillStyle = `rgba(68, 28, 52, ${lashAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(-rxPx * 0.88, lashEndY);
            ctx.quadraticCurveTo(0, lashMidY - lashThick * 0.55, rxPx * 0.88, lashEndY);
            ctx.quadraticCurveTo(0, lashMidY + lashThick * 0.78, -rxPx * 0.88, lashEndY);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
      }
    }

    let timerId = 0;
    function scheduleTick(delayMs) {
      if (destroyed || !running || document.hidden || amount <= 0) return;
      if (delayMs >= 8) {
        timerId = setTimeout(() => {
          timerId = 0;
          if (!destroyed && running && !document.hidden && amount > 0) rafId = requestAnimationFrame(tick);
        }, delayMs);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }

    function tick(now) {
      rafId = null;
      if (destroyed || !running) return;
      const interval = 1000 / Math.max(4, fps);
      if (now - lastDrawMs >= interval - 1.5) {
        lastDrawMs = now;
        drawFrame(timeSource());
        scheduleTick(Math.max(0, interval - 2));
      } else {
        scheduleTick(Math.max(0, interval - (now - lastDrawMs) - 2));
      }
    }

    function start() {
      if (destroyed || rafId !== null || timerId) return;
      resize();
      lastDrawMs = 0;
      drawFrame(timeSource());
      scheduleTick(Math.max(0, 1000 / Math.max(4, fps) - 10));
    }

    function stop() {
      if (timerId) {
        clearTimeout(timerId);
        timerId = 0;
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    const onSurfaceResize = () => {
      if (destroyed) return;
      if (resize()) drawFrame(timeSource());
    };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(onSurfaceResize) : null;
    if (ro) ro.observe(canvas);
    else window.addEventListener("resize", onSurfaceResize, { passive: true });

    resize();
    if (running && amount > 0) start();
    else drawFrame(timeSource());

    return {
      resize() { if (resize() && !running) drawFrame(timeSource()); },
      setFPS(nextFps) { fps = Math.max(4, Number(nextFps || 18)); },
      setAmount(nextAmt) {
        const nv = Number.isFinite(Number(nextAmt)) ? Number(nextAmt) : 1.0;
        if (nv === amount) return;
        amount = nv;
        if (amount <= 0) { stop(); if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); } }
        else if (running) start();
      },
      setPosition(nextPos) {
        if (Array.isArray(nextPos) && nextPos.length === 2) {
          if (position[0] === nextPos[0] && position[1] === nextPos[1]) return;
          position = nextPos.slice(0, 2);
        }
      },
      setFit(nextFit) {
        const nf = nextFit === "contain" ? "contain" : "cover";
        if (nf === fitMode) return;
        fitMode = nf;
        if (resize() && !running) drawFrame(timeSource());
      },
      setPlaying(nextRun) {
        const nb = Boolean(nextRun);
        if (nb === running) return;
        running = nb;
        if (running && amount > 0) start();
        else stop();
      },
      renderAt(clockSec) {
        if (resize()) drawFrame(clockSec);
      },
      destroy() {
        destroyed = true;
        stop();
        if (ro) ro.disconnect();
        else window.removeEventListener("resize", onSurfaceResize);
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  window.CustomMotion = { mount };
})();
