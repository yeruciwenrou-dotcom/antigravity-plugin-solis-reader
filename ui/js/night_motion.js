/* 入夜以后 · NightMotion. Coordinates refer to a 450 × 600 painting.
   Overlay only. Deterministic for the same scene, time and intensity. */
(function(root){
'use strict';
const tau=2*Math.PI,{sin,cos,exp,abs,pow,max,min,floor,round}=Math;
const mod=(n,b)=>n-b*floor(n/b),sat=v=>min(1,max(0,v)),mix=(a,b,x)=>a+(b-a)*x;
function ease(v){v=sat(v);return v*v*(3-2*v)}
const presets={
  pixel:[.345,.602],train:[.045,.38],salt:[.585,.277],rain:[.48,.56],
  koi:[.47,.492],fireplace:[.115,.59],vinyl:[.19,.57],mirror:[.667,.365]
};
let s=172351;
const rnd=()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296);
const pool=Array.from({length:6400},()=>[rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd(),rnd()]);
function frame(key,t,amount,put){
  if(!presets[key]||amount<=0)return;
  const strength=min(2.8,amount);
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
  if(key==='pixel'||key==='train'){
    const pixel=key==='pixel';
    if(!pixel){
      // Mask the inside of the sash. Printed flakes over the sea move faster as they approach the carriage.
      mask([0,0,350,0,390,15,412,32,421,54,423,91,423,490,417,514,395,535,344,548,42,589,0,589]);
      light(355,191,47,44,'#ffc477',.115+.055*sin(t*1.75)+.02*sin(t*5.1));
      water(325,292,198,82,94,'#bcd5f5',.33,.66);
      for(let i=0;i<9;i++){
        let v=mod(t*.18+i/9,1);
        light(111-47*sin(v*2.18),336+v*v*131,23,4+v*6,'#ffdb9e',.19*sin(v*Math.PI))
      }
    }else{
      let lamp=.56+.07*sin(2.4*t)+.043*sin(6.7*t);
      halo(185,306,37,'#ffbb5b',lamp);halo(93,288,18,'#ffc061',lamp*.6);
      halo(108,331,14,'#ff682c',.27+.12*sin(8*t)+.09*cos(14.4*t));
      let red=ease((sin(t*2.42)+.34)*2.8);
      halo(407,403,13,'#ff3235',.55*red);
      px(405,400,4,4,'#fff1b4',.88*red);
      // A brief puff of the cat's breath in the cold air.
      let breath=mod(t*.245,1);
      if(breath<.4){
        let q=breath/.4;
        px(118+round(q*6),377-round(q*10),2+round(q*4),2+round(q*2),'#ffeaca',.43*sin(q*Math.PI))
      }
    }
    // Snow is advected by a common gust field, with four velocity and focus ranges.
    const heavyScale=strength>1?1+(strength-1)*1.72:strength;
    const gust=(12*sin(t*.76)+9*sin(.315*t+.7)+2.3*sin(t*1.52))*(1+max(0,strength-1)*.45);
    const density=pixel?[740,480,340,98]:[680,410,220,64],size=pixel?[1.15,2.13,3.39,5.9]:[.96,1.72,2.94,5.55];
    const base=[0,2350,4150,5650],speed=[15,32,64,110];
    for(let z=0;z<4;z++){
      if(z===0)mask(pixel?[0,0,450,0,450,290,401,288,379,241,180,282,149,305,113,246,0,229]:
                 [0,0,446,0,446,377,331,402,216,368,154,306,68,264,0,198]);
      if(z===1&&pixel)mask([0,0,450,0,450,426,387,400,389,253,354,245,195,266,145,293,142,373,0,415]);
      let target=density[z]*(.16+.84*heavyScale);
      for(let i=0;i<min(target,[2320,1780,1480,580][z]);i++){
        const [u,v,r,l,f,h,k,p]=pool[base[z]+i],V=speed[z]*(.68+.72*f);
        const y=mod(v*638+V*t+2.8*sin(6*u+t*(.48+p)),638)-19;
        const dx=-V*(pixel?.15+.13*r:.64+.45*r);
        const x=mod(u*494+t*dx+(z+.65)*(gust*.59+sin(t*(.7+.67*l)+h*58)*3.9+sin(y*.029+v*23)*1.6),494)-22;
        const v0=.5+.5*sin(h*35+t*(1.3+p*1.4));
        const R=size[z]*(.53+.63*r)*(.86+.2*v0);
        const A=(pixel?[.58,.79,1,.75]:[.4,.66,.9,.61])[z]*(.44+.56*k)*(.69+.31*v0)*min(1,.52+strength*.55)*sat(target-i);
        const lit=pixel&&((x-184)**2+(y-305)**2<2500||(x-101)**2+(y-342)**2<2350);
        const color=lit?'#fff0bf':pixel?(p>.72?'#b8caff':'#f4f1ff'):(p>.66?'#bbd1e8':'#fffbeb');
        if(pixel){
          const step=z>=2?1.5:1, X=step*round(x/step),Y=step*round(y/step),b=max(1,round(R/step))*step;
          if(z===3){
            px(X-step,Y-step,b+2*step,b+2*step,color,A*.19);
            px(X-step,Y,b+step*2,b,color,A*.28);
            px(X,Y-step,b,b+step*2,color,A*.28)
          }
          px(X,Y,b,b,color,A)
        }else{
          if(z===3)light(x,y,R*1.86,R*1.86,color,A*.48);
          dot(x,y,R*.48,R*(.78+.6*l),color,A,.84*sin(t+f*5)*.34+.79)
        }
      }
      if(!z||(z===1&&pixel))end();
    }
    if(!pixel)end();
    return;
  }
  if(key==='rain'||key==='koi'){
    const quay=key==='rain',rainColor=quay?'#cbe2e5':'#d7f2ff';
    if(quay){
      mask([0,118,21,122,40,91,103,72,176,39,296,0,450,0,450,600,0,600]);
      water(292,280,82,245,162,'#ffca77',.72,.93);
      water(293,283,170,166,94,'#ffd296',.53,.81);
      light(295,272,28,13,'#ffc369',.15+.055*sin(t*.92));
      for(let i=0;i<7;i++){
        const f=mod(t*.011+i/7,1);
        light(586*f-68,195+41*sin(i*13.7+f*6)-76*f,120,23,'#bbd4de',.068*sin(Math.PI*f))
      }
    }else{
      water(149,354,74,105,69,'#eeae4a',.54,1);
      water(291,307,84,100,60,'#ff5733',.36,1.5);
      // The moving light follows the back of the fish and is interrupted by the stripes.
      const caustics=[[47,79],[139,67],[219,62],[263,74],[304,96],[329,125],[311,184],[279,207],[253,247],[225,277]];
      for(let i=0;i<caustics.length;i++){
        const [x,y]=caustics[i],q=mod(t*.158-i*.082,1),gl=pow(sin(q*Math.PI),12);
        light(x,y,31,18,'#ffb239',.32*gl);
        for(let j=0;j<11;j++){
          const [u,v,h,l]=pool[i*11+j];
          arc(x-19+32*u,y-11+22*v,1.4+h*3,1.1+l*2,.35,2.56,.6,'#fff6bb',gl*.75*(.5+.5*sin(t*3.5+v*25)),i*.26-1.8)
        }
      }
      // Surface current: individual articulated contour filaments in the long, transparent fins.
      for(let i=0;i<10;i++){
        const [u,r]=pool[i],v=t*1.37+u*1.9;
        bez([250,154+25*u,166,70+47*r+5*sin(v),102,87+57*u+6*sin(v-1),29+34*r,158+86*u+10*sin(v-2)],.32+.55*r,'#ffb36d',.16+.1*sin(v))
      }
      light(224,281,16,9,'#ffbf41',.3+.15*sin(2.7*t));
    }
    // Underside of bridge, egret, bollard & umbrella are kept dry. Ellipses flatten with distance.
    for(let i=0;i<(quay?50:38)*strength;i++){
      const [u,v,r,f,k,h,g]=pool[i+425],time=t/(1.07+.92*g),q=mod(f+time,1),loop=floor(f+time);
      const x=5+441*mod(u+loop*.618,1);
      let y=quay?292+298*v:7+580*v;
      if(quay?((x>156&&x<229&&y<489)||(x>200&&y<476&&abs(y-400-(x-200)*.278)<8)):
        ((x-161)**2+(y-314)**2<1760||((x-239)**2+(y-254)**2<1450)))continue;
      const scale=quay?.15+.86*(y-281)/315:.9;
      const radius=(5+19*h)*scale*pow(q,.63);
      const a=pow(1-q,1.43)*(.42+.45*k);
      const c=quay&&abs(x-300)<35?'#ffe6a9':rainColor;
      for(let b=0;b<2;b++){
        const xx=radius*(1-.44*b);
        if(xx<.3)continue;
        arc(x,y,xx,xx*(quay?.22:.54),.42+r,4.7+r,.39+.31*h,c,a*(b?.48:.83));
        arc(x,y,xx,xx*(quay?.22:.54),5.8+r,6.55+r,.62,c,a*.56)
      }
      if(q<.12)line(x,y,x+.45,y-17*q-1.3,.86,'#e4faff',a)
    }
    if(quay){
      for(let i=0;i<4;i++){
        const f=mod(t*.63+i*.25,1);
        const y=118+291*min(1,(f/.84)**2),x=21+1.65*sin(f*6);
        if(f<.84){dot(x,y,1,1+4*f,'#e6ffff',.72);line(x,y,x,y-6*f,.6,wan,.55)}
        else arc(x,410,(f-.84)*85,(f-.84)*15,0,tau,.72,wan,(1-f)*3.1)
      }
    }
    for(let i=0;i<(quay?615:145)*strength;i++){
      const [u,v,r,f,h,p]=pool[i],z=p*p,V=(quay?172:280)+285*z+60*f;
      const y=mod(650*v+t*V,650)-25,x=mod(490*u-t*V*.093+4*sin(.85*t+f),490)-20;
      if(quay&&z<.62&&(y>292+240*z||x>167&&x<223&&y>280))continue;
      let L=(5+17*z)*(.4+r*.7);
      line(x,y,x+.093*L,y-L,.31+.56*z,rainColor,(.054+.133*z)*(.49+.66*h)*(quay?1:.8))
    }
    if(quay)end();return
  }
  if(key==='fireplace'){
    const b=.53+.11*sin(5.41*t)+.082*cos(10.5*t)+.062*sin(13.32*t)+.044*sin(22*t);
    light(181,357,91,73,'#ff6517',b*.67);
    light(244,324,30,16,'#ffa450',b*.42);
    light(254,281,12,18,'#ff9440',b*.40);
    light(159,240,86,99,'#ff7932',b*.145);
    water(176,402,80,46,62,'#ffb363',.65,2.4);
    water(260,478,74,41,45,'#ffb269',.42,1.85);
    water(387,262,160,29,73,'#d7e2e7',.4,.75);
    for(let i=0;i<15;i++){
      const [u,v,r,f]=pool[221+i],q=mod(t*(.15+.085*v)+u,1);
      let x=176+q*(42+28*(v-.5))+sin(9*q+f*7)*11*q;
      light(x,341-170*q,7+26*q,17+26*q,'#b8af9b',.048*sin(Math.PI*q))
    }
    for(let i=0;i<12;i++){
      const [u,v,r,f]=pool[i+832],x=182+36*(u-.5),y=369-6*f,phase=mod(t*(1+v*.91)+r,1),pulse=sin(phase*Math.PI);
      const h=(15+28*v+10*b)*(1-abs(u-.5))*(.3+pulse*.83);
      const d=6*sin(7*t+v*10)+3*cos(4.7*t);
      const w=(2+4*r)*pulse;
      bez([x-w,y,x-2*w+d,y-h*.4,x+w-d,y-h*.52,x+d,y-h,
        x+.25*d,y-.43*h,x+w*2,y-.56*h,x+w,y,
        x,y+w,x-w,y+.19*w,x-w,y],0,i%3?'#ff9f2f':'#ff580c',.4*pulse);
      light(x+d*.28,y-h*.32,w*1.32,h*.48,'#fff6ac',pulse*.65)
    }
    light(181,361,25,18,'#fff2aa',.38+.38*b);
    for(let i=0;i<41*strength;i++){
      let [u,v,r,g,h,f,k]=pool[i+161],life=2+3.6*g,q=mod(v+t/life,1),a=sin(Math.PI*q)**.6;
      let x=163+38*u+q*(16+29*g)+sin(11*q+7*k)*q*14+sin(23*q+6*f)*4;
      let y=367-(90+104*h)*(q*1.63-q*q*.63);
      if(f<.42&&q>.44) a*=sat((.63-q)*6);
      a*=.66+.34*sin(t*5+f*19);
      const dx=(.6+cos(11*q+7*k)*1.4)*r;
      line(x,y,x-dx,y+(1-q)*(1+4*k),.44+.95*r,q>.35?'#ff8a34':'#ffe9a2',a);
      halo(x,y,2+1.8*r,'#ff6e18',.48*a)
    }
    return
  }
  if(key==='vinyl'){
    const spin=t*tau*(100/180);
    // A round, grooved disc at 33 1/3 rpm in perspective. The arm and spindle are fixed.
    circleMask(102,392,160,73);
    for(let i=0;i<76;i++){
      const [u,v,r,g,p]=pool[310+i],phi=v*tau+spin,rad=57+u*100;
      const x=102+rad*cos(phi),y=389+rad*.463*sin(phi);
      if(x<204&&y>288+x*.39-16&&y<306+x*.39)continue;
      arc(102,389,rad,.463*rad,phi,phi+.025+.12*r,.26+p*.54,g<.31?'#bfe8f4':'#ffe8c0',.05+.24*(.5+.5*cos(phi*2-.4))*p)
    }
    circleMask(102,386.5,51.5,22.4);
    for(let i=0;i<13;i++){
      let [u,v,g]=pool[i],a=spin+u*tau,R=16+v*32;
      arc(102,386,R,R*.439,a,a+.03+g*.34,.48+.6*g,'#ffc995',.11+.09*u)
    }
    const X=102+37*cos(spin),Y=386+16*sin(spin);
    dot(X,Y,1.55,.76,'#ffce9d',.8);
    arc(102,386,36,15.8,spin-.22,spin-.06,1.2,'#ffce9d',.62);
    end();light(223,405,48,11,'#bde2f0',.17+.08*sin(spin));end();
    mask([46,293,274,243,380,223,450,240,450,382,253,320]);
    for(let i=0;i<3;i++){
      let x=202+i*70+22*sin(.42*t+i*.57);
      light(x,278-10*i,107,17,'#dbf6ff',.14+.07*sin(.57*t+i))
    }
    end();
    dust(119,112,306,230,84,'#e9f6ff',.55,.009);
    for(let j=0;j<6;j++){
      let v=Math.sqrt(j)*1.1;
      bez([443+j*2,125,435,167,414+7*sin(t*.91+v*.41)+j*4,188,386+8*sin(t*.8+v*.42)+j*5,218+j*2],.82,'#f6e3d5',.13)
    }
    light(209,202,21,35,'#ff6549',.06+.047*sin(.36*t))
    return
  }
  if(key==='mirror'){
    // Movement is confined to the silvered glass and to the pearl. The sitter remains at rest.
    mask([289,57,357,0,442,0,427,358,345,361,294,310,267,303]);
    let a=.5+.18*sin(2*t)+.073*cos(5.4*t)+.043*sin(9*t);
    for(let [x,y,r] of [[415,85,45],[316,130,31],[339,178,25],[403,161,17]]){
      halo(x,y,r,'#ffc85c',.44*a);
      for(let i=0;i<8;i++){
        const [u,v,w,g]=pool[203+i];
        let strength=pow(.5+.5*sin(t*(.89+u)+15*v+x),6);
        halo(x+(u-.5)*r,y+(w-.5)*r,1+6*g,'#fff0ac',.84*strength)
      }
    }
    dust(269,64,174,288,59,'#fff9bc',.82,.016);
    water(366,266,102,81,66,'#ffd173',.56,.67);
    for(let i=0;i<3;i++){
      let q=mod(t*.068+i/3,1);
      light(249+214*q,209,20+5*i,94,'#230f18',.23*sin(Math.PI*q))
    }
    for(let i=0;i<4;i++){
      let s=i*2+sin(2.22*t-i*.35)*1.2;
      bez([333,221+i,348,238+s,370,213+s,395,244+s],.7,'#ff7253',.21+.078*sin(2.25*t))
    }
    end();
    const gl=pow(.5+.5*cos(.94*t),18);
    halo(111.5,244.2,8,'#fff1ce',gl*.57);
    line(111.5,240,111.5,248,.6,'#fffbe9',gl);
    light(34,88,31,27,'#d2ffff',.133+.076*sin(.68*t));
    dust(0,82,58,252,26,'#8ae8ff',.44,.006);
    return
  }
  if(key==='salt'){
    // Light advances along the fossil ship. The final interval is a blank wall of salt.
    const n=450/1086,L=mod(t+12.7,32);
    const ports=[[61,582,9,33],[91,557,10.5,38],[132,516,13,44],[187,479,18,45],[265,435,26,53],[392,372,37.5,61.3],[580,287,50,75]];
    for(let i=0;i<ports.length;i++){
      const [X,Y,R,H]=ports[i],x=X*n,y=Y*n,rx=R*n,ry=H*n,rot=.18+i*.034;
      const mid=[.9,2.23,4.02,6.12,8.86,12.7,17.32][i],span=[.81,.86,1.27,1.49,2,2.84,3.53][i];
      const q=(L-mid)/span;
      let power=ease((1-abs(q))*1.93);
      if(i===5||power>.001){
        circleMask(x,y,rx*1.09,ry*1.05,rot);
        if(i===5){
          px(x-ry-3,y-ry-3,2*ry+6,2*ry+6,'#0d2137',.883*(1-power));
          for(let j=-1;j<=1;j++)line(x+rx*.57*j+2,y-ry,x+rx*.57*j-1,y+ry,.66,'#101520',.50*(1-power));
          for(let j of [-.34,.37])line(x-rx,y+ry*j+5,x+rx,y+ry*j-6,.66,'#101520',.6*(1-power));
          light(x-.3*rx,y+.44*ry,rx,ry,'#5e7184',.22*(1-power))
        }
        if(power>0){
          let cx=x+q*rx*1.06,cy=y+.1*ry+sin(t*4.3)*ry*.039-q*ry*.21;
          const brightness=power*(.975+.025*sin(8*t));
          if(i!==5){
            light(cx,cy,rx*2.05,ry*1.48,'#ef935a',brightness*.91);
            light(cx,cy,rx*1.13,ry*.68,'#ffc474',brightness*.86);
            for(let j=-1;j<=1;j++)line(x+rx*.55*j+1,y-ry,x+rx*.55*j-1,y+ry,.69,'#291b17',.51*power);
            line(x-rx,y+ry*.29,x+rx,y-ry*.21,.74,'#291b17',.54*power)
          }
          halo(cx,cy,rx*.49,'#fff3b2',brightness*.88);
          dot(cx,cy,.8+rx*.093,.82+ry*.079,'#fff4c1',brightness*.85)
        }
        end();
        light(x,y,rx*2.7,ry*1.86,'#ffb66a',power*.26)
      }
    }
    // A last light diffuses through translucent strata without drawing another porthole.
    const v=sat((L-20.05)/6.74),a=sin(v*Math.PI)**1.9;
    if(a>.001){
      const x=300+110*v,y=199-60*v+3*sin(11*v);
      light(x,y,41,39,'#fe9c42',.74*a);
      light(x,y,17,17,'#ffde86',a*.95);
      for(let i=0;i<13;i++){
        let [u,h,p]=pool[61+i],offset=23*(u-.5);
        line(x+offset,y+6-10*h,x+offset+3*p,y-12*h,.8,'#fff3b3',a*.51)
      }
    }
    const yellow=pow(.5+.5*cos(.38*t),3);
    light(271,252,19,22,'#ffd696',.11+.13*yellow);
    // Wind moves free strands only. Skin, the solid mass of hair and the hull stay registered.
    for(let i=0;i<9;i++){
      const [u,r,f,g]=pool[160+i],p=t*1.72+u*6,dy=9*cos(p-2.3);
      bez([330+u*12,255+24*r,367+4*f,238+36*r+5*sin(p),398,281+23*g+9*sin(p-1.4),456,226+89*r+dy],
        .32+.47*g,'#fffadc',.28+.17*sin(t*.74+u))
    }
    for(let i=0;i<4;i++){
      bez([394,358+i,413,343+9*sin(t*1.63+i*.6),435,357+9*sin(1.63*t-1.1+i*.6),458,326+i*13+13*sin(t*1.63-2.8)],.63,'#c16c47',.45)
    }
    for(let i=0;i<180*strength;i++){
      let [u,v,h,r,g,k]=pool[752+i],p=mod(u+t*(.026+.085*h),1);
      let x=p*500-26,y=327+171*v+.047*x+8*cos(6*p+5*g)-23*p;
      if(x>228&&r<.72)continue;
      let amp=sin(Math.PI*p)*(.45+.55*sin(2.1*t+k*23)**2)*(.2+.39*h);
      line(x,y,x+1.8*h+.3,y-.14,.26+.69*g,'#f4ebce',amp)
    }
    for(let i=0;i<6;i++){
      let q=mod(.052*t+i/6,1);
      light(236*q-19,461+19*sin(i*7.2+q*2.8)-6*q,52,4+8*q,'#ffedd2',.22*sin(Math.PI*q))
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
  const z=max(w/450,h/600);return [z,(w-450*z)*pos[0],(h-600*z)*pos[1]]
}
function mount(canvas,options={}){
  const ctx=canvas.getContext('2d');let paint=painter(ctx);
  let key=options.scene||'pixel',pos=options.position,rate=options.fps||18,amount=options.amount??1;
  let running=options.running!==false, clock=0, request=0, timer=0, anchor=null,visible=true,dead=false,drawn=-1;
  let width=0,height=0;
  if(!presets[key])throw new RangeError('Unknown artwork');
  function render(){
    if(!width||!height||dead)return;
    const [z,x,y]=cover(width,height,key,pos);
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
    if(amount>0){
      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';
      ctx.imageSmoothingEnabled=key!=='pixel';
      if(typeof options.beforeFrame==='function')options.beforeFrame(ctx,clock,amount,key);
      ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;
      ctx.imageSmoothingEnabled=key!=='pixel';
      frame(key,clock,amount,paint);
      if(typeof options.afterFrame==='function'){
        ctx.setTransform(z,0,0,z,x,y);ctx.lineCap='round';ctx.globalAlpha=1;
        ctx.imageSmoothingEnabled=key!=='pixel';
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
    setAmount(v){const nv=max(0,min(2.8,v));if(nv===amount)return;amount=nv;render();resume()},
    setFPS(v){const nr=max(1,min(24,v));if(nr===rate)return;rate=nr;resume()},
    seek(v){clock=max(0,+v||0);render();resume()},
    resize,get time(){return clock},
    destroy(){dead=true;resume();ro?.disconnect();io?.disconnect();document.removeEventListener('visibilitychange',resume);if(!ro)window.removeEventListener('resize',resize);width=height=canvas.width=canvas.height=0}
  }
}
root.NightMotion=Object.freeze({frame,cover,mount,presets});
})(globalThis);
