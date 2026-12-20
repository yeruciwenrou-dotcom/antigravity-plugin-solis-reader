const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = (name) => fs.readFileSync(path.join(__dirname, "../ui/js", name+".js"), "utf8");
const file = source("scenic_stage");
const {box, pos, singles, pairs, art, spreads} = vm.runInNewContext(
  source("scenes_catalog") + "\n" +
  file.slice(file.indexOf("function scenicCut("), file.indexOf("function paintScenicEdges(")) +
  "\n;({box:scenicFrameBox,pos:scenicFocalPoint,singles:SCENIC_CUTS,pairs:SCENIC_SPREADS,art:ARTWORKS,spreads:DIPTYCH_PAIRS})"
);
test("every built-in illustration, alternate and curated pairing has framing", () => {
  assert.equal(Object.keys(art).length,19);
  assert.deepEqual(Object.keys(singles).sort(),[...Object.keys(art),"study_gemini_glance","study_gemini_crunch"].sort());
  assert.deepEqual(Object.keys(pairs).sort(),Array.from(spreads,p=>p.left+"|"+p.right).sort());
  for(const c of Object.values(singles)){
    assert.ok(c.maxAspect>.75 && c.minAspect<.75 && c.minAspect>.4 && c.maxAspect<1.2);
    assert.ok([c.x,c.y,c.light,c.left,c.right,c.vertical].every(n=>n>=0 && n<=1));
  }
});
test("wide landscape details gain room and tall figures stay inside the frame", () => {
  for(const [id,w] of [["train",1119],["fireplace_camp",1228],["rose",875],["gemini",840],["daycat",854]]) {
    const b = box(1920,1080,false,[id]);
    assert.deepEqual([b.w,b.h],[w,1080]);
    assert.equal(box(3840,2160,false,[id]).h,1620);
  }
});
test("the three study scenes share their left panel and matching eye line", () => {
  const ids=["study_bailong","study_gemini"];
  for(const variant of ["game","glance","crunch"]){
    assert.deepEqual(box(1920,1080,true,ids,variant),box(1920,1080,true,ids,"game"));
    assert.deepEqual(pos(ids[0],null,ids,variant),pos(ids[0],null,ids,"game"));
    assert.equal(pos(ids[0],null,ids,variant)[1],pos(ids[1],null,ids,variant)[1]);
    assert.deepEqual(pos(ids[1],[.45,.30],[ids[1]],variant,true),[.45,.30]);
  }
});
test("dragging the divider changes geometry continuously and preserves the centre seam", () => {
  for(const k of [...Object.keys(art), ...Object.keys(pairs)]) {
    const ids=k.split("|"), dual=ids.length===2;
    for(const h of [535,844,1080,1440,2160]) {
      let prev;
      for(let w=dual?820:260;w<=4000;w+=5) {
        const b=box(w,h,dual,ids,"game");
        assert.ok(b.w>0 && b.h>0 && b.w<=w && b.h<=h);
        assert.ok(b.left<=b.x && b.right<=b.x && b.featherY<=b.y);
        assert.ok(Math.abs(2*b.x+b.w-w)<=1 && Math.abs(2*b.y+b.h-h)<=1);
        if(dual && b.w<w)assert.equal((b.w-2)%2,0);
        if(prev)assert.ok(Math.abs(b.w-prev.w)<=5 && Math.abs(b.h-prev.h)<=13);
        prev=b;
      }
    }
  }
});
test("narrow windows retain narrative details in native image coordinates", () => {
  for(const [id,left,right,top,bottom] of [
    ["gemini",.134,.929,.081,.918],["rose",.25,.88,.066,.855],
    ["blue",.075,.779,.085,.8],["salt_anchor",.107,.90,.042,.85],
    ["daycat",.13,.90,.107,.908],["study_gemini",.21,.89,.088,.919]
  ]){
    for(const [w,h] of [[390,844],[320,912],[768,895],[1920,1080],[2560,1080]]) {
      const b=box(w,h,false,[id],"game");
      const side=id==="study_gemini" && b.w/b.h<.61;
      const [iw,ih]=side ? [706,1254] : [816,1088];
      const scale=Math.max(b.w/iw,b.h/ih);
      const u=b.w/(iw*scale),v=b.h/(ih*scale);
      const [cx,cy]=pos(id,[.45,.30],[id],"game",side);
      const x=cx*(1-u),y=cy*(1-v);
      assert.ok(x<=left && x+u>=right && y<=top && y+v>=bottom,id+" at "+w);
    }
  }
});

test("mixed diptychs protect the more restrictive half, even after swapping only the right", () => {
  let mixed=0;
  for(const {left} of spreads)for(const {right} of spreads) {
    if(pairs[left+"|"+right])continue;
    mixed++;
    const ids=[left,right],wide=box(2560,1080,true,ids,"game"),tall=box(820,1050,true,ids,"game");
    for(const id of ids) {
      assert.ok((wide.w-2)/2<=Math.round(singles[id].maxAspect*wide.h));
      assert.ok(tall.h<=Math.round(409/singles[id].minAspect));
    }
    assert.equal(wide.left,Math.round(wide.h*singles[left].left));
    assert.equal(wide.right,Math.round(wide.h*singles[right].right));
  }
  assert.equal(mixed,12);
});

test("an outer pane can settle after resize, including hidden and zero-size transitions", () => {
  const js = source("app");
  const frames = [], order = [], listeners = {};
  const host = { clientWidth: 410, clientHeight: 810 };
  let notify, duringResize = 0;
  const env = {
    el: {sceneArtLayer: host}, state: {}, document: {hidden:false},
    window: {addEventListener: (name, fn) => { listeners[name] = fn; }},
    ResizeObserver: class {
      constructor(fn) {notify=fn;}
      observe(target) {assert.equal(target, host);}
    },
    requestAnimationFrame: fn => frames.push(fn),
    layoutScenicFrame: () => {duringResize=host.clientWidth; order.push('frame');},
    resizeMotionEngines: () => order.push('motion'),
  };
  vm.runInNewContext(js.slice(js.indexOf('let scenicLayoutFrame'),js.indexOf('// Responsive wide/narrow')),env);
  listeners.resize(); notify(); notify();
  assert.equal(frames.length,1);
  frames.shift()();
  assert.equal(duringResize,410);
  host.clientWidth=0; notify(); frames.shift()();
  env.document.hidden=true; notify();
  assert.equal(frames.length,0);
  host.clientWidth=1260; env.document.hidden=false; notify(); frames.shift()();
  assert.equal(duringResize,1260);
  assert.deepEqual(order,['frame','motion','frame','motion']);
});

test("twelve vignettes follow their passages across Chinese and English page breaks", () => {
  const book = source("story_subtitles");
  const {stories, split, mark, leaf} = vm.runInNewContext(
    source("scenes_catalog")+"\n"+source("i18n_dict")+"\n"+book.slice(0,book.indexOf("function loadFolioArt("))+
    "\n;({stories:[STORIES,EN_STORIES],split:paginateStory,mark:storyMark,leaf:leafMark})"
  );
  const expected = {
    salt: ["porthole", "anchor"],
    letter: ["gemina", "chime", "bluefish", "plane"],
    snow: ["seeds", "porchlamp", "cat", "crossing", "flower", "nightlamp"],
  };
  for (const locale of stories) {
    for (const [key, want] of Object.entries(expected)) {
      const st = locale[key], pages = split(st);
      const marks = Array.from(pages, pg=>mark(key,st,pg));
      assert.deepEqual(marks.filter(Boolean),want);
      const single = Array.from(pages, (pg,i)=>leaf(key,st,pg,i===pages.length-1));
      assert.deepEqual(single.filter(Boolean),want);
      assert.equal(marks.at(-1), want.at(-1));
      assert.equal(single.at(-1), want.at(-1));
      assert.equal(leaf("__custom__",st,st.paragraphs,true),"");
      for(let i=0;i<pages.length;i+=2) assert.ok(!marks[i] || !marks[i+1]);
      assert.equal(mark("__custom__",st,st.paragraphs),"");
      assert.deepEqual(pages.flat(), st.paragraphs);
    }
  }
});

test("a slow side variant cannot replace the wide frame after a quick return", async () => {
  const js = file.slice(file.indexOf("async function renderFinaleStage("), file.indexOf("function setStudyGeminiVariant("));
  const stage = {clientWidth:440,clientHeight:732};
  let resolve;
  const pending = new Promise(done => {resolve = done;});
  const env = {
    getFinaleTargetIds:()=>["bailong"], isFinaleModeActive:()=>true,
    state:{studyGeminiVariant:"game"}, document:{hidden:false},
    el:{sceneVisualStage:stage,sceneFinaleStage:{hidden:false}},
    window:{FinaleLayout:{arrange:(_,w)=>[{file:w<600?"small":"large",w,h:732,x:0,y:0}]}},
    finaleReqSeq:0, finalePendingKey:"",finaleFileToAssetKey:k=>k, fetchBuiltInArtUri:()=>pending,
    finaleStageState:{ids:["bailong"],mountKey:"bailong|game|large",canvases:[],handles:[]},
    scenicPositionFor:()=>[.5,.5],setSceneArtClass:()=>{},syncFinaleMotionState:()=>{},
  };
  const render = vm.runInNewContext(js+"\n;renderFinaleStage",env);
  const side = render();
  assert.match(env.finalePendingKey,/small/);
  stage.clientWidth=1110;
  await render();
  assert.equal(env.finalePendingKey,"");
  resolve(["side"]);
  await side;
  assert.equal(env.finaleStageState.slots[0].w,1110);
});

test("local gallery keeps native proportions, including a mixed pair and a 2px gutter", () => {
  const fit = vm.runInNewContext(file.slice(file.indexOf("function customFrameBox("),
    file.indexOf("function visibleGalleryFrame(")) + "\ncustomFrameBox");
  for (const aspects of [[2/3], [2/3,2/3], [2/3,16/9], [1.5], [1,1]]) {
    for (const height of [500,820,1200]) for (let width=260;width<=3840;width+=7) {
      const b=fit(width,height,aspects);
      assert.ok(b.x>=0 && b.y>=0 && b.w<=width && b.h<=height);
      const panels=b.split?[b.split,b.w-2-b.split]:[b.w];
      for (const [i,a] of aspects.entries()) assert.ok(Math.abs(panels[i]-a*b.h)<2);
      assert.ok(Math.abs(b.x*2+b.w-width)<=1 && Math.abs(b.y*2+b.h-height)<=1);
      assert.ok(b.left<=b.x && b.featherY<=b.y);
    }
  }
  assert.equal(fit(1600,900,[.667],{fit:"cover"}),null);
  assert.equal(fit(1600,900,[2/3],{fit:"contain"},{top:40,bottom:80}).h,780);
  assert.equal(fit(1600,900,[NaN]),null);
  assert.equal(fit(1600,900,[2/3,2/3]).w,1202);
});

test("unpaired artwork in a collection never borrows the first pair",()=>{
  const env={state:{localArt:{manifest:{pairs:[{left:"a",right:"b"}]}}}};
  const pair=vm.runInNewContext(file.slice(file.indexOf("function getCustomManifest"),
    file.indexOf("function isCustomDiptychActive")) + "\ngetCustomPairForFile",env);
  assert.equal(pair("b").left,"a");
  assert.equal(pair("c"),null);
});

test("a detached sidebar keeps its crop and a missing final resize self-corrects", () => {
  const host = {clientWidth: 445, clientHeight:1042, insertBefore(){}};
  const vars = new Map(), classes = new Set();
  let fallbackWidth = 0;
  const style = {setProperty:(k,v)=>vars.set(k,v),getPropertyValue:k=>vars.get(k),removeProperty:k=>vars.delete(k)};
  const stage = {parentElement:host, style, classList:{
    add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
    get clientWidth(){return classes.size ? parseInt(vars.get("--art-width")) : fallbackWidth || host.clientWidth;},
    get clientHeight(){return classes.size ? parseInt(vars.get("--art-height")) : host.clientHeight;}};
  const appRoot = {style, classList:{toggle(){}}};
  const env = {
    el:{appRoot,sceneVisualStage:stage,sceneArtLayer:host},state:{space:"scenic",view:"player"},
    shouldShowSceneArt:()=>true,isWideDiptychActive:()=>false,effectiveArtworkId:()=>"gemini",
    requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},document:{hidden:false,createElement:()=>({setAttribute(){}})}
  };
  const {layout,stale} = vm.runInNewContext(file.slice(file.indexOf("function scenicCut("),
    file.indexOf("function isMultiBranchRoom("))+"\n;({layout:layoutScenicFrame,stale:scenicBoundsChanged})",env);
  layout();
  assert.equal(stale(),false);
  host.clientWidth=0;
  layout();
  assert.equal(stage.clientHeight,704);
  host.clientWidth=1672;
  assert.ok(stale());
  layout();
  assert.deepEqual([stage.clientWidth,stage.clientHeight,vars.get("--art-x")],[811,1042,"430px"]);
  assert.equal(stale(),false);
  classes.clear();
  // Even if CSS held the original dimensions, the edge mask must be restored.
  fallbackWidth = 811;
  assert.ok(stale());
  fallbackWidth = 0;
  layout();
  assert.equal(stage.clientWidth,811);
  assert.equal(stale(),false);
  env.state.space="read";
  layout();
  assert.equal(stage.clientWidth,1672);
});

test("restoring a pane replaces an orphaned frame ticket and remeasures once after settling",()=>{
  const js = source("app"), frames=new Map(),timers=new Map(),events={};
  let id=0,layouts=0;
  const env={el:{sceneArtLayer:{clientWidth:445,clientHeight:1042}},state:{},document:{hidden:false},
    requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:n=>frames.delete(n),
    setTimeout:f=>{timers.set(++id,f);return id;},clearTimeout:n=>timers.delete(n),
    window:{addEventListener:(n,f)=>events[n]=f},layoutScenicFrame:()=>layouts++,resizeMotionEngines:()=>{},
    scenicBoundsChanged:()=>true};
  vm.runInNewContext(js.slice(js.indexOf("let scenicLayoutFrame"),js.indexOf("// Responsive wide/narrow")),env);
  events.resize();events.focus();events.focus();
  assert.equal(frames.size,1);assert.equal(timers.size,1);assert.ok(!frames.has(1));
  Array.from(frames.values())[0]();frames.clear();
  Array.from(timers.values())[0]();
  Array.from(frames.values())[0]();
  assert.equal(layouts,2);
});
