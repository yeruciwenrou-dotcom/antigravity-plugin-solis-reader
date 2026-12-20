/* 入夜以后 · 补章 — standalone transparent overlays in native artwork pixels.
   Deterministic at a given time, including after a seek. Do not layer over the old
   blue/daycat effects. Keep the original first salt and starry sky intact. */
(function(root) {
'use strict';
const scenes=[{"id":"blue","title":"雨夜 · 寄信","file":"art/blue.png","position":[0.068,0.385],"action":"replace","collection":"七千年后","pair":"天光","side":"right","artistRole":"姬美奈","audio":"gemini","renderer":"SupplementMotion","stage":"斜雨分成三层，避开脸和指尖。纸翼边缘掠过一道暖光，玻璃上有鱼。","anchors":{"bell":[126,171],"fish":[148,184],"paper":[[51,547],[205,520],[169,591]],"iris":[537,494],"lamps":[[253,822],[269,822],[284,822]],"sill":[329,1134]}},{"id":"daycat","title":"晴空 · 候车","file":"art/daycat.png","position":[0.754,0.355],"action":"replace","collection":"七千年后","pair":"晴昼","side":"right","artistRole":"姬美奈","audio":"gemini","renderer":"SupplementMotion","stage":"空风铃沾着雨，风把海面照亮。车窗从远到近反光，金色纸飞机留在腰侧。","anchors":{"bell":[885,149],"charm":[459,664],"rail":[[856,565],[865,567],[879,569],[890,571],[903,576],[912,578],[923,582]],"headlights":[[940,608],[966,608]],"railTop":[719,746],"sun":[530,394]}},{"id":"salt_helm","title":"船腹提灯","file":"art/salt_helm.png","position":[0.59,0.516],"action":"add","collection":"盐谷三部曲","after":"salt","audio":"salt","renderer":"SupplementMotion","stage":"七扇舷窗依次接过灯色。三级铜阶上只剩提灯的微光。","anchors":{"ports":[[153,617,105,154,-0.31],[580,703,28,56,-0.12],[671,722,17,39,-0.1],[732,732,12,25,-0.1],[780,741,8,15,-0.08],[816,747,5,10,-0.1],[842,752,3,6,-0.12]],"lantern":[796,832],"steps":[859,876,895]}},{"id":"salt_anchor","title":"山海起锚","file":"art/salt_anchor.png","position":[0.55,0.43],"action":"add","collection":"盐谷三部曲","after":"salt_helm","audio":"salt","renderer":"SupplementMotion","stage":"巡灯从船尾走向船首。七次锚链受力，盐尘从锚爪和船首跌落，鳍缘接住天光。","anchors":{"ports":[[1030,407,6,9,-0.18],[998,390,8,12,-0.15],[957,367,10,15,-0.18],[908,343,11,18,-0.2],[853,316,13,20,-0.21],[793,287,15,21,-0.21],[723,258,17,25,-0.21]],"links":[[396,172],[437,242],[468,298],[510,354],[554,427],[604,509],[660,583]],"break":[732,815],"fin":[222,926]}}];
const presets=Object.fromEntries(scenes.map(s=>[s.id,s.position]));
const anchors=Object.fromEntries(scenes.map(s=>[s.id,s.anchors]));
const tau=2*Math.PI,{sin,cos,exp,abs,pow,max,min,floor,round}=Math;
const mod=(n,b)=>n-b*floor(n/b),sat=v=>min(1,max(0,v)),mix=(a,b,x)=>a+(b-a)*x;
function ease(v){v=sat(v);return v*v*(3-2*v)}
const strikes=[10.24,11.63,12.81,13.86,14.77,15.65,16.43];
const lights=[.9,2.23,4.02,6.12,8.86,12.7,17.32];
const span=[.81,.86,1.27,1.49,2,2.84,3.53];
let seed=446311;
const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
const pool=Array.from({length:1600},()=>Array.from({length:7},random));
function frame(key,t,amount,put){
  if(!anchors[key]||amount<=0||!Number.isFinite(t))return;
  const k=min(1.45,amount), A=anchors[key], pale='#d9eafa',warm='#ffc36a',white='#fffce1';
  function dot(x,y,w,h,c,a,r=0){if(a*k>.008)put('e',c,sat(a*k),x,y,w,h,r)}
  function glow(x,y,w,h,c,a){if(a*k>.005)put('g',c,sat(a*k),x,y,w,h)}
  function stroke(x,y,u,v,w,c,a){if(a*k>.007)put('l',c,sat(a*k),x,y,u,v,w)}
  function arc(x,y,w,h,a,b,r,c,op,rot=0){if(op*k>.008)put('a',c,sat(op*k),x,y,w,h,a,b,r,rot)}
  function trace(arr,w,c,a){if(a*k>.008)put('b',c,sat(a*k),arr,w)}
  const flick=f=>.5+.5*sin(f);
  function pin(x,y,r,c,g) {
    glow(x,y,3*r,3*r,c,.44*g);dot(x,y,.44*r,.42*r,white,.77*g);
    stroke(x-r*2,y+r*.4,x+r*2,y-r*.4,1.15,c,g*.87);
    stroke(x-r*.26,y-r*1.7,x+r*.26,y+r*1.7,.93,c,g*.67);
  }
  function sheen(x,y,width,height,n,phase,hue,a) {
    for(let i=0;i<n;i++){
      const [u,v,w,r,q]=pool[i+phase],p=t*(.69+2.2*q)+r*52;
      const f=pow(flick(p),5)*sin(Math.PI*u)*sin(Math.PI*v);
      const xx=x+width*(u-.5)+4*sin(p+.3),yy=y+height*v+1.4*sin(p);
      stroke(xx,yy,xx+width*(.02+.094*w)*(1+cos(p*.63)*.22),yy+.6,.65+1.75*w,hue,f*a);
    }
  }
  if(key==='blue'){
    // Fine rain behind the figure. Only occasional soft close streaks cross the frame.
    put('m',[-28,0,885,0,868,244,747,271,680,228,568,169,550,259,423,238,423,330,373,404,373,548,474,636,527,680,524,772,432,757,351,641,218,584,87,588,142,669,239,699,306,725,345,798,324,889,391,1070,-28,1138]);
    for(let i=0;i<390;i++){
      const [u,v,r,w,h,b,q]=pool[i],near=i>=300;
      const f=mod(v+t*(near?.90+.43*w:.44+.30*w),1), y=f*1240-70;
      const x=mod(u*1110-.16*y+sin(t*.52+h*5)*11,1110);
      if(x>32&&x<219&&y>504&&y<598)continue;
      let l=(near?26:8)*(1+1.25*r);
      stroke(x,y,x-l*.178,y+l,near?1.55:.77,pale,(near?.30:.20)*(.32+q)*sin(f*Math.PI));
    }
    put('z');
    for(let i=0;i<29;i++){
      const [u,v,r,w,h]=pool[i+440],f=mod(v+t*(.13+w*.19),1);
      const x=(i<17?u*209:914+u*165)-12*f,y=16+(i<17?423:255)*f;
      const a=sin(Math.PI*f)*(.21+r*.36);
      stroke(x,y,x+3,y-25*h,1.05,'#99c9fe',a*.7);
      dot(x,y,1.2+r,2.5+r*2,pale,a,.08);
    }
    const mist=pow(flick(t*.53),3);
    glow(345,246,200,181,'#8bcbff',mist*.22);
    let p=mod(t*.145+.18,1);
    const g=sin(p*Math.PI)**4,x=51+150*p,y=547-27*p;
    pin(x,y,8,white,g);glow(128,548,101,35,warm,.13+.12*g);
    glow(...A.iris,19,13,warm,.22*g);
    const b=.3+.65*flick(t*1.33);
    arc(...A.bell,75,65,3.6+sin(t*.78)*.28,4.23+sin(t*.78)*.28,1.9,pale,b);
    pin(79+12*cos(t*.78),131+12*sin(t*.78),6,pale,b*.72);
    for(const [j,[ax,ay]] of A.lamps.entries()) glow(ax,ay,13,18,warm,.36*flick(t*.99+j));
    sheen(288,858,54,148,39,677,'#ffaf9c',.83);
    sheen(305,1120,404,135,63,851,'#9edbff',.55);
    for(let i=0;i<15;i++){
      const [u,v,w,q]=pool[720+i],m=mod(w+t*(.51+q*.4),1);
      const X=39+u*990,Y=1183+v*132;
      arc(X,Y,2+m*23,1+m*4,.2,5.93,.92,'#bcdfff',.45*(1-m)**2);
    }
  }
  if(key==='daycat'){
    // Reflections travel down the cars. The painted bridge and train stay registered.
    for(const [i,[x,y]] of A.rail.entries()){
      let f=mod(t-.19*i,9.6),v=exp(-((f-.96)**2)/.133);
      stroke(x,y-1,x+3,y+9,2.1,white,.68*v);glow(x+1,y+2,12,20,warm,.46*v);
    }
    for(const [x,y] of A.headlights)glow(x,y,21,21,'#fff5ae',.29+.18*flick(t*1.1));
    glow(...A.sun,172,146,'#fff1ac',.17*flick(t*.48));
    sheen(609,524,144,192,145,150,white,.91);
    sheen(661,781,199,84,76,652,white,.88);
    sheen(660,899,197,51,62,360,white,.81);
    sheen(638,975,139,78,67,560,white,.93);
    sheen(633,1130,206,260,73,910,'#ffecba',.67);
    for(let i=0;i<44;i++){
      let [u,v,r,w]=pool[i+480],x=555+u*98,y=546+v*146;
      pin(x,y,2.6+3.7*w,white,pow(flick(t*(.8+1.4*r)+u*51),15)*.95)
    }
    const q=t*.93, a=flick(q+.7);
    arc(...A.bell,43,34,3.1+.2*sin(q),4.23+.23*sin(q),1.7,white,a);
    pin(851+11*sin(q),135-9*cos(q),5.4,pale,.32+.67*a);
    pin(...A.charm,7,warm,pow(flick(q-1),7));
    for(let j=0;j<3;j++) {
      let v=mod(t/9+j*.32,1);
      pin(671+244*v,740+13*v,4.6,white,.79*sin(v*Math.PI)**4);
    }
    for(let i=0;i<6;i++){
      const [u,v,r,w]=pool[773+i],f=mod(t/(6+u*4)+v,1),z=sat((f-.07)*12);
      const xx=110+841*r,yy=185-.164*xx;
      dot(xx,yy+5+f*2,1.5,2.1+2*f,'#def8ff',.75*(1-z));
      if(z>0&&z<1)stroke(xx,yy+z*z*127,xx-1,yy+7+z*z*127,1.13,pale,.66*(1-z))
    }
    for(let i=0;i<5;i++){
      const f=1.05*t+i*.49;
      trace([271,395+i*12,199,462+i*8+9*sin(f),126,398+13*i+19*sin(f-.8),29,444+18*i+18*sin(f-1.4)],1.05,'#fac7fa',.33);
    }
  }
  if(key!=='salt_helm'&&key!=='salt_anchor')return;
  const helm=key==='salt_helm',time=mod(t,32),phase=mod(t+12.7,32),wave=time*tau/32;
  let load=0,shock=0;
  strikes.forEach((s,i)=>{
    const d=time-s;if(d<0||d>5)return;
    const e=[.64,.83,.74,.96,.78,.71,.55][i];
    load+=e*(1-exp(-d*7))*exp(-d*1.7);
    let spark=e*(1-exp(-d*32))*exp(-d*5);shock+=spark;
    if(!helm) {
      const [x,y]=A.links[i];glow(x,y,39,37,'#efbd7f',.37*spark);
      stroke(x-10,y-6,x-1,y-13,1.66,'#ffe4af',.85*spark);
    }
  });
  for(let j=0;j<7;j++){
    const [x,y,w,h,rot]=A.ports[j];
    const q=(phase-lights[j])/span[j],p=ease((1-abs(q))*1.93);
    const held=ease((phase-lights[j]+.34)/.95)*(1-ease((phase-26)/5.25));
    if(helm){
      if(p<.002)continue;
      put('o',x,y,w,h,rot);
      glow(x+w*q*.67,y+.19*h,1.54*w,h,'#ffc267',p*.50);
      arc(x,y,.95*w,.98*h,.6,2.93,max(.68,w*.031),warm,p*.83,rot);
      put('z');
      glow(x+6,y+.4*h,1.61*w,1.35*h,'#efa15e',p*.17);
      glow(x+min(w*1.5,220),942+(6-j)*22,44+1.32*w,8+w*.13,'#eab778',p*.14);
    }else{
      dot(x,y,w,h,'#192639',.82*(1-held),rot);
      glow(x,y+.12*h,2.3*w,2*h,warm,.26*p+.13*held+.15*shock);
      glow(x,y+.06*h,.64*w,.77*h,white,.55*p+.18*shock);
    }
  }
  if(helm){
    const flare=.56+.064*sin(38*wave)+.053*sin(87*wave)+.11*cos(7*wave)+.14*load;
    const x=796+2.6*sin(9*wave),y=832+1.6*sin(15*wave);
    glow(x,y,55,63,'#ff9d46',flare*.79);glow(x,y,11,13,white,flare*.81);
    for(const [i,yy] of A.steps.entries()){
      glow(x,yy,91-14*i,5,'#ffbb6c',flare*.63);
      stroke(x-25+7*i,yy,x+9,yy-.4,1.24,'#ffdb81',flare*.5)
    }
    for(let i=0;i<52;i++){
      let [u,v,h,g,r]=pool[i],a=flick((4+round(10*r))*wave+u*12);
      let px=x+44*(u-.5)+6*sin(wave*4+g),py=909+v*114;
      stroke(px,py,px+1+13*g,py-.35,.6+h*1.6,warm,.45*a*flare*sin(v*Math.PI))
    }
    for(let i=0;i<269;i++){
      const [u,v,w,h,r,b]=pool[i+283];
      const f=mod(v+(2+floor(h*3))*time/32,1),y=496+664*f;
      let x=31+945*u+14*sin(wave*3+r*5)+f*55;
      if(x>741&&x<808&&y>770&&y<872)continue;
      const beam=exp(-(((y-.84*x-563)/165)**2))+.14+.24*load;
      dot(x,y,.43+w*.98,.53+w*1.27,pale,.52*beam*sin(Math.PI*f)*(.26+.74*b));
    }
    glow(453,698,318,204,'#a5ccfa',.022+.028*flick(3*wave));
  }else{
    // Three depth planes. Each mechanical impulse starts a short ballistic shower.
    for(let i=0;i<550;i++){
      const [u,v,r,h,g,b,o]=pool[i+415],n=i<297?0:i<470?1:2;
      const f=mod(v+time*(4+floor(7*h))/32,1);
      let x=[288,437,791][n]+(u-.5)*[55,77,226][n]+(n===2?-63:-38)*f+sin(5*wave+b*31)*11;
      let y=[370,576,782][n]+[440,360,380][n]*f;
      const s=.44+1.48*r*r,a=sin(f*Math.PI)*(.16+.47*g)*(.64+.46*load);
      dot(x,y,s,s*(1.25+o),pale,a,wave*3+u*45);
    }
    for(let j=0;j<7;j++){
      const d=time-strikes[j];if(d<0||d>3.8)continue;
      for(let i=0;i<64;i++){
        const [u,v,r,h,g,b,o]=pool[1030+i+64*j],q=d-.93*v;
        if(q<0||q>2.75)continue;
        const left=i%4===0;
        let x=(left?305:821)+(u-.5)*(left?47:175)-q*(9+55*g)+8*sin(3*q+v*5);
        let y=(left?371:798)+(b-.5)*96+q*(12*h-19)+(68+r*55)*q*q;
        let a=ease(q*10)*(1-ease((q-1.6)/1.15));
        const s=.8+o*o*3.2;
        dot(x,y,s*.68,s*1.3,i%3===1?'#a5b6d1':'#fff4df',a*(.17+.56*r),q*4+27*b);
      }
    }
    glow(...A.break,151,60,pale,.26*load);
    glow(...A.fin,111,64,'#fdaf70',.18*load+.11*flick(wave*4));
    trace([275,931,238,901,214,891,177,873],1.33,'#ffe7a2',.44*load);
    for(let j=0;j<5;j++){
      let p=wave*10+j*.86;
      trace([189,894+9*j,109,890+4*j+21*sin(p),91,826+16*j+30*sin(p-1.1),-4,825+24*j+18*sin(p-1.9)],.84,'#f7f0e9',.25+.11*sin(p));
    }
  }
}
function painter(ctx){
  let color='',alpha=-1;const glows=new Map();
  const tint=c=>{
    let img=glows.get(c);if(img)return img;
    img=document.createElement('canvas');img.width=img.height=96;
    const p=img.getContext('2d'),g=p.createRadialGradient(48,48,0,48,48,48);
    g.addColorStop(0,c);g.addColorStop(.39,c+'83');g.addColorStop(.72,c+'28');g.addColorStop(1,c+'00');
    p.fillStyle=g;p.fillRect(0,0,96,96);glows.set(c,img);return img
  };
  return function(op,c,a,x,y,w,h,r,f,d,angle){
    switch(op){
      case 'm':ctx.save();ctx.beginPath();ctx.moveTo(c[0],c[1]);for(let i=2;i<c.length;i+=2)ctx.lineTo(c[i],c[i+1]);ctx.closePath();ctx.clip();return;
      case 'o':ctx.save();ctx.beginPath();ctx.ellipse(c,a,x,y,w,0,tau);ctx.clip();return;
      case 'z':ctx.restore();color='';alpha=-1;return;
    }
    if(alpha!==a)ctx.globalAlpha=alpha=a;
    if(op==='g'){ctx.drawImage(tint(c),x-w,y-h,w*2,h*2);return}
    if(color!==c)ctx.fillStyle=ctx.strokeStyle=color=c;
    if(op==='r'){ctx.fillRect(x,y,w,h);return}
    ctx.beginPath();
    if(op==='e'){ctx.ellipse(x,y,w,h,r,0,tau);ctx.fill();return}
    if(op==='a'){ctx.ellipse(x,y,w,h,angle,r,f);ctx.lineWidth=d}
    if(op==='l'){ctx.moveTo(x,y);ctx.lineTo(w,h);ctx.lineWidth=r}
    if(op==='b'){
      ctx.moveTo(x[0],x[1]);for(let i=2;i<x.length;i+=6)ctx.bezierCurveTo(x[i],x[i+1],x[i+2],x[i+3],x[i+4],x[i+5]);
      if(!y){ctx.fill();return}ctx.lineWidth=y
    }
    ctx.stroke()
  }
}
function cover(w,h,key,pos=presets[key]){
  const z=max(w/1086,h/1448);return [z,(w-1086*z)*pos[0],(h-1448*z)*pos[1]]
}
function mount(canvas,options={}){
  const ctx=canvas.getContext('2d');let paint=painter(ctx);
  let key=options.scene||'blue',pos=options.position,rate=options.fps||18,amount=options.amount??1;
  let running=options.running!==false, clock=0, request=0, timer=0, anchor=null,visible=true,dead=false,drawn=-1;
  let width=0,height=0;
  if(!presets[key])throw new RangeError('Unknown artwork');
  function render(){
    if(!width||!height||dead)return;
    const [z,x,y]=cover(width,height,key,pos);
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
    if(amount>0){
      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';
      ctx.imageSmoothingEnabled=true;
      if(typeof options.beforeFrame==='function')options.beforeFrame(ctx,clock,amount,key);
      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;
      ctx.imageSmoothingEnabled=true;
      frame(key,clock,amount,paint);
      if(typeof options.afterFrame==='function'){
        ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;
        ctx.imageSmoothingEnabled=true;
        options.afterFrame(ctx,clock,amount,key)
      }
    }
    drawn=clock
  }
  function resize(){
    const ratio=min(1.5,window.devicePixelRatio||1);
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=min(ratio,1200/max(w,h));
    const nw=round(w*scale),nh=round(h*scale);
    if(nw===width&&nh===height)return;
    width=canvas.width=nw;height=canvas.height=nh;
    render()
  }
  let lastDraw=-Infinity;
  function scheduleNext(delayMs){
    if(dead||!running||!visible||document.hidden||!amount)return;
    if(delayMs>=8){
      timer=setTimeout(()=>{timer=0;if(!dead&&running&&visible&&!document.hidden&&amount>0)request=requestAnimationFrame(tick)},delayMs);
    }else{
      request=requestAnimationFrame(tick);
    }
  }
  function tick(now){
    request=0;if(dead||!running||!visible||document.hidden||!amount)return;
    if(anchor===null){anchor=now;lastDraw=now-1000/rate}
    const signal=options.timeSource?.();clock=Number.isFinite(signal)?signal:clock+min(.12,(now-anchor)*.001);anchor=now;
    const delta=now-lastDraw,interval=1000/rate;
    if(delta>=interval-1.5){lastDraw=now;if(drawn!==clock)render();scheduleNext(max(0,interval-2))}
    else{scheduleNext(max(0,interval-delta-2))}
  }
  function resume(){
    if(timer){clearTimeout(timer);timer=0}
    if(request){cancelAnimationFrame(request);request=0}
    anchor=null;
    if(running&&visible&&amount>0&&!document.hidden&&!dead)request=requestAnimationFrame(tick)
  }
  const ro=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
  const io=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>{visible=items[0].isIntersecting;resume()}):null;
  ro?.observe(canvas);io?.observe(canvas);
  document.addEventListener('visibilitychange',resume);if(!ro)window.addEventListener('resize',resize);
  rate=max(1,min(24,rate));resize();resume();
  return {
    setScene(next,position){if(!presets[next])throw new RangeError('Unknown artwork');key=next;pos=position;clock=0;render();resume()},
    setPosition(position){if(pos&&position&&pos[0]===position[0]&&pos[1]===position[1])return;pos=position;render()},
    setPlaying(b){const nb=!!b;if(nb===running)return;running=nb;resume()},
    setAmount(v){const nv=max(0,min(1.45,v));if(nv===amount)return;amount=nv;render();resume()},
    setFPS(v){const nr=max(1,min(24,v));if(nr===rate)return;rate=nr;resume()},
    seek(v){clock=max(0,+v||0);render();resume()},
    resize,get time(){return clock},
    destroy(){dead=true;resume();ro?.disconnect();io?.disconnect();document.removeEventListener('visibilitychange',resume);if(!ro)window.removeEventListener('resize',resize);width=height=canvas.width=canvas.height=0}
  }
}
root.SupplementMotion=Object.freeze({frame,cover,mount,presets,anchors,strikes,lights,scenes});
})(globalThis);

