// Exercise the production event handlers with a controllable media clock.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "../ui/js", name + ".js"), "utf8");
const noop = () => {};

function setup() {
  const jobs = new Set(), events = [], listeners = {};
  const audioEl = {
    paused: false, ended: false, src: "data:audio/wav;base64,AA==",
    addEventListener(name, fn){listeners[name]=fn;},
    pause(){this.paused=true;}, load:noop, async play(){this.paused=false;},
  };
  const c=vm.createContext({
    document:{hidden:false}, console,
    setTimeout(fn){jobs.add(fn);return fn;}, clearTimeout(fn){jobs.delete(fn);},
    el:{audioEl,musicAudioEl:{volume:.34}},
    state:{view:"player",config:{provider:"local"},musicVolumeVal:40,currentScene:"rain"},
    playback:{sessionId:1,activeMessageId:"m",finished:false,currentIndex:0,chunks:["first","last"],
      audioCache:new Map(),chunkBakedRates:new Map(),transitioning:false,synthesizing:false},
    maybeSaveBookmark:noop,syncPlayerUI:noop,renderStream:noop,startAuraLoop:noop,
    sessionClosed:()=>false, isRemoteVoiceLive:()=>false,
    releaseVoiceFocus(){events.push("release");},claimVoiceFocus(){events.push("claim");},
    getSelectedMessage:()=>null,evaluatePlanBAmbientFocus:noop,hideToast:noop,
    isRemoteAmbientLive:()=>false, isAnySoundscapeActive:()=>false,
    syncScene:noop,cancelPreview:noop,showToast:noop,isEn:()=>false,t:k=>k,localizeServerError:e=>e,
    callTool:async()=>({audioDataUri:"data:audio/wav;base64,AQ=="}),
  });
  const run=s=>vm.runInContext(s,c);
  const part=(name,first,stop)=>{
    const s=read(name),i=s.indexOf(first),j=s.indexOf(stop,i);
    assert.ok(i>=0 && j>i);run(s.slice(i,j));
  };
  run(read("playback"));
  part("audio_focus","function hasSpeechWork","function isRemoteVoiceLive");
  part("audio_scene","const DUCK_FACTOR","function clearCustomAudioCaches");
  part("audio_scene","function getCalibratedTrim","function getSaltAudioClockSeconds");
  part("audio_scene","function sliderToBaseGain","function cancelSceneStop");
  part("audio_scene","function cancelSceneStop","function persistSceneSettings");
  part("audio_scene","function updateVoiceRoute","function prepareVoiceMix");
  part("audio_scene","function cancelIdleAudioSuspend","function hardKillChannel");
  part("audio_scene","function syncMusicDucking","function updateMusicUI");
  part("app",'el.audioEl.addEventListener("play",','document.addEventListener("click",');
  const flush=()=>{for(const fn of [...jobs]){jobs.delete(fn);fn();}};
  return {c,run,events,listeners,flush,audioEl};
}

test("ordinary speech does not start or wake the ambient device",()=>{
  const {c,run,listeners}=setup();
  let opened=0;
  c.ensureSceneContext=()=>{opened++;return {state:"running"};};
  listeners.play();listeners.playing();
  assert.equal(opened,0);
  assert.equal(run("sceneContext"),null);
  run('sceneContext={state:"suspended",resume(){throw Error("unexpected resume")}}');
  listeners.play();listeners.playing();
  assert.equal(opened,0);
});

test("pause releases ducking, rapid resume cancels the release",()=>{
  const {c,run,listeners,flush,audioEl}=setup();
  listeners.playing();
  assert.ok(c.el.musicAudioEl.volume<.15);
  audioEl.paused=true;listeners.pause();audioEl.paused=false;listeners.playing();flush();
  assert.equal(run("voiceAudible"),true);
  audioEl.paused=true;listeners.pause();flush();
  assert.equal(c.isSpeechSessionActive(),false);
  assert.equal(c.el.musicAudioEl.volume,.34);
});

test("a natural pause cannot release the lease between segments",async()=>{
  const {c,events,listeners,flush,audioEl}=setup();
  listeners.playing();
  audioEl.paused=audioEl.ended=true;listeners.pause();listeners.ended();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(c.playback.currentIndex,1);
  assert.deepEqual(events,[]);
  audioEl.paused=audioEl.ended=true;listeners.pause();listeners.ended();flush();
  assert.deepEqual(events,["release"]);
  assert.equal(c.isSpeechSessionActive(),false);
  assert.equal(c.playback.finished,true);
});

test("a late pause event cannot silence a new playback",()=>{
  const {listeners,events,audioEl}=setup();
  audioEl.paused=false;listeners.pause();
  assert.deepEqual(events,[]);
});

test("a cached effect does not take over ordinary speech or bind a paused element",()=>{
  const {c,run,audioEl}=setup();
  let attached=0,mode="";
  c.ctx={state:"running",createMediaElementSource(){attached++;return {connect:noop};}};
  c.bus={setMode(m){mode=m;}};
  run('voiceAudible=true;sceneContext=ctx;voiceMix=bus');
  c.updateVoiceRoute();
  assert.equal(mode,"dry");assert.equal(attached,0);
  c.isAnySoundscapeActive=()=>true;audioEl.paused=true;c.updateVoiceRoute();
  assert.equal(attached,0);
  audioEl.paused=false;c.updateVoiceRoute();c.updateVoiceRoute();
  assert.equal(mode,"rain");assert.equal(attached,1);
  c.state.currentScene="vinyl";c.updateVoiceRoute();assert.equal(mode,"vinyl");
  c.isAnySoundscapeActive=()=>false;c.updateVoiceRoute();
  assert.equal(mode,"dry");assert.equal(attached,1);
});

test("failed synthesis gives up focus and clears previous speech ducking",async()=>{
  const {c,listeners,events,flush}=setup();
  listeners.playing();
  c.callTool=async()=>{throw Error("no audio");};
  await c.playChunkAt(1,1);flush();
  assert.equal(c.isSpeechSessionActive(),false);
  assert.deepEqual(events,["release"]);
  assert.equal(c.el.musicAudioEl.volume,.34);
});

test("cancelling a pending segment discards its late response",async()=>{
  const {c,listeners,events,flush,audioEl}=setup();
  listeners.playing();
  let finish;
  c.callTool=()=>new Promise(resolve=>{finish=resolve;});
  const first=c.playChunkAt(1,1);
  await c.handlePrimaryPlay();
  finish({audioDataUri:"unexpected"});await first;flush();
  assert.equal(audioEl.paused,true);assert.notEqual(audioEl.src,"unexpected");
  assert.equal(c.isSpeechSessionActive(),false);
  assert.deepEqual(events,["release"]);
});

test("sleep timer fades primary, layer, local music and voice, then restores on cancel",()=>{
  const {c,run,audioEl}=setup();
  let now=0, tick, syncs=0;
  c.Date={now:()=>now};
  c.setInterval=fn=>{tick=fn;return 1;};
  c.clearInterval=()=>{tick=null;};
  c.syncScene=()=>{syncs++;};
  const gains=()=>[c.computeChannelGain("rain",50), c.computeChannelGain("salt",100,true),
    c.el.musicAudioEl.volume, audioEl.volume];
  run("primaryChannel={};layerChannel={};voiceAudible=true");
  c.setSleepTimer(15);
  const full=gains();
  now=15*60000-13000;tick();
  assert.deepEqual(gains(),full);
  now+=7000;tick();
  assert.deepEqual(gains(),full.map(v=>v/2));
  assert.ok(syncs>0);
  c.setSleepTimer(0);
  assert.deepEqual(gains(),full);
  assert.equal(tick,null);
});

test("timer expiry cancels the queue, releases playback and leaves auto-read asleep",()=>{
  const {c,run,audioEl,events}=setup();
  let now=100, tick;
  c.Date={now:()=>now};
  c.setInterval=fn=>{tick=fn;return 1;};
  c.clearInterval=()=>{tick=null;};
  c.el.musicAudioEl.pause=()=>events.push("music paused");
  c.muteAmbientGlobally=()=>events.push("ambient off");
  c.state.chatQueueMsgId="queued";
  run("let musicRequest=0");
  c.setSleepTimer(30);
  now+=30*60000;
  tick();
  assert.equal(audioEl.paused,true);
  assert.equal(c.state.sleeping,true);
  assert.equal(c.state.chatQueueMsgId,null);
  assert.equal(c.state.sleepTimerEndsAt,0);
  assert.equal(tick,null);
  assert.deepEqual(events,["release","music paused","ambient off"]);
});

function sharedReader() {
  const env=setup(), {c,run}=env;
  Object.assign(c, {
    INSTANCE_ID:"side", window:{innerWidth:420,innerHeight:700},
    musicRequest:0, launchGeneration:0, cancelVoicePreview:noop, flushDyingChannels:noop,
    updateSceneUI:noop, remoteChatTitle:()=>"", scheduleNextPoll:noop, SVG_PLAY:"play", SVG_PAUSE:"pause",
  });
  Object.assign(c.el,{
    heroPlayBtn:{dataset:{}},
    stopEverywhere:{querySelector:()=>({}),classList:{toggle:noop},setAttribute:noop,focus:noop},
    sessionCurtain:{open:false, showModal(){this.open=true;},close(){this.open=false;}},
    sessionReturn:{focus:noop},sessionTitle:{},
  });
  c.el.musicAudioEl.pause=function(){this.paused=true;};
  Object.assign(c.state,{audioFocus:{seq:0,panel:{open:true}},lastSeenStopAllSeq:0,
    ownsVoiceFocus:true,crossWindowAmbient:true,chatQueueMsgId:"next",pastedText:"private draft"});
  run(read("audio_focus"));
  return env;
}

test("a late synthesis cannot undo Stop all or discard the local draft",async()=>{
  const {c,audioEl}=sharedReader();
  let reply;
  c.callTool=()=>new Promise(resolve=>{reply=resolve;});
  const pending=c.playChunkAt(1,1);
  c.silenceSession();
  reply({audioDataUri:"data:audio/wav;base64,AQ=="});
  await pending;
  assert.equal(audioEl.paused,true);
  assert.equal(c.el.musicAudioEl.paused,true);
  assert.equal(c.state.skipNextAutoRead,true);
  assert.equal(c.state.chatQueueMsgId,null);
  assert.equal(c.state.pastedText,"private draft");
  assert.equal(c.playback.audioCache.size,0);
});

test("pause in a second reader controls the speaking reader",async()=>{
  const {c}=sharedReader();
  c.state.audioFocus.voice={playing:true,ownerId:"full"};
  let action;
  c.callTool=async(_,args)=>{action=args.action;return {};};
  await c.handlePrimaryPlay();
  assert.equal(action,"pause_voice");
});

test("a failed stop stays locally quiet and offers a retry",async()=>{
  const {c,audioEl}=sharedReader();
  c.callTool=async()=>{throw Error("offline");};
  await c.changeSession(false);
  assert.equal(audioEl.paused,true);
  assert.equal(c.el.sessionCurtain.open,true);
  assert.equal(c.el.sessionReturn.textContent,"sessionRetry");
  assert.equal(c.el.sessionReturn.disabled,false);
});

test("an unconfirmed voice claim cannot keep playing locally",async()=>{
  const {c,audioEl}=sharedReader();
  c.callTool=async()=>{throw Error("offline");};
  await c.claimVoiceFocus();
  assert.equal(audioEl.paused,true);
  assert.equal(c.state.ownsVoiceFocus,false);
  assert.equal(c.el.sessionTitle.textContent,"sessionUnconfirmed");
});

test("a stale poll cannot bypass standby after a stop",()=>{
  const {c,audioEl}=sharedReader();
  c.applyAudioFocusState({seq:2,panel:{open:false},remoteCommands:{stopAllSeq:1}});
  c.applyAudioFocusState({seq:1,panel:{open:true},voice:{playing:true,ownerId:"side"}});
  assert.equal(c.sessionClosed(),true);
  assert.equal(audioEl.paused,true);
  assert.equal(c.state.ownsVoiceFocus,false);
});

test("only a sustained local wait gets a cancel hint and stopping clears it", () => {
  const {c}=sharedReader();
  let timer;
  c.el.speechWait={textContent:""};
  c.state.space="read";
  c.setTimeout=(fn,ms)=>{timer={fn,ms};return 1;};
  c.clearTimeout=()=>{timer=null;};
  c.playback.synthesizing=true;
  c.syncSharedPlayButton();
  assert.equal(c.el.speechWait.textContent,"");
  assert.equal(timer.ms,900);
  c.playback.synthesizing=false;
  c.syncSharedPlayButton();
  assert.equal(timer,null);
  c.playback.synthesizing=true;
  c.syncSharedPlayButton();
  timer.fn();
  assert.equal(c.el.speechWait.textContent,c.t("speechWaitHint"));
  c.playback.synthesizing=false;
  c.syncSharedPlayButton();
  assert.equal(c.el.speechWait.textContent,"");
});
