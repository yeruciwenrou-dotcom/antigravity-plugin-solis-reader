/* SceneLive — Display-P3-Safe Live Micro-Animations for 《入夜以后》
   Operates cleanly via beforeFrame / afterFrame hooks in native artwork pixel coordinates:
   - NightMotion (450 × 600): Pixel-art orange stationmaster cat (swaying curled tail,
     asymmetric ear flicks, sleepy pixel blink, breathing warmth), station roof chimney smoke,
     distant valley cabin glow, and heavy-blizzard atmospheric depth.
   - SupplementMotion (1086 × 1448): Poetic micro-details for blue (live eyelid blink,
     wind-chime blue fish glow & raindrop, airplane stardust, windowsill splashes, neon breath),
     daycat (crepuscular sunbeams, sea-breeze motes, red ribbon sheen, wet-platform ripples),
     salt_helm (7 volumetric porthole shafts, lantern ember swirl, stalactite salt trickles,
     bronze whale relief sheen), and salt_anchor (7-link chain shock wave, billowing salt-cliff
     mist plumes, canyon sunset & caravan lanterns, cloak salt-spume).
   Zero screen/lighter blend modes — 100% Display-P3 artifact-free. (MIT License) */

(function (root) {
  "use strict";

  const { sin, cos, exp, abs, pow, max, min, floor, round, PI } = Math;
  const TAU = 2 * PI;
  const mod = (n, b) => n - b * floor(n / b);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const sat = (v) => clamp(v, 0, 1);
  const ease = (v) => {
    const c = sat(v);
    return c * c * (3 - 2 * c);
  };
  const flick = (f) => 0.5 + 0.5 * sin(f);

  // Deterministic pseudo-random table (zero per-frame allocation)
  let _seed = 812037;
  const _rnd = () => ((_seed = (Math.imul(1664525, _seed) + 1013904223) >>> 0) / 4294967296);
  const POOL = Array.from({ length: 360 }, () => [
    _rnd(), _rnd(), _rnd(), _rnd(), _rnd(), _rnd(),
  ]);

  const SALT_STRIKES = [10.24, 11.63, 12.81, 13.86, 14.77, 15.65, 16.43];
  const SALT_LIGHTS = [0.9, 2.23, 4.02, 6.12, 8.86, 12.7, 17.32];
  const SALT_SPAN = [0.81, 0.86, 1.27, 1.49, 2.0, 2.84, 3.53];

  // Pre-baked soft radial sprites (source-over only, safe max RGB <= 248)
  const glowCache = new Map();
  function getGlow(rgbStr) {
    let c = glowCache.get(rgbStr);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = 96;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    grad.addColorStop(0.0, `rgba(${rgbStr}, 0.86)`);
    grad.addColorStop(0.38, `rgba(${rgbStr}, 0.42)`);
    grad.addColorStop(0.72, `rgba(${rgbStr}, 0.11)`);
    grad.addColorStop(1.0, `rgba(${rgbStr}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    glowCache.set(rgbStr, c);
    return c;
  }

  function drawGlow(ctx, x, y, rx, ry, rgbStr, alpha) {
    if (alpha <= 0.004) return;
    ctx.globalAlpha = sat(alpha);
    ctx.drawImage(getGlow(rgbStr), x - rx, y - ry, rx * 2, ry * 2);
  }

  function drawImgPatch(ctx, img, vw, vh, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!img || !img.complete || img.naturalWidth <= 0) return false;
    const fx = img.naturalWidth / vw;
    const fy = img.naturalHeight / vh;
    ctx.drawImage(
      img,
      clamp(sx * fx, 0, img.naturalWidth - 1),
      clamp(sy * fy, 0, img.naturalHeight - 1),
      clamp(sw * fx, 1, img.naturalWidth),
      clamp(sh * fy, 1, img.naturalHeight),
      dx,
      dy,
      dw,
      dh
    );
    return true;
  }

  // ════════════════════════════════════════════════════════════════════════
  // 1. NightMotion Hooks (450 × 600): Orange Cat, Chimney Smoke & Blizzard
  // ════════════════════════════════════════════════════════════════════════

  function drawPixelBlock(ctx, x, y, w, h, color, alpha = 1) {
    if (alpha <= 0.004) return;
    ctx.globalAlpha = sat(alpha);
    ctx.fillStyle = color;
    ctx.fillRect(round(x), round(y), round(w), round(h));
  }

  function drawPixelCatAndChimney(ctx, img, t, amount) {
    const k = clamp(amount, 0, 2.8);
    if (k <= 0.01) return;
    const vis = min(1, k);
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;

    // ── A. Station Roof Chimney Smoke (unmistakably cozy curling pixel-art plume from x=141.5, y=204) ──
    const gust = 12 * sin(t * 0.76) + 9 * sin(0.315 * t + 0.7) + 2.3 * sin(t * 1.52);
    const windBoost = 1 + max(0, k - 1) * 0.28;
    const puffCount = 44;
    for (let i = 0; i < puffCount; i++) {
      const [u, v, r, h, q] = POOL[i];
      const life = mod(t * (0.118 + 0.018 * r) + i / puffCount, 1);
      const rise = pow(life, 0.85) * 92;
      const drift =
        -pow(life, 1.35) * (24 + 10 * h) * windBoost +
        gust * 0.30 * pow(life, 1.25) +
        sin(life * 5.6 + t * 0.9 + u * 2.2) * (1.4 + life * 5.2);
      const cx = 141.5 + (u - 0.5) * (3.0 + life * 8.5) + drift;
      const cy = 204.0 - rise;
      const fadeIn = ease(life / 0.05);
      const fadeOut = 1 - ease((life - 0.32) / 0.68);
      const baseAlpha = fadeIn * fadeOut * (0.56 + 0.18 * v) * vis;
      if (baseAlpha <= 0.01) continue;

      const step = 1.5;
      const qx = round(cx / step) * step;
      const qy = round(cy / step) * step;
      const sz = round((3.6 + life * 7.2 + q * 1.5) / step) * step;
      const nearWarm = life < 0.16;
      const coreColor = nearWarm ? "#f4e4e0" : r > 0.45 ? "#eceeff" : "#d8dcf8";
      const rimColor = nearWarm ? "#d6c2cc" : "#adb4dc";

      drawPixelBlock(ctx, qx - sz * 0.62, qy - sz * 0.38, sz * 1.35, sz * 0.9, rimColor, baseAlpha * 0.44);
      drawPixelBlock(ctx, qx - sz * 0.38, qy - sz * 0.48, sz * 0.9, sz * 0.8, coreColor, baseAlpha * 0.76);
      if (life > 0.14 && life < 0.82) {
        drawPixelBlock(ctx, qx + sz * 0.16, qy - sz * 0.58, max(step, sz * 0.55), max(step, sz * 0.5), "#f4f6ff", baseAlpha * 0.45);
      }
    }

    // ── B. Pixel-Art Orange Stationmaster Cat (readable 1x choreography: sweeping tail + head look-up/nod + ear flick + breath!) ──
    const hasImg = Boolean(img && img.complete && img.naturalWidth > 0);
    if (hasImg) {
      // 1) Expressive Wide-Arc Curled Tail (10px travel: rises proudly behind back -> sweeps wide left near paw-prints!)
      ctx.save();
      ctx.globalAlpha = 1;
      // Seamless warm platform snow erasure over original static tail
      drawImgPatch(ctx, img, 450, 600, 95.5, 386.0, 8.2, 10.2, 103.5, 386.0, 8.4, 10.2);
      drawImgPatch(ctx, img, 450, 600, 98.0, 383.8, 6.5, 2.6, 103.5, 383.8, 7.0, 2.6);
      ctx.restore();

      // Slow, expressive tail-wave cycle (~4.2s) with graceful hold at extremes so human eyes catch the sweep effortlessly
      const rawWave = sin(t * 1.48) + 0.28 * sin(t * 2.96 + 0.4);
      const swing = clamp(rawWave * 0.86, -1, 1); // -1: curled high up behind back .. +1: stretched far left & low
      const lift = -swing * 3.4 + sin(t * 1.48 - 0.65) * 1.6;
      const rootX = 112.0;
      const rootY = 394.3;
      const ctrl = [
        [rootX, rootY],
        [rootX - 3.2 - swing * 1.2, rootY + 0.2 - max(0, -swing) * 1.0],
        [rootX - 6.8 - swing * 3.1, rootY - 2.0 - lift * 0.55],
        [rootX - 6.6 - swing * 3.6, rootY - 6.4 - lift * 1.15],
        [rootX - 3.8 - swing * 2.6, rootY - 7.0 - lift * 1.35],
      ];
      const pts = [];
      const segs = 16;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const pos = u * (ctrl.length - 1);
        const i = min(ctrl.length - 2, floor(pos));
        const f = pos - i;
        const p0 = ctrl[max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[min(ctrl.length - 1, i + 2)];
        const f2 = f * f, f3 = f2 * f;
        const bx = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * f + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * f2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * f3);
        const by = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * f + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * f2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * f3);
        pts.push([bx, by]);
      }
      // Ground shadow tracking the swinging tail
      drawPixelBlock(ctx, pts[5][0] - 1, rootY + 0.8, 6, 1.3, "#9a7490", 0.42);
      // Plump dark outline pass
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        drawPixelBlock(ctx, px - 0.9, py - 0.6, 2.4, 2.4, "#7a3410", 0.98);
      }
      // Rich orange tabby fur + bright warm lamplight highlight pass
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        const fur = (i === 5 || i === 10 || i === 15) ? "#8c3f14" : "#cc7125";
        drawPixelBlock(ctx, px - 0.6, py - 0.8, 1.7, 1.7, fur, 0.99);
        if (i >= 3 && i <= 14) {
          drawPixelBlock(ctx, px - 0.4, py - 1.1, 1.2, 0.9, "#f4ac58", 0.78);
        }
      }

      // 2) Live Animated Cat Head (11s choreography: looks up at snow -> cozy curious nod & blink -> perks back up!)
      const actT = mod(t, 11.0);
      let headAngle = 0;
      let headDy = 0;
      let headDx = 0;
      let sleepyClose = 0;

      // Phase A (1.0s..4.0s): Looks UP toward falling snow & train roof (pivoting cleanly on neck joint!)
      if (actT >= 1.0 && actT <= 4.0) {
        const p = actT < 1.65 ? ease((actT - 1.0) / 0.65) : actT > 3.25 ? 1 - ease((actT - 3.25) / 0.75) : 1;
        headAngle = -0.25 * p; // ~ -14.5 deg unmistakable upward gaze!
        headDy = -0.35 * p;
        headDx = -0.45 * p;
      }
      // Phase B (5.4s..8.6s): Cozy head nod / sleepy winter loaf + slow contented blink!
      else if (actT >= 5.4 && actT <= 8.6) {
        const p = actT < 6.1 ? ease((actT - 5.4) / 0.7) : actT > 7.8 ? 1 - ease((actT - 7.8) / 0.8) : 1;
        headAngle = 0.17 * p; // ~ +10 deg cozy nod forward
        headDy = 1.65 * p;
        headDx = 0.55 * p;
        if (actT >= 6.0 && actT <= 7.9) {
          const bp = actT < 6.3 ? (actT - 6.0) / 0.3 : actT > 7.55 ? (7.9 - actT) / 0.35 : 1;
          sleepyClose = sat(bp);
        }
      }
      // Subtle continuous breathing head bob
      headDy += sin(t * 1.9) * 0.32;

      // Erase original static head seamlessly using clean horizon-matched snow/wall directly to the right (x=127.2..139.8)
      ctx.save();
      ctx.globalAlpha = 1;
      drawImgPatch(ctx, img, 450, 600, 127.2, 369.0, 12.6, 12.2, 114.6, 369.0, 12.6, 12.2);
      // Solid warm orange neck bridge tucked into shoulders so head NEVER detaches at any tilt angle
      drawPixelBlock(ctx, 117.4, 379.4, 6.2, 3.0, "#b65e1c", 0.99);
      drawPixelBlock(ctx, 121.8, 379.5, 2.2, 2.8, "#df9042", 0.96);
      drawPixelBlock(ctx, 117.8, 380.2, 4.6, 1.4, "#924215", 0.92);
      ctx.restore();

      // Re-composite the authentic painted pixel-art cat head clipped tightly to its silhouette (extending into neck)
      ctx.save();
      ctx.translate(120.4 + headDx, 381.0 + headDy);
      ctx.rotate(headAngle);
      ctx.translate(-120.4, -381.0);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(116.2, 382.6);
      ctx.lineTo(115.3, 376.0);
      ctx.lineTo(115.6, 370.2);
      ctx.lineTo(117.7, 370.2);
      ctx.lineTo(119.3, 372.4);
      ctx.lineTo(121.8, 372.4);
      ctx.lineTo(124.5, 370.2);
      ctx.lineTo(125.7, 373.5);
      ctx.lineTo(126.5, 377.4);
      ctx.lineTo(124.5, 382.4);
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = 1;
      drawImgPatch(ctx, img, 450, 600, 114.8, 369.8, 12.2, 13.0, 114.8, 369.8, 12.2, 13.0);

      // Cozy sleepy eyes drawn inside moving head frame
      if (sleepyClose > 0.05) {
        drawPixelBlock(ctx, 118.4, 375.7, 2.0, 1.8, "#bd6822", sleepyClose * 0.92);
        drawPixelBlock(ctx, 121.6, 375.7, 2.0, 1.8, "#c26c24", sleepyClose * 0.92);
        drawPixelBlock(ctx, 118.5, 376.7, 1.7, 0.8, "#743311", sleepyClose * 0.84);
        drawPixelBlock(ctx, 121.7, 376.7, 1.7, 0.8, "#743311", sleepyClose * 0.84);
      }
      ctx.restore();

      // Cute pronounced asymmetric ear-flicks riding on the animated head!
      const rPhase = mod(t + 1.2, 4.6);
      let rFlick = 0;
      if (rPhase < 0.24) rFlick = sin((rPhase / 0.24) * PI);
      else if (rPhase > 0.34 && rPhase < 0.54) rFlick = 0.78 * sin(((rPhase - 0.34) / 0.20) * PI);
      if (rFlick > 0.12) {
        drawPixelBlock(ctx, 123.6 + rFlick * 1.4, 371.0 + rFlick * 1.6, 2.0, 1.8, "#e8a868", 0.96);
        drawPixelBlock(ctx, 124.2 + rFlick * 1.8, 371.4 + rFlick * 1.8, 1.2, 1.2, "#f8dab8", 0.92);
      }
      ctx.restore();

      // 3) Soft Wispy Pixel Winter Breath Puff rising from snout into the golden train headlight
      const bCycle = mod(t * 0.28, 1);
      if (bCycle < 0.52) {
        const q = bCycle / 0.52;
        const bx = 126.2 + q * 11.0 + sin(q * 5) * 1.2;
        const by = 376.6 + headDy - q * 14.5;
        const ba = sin(q * PI) * 0.44 * vis;
        const bsz = 1.6 + q * 3.2;
        drawPixelBlock(ctx, bx - bsz * 0.5, by - bsz * 0.4, bsz * 1.0, bsz * 0.8, "#fff2da", ba);
        drawPixelBlock(ctx, bx + bsz * 0.35, by - bsz * 0.8, bsz * 0.75, bsz * 0.65, "#f0f4ff", ba * 0.72);
        if (q > 0.22) {
          drawPixelBlock(ctx, bx - bsz * 0.8, by + bsz * 0.25, bsz * 0.6, bsz * 0.55, "#ffe4bc", ba * 0.55);
        }
      }
    }

    // ── C. Distant Hillside Village Cabin Window Warmth + Heavy Blizzard Depth ──
    const cabins = [
      [393, 92, 5, 3],
      [418, 140, 6, 3.5],
      [352, 162, 6, 3.5],
      [398, 180, 6, 3.5],
    ];
    for (let i = 0; i < cabins.length; i++) {
      const [cx, cy, rx, ry] = cabins[i];
      const w = 0.12 + 0.11 * flick(t * (1.2 + i * 0.37) + i * 2.1);
      drawGlow(ctx, cx, cy, rx * 2.2, ry * 2.2, "246,196,120", w * vis);
    }

    // Heavy-blizzard cold atmospheric drift veil (only noticeable at 大雪 > 1.7)
    if (k > 1.7) {
      const heavy = sat((k - 1.7) / 0.9);
      for (let i = 0; i < 4; i++) {
        const f = mod(t * (0.045 + i * 0.012) + i * 0.27, 1);
        const mx = 490 - f * 580;
        const my = 72 + i * 58 + sin(t * 0.4 + i * 2) * 14;
        drawGlow(ctx, mx, my, 130, 42, "196,214,244", heavy * 0.085 * sin(f * PI));
      }
    }

    ctx.imageSmoothingEnabled = prevSmooth;
    ctx.globalAlpha = 1;
  }

  function drawTrainBlizzardBefore(ctx, t, amount) {
    const k = clamp(amount, 0, 2.8);
    if (k <= 1.6) return;
    const heavy = sat((k - 1.6) / 1.0);
    // Keep strictly inside the carriage window sash (matches night_motion.js train mask)
    ctx.save();
    ctx.beginPath();
    const m = [0, 0, 350, 0, 390, 15, 412, 32, 421, 54, 423, 91, 423, 490, 417, 514, 395, 535, 344, 548, 42, 589, 0, 589];
    ctx.moveTo(m[0], m[1]);
    for (let i = 2; i < m.length; i += 2) ctx.lineTo(m[i], m[i + 1]);
    ctx.closePath();
    ctx.clip();
    for (let i = 0; i < 4; i++) {
      const f = mod(t * (0.09 + i * 0.025) + i * 0.25, 1);
      const mx = 450 - f * 520;
      const my = 80 + i * 95 + sin(t * 0.7 + i * 1.9) * 18;
      drawGlow(ctx, mx, my, 120, 38, "202,220,242", heavy * 0.09 * sin(f * PI));
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ════════════════════════════════════════════════════════════════════════
  // 2. SupplementMotion Hooks (1086 × 1448): Rich Micro-Details on 4 New Arts
  // ════════════════════════════════════════════════════════════════════════

  function drawBlueBefore(_ctx, _img, _t, _amount) {
    // Keep Gemini's serene side-profile bangs & lash geometry 100% pure (zero double-lash seam);
    // living amber eye reflection is painted softly in drawBlueAfter synced to the paper airplane.
  }

  function drawBlueAfter(ctx, t, amount) {
    const k = clamp(amount, 0, 1.45);
    if (k <= 0.01) return;

    // 1. Living sapphire bioluminescence gently swimming with the blue fish inside the glass wind chime
    const fx = 148 + sin(t * 0.85) * 9.5;
    const fy = 184 + cos(t * 1.15) * 4.5;
    const fishPulse = 0.24 + 0.18 * flick(t * 1.4);
    drawGlow(ctx, fx, fy, 36, 26, "118,196,248", fishPulse * k);
    drawGlow(ctx, fx + 4, fy - 2, 12, 9, "214,238,248", fishPulse * 0.8 * k);

    // 2. Periodic raindrop falling from bottom of glass chime (136, 232) and red ribbon tip (54, 405)
    const drips = [
      [136, 232, 3.8, 0.2, 190],
      [54, 405, 4.7, 2.3, 170],
    ];
    for (let i = 0; i < drips.length; i++) {
      const [dx, dy, per, off, dropLen] = drips[i];
      const f = mod((t + off) / per, 1);
      if (f < 0.28) {
        // Bead swelling before release
        const r = 1.6 + 2.4 * ease(f / 0.28);
        ctx.globalAlpha = 0.72 * k;
        ctx.fillStyle = "#d4ecfa";
        ctx.beginPath();
        ctx.ellipse(dx, dy + r, r * 0.75, r * 1.1, 0, 0, TAU);
        ctx.fill();
      } else if (f < 0.62) {
        const q = (f - 0.28) / 0.34;
        const yy = dy + q * q * dropLen;
        const xx = dx - q * 16;
        ctx.globalAlpha = 0.76 * (1 - q) * k;
        ctx.strokeStyle = "#cfe8fa";
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(xx + 2.5, yy - 14 * q);
        ctx.lineTo(xx, yy);
        ctx.stroke();
      }
    }

    // 3. Golden stardust motes peeling softly backward off the launched paper airplane
    for (let i = 0; i < 14; i++) {
      const [u, v, r, h] = POOL[40 + i];
      const f = mod(t * (0.38 + 0.22 * r) + u, 1);
      const px = 195 + f * 125 + sin(t * 2 + v * 12) * 5;
      const py = 528 + (v - 0.5) * 32 - f * 22 + f * f * 18;
      const a = sin(f * PI) * (0.45 + 0.38 * h) * k;
      drawGlow(ctx, px, py, 6 + 5 * r, 6 + 5 * r, "246,208,132", a * 0.55);
      ctx.globalAlpha = sat(a * 0.85);
      ctx.fillStyle = "#f6eac2";
      ctx.beginPath();
      ctx.arc(px, py, 1.1 + r * 1.4, 0, TAU);
      ctx.fill();
    }

    // 4. Crisp raindrop splash micro-bursts on the wet wooden windowsill (y≈1128..1148)
    for (let i = 0; i < 16; i++) {
      const [u, v, r, h] = POOL[70 + i];
      const per = 1.35 + 1.15 * r;
      const f = mod(t / per + u, 1);
      if (f > 0.38) continue;
      const q = f / 0.38;
      const sx = 65 + v * 860;
      const sy = 1126 + h * 26;
      const a = (1 - q) * 0.58 * k;
      ctx.globalAlpha = sat(a);
      ctx.strokeStyle = "#cce8fa";
      ctx.lineWidth = 1.2;
      // Tiny V-crown splash droplets leaping upward
      for (let s = -1; s <= 1; s += 2) {
        const bx = sx + s * (2 + q * 9);
        const by = sy - sin(q * PI) * (7 + 6 * r);
        ctx.beginPath();
        ctx.moveTo(sx + s * 1.5, sy);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // 5. Breathing neon skyline glow + living amber eye catchlight synced to the floating paper airplane
    const eyeGlow = 0.22 + 0.24 * flick(t * 1.25);
    drawGlow(ctx, 535, 495, 13, 10, "246,204,124", eyeGlow * k);
    ctx.globalAlpha = sat(eyeGlow * 0.85 * k);
    ctx.fillStyle = "#f8ecd0";
    ctx.beginPath();
    ctx.arc(533.5, 492.5, 1.7, 0, TAU);
    ctx.fill();

    const neonSpots = [
      [88, 725, 42, 60, "96,204,244", 0.14],
      [172, 745, 38, 52, "236,124,206", 0.12],
      [28, 765, 34, 48, "120,188,246", 0.11],
    ];
    for (let i = 0; i < neonSpots.length; i++) {
      const [nx, ny, rx, ry, rgb, amp] = neonSpots[i];
      drawGlow(ctx, nx, ny, rx, ry, rgb, amp * (0.45 + 0.55 * flick(t * (0.7 + i * 0.23) + i)) * k);
    }

    ctx.globalAlpha = 1;
  }

  function drawDaycatAfter(ctx, t, amount) {
    const k = clamp(amount, 0, 1.45);
    if (k <= 0.01) return;

    // 1. Breathing golden crepuscular sunbeams fanning from cloud gap (530, 394)
    // Cached unit gradient modulated via ctx.globalAlpha (zero per-frame gradient allocations!)
    const rays = [
      { ang: 0.42, len: 540, w: 68, sp: 0.36, ph: 0.0, amp: 0.085 },
      { ang: 0.68, len: 640, w: 86, sp: 0.29, ph: 1.4, amp: 0.095 },
      { ang: 0.96, len: 580, w: 72, sp: 0.41, ph: 2.8, amp: 0.080 },
      { ang: 1.24, len: 470, w: 56, sp: 0.33, ph: 4.1, amp: 0.068 },
    ];
    if (!ctx._solisRayGrad) {
      const g = ctx.createLinearGradient(0, 0, 640, 0);
      g.addColorStop(0.0, "rgba(248,232,172,0)");
      g.addColorStop(0.16, "rgba(248,232,172,1)");
      g.addColorStop(0.62, "rgba(244,226,168,0.48)");
      g.addColorStop(1.0, "rgba(244,226,168,0)");
      ctx._solisRayGrad = g;
    }
    ctx.save();
    ctx.fillStyle = ctx._solisRayGrad;
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const breathe = (0.38 + 0.62 * flick(t * r.sp + r.ph)) * r.amp * k;
      ctx.save();
      ctx.translate(530, 394);
      ctx.rotate(r.ang + sin(t * 0.22 + r.ph) * 0.018);
      ctx.globalAlpha = sat(breathe * 1.15);
      ctx.beginPath();
      ctx.moveTo(0, -r.w * 0.16);
      ctx.lineTo(r.len, -r.w * 0.72);
      ctx.lineTo(r.len, r.w * 0.72);
      ctx.lineTo(0, r.w * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 2. Sunlit coastal breeze motes drifting right-to-left (matching hair & ribbon wind)
    for (let i = 0; i < 28; i++) {
      const [u, v, r, h, q] = POOL[110 + i];
      const f = mod(u + t * (0.045 + 0.045 * r), 1);
      const x = 1120 - f * 1160;
      const y = 180 + v * 920 + sin(t * (0.9 + h) + q * 20) * 18;
      const tw = 0.35 + 0.65 * flick(t * (1.8 + q * 2.2) + i * 4.3);
      const a = sin(f * PI) * tw * (0.28 + 0.32 * h) * k;
      const rad = 2.0 + r * 3.8;
      drawGlow(ctx, x, y, rad * 2.4, rad * 2.4, q > 0.5 ? "248,236,184" : "220,242,248", a * 0.58);
      ctx.globalAlpha = sat(a * 0.8);
      ctx.fillStyle = "#f8f4dc";
      ctx.beginPath();
      ctx.arc(x, y, rad * 0.45, 0, TAU);
      ctx.fill();
    }

    // 3. Warm sunlight ripple along the fluttering red wind-chime paper strip (894,205 -> 978,284)
    const rp = mod(t * 0.42, 1);
    const rx = 898 + rp * 76;
    const ry = 212 + rp * 68;
    drawGlow(ctx, rx, ry, 22, 16, "248,186,164", 0.32 * sin(rp * PI) * k);

    // 4. Wet-platform sunlit puddle rings where eave raindrops land (y=1240..1405)
    for (let i = 0; i < 6; i++) {
      const [u, v, r] = POOL[150 + i];
      const f = mod(t / (3.4 + u * 2.2) + v, 1);
      const px = 140 + r * 820;
      const py = 1255 + u * 145;
      const rad = 6 + f * 34;
      const a = pow(1 - f, 1.5) * 0.38 * k;
      ctx.globalAlpha = sat(a);
      ctx.strokeStyle = "#f2e8cc";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(px, py, rad, rad * 0.26, 0, 0, TAU);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }

  function drawSaltHelmAfter(ctx, t, amount) {
    const k = clamp(amount, 0, 1.45);
    if (k <= 0.01) return;
    const time = mod(t, 32);
    const phase = mod(t + 12.7, 32);
    const wave = (time * TAU) / 32;

    let load = 0;
    for (let i = 0; i < SALT_STRIKES.length; i++) {
      const d = time - SALT_STRIKES[i];
      if (d >= 0 && d <= 5) {
        const e = [0.64, 0.83, 0.74, 0.96, 0.78, 0.71, 0.55][i];
        load += e * (1 - exp(-d * 7)) * exp(-d * 1.7);
      }
    }

    // 1. Subtle volumetric pale-blue sunset light shafts aligned cleanly from porthole glass to floor pools (cached unit gradients -> 0 GC!)
    const shafts = [
      { px: 168, py: 660, pr: 88, fx: 390, fy: 1210, fw: 125 },
      { px: 582, py: 720, pr: 28, fx: 665, fy: 1085, fw: 68 },
      { px: 672, py: 734, pr: 19, fx: 730, fy: 1025, fw: 48 },
      { px: 733, py: 740, pr: 13, fx: 772, fy: 980, fw: 34 },
      { px: 781, py: 747, pr: 9, fx: 806, fy: 952, fw: 24 },
    ];
    if (!ctx._solisShaftGrads) {
      ctx._solisShaftGrads = shafts.map((s) => {
        const gWarm = ctx.createLinearGradient(s.px, s.py, s.fx, s.fy);
        gWarm.addColorStop(0.0, "rgba(236,204,152,1)");
        gWarm.addColorStop(0.55, "rgba(236,204,152,0.48)");
        gWarm.addColorStop(1.0, "rgba(236,204,152,0)");
        const gCool = ctx.createLinearGradient(s.px, s.py, s.fx, s.fy);
        gCool.addColorStop(0.0, "rgba(158,198,238,1)");
        gCool.addColorStop(0.55, "rgba(158,198,238,0.48)");
        gCool.addColorStop(1.0, "rgba(158,198,238,0)");
        return { warm: gWarm, cool: gCool };
      });
    }
    ctx.save();
    for (let j = 0; j < shafts.length; j++) {
      const s = shafts[j];
      const q = (phase - SALT_LIGHTS[j]) / SALT_SPAN[j];
      const patrol = ease((1 - abs(q)) * 1.85);
      const base = (0.015 + 0.008 * flick(wave * 3 + j) + 0.026 * patrol + 0.012 * load) * k;
      ctx.fillStyle = patrol > 0.25 ? ctx._solisShaftGrads[j].warm : ctx._solisShaftGrads[j].cool;
      ctx.globalAlpha = sat(base * 1.15);
      ctx.beginPath();
      ctx.moveTo(s.px - s.pr * 0.28, s.py - s.pr * 0.22);
      ctx.lineTo(s.px + s.pr * 0.42, s.py + s.pr * 0.28);
      ctx.lineTo(s.fx + s.fw * 0.72, s.fy);
      ctx.lineTo(s.fx - s.fw * 0.48, s.fy + 28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 2. Warm rising lantern dust & embers around lantern-bearer (796, 832)
    for (let i = 0; i < 16; i++) {
      const [u, v, r, h] = POOL[180 + i];
      const f = mod(t * (0.18 + 0.14 * r) + u, 1);
      const ex = 796 + (v - 0.5) * 44 + sin(t * 2.1 + h * 15) * 10;
      const ey = 836 - f * 92;
      const a = sin(f * PI) * (0.35 + 0.4 * h) * k;
      drawGlow(ctx, ex, ey, 5.5 + 4 * r, 5.5 + 4 * r, "246,184,96", a * 0.6);
      ctx.globalAlpha = sat(a * 0.85);
      ctx.fillStyle = "#f6dfb0";
      ctx.beginPath();
      ctx.arc(ex, ey, 1.0 + r * 1.2, 0, TAU);
      ctx.fill();
    }

    // 3. Ceiling stalactite salt-crystal trickles shaken loose during anchor-chain load
    const stalactites = [
      [130, 130], [248, 250], [492, 415], [652, 225], [178, 795],
    ];
    const trickleAmp = (0.28 + 0.95 * load) * k;
    for (let s = 0; s < stalactites.length; s++) {
      const [sx, sy] = stalactites[s];
      for (let i = 0; i < 6; i++) {
        const [u, v, r] = POOL[210 + s * 6 + i];
        const f = mod(t * (0.32 + 0.24 * r) + u, 1);
        const px = sx + (v - 0.5) * 28 + sin(f * 5 + r * 9) * 4;
        const py = sy + f * f * 260;
        const a = sin(f * PI) * 0.44 * trickleAmp;
        ctx.globalAlpha = sat(a);
        ctx.fillStyle = "#dce8f6";
        ctx.beginPath();
        ctx.arc(px, py, 0.9 + r * 1.4, 0, TAU);
        ctx.fill();
      }
    }

    // 4. Subtle moving bronze sheen sweeping along the carved whale engraving on the curved hull
    const wp = mod(phase / 18, 1);
    const wx = 120 + wp * 310;
    const wy = 165 + wp * 275;
    drawGlow(ctx, wx, wy, 92, 48, "236,192,118", 0.14 * sin(wp * PI) * k);

    ctx.globalAlpha = 1;
  }

  function drawSaltAnchorAfter(ctx, t, amount) {
    const k = clamp(amount, 0, 1.45);
    if (k <= 0.01) return;
    const time = mod(t, 32);
    const wave = (time * TAU) / 32;

    const links = [
      [660, 583], [604, 509], [554, 427], [510, 354], [468, 298], [437, 242], [396, 172],
    ];

    let load = 0;
    // 1. Metallic tension wave racing UP the giant anchor chain on every mechanical strike
    for (let s = 0; s < SALT_STRIKES.length; s++) {
      const d = time - SALT_STRIKES[s];
      if (d < 0 || d > 5) continue;
      const e = [0.64, 0.83, 0.74, 0.96, 0.78, 0.71, 0.55][s];
      load += e * (1 - exp(-d * 7)) * exp(-d * 1.7);
      if (d <= 0.85) {
        const frac = d / 0.85;
        const idxF = frac * (links.length - 1);
        const i0 = min(links.length - 2, floor(idxF));
        const tSeg = idxF - i0;
        const tx = links[i0][0] + (links[i0 + 1][0] - links[i0][0]) * tSeg;
        const ty = links[i0][1] + (links[i0 + 1][1] - links[i0][1]) * tSeg;
        const pulse = sin(frac * PI) * e * k;
        drawGlow(ctx, tx, ty, 52, 52, "246,208,136", 0.42 * pulse);
        drawGlow(ctx, tx, ty, 16, 16, "248,242,216", 0.55 * pulse);
      }
    }

    // 2. Billowing white salt-waterfall mist plumes at breaking cliff (760, 825) & bow-fall (275, 560)
    const plumeOrigins = [
      [760, 825, 165, 92],
      [275, 560, 120, 74],
      [815, 975, 140, 85],
    ];
    for (let p = 0; p < plumeOrigins.length; p++) {
      const [ox, oy, rx, ry] = plumeOrigins[p];
      for (let i = 0; i < 4; i++) {
        const f = mod(time * (0.095 + i * 0.015) + p * 0.31 + i * 0.25, 1);
        const mx = ox - f * 85 + sin(wave * 3 + i * 4) * 14;
        const my = oy + f * 65 - sin(f * PI) * 28;
        const sc = 0.65 + f * 0.85;
        const a = sin(f * PI) * (0.09 + 0.16 * load) * k;
        drawGlow(ctx, mx, my, rx * sc, ry * sc, "218,232,244", a);
      }
    }

    // 3. Breathing sunset glow along distant canyon horizon + tiny flickering caravan lanterns (600..655, 1222)
    drawGlow(ctx, 455, 1012, 165, 36, "244,162,106", (0.10 + 0.08 * flick(wave * 2)) * k);
    const caravan = [
      [598, 1218], [614, 1222], [631, 1226], [648, 1230],
    ];
    for (let i = 0; i < caravan.length; i++) {
      const [cx, cy] = caravan[i];
      const fl = 0.28 + 0.42 * flick(t * (2.8 + i * 0.7) + i * 3.1);
      drawGlow(ctx, cx, cy, 9, 9, "246,198,118", fl * 0.55 * k);
      ctx.globalAlpha = sat(fl * 0.85 * k);
      ctx.fillStyle = "#f6e6be";
      ctx.beginPath();
      ctx.arc(cx, cy, 1.5, 0, TAU);
      ctx.fill();
    }

    // 4. Windblown salt-spume streaks sweeping past watcher's white hair & crimson tattered cloak
    for (let i = 0; i < 16; i++) {
      const [u, v, r, h] = POOL[260 + i];
      const f = mod(u + t * (0.28 + 0.22 * r), 1);
      const sx = 390 - f * 420;
      const sy = 835 + v * 365 + sin(t * 2.2 + h * 12) * 14;
      const len = 18 + r * 34;
      const a = sin(f * PI) * (0.14 + 0.16 * load) * k;
      ctx.globalAlpha = sat(a);
      ctx.strokeStyle = "#d8e6f4";
      ctx.lineWidth = 0.9 + h * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - len, sy + len * 0.08);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }

  root.SceneLive = Object.freeze({
    drawNightBefore(ctx, img, t, amount, key) {
      if (key === "pixel") drawPixelCatAndChimney(ctx, img, t, amount);
      else if (key === "train") drawTrainBlizzardBefore(ctx, t, amount);
    },
    drawNightAfter(_ctx, _img, _t, _amount, _key) {},
    drawSupplementBefore(ctx, img, t, amount, key) {
      if (key === "blue") drawBlueBefore(ctx, img, t, amount);
    },
    drawSupplementAfter(ctx, _img, t, amount, key) {
      if (key === "blue") drawBlueAfter(ctx, t, amount);
      else if (key === "daycat") drawDaycatAfter(ctx, t, amount);
      else if (key === "salt_helm") drawSaltHelmAfter(ctx, t, amount);
      else if (key === "salt_anchor") drawSaltAnchorAfter(ctx, t, amount);
    },
  });
})(globalThis);
