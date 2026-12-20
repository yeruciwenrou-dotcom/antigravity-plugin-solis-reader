/* Live2D-grade subtle character & wind-chime animation layer for 《星夜 · 姬美奈》 (gemini).
   Operates directly in LetterMotion's 1086 x 1448 virtual coordinate system using the live
   816 x 1088 Retina artwork <img> as texture source — zero extra assets, zero seam artifacts.

   Animated elements:
   1. Fluffy purple-pink cat tail: 26-strip traveling feline wave + synced wet-floor reflection.
   2. Dangling 4-point gold star pendant: gentle out-of-phase pendulum sway.
   3. Blue-fish glass wind-chime & crimson tanzaku ribbon: soft night-breeze pendulum + ribbon flutter.
   4. Right tall cat ear & ahoge curl: occasional curious feline flick + gentle breathing bob.
   5. Natural anime eye blink (both eyes in 3/4 view): asymmetric organic 16s rhythm with skin-matched lid.
   6. Subtle backlit violet-magenta hair-tip wisps swaying in the night breeze.
*/
(function (root) {
  "use strict";

  const { sin, cos, abs, max, min, floor, PI } = Math;
  const W = 1086;
  const H = 1448;
  const mod = (n, b) => n - b * floor(n / b);
  const sat = (v) => min(1, max(0, v));
  const mix = (a, b, x) => a + (b - a) * x;
  const smooth = (v) => {
    const x = sat(v);
    return x * x * (3 - 2 * x);
  };

  // Offscreen sprite caches keyed by source img naturalWidth + src length
  let cachedSig = "";
  let tailSprite = null;
  let starSprite = null;
  let earSprite = null;
  let ahogeSprite = null;
  let bellSprite = null;
  let ribbonSprite = null;
  let chimeBgPatch = null;
  let ahogeBgPatch = null;
  let earBgPatch = null;
  let tailGlowSprite = null;
  let starGlintSprite = null;
  let cachedLidCtx = null;
  let cachedLidGrad = null;

  function ensureGlowSprites() {
    if (!tailGlowSprite) {
      tailGlowSprite = makeCanvas(88, 88);
      const tctx = tailGlowSprite.getContext("2d");
      const g = tctx.createRadialGradient(44, 44, 2, 44, 44, 42);
      g.addColorStop(0, "rgba(226, 86, 198, 0.22)");
      g.addColorStop(0.55, "rgba(182, 58, 174, 0.09)");
      g.addColorStop(1, "rgba(140, 42, 160, 0)");
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, 88, 88);
    }
    if (!starGlintSprite) {
      starGlintSprite = makeCanvas(32, 32);
      const sctx = starGlintSprite.getContext("2d");
      const sg = sctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      sg.addColorStop(0, "rgba(255, 240, 195, 0.58)");
      sg.addColorStop(1, "rgba(255, 210, 130, 0)");
      sctx.fillStyle = sg;
      sctx.fillRect(0, 0, 32, 32);
    }
  }

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function drawFromImg(ctx, img, vx, vy, vw, vh, dx, dy, dw, dh) {
    const sx = vx * (img.naturalWidth / W);
    const sy = vy * (img.naturalHeight / H);
    const sw = vw * (img.naturalWidth / W);
    const sh = vh * (img.naturalHeight / H);
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  function tracePoly(ctx, pts, ox = 0, oy = 0) {
    ctx.beginPath();
    ctx.moveTo(pts[0] - ox, pts[1] - oy);
    for (let i = 2; i < pts.length; i += 2) {
      ctx.lineTo(pts[i] - ox, pts[i + 1] - oy);
    }
    ctx.closePath();
  }

  function cutPolySprite(img, box, polyPts) {
    const c = makeCanvas(box.w, box.h);
    const g = c.getContext("2d");
    g.save();
    tracePoly(g, polyPts, box.x, box.y);
    g.clip();
    drawFromImg(g, img, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    g.restore();
    return c;
  }

  // Exact virtual polygons verified on 1086x1448 zoomed coordinate grids
  const TAIL_BOX = { x: 870, y: 886, w: 164, h: 304 };
  const TAIL_POLY = [
    915, 886, 955, 890, 984, 912, 1018, 958, 1032, 1018,
    1024, 1082, 994, 1148, 962, 1189, 884, 1186, 872, 1126,
    884, 1072, 906, 1028, 922, 986, 920, 932,
  ];
  const TAIL_ERASE_POLY = [
    914, 889, 955, 893, 985, 915, 1020, 960, 1034, 1018,
    1027, 1086, 996, 1152, 965, 1190, 878, 1190, 868, 1124,
    881, 1070, 904, 1026, 920, 985, 918, 934,
  ];

  const STAR_BOX = { x: 804, y: 1036, w: 62, h: 72 };
  const STAR_POLY = [
    831, 1036, 842, 1036, 845, 1064, 864, 1078, 864, 1084,
    844, 1088, 839, 1107, 833, 1107, 828, 1088, 806, 1084,
    806, 1078, 827, 1066,
  ];

  const EAR_BOX = { x: 848, y: 194, w: 78, h: 76 };
  const EAR_POLY = [
    852, 250, 868, 196, 876, 198, 922, 252, 914, 266, 878, 266, 855, 258,
  ];

  const AHOGE_BOX = { x: 794, y: 200, w: 54, h: 52 };
  const AHOGE_POLY = [
    812, 250, 796, 232, 802, 206, 832, 200, 845, 214, 838, 228, 824, 224, 820, 240, 832, 250,
  ];

  const BELL_BOX = { x: 164, y: 14, w: 120, h: 186 };
  const BELL_POLY = [
    211, 14, 228, 14, 229, 82, 266, 96, 282, 126, 276, 162,
    248, 184, 236, 198, 214, 198, 204, 182, 174, 164, 165, 126,
    180, 94, 210, 82,
  ];

  const RIBBON_BOX = { x: 218, y: 192, w: 114, h: 98 };
  const RIBBON_POLY = [
    220, 202, 255, 194, 280, 234, 306, 262, 331, 276, 300, 288,
    274, 270, 244, 236,
  ];

  function buildFeatheredBgPatch(img, dstBox, srcBox, innerPoly, blurPx = 7) {
    // 1. Paint matched neighboring sky texture onto offscreen canvas
    const c = makeCanvas(dstBox.w, dstBox.h);
    const g = c.getContext("2d");
    drawFromImg(g, img, srcBox.x, srcBox.y, srcBox.w, srcBox.h, 0, 0, dstBox.w, dstBox.h);
    // 2. Soft-feathered alpha mask so the patch dissolves with ZERO visible polygon boundary!
    const m = makeCanvas(dstBox.w, dstBox.h);
    const mg = m.getContext("2d");
    mg.filter = `blur(${blurPx}px)`;
    mg.fillStyle = "#fff";
    tracePoly(mg, innerPoly, dstBox.x, dstBox.y);
    mg.fill();
    g.globalCompositeOperation = "destination-in";
    g.drawImage(m, 0, 0);
    g.globalCompositeOperation = "source-over";
    return c;
  }

  function ensureSprites(img) {
    if (!img || !img.complete || img.naturalWidth < 400 || img.naturalHeight < 500) return false;
    const sig = `${img.naturalWidth}x${img.naturalHeight}:${(img.src || "").length}`;
    if (sig === cachedSig && tailSprite) return true;
    cachedSig = sig;
    tailSprite = cutPolySprite(img, TAIL_BOX, TAIL_POLY);
    starSprite = cutPolySprite(img, STAR_BOX, STAR_POLY);
    earSprite = cutPolySprite(img, EAR_BOX, EAR_POLY);
    ahogeSprite = cutPolySprite(img, AHOGE_BOX, AHOGE_POLY);
    bellSprite = cutPolySprite(img, BELL_BOX, BELL_POLY);
    ribbonSprite = cutPolySprite(img, RIBBON_BOX, RIBBON_POLY);

    // Pre-bake feathered sky patches using exact same-Y neighboring sky so seams are 100% invisible
    chimeBgPatch = buildFeatheredBgPatch(
      img,
      { x: 152, y: 12, w: 196, h: 292 },
      { x: 292, y: 12, w: 72, h: 292 },
      [172, 22, 276, 36, 330, 276, 294, 286, 246, 242, 214, 202, 168, 174],
      8
    );
    ahogeBgPatch = buildFeatheredBgPatch(
      img,
      { x: 786, y: 190, w: 68, h: 66 },
      { x: 730, y: 190, w: 54, h: 66 },
      [804, 244, 796, 210, 836, 202, 844, 226, 828, 244],
      6
    );
    earBgPatch = buildFeatheredBgPatch(
      img,
      { x: 842, y: 184, w: 88, h: 82 },
      { x: 916, y: 176, w: 32, h: 82 },
      [856, 246, 870, 198, 916, 246, 906, 254, 860, 252],
      6
    );
    return true;
  }

  // Organic asymmetric eye blink over 16s cycle (0 = open, 1 = fully closed)
  function blinkPulse(time, center, dur) {
    const u = (time - center) / dur;
    if (u <= 0 || u >= 1) return 0;
    if (u < 0.36) return smooth(u / 0.36);
    if (u < 0.52) return 1;
    return 1 - smooth((u - 0.52) / 0.48);
  }

  function getBlinkAmount(t) {
    const time = mod(t, 16);
    return max(
      blinkPulse(time, 2.55, 0.27),
      blinkPulse(time, 7.85, 0.28),
      blinkPulse(time, 12.60, 0.24),
      blinkPulse(time, 13.12, 0.26)
    );
  }

  // Snappy feline ear flick curve (damped spring)
  function earFlick(time, start) {
    const u = time - start;
    if (u <= 0 || u >= 0.44) return 0;
    if (u < 0.11) return -0.095 * smooth(u / 0.11);
    if (u < 0.25) return mix(-0.095, 0.026, smooth((u - 0.11) / 0.14));
    return mix(0.026, 0, smooth((u - 0.25) / 0.19));
  }

  function getEarAngle(t) {
    const time = mod(t, 16);
    return earFlick(time, 5.75) + earFlick(time, 11.45);
  }

  function drawTailAndStar(ctx, img, t, strength) {
    // 1. Seamless inpainted dark room wall behind static tail (clones exact vertical wall & baseboard!)
    ctx.save();
    tracePoly(ctx, TAIL_ERASE_POLY);
    ctx.clip();
    drawFromImg(ctx, img, 1022, 886, 22, 304, 868, 886, 168, 304);
    ctx.restore();

    // 2. Render real painted tail in 26 overlapping horizontal bands with traveling feline wave
    const strips = 26;
    const stepH = TAIL_BOX.h / strips;
    const overlap = 1.6;
    let tipDx = 0;
    for (let i = 0; i < strips; i++) {
      const sy = i * stepH;
      const sh = min(TAIL_BOX.h - sy, stepH + overlap);
      const u = (sy + sh * 0.5) / TAIL_BOX.h;
      const amp = Math.pow(u, 1.62) * strength;
      const dx = amp * (15.0 * sin(t * 1.12 - u * 1.28) + 4.4 * sin(t * 2.24 - u * 2.1 + 0.55));
      const dy = -abs(dx) * 0.12 * u;
      if (i === strips - 1) tipDx = dx;
      ctx.drawImage(
        tailSprite,
        0, sy, TAIL_BOX.w, sh,
        TAIL_BOX.x + dx, TAIL_BOX.y + sy + dy, TAIL_BOX.w, sh
      );
    }

    // Soft magenta-pink floor reflection shimmer following the swaying tail tip (pre-baked sprite -> 0 GC)
    ensureGlowSprites();
    const rx = 916 + tipDx * 0.82;
    const ry = 1218;
    ctx.drawImage(tailGlowSprite, 0, 16, 88, 56, rx - 44, ry - 28, 88, 56);

    // 3. Dangling 4-point gold star pendant gentle pendulum around jump-ring (836, 1037)
    const starAngle = (0.058 * sin(t * 1.44 + 1.15) + 0.016 * sin(t * 2.88)) * strength;
    ctx.save();
    ctx.beginPath();
    ctx.rect(804, 1037, 62, 72);
    ctx.clip();
    drawFromImg(ctx, img, 766, 1037, 26, 72, 804, 1037, 62, 72);
    ctx.restore();

    ctx.save();
    ctx.translate(836, 1037);
    ctx.rotate(starAngle);
    ctx.drawImage(starSprite, STAR_BOX.x - 836, STAR_BOX.y - 1037);
    // Subtle warm starlight twinkle on the swinging gold pendant (pre-baked sprite -> 0 GC)
    const starGlint = Math.pow(0.5 + 0.5 * cos(t * 1.5 + 0.6), 8) * strength;
    if (starGlint > 0.03) {
      ctx.globalAlpha = min(1, starGlint);
      ctx.drawImage(starGlintSprite, -18, 25, 32, 32);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawWindChime(ctx, img, t, strength) {
    // Seamless feathered night-sky patch erasing static glass bell & crimson ribbon
    if (chimeBgPatch) {
      ctx.drawImage(chimeBgPatch, 152, 12);
    }

    // 1. Pendulum sway for string + glass blue-fish bell around top hook (219, 14)
    const chimeAngle = (0.030 * sin(t * 1.14) + 0.010 * sin(t * 2.38 + 0.7)) * strength;
    ctx.save();
    ctx.translate(219, 14);
    ctx.rotate(chimeAngle);
    ctx.drawImage(bellSprite, BELL_BOX.x - 219, BELL_BOX.y - 14);
    ctx.restore();

    // 2. Crimson tanzaku paper strip attached to swinging clapper ring, fluttering in night breeze
    const clapperLen = 183;
    const attachDx = -sin(chimeAngle) * clapperLen;
    const attachDy = (cos(chimeAngle) - 1) * clapperLen;
    const rStrips = 12;
    const rStep = RIBBON_BOX.h / rStrips;
    for (let i = 0; i < rStrips; i++) {
      const sy = i * rStep;
      const sh = min(RIBBON_BOX.h - sy, rStep + 1.5);
      const u = (sy + sh * 0.5) / RIBBON_BOX.h;
      const wave = Math.pow(u, 1.45) * 9.5 * strength * sin(t * 1.76 - u * 1.65 - 0.65);
      ctx.drawImage(
        ribbonSprite,
        0, sy, RIBBON_BOX.w, sh,
        RIBBON_BOX.x + attachDx + wave, RIBBON_BOX.y + attachDy + sy, RIBBON_BOX.w, sh
      );
    }
  }

  function drawEarAndAhoge(ctx, img, t, strength) {
    // 1. Gentle ahoge curl bobbing with her breath (feathered sky patch -> zero visible box!)
    const ahogeAngle = (0.032 * sin(t * 1.28 + 0.3) + 0.012 * sin(t * 2.55)) * strength;
    if (ahogeBgPatch) {
      ctx.drawImage(ahogeBgPatch, 786, 190);
    }

    ctx.save();
    ctx.translate(822, 247);
    ctx.rotate(ahogeAngle);
    ctx.drawImage(ahogeSprite, AHOGE_BOX.x - 822, AHOGE_BOX.y - 247);
    ctx.restore();

    // 2. Occasional snappy feline twitch of her right tall cat ear (smooth alpha blend -> zero hard pop!)
    const earAngle = getEarAngle(t) * strength;
    const earBlend = smooth((abs(earAngle) - 0.0003) / 0.014);
    if (earBlend > 0.002) {
      ctx.save();
      ctx.globalAlpha = earBlend;
      if (earBgPatch) {
        ctx.drawImage(earBgPatch, 842, 184);
      }

      ctx.translate(886, 262);
      ctx.rotate(earAngle);
      ctx.drawImage(earSprite, EAR_BOX.x - 886, EAR_BOX.y - 262);
      ctx.restore();
    }
  }

  function drawHairWisps(ctx, t, strength) {
    // Subtle luminous purple-magenta hair-tip wisps floating gently in the evening breeze
    ctx.save();
    ctx.lineCap = "round";
    const wisps = [
      [1018, 456, 1046, 512, 1068, 566, 1054, 628, "#b762ff", 0.24, 0.0],
      [1002, 534, 1036, 594, 1062, 650, 1042, 712, "#df68d8", 0.22, 1.3],
      [756, 408, 720, 424, 678, 434, 634, 452, "#9a8eff", 0.20, 2.4],
    ];
    for (const [x0, y0, c1x, c1y, c2x, c2y, x3, y3, col, alpha, ph] of wisps) {
      const q = sin(t * 1.18 + ph) * strength;
      ctx.strokeStyle = col;
      ctx.globalAlpha = alpha * (0.7 + 0.3 * sin(t * 1.5 + ph));
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(
        c1x + 4 * q, c1y + 3 * q,
        c2x + 8 * q, c2y - 4 * q,
        x3 + 12 * q, y3 + 6 * sin(t * 1.18 + ph - 0.8) * strength
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawEyeBlink(ctx, t, strength) {
    const b = getBlinkAmount(t);
    if (b <= 0.01 || strength <= 0) return;

    ctx.save();
    // ── Hero Right Eye (clip starts cleanly ABOVE the original painted upper lash at y=342..341
    //    so the descending lid 100% covers the open lash -> ONE serene curved closed eyelash!) ──
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(834, 355);
    ctx.quadraticCurveTo(855, 342, 878, 340);
    ctx.lineTo(877, 355);
    ctx.quadraticCurveTo(866, 370, 851, 372);
    ctx.quadraticCurveTo(840, 371, 834, 360);
    ctx.closePath();
    ctx.clip();

    // Lowering upper eyelid matched to exact sampled anime skin tones (cached gradient -> 0 GC)
    const lidL_y = mix(356, 365.5, b);
    const lidM_y = mix(348, 367.2, b);
    const lidR_y = mix(345, 356.5, b);
    if (cachedLidCtx !== ctx || !cachedLidGrad) {
      cachedLidCtx = ctx;
      cachedLidGrad = ctx.createLinearGradient(854, 340, 856, 370);
      cachedLidGrad.addColorStop(0, "#9d728c");
      cachedLidGrad.addColorStop(0.55, "#8e627e");
      cachedLidGrad.addColorStop(1, "#744c69");
    }
    ctx.fillStyle = cachedLidGrad;
    ctx.beginPath();
    ctx.moveTo(832, 338);
    ctx.lineTo(880, 338);
    ctx.lineTo(878, lidR_y);
    ctx.quadraticCurveTo(856, lidM_y, 833, lidL_y);
    ctx.closePath();
    ctx.fill();

    // Soft anime eyelid crease line descending gently above the lash
    ctx.strokeStyle = "rgba(68, 38, 62, 0.30)";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(841, lidL_y - 6.0);
    ctx.quadraticCurveTo(856, lidM_y - 6.5, 871, lidR_y - 5.5);
    ctx.stroke();

    // Single crisp descending dark plum-black upper eyelash curve
    ctx.strokeStyle = "#221326";
    ctx.lineCap = "round";
    ctx.lineWidth = mix(3.4, 2.7, b);
    ctx.beginPath();
    ctx.moveTo(836.5, lidL_y);
    ctx.quadraticCurveTo(855.5, lidM_y + 1.1 * b, 874.5, lidR_y);
    ctx.stroke();
    ctx.restore();

    // ── Far Left Eye sliver (peeking past nose bridge; top clip raised above open lash too!) ──
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(808, 362);
    ctx.lineTo(824, 362);
    ctx.lineTo(824, 378);
    ctx.lineTo(812, 377);
    ctx.closePath();
    ctx.clip();

    const fY = mix(365, 374.5, b);
    ctx.fillStyle = "#8e627e";
    ctx.fillRect(808, 361, 17, fY - 361);
    ctx.strokeStyle = "#221326";
    ctx.lineWidth = 2.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(810, fY);
    ctx.quadraticCurveTo(817, fY + 1.2 * b, 823, fY - 0.5);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function drawBase(ctx, img, t, amount) {
    if (amount <= 0 || !ensureSprites(img)) return;
    const strength = min(1.25, amount);
    drawTailAndStar(ctx, img, t, strength);
    drawWindChime(ctx, img, t, strength);
    drawEarAndAhoge(ctx, img, t, strength);
    drawHairWisps(ctx, t, strength);
  }

  function drawOverlay(ctx, img, t, amount) {
    if (amount <= 0 || !img || !img.complete || img.naturalWidth < 400) return;
    drawEyeBlink(ctx, t, min(1.25, amount));
  }

  root.GeminiLive = Object.freeze({ drawBase, drawOverlay, getBlinkAmount, getEarAngle });
})(globalThis);
