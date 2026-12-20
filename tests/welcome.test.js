const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const code = fs.readFileSync(path.join(__dirname,"../ui/js/welcome.js"),"utf8");
const env = { state:{}, seq:0,previewGeneration:0, document:{hidden:false},
  voiceWelcome:{open:true,querySelector:()=>null}, sessionClosed:()=>false, hasSpeechWork:()=>false,
  isRemoteVoiceLive:()=>false, isEn:()=>true, getUiLang:()=>"en",SVG_PLAY:"play",SVG_PAUSE:"pause",
  introText:(cn,en)=>en, introNode:()=>({}),el:{previewAudioEl:{play:async()=>{},paused:false}},
  cancelVoicePreview(){env.previewGeneration++;env.stopWelcomeSample()}
};
vm.runInNewContext('let welcomeActive="";'+code.slice(code.indexOf("function wantsWelcome"),code.indexOf("function renderWelcome")),env);
const fresh=()=>({config:{hasSavedConfig:false,provider:"local"},audioFocus:{panel:{open:true}}});
const btn=()=>({setAttribute(){},querySelector:()=>({})});
test("First visit is silent and preserves intentional launches",()=>{
 assert.equal(env.wantsWelcome(fresh(),{}),true);
 for(const launch of [{initialAutoPlay:true},{initialText:"Provided"},{initialOpenSettings:true}]){
  assert.equal(env.wantsWelcome(fresh(),launch),false);
 }
});
test("Existing users, background playback, other windows and closed panels keep priority",()=>{
 for(const config of [{hasSavedConfig:true},{provider:"gemini"},{voiceGuideDismissed:true}])
   assert.equal(env.wantsWelcome({...fresh(),config:{...fresh().config,...config}},{}),false);
 for(const focus of [{panel:{quiet:true}},{panel:{open:false}},{voice:{playing:true}},{ambient:{active:true}}])
   assert.equal(env.wantsWelcome({...fresh(),audioFocus:focus},{}),false);
 assert.equal(env.wantsWelcome({...fresh(),backgroundPlaying:true},{}),false);
});
test("Cloud examples load only bundled audio, never a provider or a conversation",async()=>{
 const req=[];
 env.callTool=async(method,params)=>{req.push([method,params.scene,Object.keys(params).length]);return {audioBase64:"dGVzdA=="}};
 await env.welcomeSample("gemini",btn());await env.welcomeSample("bailian",btn());
 assert.deepEqual(req,[["vr_get_scene_audio","sample-en",1],["vr_get_scene_audio","sample-zh",1]]);
});
test("Local check uses a built-in sample in the selected language",async()=>{
 let call;
 env.callTool=async(method,p)=>{call=JSON.parse(JSON.stringify([method,p]));return {audioDataUri:"data:audio/wav;base64,AA=="}};
 await env.welcomeSample("local",btn());
 assert.deepEqual(call,["vr_test_connection",{provider:"local",voice:"auto",uiLanguage:"en"}]);
});
test("A late sample cannot play after leaving the welcome screen",async()=>{
 let resume,played=false;
 env.callTool=()=>new Promise(r=>{resume=r});
 env.el.previewAudioEl.play=async()=>{played=true};
 const loading=env.welcomeSample("gemini",btn());
 env.cancelVoicePreview();resume({audioBase64:"AA=="});await loading;
 assert.equal(played,false);
});
