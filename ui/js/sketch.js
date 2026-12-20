// Strokes live only while composing. Saved notes load their PNG on demand.
let selectionInk = [];
function resetSelectionInk() {
  if (typeof endSketchStrokeSound === "function") endSketchStrokeSound();
  selectionInk = [];
  el.selPaper.replaceChildren();
}
function inkCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  canvas.setAttribute("aria-label", t("sketch"));
  return canvas;
}
function paintInk(canvas, paths) {
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const { color, points } of paths) {
    if (!points.length) continue;
    ctx.fillStyle = ctx.strokeStyle = color;
    const [a, b, p0 = 0.5] = points[0];
    if (points.length === 1) {
      ctx.beginPath();
      ctx.arc(a, b, 1.4 + p0 * 1.8, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    if (points.length === 2) {
      const [c, d, p1 = 0.5] = points[1];
      ctx.lineWidth = 1.9 + ((p0 + p1) * 0.5) * 3.8;
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.stroke();
      continue;
    }
    // Quadratic midpoint Bezier smoothing for silky fountain-pen curves
    let prevX = a, prevY = b;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const endX = i === points.length - 1 ? cur[0] : (prev[0] + cur[0]) * 0.5;
      const endY = i === points.length - 1 ? cur[1] : (prev[1] + cur[1]) * 0.5;
      ctx.lineWidth = 1.9 + (((prev[2] ?? 0.5) + (cur[2] ?? 0.5)) * 0.5) * 3.8;
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(prev[0], prev[1], endX, endY);
      ctx.stroke();
      prevX = endX;
      prevY = endY;
    }
  }
}
function pathsToSketchPng(paths) {
  if (!paths || !paths.length) return "";
  const canvas = inkCanvas();
  paintInk(canvas, paths);
  return canvas.toDataURL("image/png").split(",")[1];
}
function selectionSketchPng() {
  return pathsToSketchPng(selectionInk);
}

function buildSketchPad(hostEl, paths, { onChange = () => {}, isBusy = () => false } = {}) {
  const canvas = inkCanvas();
  const tools = document.createElement("div");
  tools.className = "sketch-tools";
  const redo = [];
  let current = null, pointer = null, frame = 0;
  const palette = ["#223950", "#b34533", "#2468bb", "#247559"];
  let color = palette[0];
  function button(label, click) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.addEventListener("click", (ev) => { ev.stopPropagation(); click(); });
    tools.append(btn);
    return btn;
  }
  const colors = palette.map((c, i) => {
    const btn = button("", () => {
      color = c;
      colors.forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      if (typeof playTactileSound === "function") playTactileSound("tap");
    });
    btn.title = t("inkColors").split("|")[i];
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", String(i === 0));
    btn.style.setProperty("--ink", c);
    return btn;
  });
  const undo = button(t("undoInk"), () => { if (paths.length) redo.push(paths.pop()); draw(); });
  const restore = button(t("redoInk"), () => { if (redo.length) paths.push(redo.pop()); draw(); });
  function draw() {
    undo.disabled = !paths.length;
    restore.disabled = !redo.length;
    onChange(paths.length);
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; paintInk(canvas, paths); });
  }
  function pushSample(clientX, clientY, pressure) {
    if (!current || isBusy()) return 0;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return 0;
    const x = (clientX - r.left) * canvas.width / r.width;
    const y = (clientY - r.top) * canvas.height / r.height;
    const last = current.points.at(-1);
    const dist = last ? Math.hypot(last[0] - x, last[1] - y) : 0;
    if (last && dist < 1.35) return 0;
    current.points.push([x, y, pressure || 0.5]);
    return dist;
  }
  function addPoint(e) {
    if (e.pointerId !== pointer || !current || isBusy()) return;
    const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : null;
    const events = list && list.length ? list : [e];
    let moved = 0;
    for (const ev of events) moved += pushSample(ev.clientX, ev.clientY, ev.pressure);
    if (moved > 0) {
      if (typeof moveSketchStrokeSound === "function") moveSketchStrokeSound(moved, e.pressure || 0.5);
      draw();
    }
  }
  canvas.onpointerdown = e => {
    if (pointer !== null || e.button !== 0 || isBusy()) return;
    e.preventDefault();
    e.stopPropagation();
    canvas.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    current = { color, points: [] };
    paths.push(current);
    redo.length = 0;
    pushSample(e.clientX, e.clientY, e.pressure);
    if (typeof startSketchStrokeSound === "function") startSketchStrokeSound();
    draw();
  };
  canvas.onpointermove = addPoint;
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (pointer !== e.pointerId) return;
    if (e.type === "pointerup") addPoint(e);
    pointer = current = null;
    if (typeof endSketchStrokeSound === "function") endSketchStrokeSound();
  };
  hostEl.append(tools, canvas);
  draw();
  return { draw, tools, canvas };
}

function mountSketchPad() {
  if (el.selPaper.childElementCount) return;
  buildSketchPad(el.selPaper, selectionInk, {
    onChange: () => updateSelectionSubmit(),
    isBusy: () => Boolean(state.savingSelection),
  });
}

async function loadNoteSketch(note) {
  const result = await callTool("vr_read_note_sketch", { conversationId: note.conversationId, noteId: note.id });
  if (!result?.path || !result.imageDataUri?.startsWith("data:image/png;base64,")) throw new Error(t("missingInk"));
  return result;
}

function addSketchButton(card, note) {
  if (!note.hasSketch) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sel-btn sketch-view";
  btn.textContent = t("viewSketch");
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const image = await loadNoteSketch(note);
      if (btn.isConnected) await reviewAction(t("viewSketch"), note.quote, null, [image]);
    } catch {
      showToast(t("missingInk"), "error");
    } finally {
      btn.disabled = false;
    }
  };
  card.appendChild(btn);
}

// Reference only the note-owned local files the reader explicitly previews.
// A path in text is not a native attachment. Never imply the host has read it.
async function prepareSketches(ordered) {
  const images = [];
  for (const note of ordered) {
    if (!note.hasSketch) continue;
    const image = await loadNoteSketch(note);
    images.push({ ...image, quote: note.quote });
    note.sketchRef = t("inkRef", { n: images.length }) + " · " + image.path;
  }
  return images;
}

async function verifySketches(ordered, images) {
  let i = 0;
  for (const note of ordered) {
    if (!note.hasSketch) continue;
    const now = await loadNoteSketch(note);
    if (now.path !== images[i].path || now.imageDataUri !== images[i].imageDataUri) throw new Error(t("missingInk"));
    i++;
  }
}
