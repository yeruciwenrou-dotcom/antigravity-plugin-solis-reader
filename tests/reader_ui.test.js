// Offline controller tests. Run with node --test tests/*.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "../ui/js", name + ".js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};

function fixture() {
  const events = [], played = [], sent = [], requests = [];
  const control = () => ({
    hidden: true, value: "", style: {setProperty: noop}, classList: {toggle: noop},
    setAttribute: noop, querySelector: () => null, querySelectorAll: () => [],
    addEventListener(type, fn) { this[type] = fn; },
  });
  const el = {};
  for (const id of ("notesSheet notesList notesSheetCount notesSendAllBtn notesScopeDraftBtn notesScopeConvBtn " +
      "notesScopeAllBtn storySheet selectionPopover convSheet engineMenu sceneSheet settingsPanel lyricsStage " +
      "exportConfirmBox notesExportBtn exportSynthBtn exportPartialBtn exportConfirmText pasteInput").split(" ")) el[id] = control();
  el.audioEl = {
    paused: true, currentTime: 0, src: "",
    pause(){this.paused = true;}, load: noop, removeAttribute: noop,
    async play(){played.push(this.src); this.paused = false;},
  };
  const state = {
    config: {provider:"local", rate:1}, selectedConversationId:"A", selectedMessageId:"a",
    messages:[{id:"a",cleanText:"An unrelated reply."}], notes:[], convNotes:[], notesScope:"draft",
    view:"player", space:"read", bookmarks:{},
  };
  const playback = {sessionId:1, activeMessageId:"a", currentIndex:0, chunks:["One.", "Two.", "Three."],
    audioCache:new Map(), chunkBakedRates:new Map(), chunkDurations:[]};
  const context = vm.createContext({state, playback, el, console, setTimeout, clearTimeout,
    navigator:{language:"en-US", clipboard:{writeText:async () => events.push("clipboard")}},
    app:{getHostCapabilities:() => ({updateModelContext:true}), updateModelContext:async result=>sent.push(result)},
    document:{querySelector:()=>null, addEventListener(type, fn){ this[type]=fn; }},
    fmtTime:n=>String(n), renderStream:noop, syncPlayerUI:noop, cancelSceneStop:noop, scheduleSceneStop:noop,
    sessionClosed:()=>false, isRemoteVoiceLive:()=>false,
    releaseVoiceFocus:noop, unlockScene:noop, claimVoiceFocus:noop, hideToast:noop, muteAmbientGlobally:noop,
    showToast:msg=>events.push(msg), musicRequest:0, primaryChannel:null, layerChannel:null,
    callTool:async (name,args)=>{requests.push({name,args}); return {audioDataUri:"audio:"+args.text};},
  });
  const run = code => vm.runInContext(code, context);
  for (const name of ["i18n_dict","i18n_core","notes","timeline","story_subtitles","playback"]) run(read(name));
  const stateSrc = read("state");
  run(stateSrc.slice(stateSrc.indexOf("function analyzeSpeechMetrics"),stateSrc.indexOf("let toastTimer")));
  run(read("reader_access").split("function reviewAction")[0]);
  const main = read("app");
  function listener(target) {
    const start = main.indexOf(target);
    assert.ok(start >= 0);
    run(main.slice(start,main.indexOf("\n});",start)+4));
  }
  listener('document.addEventListener("keydown"');
  listener('el.notesSendAllBtn.addEventListener("click"');
  Object.assign(context, {reviewAction:async()=>true, refreshNoteHighlightsInLyrics:noop,
    updateSleepTimerUI:noop, renderNotesList:context.syncNotesSendActionLabels});
  return {context,run,state,el,playback,played,events,sent,requests};
}

test("same-length pastes, chat boundaries, duplicate and missing anchors", () => {
  const {context:c,state}=fixture();
  c.setPastedSource("Train A");
  const first = state.pastedId;
  state.convNotes = ["A","B"].map(conversationId=>({conversationId,messageId:first}));
  assert.equal(c.getDraftNotesForCurrentReply().length,1);
  c.setPastedSource("Train B");
  assert.notEqual(first,state.pastedId);
  assert.equal(c.getDraftNotesForCurrentReply().length,0);
  c.setPastedSource("Train A");
  assert.equal(first,state.pastedId);
  const note = {anchor:{chunkHash:c.computeChunkHash("Same."),chunkIndex:2},quote:"Same."};
  assert.equal(c.resolveAnchorChunkIndex(["Same.","Other.","Same."],note),2);
  assert.equal(c.resolveAnchorChunkIndex(["Changed."],note),-1);
  assert.equal(c.resolveBookmarkStart(["Same.","Other.","Same."],note.anchor).index,2);
  assert.equal(c.resolveBookmarkStart(["Changed."],{...note.anchor,chunkOffsetSec:3}).resumed,false);
});

test("last query wins, pagination and the actual Add button agree", async () => {
  const {context:c,state,el,sent}=fixture();
  const notes=Array.from({length:60},(_,i)=>({id:String(i),conversationId:"A",messageId:"a",
    status:i%10===0?"resolved":"open", quote:"Line "+i,comment:""}));
  let release;
  c.callTool=async (_,args)=> {
    if (args.query==="old") return new Promise(r=>{release=r;});
    return args.offset ? {notes:notes.slice(12)} : {notes:notes.slice(0,12),nextOffset:12,hasMore:true};
  };
  state.notesQuery="old";
  const old=c.fetchNotesList();
  state.notesQuery="new";
  await c.fetchNotesList();
  release({notes:[{id:"stale"}]});
  await old;
  assert.equal(state.notes.length,60);
  assert.match(el.notesSendAllBtn.textContent,/\(54\)/);
  el.notesSendAllBtn.click();
  await tick();
  assert.equal(sent[0].structuredContent.count,54);
  assert.equal(sent[0].structuredContent.notes[53].id,"59");
  state.notesScope="conv";
  await c.fetchNotesList();
  assert.match(el.notesSendAllBtn.textContent,/\(60\)/);
  el.notesSendAllBtn.click();
  await tick();
  assert.equal(sent[1].structuredContent.count,60);
});

test("failed saves keep edits, block sharing and never replace the clipboard",async()=>{
  const {context:c,sent,events,run}=fixture();
  const n={id:"id",conversationId:"A",quote:"Line",comment:"old"};
  c.callTool=async()=>{throw new Error("offline");};
  await c.updateNoteCommentEverywhere(n,"new");
  await c.sendNotesToConversation([n]);
  assert.equal(sent.length,0);
  assert.equal(run('noteEdits.get("id")'),"new");
  c.callTool=async(_,args)=>({note:{...n,comment:args.comment}});
  await c.sendNotesToConversation([n]);
  assert.equal(sent[0].structuredContent.notes[0].comment,"new");
  c.app.updateModelContext=async()=>{throw new Error("host");};
  await c.sendNotesToConversation([n]);
  assert.ok(!events.includes("clipboard"));
});

test("cross-chat review can cancel before attachment",async()=>{
  const {context:c,sent}=fixture();
  c.reviewAction=async()=>false;
  await c.sendNotesToConversation([{id:"B",conversationId:"B",quote:"Only there"}]);
  assert.equal(sent.length,0);
});

test("a paused cross-segment seek stays silent, late requests cannot restart playback",async()=>{
  const {context:c,played,playback}=fixture();
  await c.playChunkAt(1,1,{paused:true,startOffsetSec:2});
  assert.equal(played.length,0);
  assert.equal(playback.pendingSeekSec,2);
  let finish;
  c.callTool=async()=>new Promise(r=>{finish=r;});
  const pending=c.playChunkAt(1,2);
  c.stopForSleep();
  finish({audioDataUri:"too late"});
  await pending;
  assert.equal(played.length,0);
  assert.equal(playback.audioCache.has(2),false);
});

test("settings change after the last sentence replays with the selected provider",async()=>{
  const {context:c,playback:p,played,state,el}=fixture();
  p.chunks=["The last bookshop."];
  c.callTool=async(_,a)=>({audioDataUri:a.provider});
  state.config={provider:"gemini",geminiVoice:"Leda"};
  await c.playChunkAt(1,0);
  el.audioEl.pause(); p.finished=true;
  c.setPlaybackConfig({provider:"openai_compat",openaiVoice:"shimmer"});
  assert.equal(played.length,1);
  await c.handlePrimaryPlay();
  assert.deepEqual(played,["gemini","openai_compat"]);
});

test("paused voice changes invalidate old media and any late prefetch without starting audio",async()=>{
  const {context:c,playback:p,played,el,state}=fixture();
  let finish;
  c.callTool=(_,a)=>a.text==="Two." ? new Promise(r=>{finish=r;}) : {audioDataUri:state.config.localVoice};
  state.config.localVoice="Daniel";
  await c.playChunkAt(1,0);
  el.audioEl.pause();
  c.setPlaybackConfig({...state.config,localVoice:"Samantha"});
  finish({audioDataUri:"Daniel"});
  await tick();
  assert.equal(p.audioCache.size,0);
  assert.deepEqual(played,["Daniel"]);
  await c.handlePrimaryPlay();
  await tick();
  assert.deepEqual(played,["Daniel","Samantha"]);
});

test("only a live voice change restarts speech, never unrelated settings or a remote switch",async()=>{
  const {context:c,playback:p,played,state,el}=fixture();
  p.chunks=["One."];
  state.config={provider:"gemini",geminiVoice:"Leda",geminiStyle:""};
  c.callTool=async()=>({audioDataUri:state.config.geminiStyle||"natural"});
  await c.playChunkAt(1,0);
  c.setPlaybackConfig({...state.config,theme:"light",rate:1.5,bailianVoice:"other"});
  assert.equal(p.sessionId,1);
  c.setPlaybackConfig({...state.config,geminiStyle:"warm_night"});
  await tick();
  assert.deepEqual(played,["natural","warm_night"]);
  c.setPlaybackConfig({provider:"bailian"},{silent:true});
  await tick();
  assert.equal(el.audioEl.paused,true);
  assert.equal(played.length,2);
});

test("rapid seeks play only the final request and coalesce pending work",async()=>{
  const {context:c,played}=fixture();
  const pending=[];
  c.callTool=(_,args)=>new Promise(r=>pending.push(()=>r({audioDataUri:args.text})));
  const a=c.playChunkAt(1,0), b=c.playChunkAt(1,0), d=c.playChunkAt(1,2);
  assert.equal(pending.length,2);
  pending[1](); pending[0]();
  await Promise.all([a,b,d]);
  assert.deepEqual(played,["Three."]);
});

test("forward and backward long reads keep at most five audio chunks",async()=>{
  const {context:c,playback:p,played}=fixture();
  p.chunks=Array.from({length:200},(_,i)=>"Line "+i);
  for (const step of [1,-1]) {
    for (let i=step>0?0:198; i>=0 && i<200; i+=step) {
      await c.playChunkAt(1,i);
      await tick();
      assert.ok(p.audioCache.size<=5 && p.chunkBakedRates.size<=5);
    }
  }
  assert.equal(played.length,399);
});

test("Space on Clear, IME and keyboard modifiers leave playback alone",()=>{
  const {context:c,state}=fixture();
  let count=0;
  c.handlePrimaryPlay=()=>++count;
  const space={target:{closest:()=>null},key:" ",code:"Space",preventDefault:noop};
  for (const extra of [{target:{closest:()=>true}},{isComposing:true},{keyCode:229},{repeat:true},{ctrlKey:true},{metaKey:true}])
    c.document.keydown({...space,...extra});
  state.view="list";
  c.document.keydown(space);
  assert.equal(count,0);
  state.view="player";
  c.document.keydown(space);
  assert.equal(count,1);
});

test("story export retains the story and reuses its confirmation",async()=>{
  const {context:c,el,state,playback:p}=fixture();
  state.activeStoryPlayback={title:"The Next Train"};
  el.notesSheet.hidden=false;
  p.activeMessageId="__story_train:en"; p.sourceText="The entire story.";
  const calls=[];
  c.callTool=async(_,args)=>{
    calls.push(args);
    return {needsConfirm:true,confirmation:"proof",voice:"auto",provider:"local",cachedChunks:0,totalChunks:2,missingChunks:2};
  };
  await c.triggerReplyAudioExport();
  await c.triggerReplyAudioExport({synthesizeMissing:true});
  assert.equal(calls[1].text,p.sourceText);
  assert.equal(calls[1].title,"The Next Train");
  assert.equal(calls[1].alreadyClean,false);
  assert.equal(calls[1].confirmation,"proof");
  p.activeMessageId="a";
  await c.triggerReplyAudioExport({synthesizeMissing:true});
  assert.equal(calls.length,2);
});

test("English and Chinese controls, short durations and Unicode punctuation",()=>{
  const {context:c,run}=fixture();
  assert.equal(c.analyzeSpeechMetrics("Don’t stop. résumé").latinWords,3);
  assert.match(c.formatReadingMetaText("It’s time."),/2 words .*sec/);
  assert.equal(c.t("pasteSilent"),"Read silently");
  run('_activeUiLang="zh"');
  assert.equal(c.t("pasteSilent"),"仅阅读");
  assert.match(c.formatReadingMetaText("你好"),/秒/);
});

test("duration prefixes refresh after metadata, rate and manuscript changes",()=>{
  const {context:c,playback:p}=fixture();
  p.chunks=["1","2","3"];
  p.chunkDurations=[4,5,6];
  assert.equal(c.getTotalDuration(),15);
  p.chunkDurations[1]=8;
  p.timingVersion=1;
  assert.equal(c.getTotalDuration(),18);
  p.chunks=["One two three four five six."];
  p.chunkDurations=[];
  p.wordsPerSec=2;
  assert.equal(c.getTotalDuration(),3);
  p.wordsPerSec=3;
  assert.equal(c.getTotalDuration(),2);
});

test("portrait diptych keeps both faces visible and fills the frame",()=>{
  const {context:c,run}=fixture();
  c.FinaleMotion={select:()=>({width:1086,height:1448})};
  run(read("finale_layout"));
  for(const [w,h] of [[820,900],[950,940],[1366,768]]) {
    const pair=c.FinaleLayout.arrange(["bailong","gemini"],w,h);
    assert.equal(pair[0].w+pair[1].w+2,w);
    pair.forEach((panel,i)=>{
      assert.equal(panel.fit,"cover");
      const full=Math.max(panel.w,panel.h*.75);
      const left=(full-panel.w)*panel.position[0];
      const eye=full*(i ? .81 : .36)-left;
      assert.ok(eye>0 && eye<panel.w);
    });
  }
});

test("legacy selection keeps the rest of the paragraph out of chat", async () => {
  const {context:c,sent}=fixture();
  await c.sendNotesToConversation([{id:"sel",conversationId:"A",quote:"Line",rawExcerpt:"Line and private thoughts",
    prevContext:"private",anchor:{charStart:0,charEnd:4}}]);
  assert.equal(sent.length,1);
  assert.doesNotMatch(JSON.stringify(sent), /private/);
});

test("LaTeX spacing before SI units disappears on the page, preserving source for notes", () => {
  const math = vm.createContext({});
  vm.runInContext(read("markdown_math"), math);
  for (const [raw, visible] of [
    [String.raw`300\ \text{K}`, "300 K"],
    [String.raw`10^{-23}\ \text{J/K}`, "10⁻²³ J/K"],
    [String.raw`5\,\mathrm{m}\:\mathrm{s}`, "5 m s"],
  ]) {
    const source = "$" + raw + "$";
    assert.equal(math.formatPhysicsMathText(raw), visible);
    assert.equal(math.parseEditorialBlocks(source)[0].raw, source);
  }
});

test("M works immediately after choosing Read or Play and never while typing",()=>{
  const {context:c,el}=fixture();
  let marks=0;
  c.quickHighlightCurrentSentence=()=>marks++;
  const key=(tag,extra={})=>c.document.keydown({
    target:{closest:selector=>selector.split(/, */).includes(tag)},key:"m",preventDefault:noop,...extra
  });
  key("[role=tab]");
  key("button",{key:"M"});
  assert.equal(marks,2);
  for (const tag of ["input","textarea","select","[role=textbox]","[role=slider]"]) key(tag);
  key("button",{isComposing:true});
  key("button",{metaKey:true});
  key("button",{repeat:true});
  el.notesSheet.hidden=false;
  key("button");
  assert.equal(marks,2);
});

test("draft and copy tooltips describe the actual handoff without implying auto-send",()=>{
  const {context:c,el,run}=fixture();
  for (const lang of ["zh","en"]) {
    run('_activeUiLang="'+lang+'"');
    c.app.getHostCapabilities=()=>({updateModelContext:true});
    c.syncNotesSendActionLabels();
    assert.match(el.notesSendAllBtn.title,lang==="en"?/draft/i:/草稿/);
    c.app.getHostCapabilities=()=>({updateModelContext:false});
    c.syncNotesSendActionLabels();
    assert.match(el.notesSendAllBtn.title,lang==="en"?/copy/i:/复制/);
  }
});

test("highlights stay separate from edits in both languages, including a one-character mark", async () => {
  for(const lang of ["zh","en"]){
    const {context:c,el,state,sent,run}=fixture();
    run('_activeUiLang="'+lang+'"');
    const n={conversationId:"A",messageId:"a",quote:"火",status:"open",id:"plain"};
    state.notes=[n,{...n,id:"edit",quote:"Please",comment:"change it"},{...n,id:"done",status:"resolved",intent:"cut"}];
    c.syncNotesSendActionLabels();
    assert.match(el.notesSendAllBtn.textContent,/\(1\)/);
    el.notesSendAllBtn.click();await tick();
    assert.equal(sent[0].structuredContent.mode,"revision_packet");
    assert.equal(sent[0].structuredContent.notes[0].id,"edit");
    assert.ok(!sent[0].content[0].text.includes("火"));
    state.notes=[n];c.syncNotesSendActionLabels();
    el.notesSendAllBtn.click();await tick();
    assert.equal(sent[1].structuredContent.mode,"reading_notes");
    assert.ok(sent[1].content[0].text.includes("火"));
  }
});

test("long reply groups sketches in document order, confirms once and stops on lost files or context", async () => {
  const {context:c,run,sent,state}=fixture();
  run(read("sketch"));
  const notes=Array.from({length:130},(_,i)=>({conversationId:"A",messageId:"a",id:"id"+i,quote:"Q"+i,
    anchor:{chunkIndex:i},hasSketch:i===1||i===112,comment:i%2?"":"edit",status:i===0?"resolved":"open"})).reverse();
  const payload=id=>({imageDataUri:"data:image/png;base64,stub"+id,path:"/local/"+id+".png"});
  c.callTool=async (_,a)=>payload(a.noteId);
  let reviews=0;
  c.reviewAction=async (_,md,label,images)=>{
    ++reviews;
    assert.equal(images.length,2);
    assert.equal(images[0].quote,"Q1");
    assert.ok(md.indexOf("id1.png")<md.indexOf("id112.png"));
    return true;
  };
  const handoff=()=>c.sendNotesToConversation(notes,{asRevision:true});
  await Promise.all([handoff(),handoff()]);
  assert.equal(reviews,1);assert.equal(sent.length,1);
  assert.equal(sent[0].structuredContent.count,65);
  assert.equal(sent[0].structuredContent.notes[0].id,"id1");
  assert.ok(!JSON.stringify(sent).includes("data:image"));
  c.reviewAction=async()=>false;
  await handoff();
  c.reviewAction=async()=>{c.callTool=async()=>({});return true;};
  await handoff();
  await handoff();
  c.callTool=async (_,a)=>payload(a.noteId);
  c.reviewAction=async()=>{state.selectedConversationId="B";return true;};
  await handoff();
  assert.equal(sent.length,1);
});

function marginFixture() {
  const f=fixture(), {context:c,el,run,state}=f;
  run(read("sketch"));
  for(const key of ["selCommentInput","selAttach","selAttachLabel","selSaveBtn","selPaper","notesBadge","notesToggleBtn"]) {
    el[key]={value:"",checked:false,replaceChildren:noop,classList:{toggle:noop}};
  }
  c.window={getSelection:()=>({removeAllRanges:noop})};
  state.pendingSelection={conversationId:"A", messageId:"a", quote:"水",chunkIndex:1};
  el.selectionPopover.hidden=false;
  return f;
}

test("margin positioning follows the selection without escaping the reader",()=>{
  const {context:c}=marginFixture();
  const panel={width:298,height:54};
  for(const w of [320,385,520,920]) for(const left of [0,w/2,w-5]){
    const a=c.selectionPosition({left,top:75,bottom:99,width:5},panel,w,600);
    assert.ok(a.left>=10 && a.left+panel.width<=w-10 && a.top>=109);
    const b=c.selectionPosition({left,top:551,bottom:575,width:5},panel,w,600);
    assert.ok(b.top>=10 && b.top+panel.height<=541);
  }
});

test("one local highlight survives double activation without preparing a chat",async()=>{
  const {context:c,el,state,sent}=marginFixture();
  let added=0;
  c.callTool=async(name,args)=>{
    assert.equal(name,"vr_add_note");added++;await tick();
    return {note:{...args,id:"single"}};
  };
  await Promise.all([c.saveSelectionNote(),c.saveSelectionNote()]);
  assert.equal(added,1);assert.equal(sent.length,0);assert.equal(state.convNotes.length,1);
  assert.equal(c.isRevisionNote(state.convNotes[0]),false);
  assert.equal(el.selectionPopover.hidden,true);
  assert.equal(state.pendingSelection,null);
});

test("ink and text survive a cancelled dismissal, failed storage, and an unrelated reply",async()=>{
  const {context:c,el,state,playback:p,run,requests,sent}=marginFixture();
  el.selCommentInput.value="caption";
  run("selectionInk.push({points:[[1,1,.5]]})");
  c.reviewAction=async()=>false;
  await c.dismissSelection();
  assert.ok(c.hasSelectionDraft());
  assert.equal(run("selectionInk.length"),1);
  p.activeMessageId="b";
  await c.saveSelectionNote({sendToModel:true});
  assert.equal(requests.length,0);
  p.activeMessageId="a";c.selectionSketchPng=()=>"png";
  await c.saveSelectionNote();
  assert.equal(requests.length,0);
  state.supportsNoteSketches=true;
  c.callTool=async()=>{throw new Error("disk full")};
  await c.saveSelectionNote({sendToModel:true});
  assert.equal(sent.length,0);assert.equal(el.selSaveBtn.disabled,false);
  assert.equal(el.selCommentInput.value,"caption");
  assert.equal(run("selectionInk.length"),1);
  c.reviewAction=async()=>true;
  await c.dismissSelection();
  assert.equal(run("selectionInk.length"),0);assert.equal(state.pendingSelection,null);
});

test("the add-to-chat option resets on close, and an empty notebook has no batch action",async()=>{
  const {context:c,state,el}=marginFixture();
  c.syncNotesSendActionLabels();assert.ok(el.notesSendAllBtn.hidden);
  el.selCommentInput.value="A comment";el.selAttach.checked=true;
  c.updateSelectionSubmit();assert.ok(!el.selSaveBtn.disabled);
  let attached=0;
  c.callTool=async(name,args)=>({note:{id:"note",...args}});
  c.sendNotesToConversation=async notes=>{attached=notes.length;};
  await c.saveSelectionNote({sendToModel:true});
  assert.equal(attached,1);assert.equal(el.selAttach.checked,false);
  assert.equal(state.convNotes[0].comment,"A comment");
  c.syncNotesSendActionLabels();assert.equal(el.notesSendAllBtn.hidden,false);
});

test("touch handles update a quote without mouseup and leave editors and foreign selections alone", () => {
  const {context:c, el, run, state} = marginFixture();
  const paragraph = {nodeType:1, closest:s=>s === ".lyric-seg" ? paragraph : null};
  const text = {nodeType:3, parentElement:paragraph};
  const range = {startContainer:text, endContainer:text};
  const selected = {rangeCount:1, isCollapsed:false, getRangeAt:()=>range, toString:()=>"the train"};
  c.window.getSelection = () => selected;
  el.lyricsStage.contains = node => node === text;
  el.selEditor = {hidden:false}; // stale mode on an already closed editor
  el.selectionPopover.hidden = true;
  let updates = 0;
  c.handleLyricsSelectionEnd = (_, options) => { assert.ok(options.immediate); updates++; };
  c.syncTouchSelection();
  assert.equal(updates, 0);
  run("touchSelection = true");
  range.endContainer = {nodeType:1};
  c.syncTouchSelection();
  assert.equal(updates, 0);
  range.endContainer = text;
  c.syncTouchSelection();
  el.selectionPopover.hidden = false;
  el.selEditor.hidden = true;
  c.syncTouchSelection();
  assert.equal(updates, 2);
  el.selEditor.hidden = false;
  c.syncTouchSelection();
  el.selEditor.hidden = true;
  el.selCommentInput.value = "keep this draft";
  c.syncTouchSelection();
  el.selCommentInput.value = "";
  state.space = "scenic";
  c.syncTouchSelection();
  assert.equal(updates, 2);
});

test("Scenic ignores touch hover, protects the wake tap and waits until all fingers lift", () => {
  const {context:c, el, state, run} = fixture();
  const events = {}, classes = new Set(), flags = new Set();
  let timer, hovered = true;
  Object.assign(c, {
    window:{addEventListener:noop}, performance:{now:()=>5000},
    scenicDockHovering:false, sceneTreeHovering:false, cancelSceneTreeAutoClose:noop,
    setTimeout(fn, ms){ timer = {fn, ms}; return 1; }, clearTimeout(){ timer = null; },
  });
  c.document.documentElement = {addEventListener:noop};
  el.scenicSpaceLayer = {addEventListener:(name, fn)=>{events[name]=fn;}};
  el.scenicCanvasTap = {};
  el.scenicDock = {
    classList:{contains:s=>classes.has(s), toggle:(s,on)=>on?classes.add(s):classes.delete(s)},
    matches:()=>hovered, querySelector:()=>null, setAttribute:s=>flags.add(s),
    hasAttribute:s=>flags.has(s), removeAttribute:s=>flags.delete(s),
  };
  const app = read("app");
  run(app.slice(app.indexOf("let scenicIdleTimer"), app.indexOf("function setSpace(")));
  state.space = "scenic";
  c.setScenicIdle(true);
  const touch = {pointerType:"touch", pointerId:1, target:el.scenicCanvasTap};
  c.startScenicTouch(touch);
  c.finishScenicTouch({...touch, type:"pointerup"});
  let consumed = false;
  events.touchend({cancelable:true, preventDefault(){consumed=true;}});
  assert.ok(consumed);
  assert.ok(!classes.has("is-idle-dock"));
  c.startScenicTouch({...touch, target:el.scenicDock});
  c.startScenicTouch({...touch, pointerId:2});
  c.finishScenicTouch(touch);
  c.handleScenicWindowLeave(touch);
  assert.equal(timer, null);
  c.finishScenicTouch({...touch, pointerId:2, type:"pointercancel"});
  assert.equal(timer.ms, 1800);
  timer.fn();
  assert.ok(classes.has("is-idle-dock"));
  c.bumpScenicIdle({pointerType:"mouse", type:"pointermove"});
  timer.fn();
  assert.ok(!classes.has("is-idle-dock"));
  hovered = false;
  assert.ok(c.canScenicAutoHide());
  el.sceneSheet.hidden = false;
  assert.ok(!c.canScenicAutoHide());
});

test("a held annotation tool retains the quote through native range collapse", () => {
  const {context:c,el,run,state} = marginFixture();
  run("touchSelection = true");
  el.selEditor = {hidden:true};
  let delayed;
  c.setTimeout = fn => { delayed = fn; return 1; };
  c.clearTimeout = () => { delayed = null; };
  c.window.getSelection = () => ({isCollapsed:true, rangeCount:0});
  const tap = {pointerType:"touch", pointerId:2, target:{closest:()=>true}};
  c.holdSelectionTool(tap);
  c.syncTouchSelection();
  c.releaseSelectionTool({pointerId:7});
  assert.equal(delayed,null);
  c.releaseSelectionTool(tap);
  assert.equal(typeof delayed, "function");
  el.selEditor.hidden = false;
  delayed();
  assert.equal(state.pendingSelection.quote,"水");
  assert.equal(el.selectionPopover.hidden,false);
  el.selEditor.hidden = true;
  c.syncTouchSelection();
  delayed();
  assert.equal(el.selectionPopover.hidden,true);
});

test("one note across paragraphs marks the exact suffix, interior and prefix, never a changed paragraph", () => {
  const {context:c} = marginFixture();
  const texts = ["train train", "暮色", "ticket window"];
  const quote = "train\n\n暮色\n\nticket";
  const note = {id:"one",quote,anchor:{charStart:6,charEnd:6+quote.length}};
  const marks = c.passageMarks(texts,0,note);
  assert.deepEqual(Array.from(marks, n => [n.id, n.quote, n.anchor.charStart]),
    [["one","train",6],["one","暮色",0],["one","ticket",0]]);
  assert.equal(c.passageMarks([texts[0],"清晨",texts[2]],0,note),null);
  assert.equal(c.passageMarks(texts.slice(0,2),0,note),null);
  assert.equal(c.passageMarks(texts,-1,note),null);
  assert.equal(c.passageMarks(texts,0,{...note,anchor:{charStart:0,charEnd:quote.length}}),null);
  assert.equal(note.quote,quote);
});
