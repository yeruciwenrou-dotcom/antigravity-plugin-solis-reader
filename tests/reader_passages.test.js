// Exercise the shipping renderer and selection code with DOM-like nodes. The
// Range fixture counts text nodes, as distinct from the strings in an anchor.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function tag(name) {
  return {
    name, nodeType: 1, dataset: {}, children: [], className: "",
    addEventListener() {}, setAttribute() {},
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
    append(...children) { children.forEach(x => this.appendChild(x)); },
    get firstElementChild() { return this.children[0]; },
    get lastElementChild() { return this.children.at(-1); },
    get textContent() { return this.children.map(x => x.textContent).join(""); },
    set textContent(v) { this.children = []; if (v) this.appendChild(text(v)); },
    contains(node) { return node === this || this.children.some(c => c === node || c.contains?.(node)); },
    closest(s) { return this.classList.contains(s.slice(1)) ? this : this.parentElement?.closest(s); },
    querySelector(s) { return this.all().find(c => c.classList?.contains(s.slice(1))) || null; },
    all() { return this.children.flatMap(child => [child, ...(child.all?.() || [])]); },
    tags(t) { return this.all().filter(child => child.name === t); },
    get classList() { return { contains: s => this.className.split(/\s+/).includes(s), toggle() {} }; },
  };
}

function text(value) { return { nodeType: 3, textContent: value }; }

function before(root, node, offset) {
  if (root === node) return root.nodeType === 3 ? root.textContent.slice(0, offset) :
    root.children.slice(0, offset).map(c => c.textContent).join("");
  let str = "";
  for (const c of root.children) {
    if (c === node || c.contains?.(node)) return str + before(c, node, offset);
    str += c.textContent;
  }
  throw new Error("Range boundary outside block");
}

function read(source) {
  const document = {
    createElement: tag, createTextNode: text,
    createRange: () => ({
      selectNodeContents(root) { this.root = root; },
      setEnd(node, offset) { this.prefix = before(this.root, node, offset); },
      toString() { return this.prefix; },
    }),
  };
  const state = { space: "read", view: "player", pasteMode: true, pastedId: "paper", pastedText: source,
    showInlineNotes: false, convNotes: [] };
  const stage = tag("div");
  const c = vm.createContext({ document, state, playback: {activeMessageId: null, chunks: []},
    el: {lyricsStage: stage, selectionPopover: {hidden: true}}, getUiLang: () => "zh",
    isEn: () => false, t: name => name, getIntentLabel: () => "批注" });
  for (const file of ["markdown_math", "notes", "timeline"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../ui/js", file + ".js"), "utf8"), c);
  }
  c.renderLyrics();
  const blocks = stage.children.map(x => x.firstElementChild);
  function select(startContainer, startOffset, endContainer, endOffset) {
    return c.selectedPassage({ startContainer, startOffset, endContainer, endOffset });
  }
  function restore(passage) {
    const { rawQuote, segIdx, charStart } = passage;
    const anchor = {chunkHash: c.computeChunkHash(blocks[segIdx].dataset.segText),
      chunkIndex: segIdx, charStart, charEnd: charStart + rawQuote.length};
    const note = {id: "one", conversationId: "__paste__", messageId: "paper", quote: rawQuote, anchor};
    state.convNotes = JSON.parse(JSON.stringify([note]));
    c.refreshNoteHighlightsInLyrics();
    return stage.tags("mark");
  }
  return { c, blocks, select, restore, stage };
}

const excerpt = "长度已知。\n\n面积为 $x^2$，参考态为 $\\rho_R$。\n\n|组|计数|\n|---|---|\n|A|12|\n|B|34|\n\n下一步复核。";
test("a single quotation spans scripts, table cells and prose without inline cards", () => {
  const {blocks: b, select, restore, stage} = read(excerpt);
  const stray = tag("div");
  stray.textContent = "UNSELECTED";
  stage.firstElementChild.lastElementChild.appendChild(stray);
  const selected = select(b[0].firstElementChild.children[0], 2, b[3].firstElementChild.children[0], 3);
  assert.equal(selected.rawQuote, "已知。\n\n面积为 x²，参考态为 ρ_R。\n\n组 | 计数\nA | 12\nB | 34\n\n下一步");
  assert.equal(selected.charStart, 2);
  const marks = restore(selected);
  assert.deepEqual(b.map(x => x.tags("mark").length > 0), [true, true, true, true]);
  assert.equal(marks.every(m => m.dataset.noteId === "one"), true);
  assert.equal(b[1].tags("sup")[0].textContent, "2");
  assert.equal(b[1].tags("sub")[0].textContent, "R");
  assert.equal(b[2].tags("mark").length, 6);
  assert.deepEqual({...select(b[0], 0, b[3], 1)}, {
    rawQuote: "长度已知。\n\n面积为 x²，参考态为 ρ_R。\n\n组 | 计数\nA | 12\nB | 34\n\n下一步复核。", segIdx: 0, charStart: 0,
  });
});

test("cell edges do not pick up a separator or a repeated number from another row", () => {
  const {blocks: [b], select, restore} = read("|组|计数|\n|---|---|\n|A|**12**|\n|B|12|");
  const cells = b.tags("td");
  const one = select(cells[3], 0, cells[3], 1);
  assert.equal(one.rawQuote, "12");
  assert.equal(one.charStart, b.dataset.segText.lastIndexOf("12"));
  assert.equal(restore(one).length, 1);
  assert.equal(cells[1].tags("mark").length, 0);
  assert.equal(cells[3].tags("mark").length, 1);
  const across = select(cells[1].tags("strong")[0].children[0], 1, cells[3].tags("mark")[0].children[0], 1);
  assert.equal(across.rawQuote, "2\nB | 1");
  assert.deepEqual(restore(across).map(m => m.textContent), ["2", "B", "1"]);
});

test("mixed script offsets preserve the second occurrence across a re-render", () => {
  const {blocks: [b], select, restore} = read("同名 $\\rho_R$ 同名 $\\rho_R$ 同名");
  const sub = b.tags("sub")[1];
  const part = select(sub.children[0], 0, b.firstElementChild.lastElementChild, 3);
  assert.equal(part.rawQuote, "_R 同名");
  assert.equal(part.charStart, b.dataset.segText.lastIndexOf("_R"));
  assert.deepEqual(restore(part).map(m => m.textContent), ["R", " 同名"]);
  assert.equal(b.tags("sub")[0].tags("mark").length, 0);
  assert.equal(b.tags("sub")[1].tags("mark").length, 1);
});

test("a partial scientific expression in a cell keeps the exponent and cell structure", () => {
  const {blocks: [b], select, restore} = read("|参数|值|\n|---|---|\n|$\\rho_R$|$10^{-23}$ K|");
  const cells = b.tags("td");
  const exp = b.tags("sup")[0];
  const selected = select(cells[0], 0, exp.children[0], 3);
  assert.equal(selected.rawQuote, "ρ_R | 10⁻²³");
  assert.equal(restore(selected).map(m => m.textContent).join(""), "ρR10−23");
  assert.equal(b.tags("sup")[0].tags("mark")[0].textContent, "−23");
});

test("a touch editor fits above a keyboard and clears size constraints when returning to tools", () => {
  const {c} = read("批注");
  const viewport = { width: 320, height: 235, offsetLeft: 12, offsetTop: 104 };
  c.window = {visualViewport: viewport};
  c.innerWidth = 390;
  c.innerHeight = 844;
  c.el.selEditor = {hidden: false};
  c.el.selQuotePreview = {};
  c.el.lyricsStage.getBoundingClientRect = () => ({top: 0, bottom: 844});
  const panel = c.el.selectionPopover = {hidden:false, hasAttribute: () => true, style: {},
    offsetHeight: 215, getBoundingClientRect: () => ({width: 300, height: 215})};
  vm.runInContext("selectionRange = {getBoundingClientRect:()=>({left:55,width:100,top:240,bottom:266})}", c);
  c.placeSelection();
  assert.equal(panel.style.maxHeight, "215px");
  assert.equal(panel.style.maxWidth, "300px");
  assert.equal(panel.style.top, "114px");
  assert.equal(panel.style.left, "22px");
  c.el.selEditor.hidden = true;
  c.placeSelection();
  for (const key of ["maxHeight", "maxWidth", "top", "left"]) assert.equal(panel.style[key], "");
});


test("save and re-open one mixed quote, then review only the selection", async () => {
  const {c, blocks: b} = read("private 🌙 $x^2$.\n\n|组|计数|\n|---|---|\n|A|12|\n\n结束 private");
  const range = {
    startContainer:b[0].firstElementChild.children[0], startOffset:"private 🌙 ".length,
    endContainer:b[2].firstElementChild.children[0], endOffset:2,
    cloneRange() { return this; },
  };
  const sel = { isCollapsed:false, rangeCount:1, getRangeAt:()=>range, removeAllRanges() {} };
  const calls = [];
  const noop = () => {};
  Object.assign(c, {
    app:{}, window:{getSelection:()=>sel}, resetSelectionInk:noop, selectionSketchPng:()=>"",
    showSelectionMode:noop, updateNotesBadge:noop, updateSelectionSubmit:noop, clearTimeout:noop,
    showToast(message, type) { if (type === "error") throw new Error(message); },
    callTool:async (name, args) => {
      calls.push(name);
      const {charStart,charEnd,chunkIndex,chunkHash,quote,rawExcerpt,comment,conversationId,messageId} = args;
      return {note:{id:"one",conversationId,messageId,quote,rawExcerpt,comment,
        anchor:{charStart,charEnd,chunkIndex,chunkHash}}};
    },
  });
  c.state.messages = [];
  c.el.selectionPopover.toggleAttribute = noop;
  Object.assign(c.el, {selQuotePreview:{}, selAttach:{}, selSaveBtn:{},
    selCommentInput:{value:""}, notesSheet:{hidden:true}});
  c.handleLyricsSelectionEnd(null, {immediate:true});
  c.el.selCommentInput.value = "请复核";
  await c.saveSelectionNote();
  assert.deepEqual(calls, ["vr_add_note"]);
  const expected = "x².\n\n组 | 计数\nA | 12\n\n结束";
  const note = c.state.convNotes[0];
  assert.equal(note.quote, expected);
  assert.equal(note.rawExcerpt, expected);
  assert.equal(note.anchor.charStart, "private 🌙 ".length);
  assert.equal(note.anchor.charEnd, note.anchor.charStart + expected.length);
  const draft = c.formatNotesForModelContext([note], {asRevision:true});
  assert.ok(draft.includes(expected));
  assert.ok(draft.includes("请复核"));
  assert.ok(!draft.includes("private"));
  const fresh = read(c.state.pastedText);
  fresh.c.state.convNotes = JSON.parse(JSON.stringify([note]));
  fresh.c.refreshNoteHighlightsInLyrics();
  assert.equal(fresh.blocks.filter(x => x.tags("mark").length).length, 3);
  assert.ok(fresh.stage.tags("mark").every(x => x.dataset.noteId === "one"));
});

test("changing a table value cannot paint a stale multi-block note over new results", () => {
  const orig = read(excerpt);
  orig.restore(orig.select(orig.blocks[0], 0, orig.blocks[3], 1));
  const changed = read(excerpt.replace("|12|", "|99|"));
  changed.c.state.convNotes = orig.c.state.convNotes;
  changed.c.refreshNoteHighlightsInLyrics();
  assert.equal(changed.stage.tags("mark").length, 0);
  assert.equal(changed.c.state.convNotes.length, 1);
});

test("an unchanged refresh preserves live text ranges, including existing highlights", () => {
  const {c, blocks:b, select, restore} = read(excerpt);
  const a = b[1].tags("sup")[0].children[0];
  const z = b[2].tags("td")[3].children[0];
  c.refreshNoteHighlightsInLyrics();
  assert.ok(b[1].contains(a) && b[2].contains(z), "an ordinary refresh replaced selected text");
  const selected = select(a,0,z,2);
  const mark = restore(selected)[0];
  c.state.convNotes = JSON.parse(JSON.stringify(c.state.convNotes));
  c.refreshNoteHighlightsInLyrics();
  assert.ok(b[1].contains(mark), "reloading the same note replaced its mark");
  c.state.convNotes[0].comment = "重新核算";
  c.refreshNoteHighlightsInLyrics();
  assert.ok(b[1].tags("mark")[0].title.includes("重新核算"));
  c.state.convNotes = [];
  c.refreshNoteHighlightsInLyrics();
  assert.equal(b[1].tags("mark").length + b[2].tags("mark").length, 0);
});

test("an escaped pipe in a formula or a label stays in its own table cell", () => {
  const {blocks:[b],select,restore} = read("|态|标记|\n|---|---|\n|$\\|0\\rangle$|A\\|B|");
  const cells = b.tags("td");
  assert.equal(cells.length,2);
  const note = select(cells[0],0,cells[1],1);
  assert.equal(note.rawQuote,"|0⟩ | A|B");
  assert.equal(restore(note).map(x => x.textContent).join(""),"|0⟩A|B");
});
