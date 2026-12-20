/* 入夜以后 · LetterMotion. Coordinates refer to a 1086 × 1448 painting.
   Overlay only. Deterministic for the same scene, time and intensity. */
(function(root){
'use strict';
const tau=2*Math.PI,{sin,cos,exp,abs,pow,max,min,floor,round}=Math;
const mod=(n,b)=>n-b*floor(n/b),sat=v=>min(1,max(0,v)),mix=(a,b,x)=>a+(b-a)*x;
function ease(v){v=sat(v);return v*v*(3-2*v)}
const presets={gemini:[.767,.352],bailong:[.68,.235],daycat:[.767,.352],daydragon:[.68,.235],blue:[.765,.375],rose:[.702,.212]};
let s=172351;
const rnd=()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296);
const pool=Array.from({length:2140},()=>[rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd()]);
function frame(key,t,amount,put){
  if(!presets[key]||amount<=0)return;
  const strength=min(1.45,amount);
  function dot(x,y,rx,ry,c,a,angle=0){if(a>.003)put('e',c,sat(a),x,y,rx,ry,angle)}
  function px(x,y,w,h,c,a){put('r',c,sat(a),x,y,w,h)}
  function light(x,y,rx,ry,c,a){if(a>.003)put('g',c,sat(a),x,y,rx,ry)}
  function line(x,y,x2,y2,w,c,a){if(a>.003)put('l',c,sat(a),x,y,x2,y2,w)}
  function arc(x,y,rx,ry,start,end,w,c,a,rotation=0){if(a>.003)put('a',c,sat(a),x,y,rx,ry,start,end,w,rotation)}
  function bez(points,w,c,a){if(a>.003)put('b',c,sat(a),points,w)}
  function mask(points){put('m',points)}
  function circleMask(x,y,rx,ry,rot=0){put('o',x,y,rx,ry,rot)}
  function end(){put('z')}
  const wan='#e5f2ff',gold='#ffd093',ice='#e4ecff';
  function halo(x,y,r,c,a){light(x,y,r,r,c,a)}
  function dust(x,y,w,h,n,colour,opacity,wind){
    for(let i=0;i<n;i++){
      let [u,v,r,hz,f,g]=pool[i+480],q=mod(v-t*(.015+.024*hz),1);
      let a=sin(q*Math.PI)*(.5+.5*sin((f+.45)*t+u*119));
      let dx=mod(u+wind*t+sin(q*9+9*r)*.049,1);
      let size=.21+.86*r*r;
      dot(x+w*dx,y+h*q,size,size,colour,a*opacity*sin(dx*Math.PI))
    }
  }
  function water(x,y,w,h,n,c,alpha,speed){
    for(let i=0;i<n;i++){
      const [u,v,r,g,k,q]=pool[941+i],f=t*(.8+k*1.28)*speed+q*58;
      const X=x+w*(u-.5)+sin(f*.55)*3,Y=y+h*v+1.1*sin(f*.49);
      const a=alpha*pow(.5+.5*sin(f),3)*sin(Math.PI*v)*sin(Math.PI*u);
      const len=(.35+r)*w*.115*(1+sin(f)*.3);
      line(X-len,Y,X+len,Y+.2*sin(f),.28+.9*g,c,a)
    }
  }

  // The bridge carries the same three lights in two eras. Portrait coordinates are in native pixels.
  const time=mod(t,16);
  function train(path,start,period,under){
    let length=[0];
    for(let i=1;i<path.length;i++){
      let v=path[i],u=path[i-1];length.push(length[i-1]+Math.hypot(v[0]-u[0],v[1]-u[1]))
    }
    function at(q){
      let d=sat(q)*length[length.length-1],i=1;
      while(i<length.length-1&&length[i]<d)i++;
      let r=(d-length[i-1])/(length[i]-length[i-1]);
      return [mix(path[i-1][0],path[i][0],r),mix(path[i-1][1],path[i][1],r)]
    }
    for(let j=0;j<4;j++){
      const q=(time-start)/period-.038*j;
      if(q<=0||q>=1)continue;
      let [x,y]=at(q),[xx,yy]=at(q-.027);
      let a=ease(q*9)*ease((1-q)*9)*(under?.77:1);
      const size=under?2.81:1.64+q*1.75,colour=j===3?'#ff9a82':'#ffdf92';
      if(under){y+=sin(3*t+q*7)*1.6;yy+=sin(3*t+q*7)*1.6}
      light(x,y,size*7,size*4,colour,a*.79);
      line(x,y,xx,yy,size*1.09,'#fff4c4',a);
      dot(x,y,size*1.4,size,'#fffbe8',a);
      if(under)for(let k=1;k<6;k++){
        let l=7*sin(t*4+k*3);
        line(x-9+l,y+k*4,x+5+l,y+k*4,.9,'#ffcf7b',a*(1-.17*k))
      }
    }
  }



  // Time is shared between the two pictures. The city, letter, school and submerged track answer in sequence.
  if(key==='gemini'){
    const gl=exp(-(((time-5.42)/.93)**2)),d=sin(1.33*t);
    mask([26,504,165,31,650,105,909,164,813,180,739,306,771,398,701,463,566,448,427,531,182,529]);
    // Milky Way. Keep most of the sky absolutely still, brighten just a few points.
    for(let j=0;j<65;j++){
      let [u,v,f,r,h,k]=pool[j+91],x=106+u*677,y=448-u*339+(v-.5)*257;
      let a=(.5+.5*cos(t*(.4+f*1.32)+41*h))**6;
      let size=.48+1.04*k;
      dot(x,y,size,size,ice,a*.69);if(r>.62)halo(x,y,5+2*r,'#74abff',a*.45)
    }
    for(const [x,y] of [[380,228],[531,107],[614,324],[571,396],[335,115],[411,145],[142,358]]){
      let a=(.5+.5*sin(1.45*t+y))**10;
      halo(x,y,11,'#a4c9ff',.37*a);line(x-4,y,x+4,y,.8,wan,.75*a);line(x,y-6,x,y+6,.9,wan,.84*a)
    }
    if(time>1.36&&time<2.96){
      let p=(time-1.36)/1.6,x=669-279*p,y=173+182*p;
      for(let j=0;j<28;j++){
        let a=sin(p*Math.PI)**1.1*(1-j/28)**2;
        line(x+j*4.9,y-j*3.19,x+(j+1)*4.9,y-(j+1)*3.19,1.25,'#c4edff',a*.83)
      }
      halo(x,y,7,'#bfefff',sin(p*Math.PI)*.72)
    }
    end();
    // Lunar causeway, then amber windows under a mist bank.
    water(225,552,115,76,110,'#b3e5ff',.93,1.17);
    water(388,584,114,58,54,'#ffc788',.53,.85);
    mask([0,666,278,651,343,706,311,772,247,823,0,843]);
    for(let j=0;j<10;j++){
      let [u,v,h]=pool[j+871],p=mod(u+t*(.016+.015*h),1);
      light(482*p-69,675+151*v,82,27,'#94aeec',sin(Math.PI*p)*.098)
    }
    end();
    for(let i=0;i<20;i++){
      let u=i/19,x=93+106*u,y=722-24*u;
      let a=exp(-(((time-1.12-3.04*(1-u))/.49)**2));
      light(x,y,12,8,'#ff9e4f',.58*a);
      line(x,y,x+3.64,y-.9,4,'#fff9c6',.92*a)
    }
    const chime=(.5+.5*sin(t*1.72+.42*sin(t*.65)))**10;
    halo(183,101,18,'#ffcb7e',.68*chime);
    line(172,106,194,96,.85,'#ffe6ac',chime);
    arc(227,122,52,43,1.04,2.9,1.06,wan,chime*.9);
    halo(263,455,40,'#ffc660',gl*.47);
    line(247,453,278,445,1.8,'#fff6be',gl*.92);
    for(let i=0;i<19;i++){
      let [u,v,r,h]=pool[i+107],q=mod(v+t*(.17+.04*h),1);
      const x=275+q*125,y=459+q*(34+18*(r-.5));
      halo(x,y,2+2*u,'#ffca74',sin(Math.PI*q)*(.25+.67*gl))
    }
    halo(856,355,8,'#ffb268',.22*gl);
    halo(899,295,18,'#e8f6ff',.28*chime);
    water(147,863,207,56,109,'#ffd08d',.72,1.13);
    water(178,1262,275,164,103,'#ffa951',.68,.85);
    water(606,1274,179,157,101,'#d7e7ff',.54,.95);
    const age=mod(t-2.5,8);
    if(age<1.84){
      const q=sat(age/1.84);dot(108,919+7*q,1+2.55*q,2+3.59*q,'#edefff',.72*q)
    }else if(age<2.25){
      const q=(age-1.84)/.41,y=926+462*q*q;
      dot(108,y,2.5,4.2+3*q,'#ffdc97',.83);line(108,y-1,108,y-11,.9,wan,.63)
    }else if(age<5.6){
      const q=(age-2.25)/3.35;
      for(let r of [1,.7])arc(108,1388,1+147*q*r,1+q*13*r,.06,tau+.06,1.3,'#ffcd86',.86*(1-q)**1.9)
    }
    return
  }
  if(key==='bailong'){
    const warm=exp(-(((time-6.76)/1.12)**2));
    // A moving caustic on the wave surface, without crossing the open crescent.
    for(let j=0;j<95;j++){
      const [u,v,h,f,k]=pool[219+j],x=u*1086,y=11+142*sin(u*Math.PI)+51*(v-.5),dx=(19+h*71);
      const z=sin(t*(.84+f)+k*22),a=(.5+.5*z)**3;
      bez([x,y,x+dx*.35,y+9*z,x+dx*.68,y-6*z,x+dx,y-7+11*z],.63+1.8*f, k>.57?'#bbcfff':'#95bfff',.65*a)
    }
    mask([650,191,914,153,955,215,836,423,642,416,605,343]);
    for(let j=0;j<7;j++){
      let [u,v,h,r]=pool[640+j],x=760+119*u,off=68*sin(t*.47+h*3)+u*74-132;
      bez([x,148,x+off*.58,286,x+off*.76,330,x+off,426,x+off+13+v*29,426,x+off*.64,280,x+12,148],0,'#b1d6ff',.026+.016*sin(t*1.1+7*h))
    }
    end();
    light(834,251,86,57,'#ffbf58',.36*warm+.05);
    line(789,258,887,221,1.6,'#ffffd1',.81*warm);
    halo(809,288,34,'#ffdf9d',.38*warm);
    light(550,418,21,17,'#ffaf60',.22*warm);
    light(941,251,44,25,'#63eaff',.14+.118*cos(t*2));
    for(let i=0;i<5;i++){
      let q=t*1.79+i*.76;
      bez([978,255+i*3,1002,279+11*sin(q),1037,221+13*cos(q),1075,228+i*12+15*sin(q-1.9)],.82,'#8feaff',.22+.13*sin(q))
    }
    // Each individual silver-blue fish follows one of four curved sections of the school.
    const curves=[[1113,459,1011,542,852,609,772,711],[772,711,686,803,825,781,901,805],
      [901,805,1005,831,936,889,815,916],[815,916,714,940,658,941,611,1020]];
    function at(q){
      const z=q<.42?q/.42:q<.626?1+(q-.42)/.206:q<.83?2+(q-.626)/.204:3+(q-.83)/.17;
      const k=min(3,floor(z)),p=z-k,b=1-p,v=curves[k];
      const c=i=>b**3*v[i]+3*b*b*p*v[i+2]+3*b*p*p*v[i+4]+p**3*v[i+6];
      return [c(0),c(1)]
    }
    const front=(time-7.1)/5.04;
    for(let i=0;i<192*strength;i++){
      const [u,v,r,h,k,f,g]=pool[125+i],q=mod(u+t*(.031+.019*f),1);
      const [x,y]=at(q),[x2,y2]=at(q+.001);
      const angle=Math.atan2(y2-y,x2-x);
      const spread=125*(1-q)**4+22*(1-q)+5;
      const lateral=(v+h-1)*spread+3.6*sin(t*2.1+k*38);
      const X=x-sin(angle)*lateral,Y=y+cos(angle)*lateral;
      const pulse=exp(-(((q-front)/.092)**2)),twinkle=(.5+.5*sin(t*(1.41+g)+h*48))**4;
      const a=(.19+.44*twinkle+.37*pulse)*ease(q*16)*ease((1-q)*8);
      const len=(.63+5.1*(1-q)**2)*(.63+r);
      if(a>.068){
        dot(X,Y,len,.43+len*.155,'#a7e4ff',a,angle);
        if(pulse>.09||twinkle>.49)halo(X,Y,2.15+len*1.82,'#438fff',a*.59);
        if(len>2.95){
          let tx=X-cos(angle)*len,ty=Y-sin(angle)*len;
          const steer=angle+.27*sin(t*9+h*26);
          for(let d of [-.51,.51])line(tx,ty,tx-.47*len*cos(steer+d),ty-.47*len*sin(steer+d),.89,'#61d9ff',a)
        }
      }
    }
    for(let i=0;i<12;i++){
      let x=875+5.12*i,y=1029-1.31*i,a=exp(-(((time-12.04-.159*(11-i))/.54)**2));
      light(x,y,15,8,'#fb7544',a*.95);
      dot(x,y,1.8,1.5,'#fff2cd',.92*a)
    }
    for(let i=0;i<28*strength;i++){
      let [u,v,h,r,w,p]=pool[399+i],q=mod(v+t*(.057+.074*p),1);
      let x=i<10?623+u*95+q*23:499+u*187+q*95;
      let y=i<10?464-264*q:1143-427*q;
      x+=sin(12*q+11*r)*8;
      const a=sin(q*Math.PI)**1.16,R=1.39+6.8*h**4;
      if(i>=10&&x<667&&y<942)continue;
      arc(x,y,R,R*.98,.08,tau+.08,.74,ice,a*.54);
      arc(x,y,R*.88,R*.91,3.54,5.22,.48+R*.125,'#e3fcff',.89*a);
      dot(x-.29*R,y-.72*R,.5+.18*R,.4+.1*R,'#fff9fa',a)
    }
    for(let j=0;j<44;j++){
      const [u,v,h,k]=pool[552+j],x=106+829*u;
      const y=1317+69*sin(5.6*u-.11)+v*57-23;
      const a=(.5+.5*cos(t*1.68-u*10+v*1.19))**7;
      halo(x,y,6+9*h,'#7dbeff',a*.39);
      arc(x,y,6+8*k,9,1.17,2.51,1.38,'#d9edff',.82*a)
    }
    return
  }
  if(key==='daycat'){
    const flash=exp(-(((time-5.52)/1.17)**2));
    // Gliding reflections in the glazed edge of the open window.
    mask([0,0,171,0,0,530]);
    for(let i=0;i<31*strength;i++){
      const [u,v,r,h,p]=pool[i+183],q=mod(t/(8+11*h)+u,1),a=sin(Math.PI*q);
      const y=-28+580*v+139*ease(q),x=179*r-35*q;
      const R=1.1+p*2.85;
      line(x,y,x+10*q,y-34*q,1.3,'#b5dfff',.57*a);
      dot(x,y,R,R*1.85,'#0c41ad',.6*a,.31);
      arc(x,y,R,R*1.88,-.12,3,.99,'#f2fcff',.95*a,.31);
      dot(x-.6,y+R,R*.44,R*.44,'#ffffff',a)
    }
    end();
    // A glint on the wind bell and the flutter of fine threads along the vermilion streamer.
    let chime=(.5+.5*cos(t*1.79+.65*sin(.71*t)))**9;
    halo(182,106,35,'#ffdb86',.47*chime);
    arc(227,122,51,44,3.4,4.4,.94,'#fff6be',chime);
    line(173,113,193,96,1.65,'#fffada',chime);
    for(let j=0;j<4;j++){
      let q=sin(2.38*t+j*.7);
      bez([229+j*4,195,239,223+6*q,272,282-8*q,309+j*7,272+8*q],1.17,'#ffca93',.43+.16*q)
    }
    // Sunlight travels across the windows of the red carriage, then into the bay.
    mask([0,324,392,313,421,482,376,611,215,847,0,871]);
    let a=.48+.34*sin(.88*t)+.12*cos(2.31*t);
    light(81,482,158,122,'#ffedb3',a*.34);
    for(let k=0;k<10;k++){
      let x=76+k*7, y=482+sin(k)*6, offset=53+k*12+16*cos(.43*t+.21*k);
      bez([x,y,x+32,532,x+offset,613,x+offset+90,697,x+offset+93,697,x+32,541,x+8,y],0,'#fff2b5',.035+.024*sin(t+.6*k))
    }
    water(212,592,165,65,81,'#fff6cb',.86,.84);
    let q=sat((time-.98)/4.4);
    for(let j=0;j<22;j++){
      let v=j/21,h=pow(sat(1-abs(1-v-q)*6.6),2)*sin(q*Math.PI);
      let x=68.5+136*v, y=727.8-28.5*v;
      line(x,y,x+4.1,y-.75,4,'#fffbea',h);
      light(x,y,13,9,'#ffd87b',.93*h)
    }
    for(let i=0;i<11;i++){
      let [u,v,f,h]=pool[50+i],q=mod(u+t*(.012+v*.015),1);
      light(478*q-54,648+h*160+sin(q*5)*8,79,21,'#d2ecff',.12*sin(q*Math.PI))
    }
    light(257,456,56,32,'#ffdf89',.65*flash);
    line(246,453,278,444,2.1,'#ffffe9',flash);
    for(let j=0;j<27;j++){
      let [u,v,h,r]=pool[612+j],p=mod(u+t*(.11+.07*h),1);
      const xx=280+122*p,yy=461+24*p+17*(v-.5)*p;
      halo(xx,yy,1.7+r*2.6,'#fff5cd',sin(p*Math.PI)*(.35+.6*flash))
    }
    end();
    const n=(.5+.5*cos(t*1.2))**7;
    light(899,295,26,22,'#fff1bd',.48*n);
    light(856,356,9,7,'#fff2af',.25*flash);
    water(195,862,113,55,76,'#fff1b5',.87,.95);
    water(205,1310,371,139,141,'#fff3c5',.71,.7);
    water(817,1251,416,204,130,'#cfebff',.52,.69);
    for(let i=0;i<4;i++){
      let p=mod(t*.184+i*.25,1);
      arc(108,1371,7+102*p,1+12*p,0,tau,1.16,'#fff7db',.63*(1-p));
    }
    let drop=mod(t*.184+.8,1);
    if(drop<.2){
      let yy=919+452*(drop/.2)**2;
      dot(108,yy,1.83,2.6+24*drop,'#ffeabe',.91);
      halo(108,yy-1,7,'#ffeabe',.48)
    }
    return
  }
  if(key==='daydragon'){
    // Broken wave highlights, broad moving rays and a narrow flight of bubbles.
    mask([0,0,1086,0,1086,224,961,198,801,212,628,218,558,190,375,179,0,86]);
    water(639,0,938,205,246,'#ffffea',.81,.91);
    water(842,78,494,142,139,'#fff4c3',.82,.79);
    light(846,128,158,106,'#fff1bf',.21+.116*sin(1.39*t));
    for(let i=0;i<22;i++){
      let [u,v,p,h]=pool[238+i],x=u*1110,y=10+166*v,q=sin(t*1.45+p*10);
      bez([x-23,y-8*q,x-12,y+12*q,x+7,y-11*q,x+11+40*h,y+3*q],.88+2*h,'#fff8e1',.27+.26*q)
    }
    end();
    mask([619,200,1086,174,1086,1057,791,915,684,777,737,505,855,360,812,321,705,493,602,527,636,399]);
    for(let i=0;i<13;i++){
      let [u,v,p,r]=pool[301+i],x=681+285*u,w=21+v*75,y=145+36*r,dx=505*(u-.515)+45*sin(.56*t+4*p);
      const pulse=.48+.5*sin(t*.84+6*v);
      bez([x,y,x+dx*.2,387,x+dx*.86,763,x+dx,991,x+dx+w,991,x+dx*.57,524,x+w*.23,y],0,'#b4f8ff',.014+.028*pulse)
    }
    water(927,403,322,268,95,'#6efaff',.55,.78);
    end();
    let delivery=exp(-(((time-6.9)/1.26)**2));
    light(843,248,69,44,'#ffe7a1',.14+.48*delivery);
    line(786,260,891,222,2,'#fffdcf',delivery);
    halo(803,287,25,'#ffe0a0',.39*delivery);
    halo(532,409,9,'#fff2c6',.42*delivery);
    let p0=sat((time-8.5)/4.35);
    for(let j=0;j<11;j++){
      let x=875+j*5.6,y=1029-j*1.38;
      const a=sat(1-abs(p0+j*.1-1)*4.5)*sin(Math.PI*p0);
      light(x,y,16,9,'#ffa54d',a*.92);
      dot(x,y,2.1,1.62,'#ffebb6',a)
    }
    for(let i=0;i<53*strength;i++){
      const [u,v,h,p,w,g]=pool[201+i],q=mod(v+t*(.039+.071*p),1);
      let x,y;
      if(i<11){x=621+q*107+37*h+sin(15*q+h*5)*12;y=449-271*q}
      else if(i<24){x=446+u*270+.18*104*q+9*sin(12*q+p*5);y=1143-298*q}
      else{x=823+218*u+sin(14*q+h*4)*11-133*q*q+43*p;y=1187-982*q}
      const a=sin(q*Math.PI)**.88,r=(1.15+7.4*h**3)*(.69+.49*q);
      if((x>699&&x<858&&y<499)||(x>883&&y<371))continue;
      dot(x,y,r,r,'#0b6eb7',a*.23);
      arc(x,y,r,r*.98,.09,tau+.09,.5+r*.047,'#a5ebff',a*.77);
      arc(x,y,r*.84,r*.83,3.5,5.38,.42+r*.13,'#fff9f9',a*.97);
      dot(x-r*.24,y-r*.61,.38+r*.14,.34+r*.11,'#fffddb',a)
    }
    for(let i=0;i<5;i++){
      let a=t*1.22+i*1.64;
      bez([319,291+23*i,166,129+71*i+sin(a)*17,87,491-56*i+19*sin(a-1),-17,230+i*33+28*cos(a)],1,'#ffe0f8',.19+.13*sin(a))
    }
    for(let i=0;i<4;i++){
      let q=mod(t*.125+i*.25,1),a=sin(Math.PI*q)**3;
      let x=83+816*q,y=1298+85*sin(5.44*q-.6);
      light(x,y,67,23,'#ffefba',.41*a);
      for(let j=0;j<8;j++){
        const [u,v,h]=pool[j+38];
        arc(x+73*u-37,y+36*v-21,6+11*h,9,1,2.4,1.5,'#ffe6d3',a*.65)
      }
    }
    return
  }

  if(key==='blue'){
    // Glass only. Neither the frames, the sleeve nor the silhouette takes rain.
    function glass(){
      for(let i=0;i<450*strength;i++){
        const [u,v,r,h,f,z,p]=pool[i];
        const speed=313+206*h+331*z*z;
        let y=mod(v*885+t*speed,885)-41,x=mod(1012*u-t*speed*.116+4*sin(t*.7+h),1012)-16;
        const l=9+40*z*r;
        line(x,y,x+.116*l,y-l,.6+z*.76,'#a7d1ff',(.09+.19*z)*(.4+.6*p))
      }
      for(let i=0;i<81*strength;i++){
        const [u,v,r,h,f,z,p]=pool[800+i],L=6+8*h,q=mod(v+t/L,1);
        let age=ease((q-.13)/.83);
        let y=mod(floor(v+t/L)*147+u*844,855)-49+age*(46+137*h);
        let x=955*p-8*age+sin(q*15+u*80)*1.45;
        let a=sin(Math.PI*q)**.66,R=(1.45+2.1*r)*(.85+q*.48);
        let y0=y-min(age*110,13+68*z);
        bez([x,y,x-1.2,y-11,x+2.7,y0+6,x+(y-y0)*.055,y0],.67+1.44*h,'#b4dcff',.23*a);
        dot(x,y,R,R*(1.31+.54*age),'#00122d',.5*a);
        arc(x,y,R,R*1.38,-.28,2.98,1.11,'#b2e2ff',.72*a);
        dot(x+.4*R,y+R,R*.49,R*.36,'#dbfaff',a*.93);
      }
    }
    const panes=[[0,0,947,0,947,130,0,130],[0,158,248,158,248,805,0,805],
      [281,159,574,159,574,459,526,465,459,495,413,603,365,641,307,747,281,779],
      [603,158,929,158,929,179,855,190,823,223,758,212,786,276,770,310,782,364,786,392,841,429,736,480,603,468]];
    // Generate drops once. Clip with one multi-contour path using zero-width connecting seams.
    for(let i=0;i<panes.length;i++){
      let P=panes[i];if(!i)P=[0,0,249,0,249,129,0,129,0,0,282,0,571,0,571,129,282,129,282,0,602,0,948,0,948,129,602,129,602,0];
      if(i===0){var shape=P.concat(P.slice(0,2));continue}
      shape=shape.concat(P,P.slice(0,2),[0,0])
    }
    mask(shape);
    light(386,239,178,145,'#7faeff',.055+.042*sin(.73*t));
    for(let [x,y] of [[321,444],[388,403],[660,365],[108,544],[148,528],[337,569]]){
      let b=(.5+.5*sin(t*2+x*.29))**5;
      halo(x,y,12,'#ec477e',.65*b);dot(x,y,2.38,1.61,'#ffcfda',b)
    }
    train([[49,570],[103,576],[156,582],[199,591],[221,599],[224,605],[219,612],[201,623],[156,635],[92,650],[4,671],[-28,682]],.25,5.08,false);
    glass();
    let wake=exp(-(((time-5.65)/1.16)**2));
    light(102,421,56,34,'#ffbc3c',.16+.42*wake+.04*sin(t*2));
    line(80,418,114,411,1.8,'#fff2bc',.7*wake);
    for(let i=0;i<20;i++){
      let [u,v,h]=pool[i+134],q=mod(t*.26+u,1);
      halo(116+102*q,429+q*13+9*(v-.5),1.1+2*h,'#fcdfac',sin(q*Math.PI)*(.37+.31*wake))
    }
    end();
    water(349,857,217,29,59,'#a6d4ff',.58,.7);
    let shine=(.5+.5*cos(.87*t+1.4))**10;
    halo(899,296,18,'#ffe3b3',.48*shine);
    line(901,285,898,306,1,'#fffbde',.84*shine);
    light(854,355,11,10,'#f7b953',.13+.22*wake);
    light(357,1290,49,12,'#7f98ff',.13+.08*sin(t*.67));
    return
  }
  if(key==='rose'){
    mask([727,612,1086,612,1086,1448,68,1448,370,1341,398,1291,361,1231,293,1197,231,1161,493,1126,601,1108,788,1067,758,1029,662,993,705,834]);
    water(1008,607,165,236,162,'#ffdf9c',.88,1);
    water(947,850,320,502,219,'#9edffc',.45,1);
    water(605,1116,402,269,159,'#ffb690',.45,.79);
    train([[1106,936],[1056,910],[981,893],[924,880],[851,871],[762,863],[696,860]],7.52,4.79,true);
    for(let [x,y,c] of [[899,1303,'#58e6ff'],[849,994,'#5ecaff'],[985,1050,'#fd5e82'],[776,962,'#fd8880'],[924,1214,'#ffdc8b'],[873,1044,'#f7da96']]){
      const a=(.5+.5*sin(2*t+x))**4;
      light(x,y,19,30,c,a*.39);
      for(let i=0;i<7;i++){
        let z=3*sin(i*2+t*3),Y=y+12-i*7;
        line(x-6+z,Y,x+2+z,Y,1.3,c,a*.6)
      }
    }
    end();
    for(let j=0;j<2;j++){
      for(let i=0;i<4;i++){
        let p=mod(i*.25+t/(j?8.6:7.4),1),a=sin(Math.PI*p)**1.5;
        let x=j?281:682,y=j?1304:1062,r=97+p*(j?347:249),h=r*(j?.218:.163);
        arc(x,y,r,h,-.88,1.16,1.75,'#ffdb8f',a*.68);
        arc(x,y,r*.99,h*.9,-.37,.8,1.24,'#fffce8',a*.56);
        for(let k=0;k<8;k++){
          let phase=k*.22-.8;
          let f=(.5+.5*cos(k*8.5+t*3.2))**5;
          light(x+r*cos(phase),y+h*sin(phase),9,3,'#fff4b2',a*f*.93)
        }
      }
    }
    let catchLight=exp(-(((time-7.08)/1.56)**2));
    light(872,345,86,48,'#ffc24b',.09+.55*catchLight);
    line(818,354,923,319,1.3,'#fffde3',.3+.53*catchLight);
    light(797,423,69,28,'#ffc690',.35*catchLight);
    halo(545,325,9,'#ffc4bb',.38*catchLight);
    // Single strands catch stray light, keeping the painted face, ears and horns still.
    for(let i=0;i<7;i++){
      const [u,v,w,r]=pool[171+i],p=t*1.37+3*u;
      bez([349,232+92*u,200,246+114*v+10*sin(p),104,106+203*v+16*sin(p-.8),-12,92+312*r+23*sin(p-2.3)],.74+.73*w,'#fff0eb',.24+.12*sin(p))
    }
    let glint=(.5+.5*cos(1.24*t))**12;
    halo(727,465,15,'#ffecba',.69*glint);
    light(1002,501,93,85,'#ffca8c',.155+.07*sin(.75*t))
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
  let key=options.scene||'gemini',pos=options.position,rate=options.fps||18,amount=options.amount??1;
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
      frame(key,clock,amount,paint);
      if(typeof options.afterFrame==='function'){
        ctx.setTransform(z,0,0,z,x,y);ctx.globalAlpha=1;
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
root.LetterMotion=Object.freeze({frame,cover,mount,presets});
})(globalThis);
