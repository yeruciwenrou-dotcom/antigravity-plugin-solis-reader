// Exercise production playback and delayed state replies without a real voice account.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "../ui/js", name + ".js"), "utf8");
const noop = () => {};

async function story(chunks, startLine) {
  const playback = {sessionId:0, audioCache:new Map(), chunkBakedRates:new Map()};
  const ctx = vm.createContext({
    state:{}, playback, el:{audioEl:{pause:noop, load:noop, removeAttribute:noop}},
    sessionClosed:()=>false, hideToast:noop, claimVoiceFocus:noop, unlockScene:noop,
    cancelSceneStop:noop, isStoryMessageId:()=>true, syncPlayerUI:noop, renderStream:noop,
    callTool:async name=>{assert.equal(name,"vr_prepare_text");return {chunks:[...chunks]};},
    isEn:()=>true, showToast:noop,
  });
  vm.runInContext(read("playback"),ctx);
  let first = -1;
  ctx.playChunkAt = (_,index)=>{first=index;};
  ctx.stopAllPlayback = noop;
  await ctx.startPlayback(chunks.join("\n"),"__story_example",true,{startLine,ignoreBookmark:true});
  if (first >= 0) {
    assert.equal(playback.chunks.join("\n"),chunks.join("\n"));
    assert.equal(playback.chunkDurations.length,playback.chunks.length);
  }
  return playback.chunks[first];
}

test("Chinese page starts inside a synthesis chunk, keeping its opening quote",async()=>{
  const line="“海面上的灯亮了。”";
  assert.equal(await story(["序言","前一页。\n"+line,"后文"],line),line);
});
test("English page starts after an earlier mid-sentence mention and spans chunks",async()=>{
  const line="Small boats float down the river.";
  assert.equal(await story(["He said, "+line+"\nSmall boats","float down the river."],line),"Small boats");
});
test("existing page boundaries, restart and a missing page",async()=>{
  const chunks=["Title.","Another line."];
  assert.equal(await story(chunks,"Another line."),chunks[1]);
  assert.equal(await story(chunks,""),chunks[0]);
  assert.equal(await story(chunks,"Unavailable"),undefined);
});

async function lateSnapshot(pair) {
  const state={stateReqSeq:4,latestAppliedSeq:4,sceneSavedThrough:-1,config:{},
    sceneVolumeVal:1, diptychSolo:"right",audioFocus:{seq:0},focusWatermarksInit:true};
  let timer,focus = 0;
  const applied = [];
  const ctx=vm.createContext({
    state, window:{innerWidth:1100},el:{followBtn:{}},sceneSaveTimer:null,sceneSaveInFlight:0,
    syncSceneArt:noop,syncScenicCaptionUI:noop,setTimeout:fn=>{timer=fn;return 1;},
    callTool:async()=>({config:{sceneVolume:1,wideDiptych:true}}),
    sessionClosed:()=>false,updatePrevConvJumpBtn:noop,renderConversations:noop,renderStream:noop,
    syncPlayerUI:noop, isActivelyListening:()=>false,
    applyAudioFocusState:x=>{focus=x.seq;},applyConfigToUI:cfg=>applied.push(cfg),
  });
  const scene=read("audio_scene"), stage=read("scenic_stage"), conv=read("conversations");
  vm.runInContext(scene.slice(scene.indexOf("function persistSceneSettings()"),scene.indexOf("// ── Procedural Audio")),ctx);
  vm.runInContext(stage.slice(stage.indexOf("function toggleDiptychSolo()"),stage.indexOf("function setSnowAmount(")),ctx);
  vm.runInContext(conv.slice(conv.indexOf("function hydrateState(")),ctx);
  if (pair) ctx.toggleDiptychSolo();
  else { ctx.persistSceneSettings();timer(); }
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ctx.sceneSaveInFlight,0);
  const poll=(seq,vol,wide)=>ctx.hydrateState({config:{sceneVolume:vol,wideDiptych:wide},
    audioFocus:{seq},revision:"rev"+seq},{silent:true});
  poll(10,20,false);
  assert.equal(focus,10);
  assert.deepEqual(applied,[]);
  assert.equal(state.lastRevision,"");
  state.latestAppliedSeq=++state.stateReqSeq;
  poll(11,6,true);
  assert.deepEqual(applied,[{sceneVolume:6,wideDiptych:true}]);
  assert.equal(focus,11);
}
test("late poll cannot revert volume or suppress new audio focus",()=>lateSnapshot(false));
test("late poll cannot undo a saved diptych choice",()=>lateSnapshot(true));
