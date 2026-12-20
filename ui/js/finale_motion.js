/* Solis Reader · FinaleMotion | Four original illustrations, responsive Canvas 2D scenes.
 * Base art is provided by the host. No network, storage or audio side effects.
 * Use a shared monotonic clock in seconds. See README.md for the mount contract.
 */
(function(root){
'use strict'

function makeRail(){
'use strict'
const make=(w,h)=>{const cv=document.createElement('canvas');cv.width=w;cv.height=h;return cv.getContext('2d')}

// 星夜 · 赴约 | an overlay for the two windows of 七千年后
// Each plate is kept native. Both sides receive a continuous clock (seconds).
function nightRail(im,index){
 const wide=index!==0,right=index===2,W=im.width,H=im.height
 const pi=Math.PI,TAU=pi*2,{sin,cos,exp,pow,sqrt,abs,floor,min,max}=Math
 const clamp=x=>min(1,max(0,x)),ease=x=>(x=clamp(x),x*x*(3-2*x)),mix=(a,b,t)=>a+(b-a)*t,mod=(t,p)=>t-p*floor(t/p)
 const sq=x=>x*x,soft=(x,r)=>exp(-sq(x/r))
 const px=wide?1:.773,py=wide?1:.772,off=wide?0:359
 const X=x=>x*px,Y=y=>y*py+off
 let seed=453921+index
 function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
 const pool=Array.from({length:320},()=>Array.from({length:7},rnd))
 const glass=new Path2D(right?
 'M 180 5 L 965 164 L 953 246 L 868 183 L 847 226 L 819 224 L 792 243 L 765 232 L 780 281 Q 741 334 785 369 L 801 405 L 705 464 L 663 502 L 546 455 L 479 494 L 439 553 L 0 555 Z':
 wide?'M 415 246 L 415 195 Q 414 144 467 132 L 1048 0 L 1086 0 L 1086 791 L 543 744 L 530 719 L 525 672 Q 520 650 473 645 L 466 577 L 505 514 L 515 459 L 503 417 Q 515 379 477 343 Z':
 'M 314 564 L 314 507 Q 314 468 350 462 L 841 366 L 841 967 L 421 927 L 405 900 L 399 874 Q 395 859 352 856 L 368 811 L 391 770 L 395 720 L 386 682 Q 383 632 358 606 Z')
 const radial={}
 function dot(c,x,y,r,color,a){
  if(a<=.003||r<=0)return
  c.fillStyle=color;c.globalAlpha=clamp(a);c.beginPath();c.arc(x,y,r,0,TAU);c.fill()
 }
 function line(c,x,y,u,v,w,color,a){
  if(a<=.003)return
  c.lineWidth=w;c.strokeStyle=color;c.globalAlpha=clamp(a);c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
 }
 function path(c,d,w,color,a){
  if(a<=.003)return
  c.globalAlpha=clamp(a);c.strokeStyle=color;c.lineWidth=w;c.stroke(new Path2D(d))
 }
 function halo(c,x,y,rx,ry,color,a){
  if(a<=.003||rx<=0||ry<=0)return
  if(!radial[color]){
    const b=make(128,128),g=b.createRadialGradient(64,64,0,64,64,64)
    for(const [p,v] of [[0,1],[.12,.79],[.28,.47],[.52,.15],[.76,.036],[1,0]])g.addColorStop(p,color+Math.round(255*v).toString(16).padStart(2,'0'))
    b.fillStyle=g;b.fillRect(0,0,128,128);radial[color]=b.canvas
  }
  c.globalAlpha=clamp(a);c.drawImage(radial[color],x-rx,y-ry,2*rx,2*ry)
 }
 function star(c,x,y,r,a,col='#b3ddff'){
   if(a<.005)return
   halo(c,x,y,r*2.7,r*2.7,col,a*.42)
   line(c,x-r,y,x+r,y,.64,col,.77*a);line(c,x,y-r*1.23,x,y+r*1.23,.8,col,.88*a)
   dot(c,x,y,1.14,'#fffefa',a)
 }
 // The far viaduct is a fixed landmark. Trace its upper rail and the lamp line separately.
 const track=wide?[[475,676,646],[515,660,635],[554,649,625],[606,635,613],[640,627,606],[679,619,599],[723,611,592],[759,606,589],[795,600,584],[835,595,580],[870,591,578],[902,588,575],[930,585,574],[956,583,573],[979,582,573],[1000,581,572],[1018,580,571],[1035,579,571],[1052,577,570],[1066,575,569],[1079,572,568],[1085,568,565]]:
 [[362,890,862],[399,873,850],[431,862,842],[470,851,833],[497,845,827],[528,839,823],[561,833,817],[589,829,814],[616,824,811],[648,819,807],[676,816,805],[700,814,804],[722,812,803],[742,810,801],[759,809,801],[775,808,801],[790,807,800],[802,805,799],[815,804,799],[827,803,798],[836,800,797],[840,797,795]]
 function rail(x,j=1){
   let i=1;while(i<track.length-1&&x>track[i][0])i++
   let p=track[i-1],q=track[i];return mix(p[j],q[j],(x-p[0])/(q[0]-p[0]))
 }
 // Subpixel painted plate details are retained beyond the closest visible spans.
 const plate=make(W,H);plate.drawImage(im,0,0)
 const art=plate.getImageData(0,0,W,H).data
 if(!right){
   const ox=wide?510:400,oy=wide?548:782,ww=W-ox,hh=wide?117:112
   const matte=plate.createImageData(ww,hh)
   for(let j=2;j<=13;j++){
    let [cx,cy,ly]=track[j],r=(cy-ly),fade=ease((14-j)/4)
    for(let i=-Math.floor(r*1.46);i<=r*1.46;i++)for(let h=-Math.floor(r);h<=r;h++){
      let x=cx+i,y=ly+h,o=4*(x-ox+(y-oy)*ww)
      if(y>=rail(x)-1||x>=W||o<0||o>=matte.data.length)continue
      let cover=max(ease(1-sq(i/(r*1.43))-sq(h/(r*1.11))),ease(1-sq(i/(r*.24)))*ease((h+5)/5))
      if(!cover)continue
      let gap=Math.round(.77*r),l=4*(cx-gap+y*W),u=l+8*gap
      for(let k=0;k<3;k++)matte.data[o+k]=mix(art[l+k],art[u+k],ease((i/gap+1)/2))
      matte.data[o+3]=255*clamp(cover*1.54)*fade
    }
   }
   const pad=make(ww,hh);pad.putImageData(matte,0,0)
   plate.save();plate.clip(glass);plate.drawImage(pad.canvas,ox,oy);plate.restore()
 }
 // The interior receives amber light only along the exposed contours.
 const gleams=[]
 function gild(pathString,points,region=0){
  let x1=W,y1=H,x2=0,y2=0
  for(let [x,y,rx,ry] of points){x1=min(x1,x-rx);x2=max(x2,x+rx);y1=min(y1,y-ry);y2=max(y2,y+ry)}
  let x=max(0,floor(x1)),y=max(0,floor(y1)),w=min(W,Math.ceil(x2))-x,h=min(H,Math.ceil(y2))-y
  let buf=make(w,h),layer=buf.createImageData(w,h)
  for(let v=0;v<h;v++)for(let u=0;u<w;u++){
    let xx=u+x,yy=y+v,i=4*(xx+W*yy),j=4*(u+v*w),mask=0
    for(let [a,b,rx,ry,e=1] of points)mask=max(mask,e*ease(1-sq((xx-a)/rx)-sq((yy-b)/ry)))
    if(!mask)continue
    let R=art[i],G=art[i+1],B=art[i+2],bright=(R*2+G+B)/4
    let lit=region===2?ease((R-36)/136):ease((bright-42)/130)
    layer.data[j]=min(255,R+77+32*lit)
    layer.data[j+1]=min(255,G+31+24*lit)
    layer.data[j+2]=max(30,min(247,B*.76+12))
    layer.data[j+3]=clamp(mask*(.21+.79*lit))*255
  }
  buf.putImageData(layer,0,0)
  gleams.push({img:buf.canvas,path:pathString?new Path2D(pathString):null,x,y,w,h,region})
 }
 if(!right){
   gild(wide?'M330 301 L385 289 Q506 332 490 421 L487 450 L498 513 L466 528 L439 565 L413 587 L358 549 L258 444Z':'M235 595 L302 585 Q383 613 373 696 L371 711 L380 758 L353 766 L315 821 L239 779 L183 679Z',
    wide?[[404,343,97,90],[455,401,48,103],[469,479,88,114,.84],[367,404,74,93,.52],[410,541,37,52,.73]]:[[315,628,77,66],[348,682,40,79],[360,735,60,80,.84],[272,690,65,69,.58],[320,787,34,51,.76]])
   gild('',wide?[[270,321,182,147,.54],[205,501,180,179,.41],[374,608,138,208,.56],[376,759,162,98,.42],[315,933,91,158,.46],[521,1074,192,113,.46],[198,910,159,197,.3]]:[[195,603,136,124,.52],[149,733,133,153,.44],[267,827,107,153,.56],[308,946,123,73,.43],[235,1060,68,107,.47],[370,1211,168,110,.43],[155,1044,129,142,.31]])
   gild('',wide?[[481,774,75,81],[437,845,85,88,.95],[769,815,123,45],[839,826,50,26],[644,862,93,85,.73]]:[[375,950,48,57],[337,994,68,63,.94],[596,987,92,35],[639,993,42,20],[485,1013,66,61,.71]],1)
   gild(wide?'M541 749 L1086 797 L1086 892 L544 839Z':'M421 931L841 975L841 1042L438 1001Z',
     wide?[[824,820,400,87,.75]]:[[648,988,303,66,.74]],2)
 }
 const skyMarks=right?[[380,228],[531,107],[614,324],[571,396],[335,115],[411,145],[142,358],[639,205],[425,405]]:
 wide?[[501,236],[575,322],[598,296],[700,373],[787,131],[904,209],[994,159],[848,78],[593,154],[692,239],[816,262],[906,339],[1051,285],[670,332],[728,223]]:
 [[455,591],[534,650],[605,614],[458,591],[691,523],[763,485],[771,419],[644,426],[449,483],[546,533],[628,574],[737,478],[594,462],[822,547]]
 function nightSky(c,t,k){
   for(let [j,p] of skyMarks.entries()){
     let gl=pow(.5+.5*sin((2+j%4)*t+j*4.78),5)
     star(c,p[0],p[1],3.2+gl*4.6,gl*k*.69)
   }
   for(let j=0;j<107;j++){
    let [u,v,r,g,b,f]=pool[j]
    let x=right?76+u*704:X(434+u*677),y=right?471-402*u+(v-.5)*320:Y(96+u*339+(v-.5)*321)
    let z=pow(.5+.5*sin((1+floor(4*g))*t+53*f),4)
    dot(c,x,y,(.35+r*.85)*px,'#e7f5ff',k*.85*z)
    if(b>.69)halo(c,x,y,5,5,'#86b5ff',z*k*.47)
   }
 }
 // A single projected track through both windows, hidden briefly by the mullion and the curtain.
 function shootingStar(c,clock){
   let start=8.57
   if(clock>11.5){const q=mod(clock-8.57,571);start=clock-q+(q>=384?384:q>=176?176:0)}
   let p=(clock-start)/2.42
   if(p<=0||p>1.23)return
   const vx=966,vy=252,base=right?-1088:0
   let intensity=ease(p/.13)*ease((1.14-p)/.27)
   if(intensity<=0)return
   c.save();c.translate(0,off);c.scale(px,py)
   const x=base+660+vx*p,y=166+vy*p
   if(x<-5||x>1300){c.restore();return}
   let d=min(p,.195),x0=x-d*vx,y0=y-d*vy
   let col=c.createLinearGradient(x0,y0,x,y)
   col.addColorStop(0,'#709cff00');col.addColorStop(.44,'#80cbff48');col.addColorStop(.84,'#b1e6ffce');col.addColorStop(1,'#fffffa')
   line(c,x0,y0,x,y,6.3,col,.14*intensity)
   line(c,x0,y0,x,y,1.85,col,.98*intensity)
   for(let i=0;i<18;i++){
    const [a,b,r,v]=pool[i+18],age=(p*13+v)%1,s=age*.155
    if(p<=s)continue
    dot(c,x-s*vx,y-s*vy+(b-.5)*9*age,.42+r*.8,'#a5ddfc',sq(1-age)*intensity*.79)
   }
   halo(c,x,y,28,24,'#78afff',.49*intensity)
   halo(c,x,y,10,10,'#a5edff',.93*intensity)
   star(c,x,y,8.1,intensity*.86);dot(c,x,y,2.1,'#fffffa',intensity)
   c.restore()
 }
 function lights(c,t,sec,k){
   // Twelve track intervals recur, no cut at the 16 second boundary.
   const travel=(sec*(k<.5?4:12)/16)%1
   for(let m=1;m<=14;m++){
    const n=m-travel,j=floor(n),f=n-j
    const a=track[j],b=track[j+1],x=mix(a[0],b[0],f),y=rail(x),z=rail(x,2),h=y-z
    const alpha=ease((n-.48)/.9)*ease((14-n)/3.04)
    if(!alpha)continue
    const q=clamp(h/(px*23)),r=(.43+.6*q)*px
    line(c,x,z+1,x,y+.52*h,max(.82,2.9*r),'#201f37',.94*alpha)
    line(c,x+.35,z,x+.5,y+.37*h,max(.54,1.08*r),'#ffc693',alpha*.86)
    line(c,x-3*r,z,x+3*r,z,max(1.2,r*2.4),'#864d36',alpha)
    halo(c,x,y+5*r,22*r,6*r,'#ff9a35',.63*alpha)
    halo(c,x,z,29*r,24*r,'#ff7335',.55*alpha)
    halo(c,x,z,13*r,13*r,'#ff9f4c',.92*alpha)
    halo(c,x,z,6*r,5*r,'#ffce72',alpha)
    dot(c,x,z,2.64*r,'#fff2a6',alpha)
    dot(c,x,z,1.7*r,'#fffefc',alpha)
    star(c,x,z,5.6*r,.69*alpha,'#fff1b7')
    line(c,x-13*r,z+1.7*r,x+13*r,z-1.7*r,.88,'#ffaa60',.65*alpha)
    line(c,x-5*r,z-6*r,x+5*r,z+6*r,.72,'#fff0bb',.7*alpha*q)
   }
   // Short, broken streaks of window light moving under the fixed handrail.
   for(let j=0;j<24;j++){
    let [a,b,r]=pool[140+j],p=mod(a-2*sec/16,1),x=X(460+p*588),y=rail(x)+px*(6+3*b)
    let gl=k*sq(sin(pi*p))
    line(c,x,y,x+px*(r*17+3),rail(x+px*(r*17+3))+px*(6+3*b),1.37*px,'#ffd890',gl*.79)
   }
 }
 function water(c,t,k,x,y,w,h,N,color){
   for(let j=0;j<N;j++){
    let [a,b,r,d,e,ph]=pool[j+117],q=TAU*ph+t*(2+floor(d*5))
    let u=x+(a-.5)*w+sin(q)*2,v=y+b*h+.9*sin(q*2)
    let gl=k*pow(.5+.5*cos(q),2)*sin(pi*a)*sin(pi*b)
    let length=w*(.013+.09*e)*(.92+.33*sin(q))
    line(c,u-length,v,u+length,v+.35*sin(q),.4+1.07*r,color,gl*.96)
   }
 }
 function landscape(c,t,sec,k){
   const coast=right?[226,553,127,72]:wide?[979,507,145,60]:[760,752,111,51]
   water(c,t,k,...coast,138,'#c0eaff')
   for(let j=0;j<48;j++){
    let [a,b,r,h,g,f]=pool[j+88]
    let x=right?62+a*384:X(574+410*a),y=right?555+b*9:Y(510+b*8)
    let gl=pow(.5+.5*sin((1+floor(3*g))*t+47*f),4)
    halo(c,x,y,5,2.5,'#ffb05b',gl*.51*k)
    dot(c,x,y,r+.45,'#ffdda1',gl*.97*k)
   }
   for(let j=0;j<26;j++){
    let [u,v,r,b,f,g]=pool[19+j],p=mod(u-sec/16,1),x=right?380*p:X(440+p*760),y=right?499+33*v:Y(450+20*v+16*p)
    halo(c,x,y,(62+85*r)*px,(5+10*b)*py,'#b7c7ff',sin(pi*p)*.047*k)
   }
 }
 function mist(c,t,sec,k){
   for(let j=0;j<44;j++){
    let [u,v,r,b,f,g]=pool[21+j],p=mod(u-sec*(1+floor(2*f))/16,1)
    const x=right?-80+445*p:X(394+830*p),y=right?674+138*v:Y(677+75*v-48*p+28*sin(12*p+u*1.7))
    let w=70+86*r
    halo(c,x,y,w*px,(16+25*b)*py,'#9caef1',sq(sin(pi*p))*k*(.045+.063*g))
   }
 }
 // Moving foreground: lamp head, short glass ghost and the throw onto the wood.
 function passTime(sec,offset){return mod(sec-offset+8,16)-8}
 function passWindow(c,u,s){
   if(abs(u)>1.52)return
   let x=934-810*u,y=484-.108*(x-630),a=s*ease((1.56-abs(u))/.35)
   c.save();c.translate(0,off);c.scale(px,py)
   // Passing post on the near side of the track — falloff through the glass.
   const post=c.createLinearGradient(x-31,0,x+33,0)
   for(let [v,col] of [[0,'#10203a00'],[.23,'#13183568'],[.50,'#150f25e6'],[.71,'#29203d8b'],[1,'#21193200']])post.addColorStop(v,col)
   c.globalAlpha=a*.76;c.fillStyle=post;c.fillRect(x-31,y+5,64,362)
   halo(c,x+7,y+118,11,235,'#dc8851',a*.32)
   halo(c,x,y+29,118,376,'#ff9651',a*.141)
   halo(c,x,y,73,70,'#ff9f48',a*.48)
   halo(c,x,y,48,32,'#ffbd5c',a*.48)
   halo(c,x,y,116,8,'#fa9a54',a*.4)
   halo(c,x,y,31,27,'#ffd281',a*.81)
   halo(c,x,y,20,17,'#fff2ae',a*.91)
   halo(c,x,y,11,11,'#fff7d6',a*.83)
   halo(c,x-38,y+61,17,204,'#ffa25b',a*.19)
   halo(c,x+90,y-120,31,17,'#ffbc77',a*.20)
   for(let i=0;i<4;i++)halo(c,x-49+i*9,y+43-i*2,14,4,'#ffaf76',a*(.12-i*.02))
   c.restore()
 }
 function passBody(c,u,s){
   if(u<-.59||u>2.02)return
   // Reflected pool along the lining. Light never crosses open sky.
   for(const {img,path,x,y,w,h,region} of gleams){
     let v=u-(region===1?.23:region===2?-.19:0),v0=region===2?.43:.76
     let alpha=(region===0?.55:.85)*s*soft(v-v0,region===2?.41:.465)
     if(alpha<.005)continue
     c.save()
     if(path)c.clip(path)
     c.globalAlpha=clamp(alpha*(region===0?.56:.81));c.drawImage(img,x,y)
     if(path){
      const d=region===2?0:.51,center=(region===2?1030-650*v:635-582*v)*px-d*off
      let l=region===2?135:94
      const gr=c.createLinearGradient(center,0,center+l*px/(1+d*d),-l*d*px/(1+d*d))
      gr.addColorStop(0,'#ffc66b00');gr.addColorStop(.17,'#ffd08434');gr.addColorStop(.41,'#ffde9a76');gr.addColorStop(.67,'#ffda9046');gr.addColorStop(1,'#ffc56900')
      c.globalAlpha=alpha*.71;c.fillStyle=gr;c.fillRect(x,y,w,h)
     }
     c.restore()
   }
   const shine=s*soft(u-1.07,.178)
   if(shine>.005){
    let x=wide?485:373,y=wide?772:949
    halo(c,x,y,41*px,47*py,'#ffbf62',shine*.55)
    line(c,x-17*px,y+15*py,x+24*px,y-20*py,1.36*px,'#fff3a6',shine*.94)
    line(c,x-16*px,y-11*py,x+21*px,y+8*py,1.19*px,'#fff7c4',shine*.76)
    star(c,x,y,6*px,.92*shine,'#ffebac')
    const tip=s*soft(u-1.18,.2)
    halo(c,X(794),Y(809),71*px,19*py,'#ffbe72',tip*.34)
   }
 }
 function rightNight(c,t,sec,k){
   c.save()
   c.clip(new Path2D('M0 654L260 653L334 695L302 774L235 843L0 840Z'))
   mist(c,t,sec,k)
   c.restore()
   for(let j=0;j<22;j++){
    let a=j/21,x=94+106*a,y=723-24*a+sin(pi*a)*1.5,z=k*soft(sec-1.17-3.03*(1-a),.52)
    halo(c,x,y,14,9,'#ff883c',z*.68)
    line(c,x,y,x+3.46,y-.86,3.7,'#fffac8',z)
    halo(c,x,y+10,17,5,'#ffbb62',z*.41)
   }
   const chime=pow(.5+.5*sin(3*t-.8+.43*sin(2*t)),10)*k
   halo(c,185,100,22,19,'#ffca76',chime*.75)
   line(c,171,107,200,93,.92,'#ffeed3',chime)
   halo(c,898,295,18,19,'#e7f7ff',.38*chime)
   const g=soft(sec-5.42,.93)*k
   halo(c,263,455,40,39,'#ffbe5a',g*.49)
   line(c,246,453,280,444,1.79,'#fffaca',g*.92)
   for(let i=0;i<19;i++){
     let [u,v,r,h]=pool[i+107],q=mod(v+sec/16*(3+floor(h*2)),1)
     halo(c,275+125*q,459+q*(34+18*(r-.5)),2+2*u,2+2*u,'#ffca74',k*sin(pi*q)*(.25+.67*g))
   }
   water(c,t,k*.84,147,863,188,56,98,'#ffd08d')
   water(c,t,k*.87,178,1262,275,164,103,'#ffa951')
   water(c,t,k*.55,606,1274,179,157,90,'#d7e7ff')
   const age=mod(sec-2.5,8)
   if(age<1.84)dot(c,108,919+7*age/1.84,1+2.2*age/1.84,'#edefff',k*.72*age/1.84)
   else if(age<2.25){
    let q=(age-1.84)/.41,y=926+462*q*q
    dot(c,108,y,2.7,'#ffdfa7',.8*k);line(c,108,y-1,108,y-11,.83,'#f0f6ff',.57*k)
   }else if(age<5.6){
    let q=(age-2.25)/3.35
    for(let r of [1,.7]){c.beginPath();c.ellipse(108,1388,1+147*q*r,1+13*q*r,0,0,TAU);c.strokeStyle='#ffcd86';c.lineWidth=1.21;c.globalAlpha=.86*pow(1-q,1.9)*k;c.stroke()}
   }
 }
 // An eyelid is placed on the existing face. There is no second face to blend to.
 function blink(c,clock){
  const loop=floor(clock/16)%4
  const sets=right?[[3.42,9.03,14.81],[3.92,11.02],[1.77,6.9,12.29],[2.1,8.14,13.6]]:[[1.89,6.01,12.91],[2.63,8.31,14.16],[3.67,10.76],[1.63,7.04,12.37]]
  let z=0
  for(let a of sets[loop]){
   let v=mod(clock,16)-a
   z=max(z,ease(v/.081)*ease((.244-v)/.119))
  }
  if(z<.002)return
  c.save()
  if(!right){
   if(!wide){c.translate(291,700);c.scale(.76,.743);c.translate(-385,-438)}
   const skin=c.createLinearGradient(398,409,410,440)
   skin.addColorStop(0,'#a45b79');skin.addColorStop(.44,'#ba7c99');skin.addColorStop(1,'#d397b1')
   c.globalAlpha=ease(z/.29);c.fillStyle=skin
   c.beginPath();c.moveTo(385,439)
   c.bezierCurveTo(397,435,410,399,428,406)
   c.quadraticCurveTo(436,411,431,415+18*z)
   c.bezierCurveTo(418,408+38*z,393,440+4*z,385,439)
   c.fill()
   let lineD='M384 439 C396 '+(440+2*z)+' 412 '+(406+39*z)+' 429 '+(414+19*z)
   path(c,lineD,4.1,'#491f40',ease(z/.5));path(c,lineD,2.25,'#281433',ease(z/.5))
   path(c,'M403 '+(425.6+14*z)+' Q396 '+(431+13*z)+' 388 '+(428+13*z),1.4,'#48203d',z)
   path(c,'M397 '+(432+8*z)+' L389 '+(431+13*z),1.48,'#411a36',z)
   path(c,'M392 '+(436+3*z)+' L385 '+(436+7*z),1.48,'#411a36',z)
   path(c,'M400 423 Q416 400 428 407',1.1,'#703455',.78*z)
   c.save();c.translate(wide?0:2,wide?0:1.6)
   let shade=c.createLinearGradient(459,401,470,422);shade.addColorStop(0,'#824362');shade.addColorStop(1,'#d394ad')
   c.globalAlpha=ease(z/.48);c.fillStyle=shade;c.beginPath();c.moveTo(456,406);c.quadraticCurveTo(460,397,473,401)
   c.lineTo(471,405+16*z);c.quadraticCurveTo(461,405+16*z,456,407+4*z);c.closePath();c.fill()
   path(c,'M456 '+(407+4*z)+' Q461 '+(401+19*z)+' 472 '+(401+19*z),2.46,'#351432',ease(z/.42))
   c.restore()
  }else{
   let ink=c.createLinearGradient(851,346,855,363)
   ink.addColorStop(0,'#56334d');ink.addColorStop(1,'#966380')
   c.fillStyle=ink;c.globalAlpha=ease(z/.32);c.beginPath();c.moveTo(839,353);c.quadraticCurveTo(841,343,876,339)
   c.bezierCurveTo(868,349+13*z,855,350+19*z,846,355+9*z);c.closePath();c.fill()
   path(c,'M843 '+(352+9*z)+' Q859 '+(347+20*z)+' 875 342',3.1,'#25112c',ease(z/.32))
   path(c,'M841 346 Q856 339 870 341',1.2,'#45243d',.71*z)
   path(c,'M869 '+(345+5*z)+' L878 '+(341+4*z),1.3,'#211028',z)
   c.fillStyle='#aa6a6c';c.globalAlpha=z;c.fill(new Path2D('M819 362 L822 360 L825 369 L824 372Z'))
  }
  c.restore()
 }
 // Project the moving sky once, clipping only when the completed layer is composited.
 const [ax,ay,aw,ah]=right?[0,0,969,558]:wide?[410,0,676,796]:[310,362,531,610]
 const sky=make(aw,ah)
 sky.translate(-ax,-ay);sky.lineCap='round'
 return function paint(c,clock,mode,pre){
   if(mode===2){c.drawImage(im,0,0);return}
   const sec=mod(clock,16),t=TAU*sec/16,k=mode===1?.36:1
   c.save();c.globalCompositeOperation='source-over';c.lineCap='round';c.globalAlpha=1
   c.drawImage(plate.canvas,0,0);pre?.()
   sky.clearRect(ax,ay,aw,ah)
   nightSky(sky,t,k);landscape(sky,t,sec,k)
   if(!right){
    lights(sky,t,sec,k);mist(sky,t,sec,k)
    for(let [a,r] of [[2.7,.91],[6.45,.51],[12.75,.83]])passWindow(sky,passTime(sec,a),r*(mode===1?.105:1))
   }
   if(!mode)shootingStar(sky,clock)
   c.save();c.clip(glass);c.drawImage(sky.canvas,ax,ay)
   c.restore()
   if(right)rightNight(c,t,sec,k)
   if(!mode)blink(c,clock)
   if(!right){
    const lum=.16+.06*sin(t*2)+.04*sin(t*5+.47)
    halo(c,wide?135:107,wide?128:457,128*px,157*py,'#ff9b49',k*lum)
    for(let [a,r] of [[2.7,.91],[6.45,.51],[12.75,.83]])passBody(c,passTime(sec,a),r*(mode===1?.105:1))
   }
   c.restore()
 }
}


return nightRail
}

function makeCamp(){
'use strict'
const make=(w,h)=>{const cv=document.createElement('canvas');cv.width=w;cv.height=h;return cv.getContext('2d')}

// 长夜围炉 | fireplace_camp. All coordinates belong to the two painted plates.
function hearth(plate,wide){
 const W=plate.width,H=plate.height,s=wide?1.32:1, x0=wide?590:460,y0=wide?976:1126
 const tau=Math.PI*2,si=Math.sin,co=Math.cos,cl=v=>Math.min(1,Math.max(0,v)),smooth=v=>(v=cl(v),v*v*(3-2*v)),mix=(a,b,t)=>a+t*(b-a),sq=x=>x*x
 let seed=3121094
 function dice(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296 }
 const bg=make(W,H);bg.drawImage(plate,0,0)
 const pixels=bg.getImageData(0,0,W,H).data
 // Local irradiance stencils, keyed to the original warm half tones. Cool facets stay unlit.
 const layers=[]
 function stencil(delay,amount,shapes,type=0){
   const x=Math.max(0,Math.floor(Math.min(...shapes.map(p=>p[0]-p[2])))),y=Math.max(0,Math.floor(Math.min(...shapes.map(p=>p[1]-p[3]))))
   const w=Math.min(W,Math.ceil(Math.max(...shapes.map(p=>p[0]+p[2]))))-x,h=Math.min(H,Math.ceil(Math.max(...shapes.map(p=>p[1]+p[3]))))-y
   const warm=make(w,h),shade=make(w,h),a=warm.createImageData(w,h),b=shade.createImageData(w,h)
   for(let v=0;v<h;v++) for(let u=0;u<w;u++){
    let xx=x+u,yy=y+v,mask=0
    for(let [cx,cy,rx,ry,wt=1] of shapes) mask=Math.max(mask,wt*smooth(1-sq((xx-cx)/rx)-sq((yy-cy)/ry)))
    if(!mask)continue
    const k=4*(xx+W*yy),j=4*(u+w*v),r=pixels[k],g=pixels[k+1],l=pixels[k+2]
    let q=mask*smooth((r-19)/62)*(.12+.88*smooth((r-l*.89-4)/55))*smooth((r-g+6)/24)
    if(type===1)q*=smooth((r-g)/50)
    if(type===2)q=mask*smooth((l-57)/91)*smooth((l-r+7)/26)
    if(type===3)q=mask*smooth((r-g)/60)*smooth((r-76)/86)
    if(q<.005)continue
    a.data[j]=type===2?195:255;a.data[j+1]=type===2?225:Math.min(220,66+g*.72);a.data[j+2]=type===2?238:31+l*.58;a.data[j+3]=255*q
    b.data[j]=type===2?10:24;b.data[j+1]=type===2?25:14;b.data[j+2]=type===2?35:16;b.data[j+3]=255*q
   }
   layers.push({x,y,warm:warm.canvas,shade:shade.canvas,amount,delay,type})
 }
 stencil(0,.54,wide?[[602,692,66,116],[494,907,73,96],[394,755,111,160,.52],[560,594,106,64,.35],[465,942,83,98],[427,493,40,70,.5]]:[[466,945,54,95],[384,1101,65,68],[331,995,66,135,.57],[434,879,87,56,.42],[353,813,33,51,.56]])
 stencil(.028,.43,wide?[[146,583,148,125],[248,593,95,81,.68],[279,646,53,52,.56],[30,743,115,113,.78]]:[[163,872,125,99],[239,870,83,68,.72],[261,918,38,41,.66],[85,974,97,88,.8]])
 stencil(.042,.54,wide?[[348,896,117,156],[395,980,72,60],[250,1041,103,82,.61],[276,837,90,94,.58]]:[[302,1090,86,108],[339,1132,51,44],[237,1184,76,69,.61],[245,1044,79,69,.5]])
 stencil(.06,.51,wide?[[775,755,76,64],[822,765,59,43,.73],[795,661,63,80,.73],[800,688,48,39,.81],[765,621,61,77,.72]]:[[580,986,50,46],[609,992,46,36,.72],[593,922,42,54,.82],[611,941,43,35,.6],[573,896,45,53,.8]])
 stencil(.077,.5,wide?[[703,893,73,146],[724,1010,71,105],[680,1088,68,36],[938,988,75,100,.38]]:[[532,1084,57,104],[555,1145,46,72],[531,1206,60,32],[695,1130,53,76,.38]])
 stencil(.098,.60,wide?[[539,1038,171,62],[629,1125,129,61],[476,1171,124,63],[656,1307,109,63],[860,1078,94,60,.63]]:[[419,1175,138,48],[477,1224,103,49],[373,1262,111,61],[525,1355,100,63],[641,1195,70,51,.63]],1)
 stencil(.14,.28,wide?[[83,354,319,209]]:[[97,669,230,202]],1)
 const waters=wide?[[716,476,38,11],[784,494,46,13],[839,501,44,10],[878,502,31,8],[952,497,31,11],[985,490,32,12]]:[[543,799,32,8],[588,811,32,9],[619,815,30,8],[643,816,25,7],[702,813,28,9],[721,809,29,8]]
 waters.forEach((r,i)=>stencil(i*.93,.70,[r],2))
 for(let [u,v] of [[-18,1],[7,12],[30,8],[48,21],[-41,14],[2,19]])stencil(.8*dice(),.52,[[x0+s*u,y0+s*v,18*s,12*s]],3)
 const spoke=wide?'M537 977L545 969L555 966L561 961L563 955L561 952L554 951L548 949L533 920L549 866L638 870L684 944L688 987L677 987L666 976L657 977L649 970L644 972L645 978L620 972L610 971L612 965L605 966L602 960L590 965L566 972L544 980Z':'M427 1133L431 1126L435 1124L441 1118L440 1112L435 1110L428 1112L422 1101L434 1052L494 1049L518 1104L519 1137L503 1126L499 1127L496 1122L494 1124L493 1128L477 1124L474 1124L475 1121L469 1122L466 1116L458 1119L441 1127Z'
 const pit=new Path2D(spoke)
 // Temper the painted tip only where hot gas moves in front of the dark hillside.
 const wash=make(160,124),z=wash.createImageData(160,124)
 for(let v=0;v<124;v++)for(let u=0;u<160;u++){
  let k=((v+y0-114)*W+u+x0-75)*4,j=(v*160+u)*4, ht=(114-v)/s
  z.data[j]=67+pixels[k]*.15;z.data[j+1]=36+pixels[k+1]*.1;z.data[j+2]=26
  z.data[j+3]=246*smooth((ht-1)/27)*smooth((pixels[k]-70)/102)*smooth((pixels[k]-pixels[k+2]-32)/55)*smooth((58-Math.abs((u-75)/s))/19)
 }
 wash.putImageData(z,0,0);bg.save();bg.clip(pit);bg.drawImage(wash.canvas,x0-75,y0-114);bg.restore()
 // Tileable, advected noise; hot gas curls at progressively smaller scales.
 function turbulence(){
  const grid=new Float32Array(256*256)
  for(let n=8;n<=128;n*=2){
   const arr=Float32Array.from({length:n*n},()=>2*dice()-1),amp=Math.pow(8/n,.72)
   for(let v=0;v<256;v++)for(let u=0;u<256;u++){
    let x=u*n/256,y=v*n/256,i=Math.floor(x),j=Math.floor(y),dx=smooth(x-i),dy=smooth(y-j),i1=(i+1)%n,j1=(j+1)%n
    grid[v*256+u]+=amp*mix(mix(arr[i+n*j],arr[i1+n*j],dx),mix(arr[i+n*j1],arr[i1+n*j1],dx),dy)
   }
  }
  return grid
 }
 const noise=turbulence()
 function sample(x,y){let i=Math.floor(x),j=Math.floor(y),k=i&255,h=(i+1)&255,row=(j&255)*256,up=((j+1)&255)*256
  return mix(mix(noise[row+k],noise[row+h],x-i),mix(noise[up+k],noise[up+h],x-i),y-j)}
 const hot=make(151,123),gas=hot.createImageData(151,123)
 const colors=[[148,53,16,0],[193,62,12,39],[250,87,13,144],[255,133,32,212],[255,177,64,246],[255,219,123,252],[255,239,173,255],[255,252,207,255]]
 const palettes=Array.from({length:256},(_,i)=>{let k=i/255*6.999,f=k|0;return colors[f].map((c,j)=>mix(c,colors[f+1][j],k-f))})
 const jets=[[-32,19,7.1,17],[-20,28,7.3,12],[-7,48,8.1,9],[2,38,7.7,12],[15,31,6.7,7],[26,19,7.4,8],[43,13,6.3,5]]
 const bend=(t)=>.34+.26*si(3*t-1)+.24*si(5*t+1.6)+.14*si(7*t+1)
 function flare(t){return Math.exp(-sq((t-11.94)/.285))+.38*Math.exp(-sq((t-4.53)/.37))}
 function power(time){
   const t=tau*time/16
   return .35*si(3*t+.3)+.21*si(6*t-2.24)+.152*si(11*t+1.1)+.108*si(19*t-.2)+.078*si(29*t+1.5)+.044*si(43*t)+.60*flare(time)
 }
 function plume(c,time,t,L,level){
  const wind=bend(t),dx=(.35+wind)*.18,len=1+.32*L+.072*si(t*21)
  const streams=jets.map(([x,y,w,d],i)=>[x,y*len*(1+.135*si(t*(9+i)+i*1.35)+.15*si((17+i*3)*t+i*5.6)),w,d])
  for(let j=0;j<123;j++){
   let y=86-j*.75,verts=[]
   for(let n=0;n<7;n++){
    const [a,h,b,d]=streams[n],u=y/h
    if(u>1.4)continue
    let cx=a+y*dx+Math.min(1,u)*((2.3+2*wind)*si(.135*y-t*(14+n)+n)+3.2*si(.201*y-(32+n)*t+d)) 
    verts.push([cx,1/(sq(b)*Math.max(.32,1.19-.85*u)),1-.92*u])
   }
   for(let i=0;i<151;i++){
    let k=4*(j*151+i)
    if(!verts.length){gas.data[k+3]=0;continue}
    let x=i*.75-51,e=sample(x*2.2-4*si(t*5),y*1.42-time*128+112),jitter=sample(x*4.1+97,y*2.1-time*192),p=x+4.3*e+1.73*jitter
    let H=-1.5
    for(let v of verts)H=Math.max(H,v[2]-.44*sq(p-v[0])*v[1])
    let heat=H+.20*e+.205*jitter+.078*sample(8*x,5*y-320*time)
    const col=palettes[Math.round(255*cl(.135+heat*.79))]
    gas.data[k]=col[0];gas.data[k+1]=col[1];gas.data[k+2]=col[2];gas.data[k+3]=col[3]*smooth((86-y)/7)*(.64+.17*level)
   }
  }
  hot.putImageData(gas,0,0)
  c.drawImage(hot.canvas,-51,-86,113.25,92.25)
 }
 // Air currents, ash, cooling embers, steam and a patch of reflected surf
 const haze=make(98,98)
 const g=haze.createRadialGradient(49,49,0,49,49,49)
 for(const [t,a] of [[0,.96],[.21,.75],[.5,.33],[.83,.039],[1,0]])g.addColorStop(t,'rgba(255,123,35,'+a+')')
 haze.fillStyle=g;haze.fillRect(0,0,98,98)
 const smoke=make(108,108),puff=smoke.createImageData(108,108)
 for(let y=0;y<108;y++)for(let x=0;x<108;x++){
   let k=(y*108+x)*4,edge=sq((x-54)/54)+sq((y-54)/54),billow=.67*sample(x+4,y)+.33*sample(x*3,y*3)
   puff.data[k]=222;puff.data[k+1]=201;puff.data[k+2]=178;puff.data[k+3]=255*cl(.57+.6*billow)*smooth(1-edge)
 }
 smoke.putImageData(puff,0,0)
 function light(c,x,y,w,h,a){
  c.globalAlpha=cl(a);c.drawImage(haze.canvas,x-w,y-h,w*2,h*2);c.globalAlpha=1
 }
 const ash=[]
 for(let [start,n,range] of [[.97,2,1.14],[2.68,3,.16],[4.29,7,.59],[6.6,2,1.14],[9.96,3,.48],[11.76,10,.42],[14,2,.38]]){
   for(let i=0;i<n;i++) ash.push([start+range*dice(),.57+.89*dice(),(dice()-.46)*44,60+dice()*79,17+dice()*34,.38+dice()*.62,dice()*tau])
 }
 // Continuous gentle drifting campfire embers + twinkling coastal cliff stars
 const driftSparks=Array.from({length:16},()=>[dice(),(dice()-.5)*46,42+dice()*68,14+dice()*26,.42+dice()*.58,dice()*tau])
 const skyStars=Array.from({length:44},()=>{
   const u=dice(),v=dice()
   const sx=wide?(430+u*640):(260+u*565)
   const sy=wide?(18+v*370):(62+v*645)
   return [sx,sy,.55+dice()*1.15,1+Math.floor(dice()*3),dice()*tau,dice()>.82]
 }).filter(([sx,sy])=>wide?(sy<395&&sx>380+sy*.45):(sy<715&&sx>225+Math.max(0,sy-210)*.48))
 function nightStars(c,t,level){
   for(const [sx,sy,r,freq,ph,glint] of skyStars){
     const tw=Math.pow(.5+.5*si(freq*t+ph),3)
     const a=(.22+.68*tw)*level
     c.fillStyle='#e5f3ff';c.globalAlpha=a;c.beginPath();c.arc(sx,sy,r,0,tau);c.fill()
     if(glint&&tw>.35){
       const arm=(3.2+tw*3.8)*s*.75
       c.strokeStyle='#b8deff';c.lineWidth=.75;c.globalAlpha=a*.62
       c.beginPath();c.moveTo(sx-arm,sy);c.lineTo(sx+arm,sy);c.moveTo(sx,sy-arm);c.lineTo(sx,sy+arm);c.stroke()
     }
   }
   c.globalAlpha=1
 }
 function fallout(c,time,t,wind){
  for(const [off,x0,vy,vx,sz,ph] of driftSparks){
   const k=(off+time/5.4)%1
   const x=x0+vx*k*2.1*(.58+wind)+7*si(ph+k*8),y=-(10+vy*k*2.2-16*k*k)
   const intensity=smooth(k/.14)*smooth((1-k)/.28)*(.65+.35*co(ph+time*6))
   if(intensity<.02)continue
   light(c,x,y,5.5*sz,5*sz,.42*intensity)
   c.globalAlpha=intensity*.92;c.fillStyle=k>.55?'#f89242':'#ffd884'
   c.beginPath();c.arc(x,y,sz*1.35,0,tau);c.fill()
  }
  for(let [birth,life,x0,vy,vx,size,a] of ash){
   const u=time-birth;if(u<0||u>=life)continue
   const k=u/life,v=vy*(.7+.3*co(6*u+a)),x=x0+vx*u*(.68+wind)+4*(si(a+u*7)-si(a)),y=-(14+vy*u-26*u*u+3*co(a+u*6))
   let intensity=smooth(k/.17)*smooth((1-k)*1.7)*(.8+.2*co(a+u*16))
   light(c,x,y,7*size,6*size,.43*intensity)
   c.globalAlpha=intensity;c.strokeStyle=k>.55?'#f78a3f':'#ffca74';c.lineWidth=size*1.5;c.beginPath();c.moveTo(x,y);c.lineTo(x-(vx*(.68+wind)+26*co(a+u*7))*.022,y+v*.025);c.stroke()
  }c.globalAlpha=1
 }
 function curls(c,t,steam,level){
   const n=steam?15:28,rate=steam?5:7,wind=bend(t)
   for(let i=0;i<n;i++){
    const life=(i/n+rate*t/tau)%1,y=life*(steam?44:162),radius=(steam?3.8:8.4)+y*(steam?.34:.32)
    const x=steam?(.08*y+3*si(t*9-life*6)+1.7*si(life*12-t*6)):(.14*y+.0025*y*y+6.1*si(t*8-life*10)+3*si(life*22-t*12)+wind*.12*y)
    c.globalAlpha=(steam?.175:.105)*smooth(life*6)*smooth(1-life)*level
    c.drawImage(smoke.canvas,x-radius,-y-radius,radius*2,radius*2)
   }c.globalAlpha=1
 }
 function line(c,d,color,w,alpha){
  c.strokeStyle=color;c.lineWidth=w;c.globalAlpha=alpha;c.stroke(new Path2D(d));c.globalAlpha=1
 }
 // Hold the stalk, flutter the lobes. Key the matte to the warm red of the leaf.
 const leafX=wide?453:365,leafY=wide?389:744
 const leaf=make(39,41),tree=make(39,41)
 const leafData=bg.getImageData(leafX-10,leafY-8,39,41),back=tree.createImageData(39,41)
 for(let i=0;i<41;i++)for(let j=0;j<39;j++){
   let k=4*(j+i*39),r=leafData.data[k],g=leafData.data[k+1],b=leafData.data[k+2],x=(j-10)/s,y=(i-8)/s
   let f=smooth((r-g-7)/24)*smooth((r-39)/48)*smooth((x+5+y*.16)/3)*smooth((y+2.4+x*.42)/2)
   leafData.data[k+3]=255*f
   for(let l=0;l<3;l++)back.data[k+l]=pixels[4*((leafY+i-8)*W+leafX+24)+l]
   back.data[k+3]=255*cl(f*1.55)
 }
 leaf.putImageData(leafData,0,0);tree.putImageData(back,0,0)
 function breeze(c,t){
  let f=bend(t),gust=sq(f),q=(.08+.19*gust)*si(10*t-1.8)+.08*si(14*t)+.035*si(26*t)
  c.drawImage(tree.canvas,leafX-10,leafY-8)
  c.save();c.translate(leafX,leafY);c.rotate(-q);c.drawImage(leaf.canvas,-10,-8);c.restore()
  // Fine loose hairs with both ends pinned to the silhouette.
  let dx=2.6*si(9*t)+gust*4,dy=1.7*si(6*t+2)+gust*2
  line(c,wide?'M 925 702 C 981 '+(664+dy)+' '+(989+dx)+' 686 1011 710':'M 673 949 C 722 '+(918+dy)+' '+(747+dx)+' 937 761 958','#d38370',.82*s,.54)
  line(c,wide?'M 163 555 C '+(127+dx)+' '+(442+dy)+' 206 485 223 491':'M 170 851 C '+(145+dx)+' '+(784+dy)+' 213 795 215 806','#e79854',.71*s,.57)
  let lift=.85*si(4*t-.4)+.24*si(8*t+.2)
  c.save();c.translate(wide?199:208,wide?641:909);c.scale(s,s)
  line(c,'M-35 6 Q-13 '+(-8-lift)+' 10 '+(-lift)+' Q17 '+(2-lift)+' 26 13','#b58461',1.45,.35+.15*lift)
  line(c,'M-38 8 Q-12 '+(-6-lift)+' 10 '+(2-lift)+' Q17 '+(4-lift)+' 26 14','#1e1517',1.5,.4)
  c.restore()
 }
 function blink(c,time,cycle){
  let z=0;for(let t0 of [[2.52,7.76,13.17],[2.98,8.12,12.3],[1.72,5.64,11.8],[3.15,9.5,14.26]][cycle%4]) {
    const u=time-t0
    z=Math.max(z,smooth(u/.086)*smooth((.246-u)/.126))
  }
  if(z<=0)return
  c.save();c.translate(wide?806:601.1,wide?654:917.1);c.scale(wide?1.47:1,wide?1.43:1)
  let skin=c.createLinearGradient(3,0,2,11)
  skin.addColorStop(0,wide?'#613521':'#6b3726');skin.addColorStop(.38,wide?'#895334':'#935437');skin.addColorStop(1,wide?'#ae7654':'#bb775c')
  c.fillStyle=skin;c.globalAlpha=smooth(z*3);c.beginPath();c.moveTo(-1.2,2.1);c.bezierCurveTo(1,-3.6,8,-1,16.5,7.4)
  c.bezierCurveTo(11,6+6.5*z,3,1+12*z,-1.2,2.1+4*z);c.closePath();c.fill()
  const d='M-0.3 '+(2.1+3.7*z)+' Q4 '+(-1+13*z)+' 15.6 7.35'
  line(c,d,'#471e1a',2.07,1);line(c,d,'#32191b',1.05,.82)
  line(c,'M11.1 '+(4.9+3.4*z)+' Q15 '+(6.7+z)+' 17.3 6.9','#3e1c1a',.86,.95)
  if(!wide){c.fillStyle='#b76b43';c.globalAlpha=z;c.beginPath();c.ellipse(-10,-.2,1.85,2.85,.2,0,tau);c.fill();line(c,'M-11 0 Q-10 1.5 -8 1','#532419',.96,z)}
  c.restore()
 }
 function paint(c,time,mode=0,pre){
  if(mode===2){c.drawImage(plate,0,0);return}
  const cycle=Math.max(0,Math.floor(time/16))
  time=(time%16+16)%16
  const t=time*tau/16,L=power(time),wind=bend(t),level=mode===0?1:.38
  c.save();c.lineCap='round';c.globalCompositeOperation='source-over'
  c.drawImage(bg.canvas,0,0);pre?.()
  nightStars(c,t,level)
  if(mode===0){breeze(c,t);blink(c,time,cycle)}
  for(const {x,y,warm,shade,delay,amount,type} of layers){
   let p=power(time-delay)
   if(type===2)p=.48*si(t*3-delay)+.32*si(t*7-delay*1.8)+.12*si(t*13+delay)
   if(type===3)p=.41*si(t*11-delay*23)+.58*si(t*5+delay*12)+.6*L
   let gain=amount*1.22*(p>0?p/(1+.35*p):p*.92)*level
   c.globalAlpha=cl(gain>0?gain:-1.34*gain);c.drawImage(gain>0?warm:shade,x,y)
  }
  c.globalAlpha=1
  c.save();c.translate(wide?778:581,wide?726:963);c.scale(s,s);curls(c,t,true,mode?.6:1);c.restore()
  c.save();c.translate(x0,y0);c.scale(s,s)
  light(c,1,-19,114,94,.088+.079*L*level)
  c.translate(-2,-37);curls(c,t,false,mode?.45:.94);c.restore()
  c.save();c.clip(pit);c.translate(x0,y0);c.scale(s,s)
  plume(c,time,t,L*level,level)
  c.restore()
  c.save();c.translate(x0,y0);c.scale(s,s)
  for(let [i,j] of [[7,11],[-21,0],[22,7],[40,24],[-6,16]])light(c,i,j,10,6,.29*cl(.6+.39*si(t*(8+j)+i)+.48*L)*level)
  if(!mode){
    const fall=smooth((time-11.68)/.21)
    c.save();c.translate(37,8);c.rotate(-fall*.23)
    let strength=smooth((time-10.35)/.84)*smooth((12.64-time)/.66)
    c.fillStyle='#462114';c.globalAlpha=strength*.91;c.fill(new Path2D('M-31 -13L-26 -14L-14 -8L-5 -6L2 0L-4 1L-15 -4L-23 -8L-31 -10Z'))
    line(c,'M-30 -13 L-26 -13.7 L-14 -7.8 M-12 -7.7 L-8 -6.6','#fc8b35',.75,strength*.94)
    line(c,'M-18 -7 L-12 -5 L-9 -4 M-25 -10 L-22 -9','#130e0d',1.25,strength*.63)
    c.restore()
    fallout(c,time,t,wind)
  }
  c.restore();c.restore()
 }
 return paint
}

return hearth
}

function makeRoom(){
'use strict'
const make=(w,h)=>{const node=document.createElement('canvas');node.width=w;node.height=h;return node.getContext('2d')}

// Scene units are those of the 1536 x 1024 master. The environment has no wall clock dependencies.
const W=1536,H=1024,pi=Math.PI,TAU=2*pi,{sin,cos}=Math
const clamp=x=>Math.max(0,Math.min(1,x)),smooth=(a,b,t)=>{let x=clamp((t-a)/(b-a));return x*x*(3-2*x)}
const mix=(x,y,q)=>x+(y-x)*q
const stamps=new Map()
function glow(c,x,y,w,h,col,a,theta=0){
 if(a<=.00001||w<=0||h<=0)return
 let spot=stamps.get(col)
 if(!spot){
   const b=make(128,128),g=b.createRadialGradient(64,64,0,64,64,64)
   for(const [p,v] of [[0,1],[.22,.78],[.48,.30],[.77,.055],[1,0]])g.addColorStop(p,'rgba('+col+','+v+')')
   b.fillStyle=g;b.fillRect(0,0,128,128)
   spot=b.canvas;stamps.set(col,spot)
 }
 c.save();c.globalAlpha*=Math.min(1,a);c.translate(x,y)
 if(theta)c.rotate(theta)
 c.drawImage(spot,-w,-h,w*2,h*2);c.restore()
}
function line(c,path,col,width){c.strokeStyle=col;c.lineWidth=width;c.stroke(new Path2D(path))}
function fill(c,path,col){c.fillStyle=col;c.fill(new Path2D(path))}
function clipped(c,path){c.clip(new Path2D(path))}
const blush=['#bc6479','#e38c9b','#f1a5a7','#ef9b9f']
const rose=['#964357','#ce7386','#ef94a4','#f197a4']
// open lash, closing lash, outer edge, inner edge. Coordinates are measured for each view.
const eyes=[
 [[433,304,438,296,452,287,459,293],[433,304,442,309,454,301,459,293],'L456 289 Q449 286 442 292 Q436 297 433 304Z','Q456 300 449 304 Q442 309 433 304Z',blush,1],
 [[481,286,479,277,490,265,498,271],[481,286,485,288,498,281,498,271],'Q492 265 484 272 Q478 277 481 286Z','Q500 278 492 283 Q487 287 481 286Z',blush,0],
 [[1070.5,301,1076,295,1085,294,1098,286],[1070.5,301,1078,306,1094,294,1098,286],'Q1094 287 1082 289.8 Q1070 292 1070.5 301Z','Q1094 296 1080 302 Q1075 304 1070.5 301Z',rose,0],
 [[1045.5,309,1049,306,1054,305,1055.5,310],[1045.5,309,1051,308,1052.5,314,1055.5,315],'Q1057 306 1052 305 Q1048 305 1045.5 309Z','Q1054 315 1051 314 Q1049 312 1045.5 309Z',['#401936','#662545','#8b3753','#983b59'],2],
 [[1082,289,1085,278,1100,274,1110,273],[1082,289,1091,293,1106,284,1110,273],'Q1103 272 1099 272 Q1082.5 274 1082 289Z','Q1106 285 1096 288 Q1086 292 1082 289Z',rose,0],
 [[1046.5,309,1048,299,1061,297,1065,304],[1046.5,309,1051,316,1059,314,1065,305],'Q1061 296 1052 298 Q1046 299 1046.5 309Z','Q1060 316 1054 313 Q1048 313 1046.5 309Z',['#843759','#bd5b77','#e67d99','#eb91a8'],1]
]
function eye(c,j,q){
 if(q<.015)return
 const [o,z,crown,floor,col,side]=eyes[j], [x,y,u,v,w,h,a,b]=o.map((v,i)=>mix(v,z[i],q))
 const lash='M'+x+' '+y+'C'+[u,v,w,h,a,b].join(' ')
 const g=c.createLinearGradient(x-3,y-(side===2?5:12),x+4,y+4)
 col.forEach((k,i)=>g.addColorStop(i/3,k))
 c.save()
 c.globalAlpha=smooth(.01,.26,q);c.lineJoin='round';c.lineCap='round'
 if(q>.58){
  let alpha=c.globalAlpha;c.globalAlpha*=smooth(.58,.96,q)
  let rest='M'+o[0]+' '+o[1]+'C'+o.slice(2).join(' ')+floor
  fill(c,rest,g);line(c,rest,g,1.4);c.globalAlpha=alpha
 }
 fill(c,lash+crown,g);line(c,lash+crown,g,1.25)
 if(side!==2){
  line(c,'M'+mix(x,u,.55)+' '+(y-3)+' Q'+mix(u,w,.45)+' '+(mix(v,h,.4)-4)+' '+mix(a,w,.5)+' '+(b-3),'rgba(113,48,76,.27)',.64)
 }
 line(c,lash,'rgba(102,30,65,.25)',side===2?1.7:3.3)
 line(c,lash,j<2?'#402137':'#401429',side===2?1.15:mix(2.35,1.55,q))
 if(side===1)fill(c,'M'+x+' '+y+'q-2 .1 -5 -1.6q2.1 2.9 6.1 2.5Z','#36152e')
 if(side===0)fill(c,'M'+a+' '+b+'q2.1 -.3 4 -2.7q-.8 2.7 -5.2 3.7Z','#36152e')
 c.restore()
}
function blinkAt(t,start){
 const f=t-start
 return f<0||f>=.248?0:smooth(0,.082,f)*(1-smooth(.108,.248,f))
}
function faces(c,which,lp,rp){
 if(lp>0){eye(c,0,lp);eye(c,1,lp)}
 if(rp>0){eye(c,2+2*which,rp);eye(c,3+2*which,rp)}
}
function art(c,pics,index){
 c.drawImage(pics[0],0,0,768,H);c.drawImage(pics[index+1],768,0,768,H)
}

// Both windows use the same wind. Phase varies by depth, never by frame count.
let seed=171217
function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
const windowFrame=new Path2D([
 'M23 94 Q37 64 66 46 Q100 58 118 100Z M74 41 L111 20 L117 70 Q105 52 74 41Z M127 72 L122 19 Q163 33 177 58 Q150 55 127 72Z M131 100 Q135 66 177 64 L182 103Z',
 'M194 102 Q199 58 236 28 L236 98Z M250 67 L250 24 Q271 30 294 49 Q267 50 250 67Z M250 97 Q264 62 299 54 Q318 69 326 109 Q288 74 250 110Z',
 'M18 169 Q19 119 62 113 Q114 114 119 172 L119 179Z M131 176 Q135 127 182 116 Q233 119 236 180 L236 187Z M248 184 Q253 133 286 124 Q318 123 330 156 L329 195Z',
 'M18 179 L119 188 L119 299 L18 290Z M130 190 L237 196 L237 299 L130 295Z M249 199 L330 205 L328 314 L249 303Z',
 'M18 302 L119 305 L118 355 Q57 349 20 384Z M130 306 L236 309 L235 348 L142 363 L130 362Z M249 315 L327 316 L326 369 L249 341Z'
].join(' '))
const pane=make(347,416)
pane.fillStyle='#fff';pane.fill(windowFrame)
const frontCut='M263 288 L310 278 L348 277 V375 L173 372 Q215 326 261 307Z M297 156 Q320 156 345 163 L345 211 Q321 168 297 174Z M308 269 L347 214 L347 333 L310 333Z'
const layer=make(347,416)
const paneR=make(347,416)
paneR.drawImage(pane.canvas,0,0);paneR.globalCompositeOperation='destination-out'
fill(paneR,'M184 81 L196 79 L196 157 Q223 169 216 196 Q212 212 194 214 L194 219 L204 220 Q212 252 226 266 L219 270 L201 262 L192 268 Q183 237 181 219 L186 210 Q157 208 159 181 Q161 161 185 157Z M350 162 L322 175 Q333 228 321 238 Q317 247 321 276 L319 302 Q293 302 266 312 Q230 330 210 327 L182 341 L152 357 L100 357 L13 379 L0 402 V417 H347 Z','#fff')
const paneL=make(347,416)
paneL.drawImage(pane.canvas,0,0);paneL.globalCompositeOperation='destination-out';fill(paneL,frontCut,'#fff')
const flake=[0,1,2,3].map(i=>{
 const b=make(46,46)
 glow(b,23,23,23,23,'167,201,255',.78)
 if(i!==3){b.fillStyle=['#bdd9ff','#e9f4ff','#fcfdff'][i];b.beginPath();b.ellipse(23,23,i===0?9:7.5,i===0?10:9,.14,0,TAU);b.fill()}
 else glow(b,23,23,15,19,'238,247,255',.84)
 return b.canvas
})
function crystals(){
 const data=[[330,1,.8,1.5,.58],[161,2,1.3,2.2,.81],[69,3,2.3,4.1,.92],[20,4,4.8,9.2,.78]]
 return data.flatMap(([n,k,r,s,o],i)=>Array.from({length:n},()=>({x:rnd()*420,y:rnd(),w:mix(r,s,rnd()),a:o*(.6+.4*rnd()),dev:rnd()*18-9,k,i,p:rnd()*TAU})))
}
const ice=[crystals(),crystals()]
function snow(c,side,t,low){
 const g=layer,ph=t*pi/8
 g.clearRect(0,0,347,416);g.save()
 if(side){g.translate(347,0);g.scale(-1,1)}
 glow(g,160+30*sin(ph),143,260,278,'125,166,248',.046+.028*sin(2*ph+.22))
 for(const f of ice[side]){
   const i=f.i
   if(low&&i===3)continue
   const u=(1+f.y+f.k*t/16+.009*sin(ph*2+f.p))%1
   const y=448*u-20
   const gust=(7+7.7*i)*sin(ph+.004*y-.34*i)+4.4*sin(2*ph-.25*i)
   const x=-36+((f.x+gust+(3+1.6*i)*sin(ph*(2+i%2)+f.p)+u*(f.dev+23+15*i)+420)%420)
   if(x<0||x>348||y<9||y>402)continue
   const r=f.w*(.83+.14*sin(ph*4+f.p)+.09*cos(3*ph+f.p))
   g.globalAlpha=f.a*(.84+.16*cos(ph*3+f.p))*(low?.64:1)
   g.drawImage(flake[i],x-r*1.5,y-r*1.81,3*r,3.62*r)
 }
 g.restore()
 g.save();g.globalCompositeOperation='destination-in';g.drawImage((side?paneR:paneL).canvas,0,0);g.restore()
 c.save()
 if(side){c.translate(W,0);c.scale(-1,1)}
 c.drawImage(g.canvas,0,0);c.restore()
}
const mist=make(64,64)
glow(mist,32,32,32,32,'255,225,210',.85)
const roomMotes=Array.from({length:30},(_,i)=>({x:(i<15?140+rnd()*590:820+rnd()*620),y:180+rnd()*700,r:1.8+rnd()*2.8,vx:(rnd()-.5)*14,vy:-5-rnd()*9,ph:rnd()*TAU,f:.6+rnd()*1.2}))
function breath(c,side,ph,low){
 const px=side?1449:62,py=side?928:917
 c.save()
 for(let j=0;j<2;j++)for(let k=0;k<34;k++){
   const u=k/34,m=ph*3+side*1.25+j*.44
   const x=px+5*(j-.5)+(4+14*u)*sin(11*u-m)+u*(8*sin(ph*2-u*4)+4*sin(ph+3*u)-6)
   const y=py-u*(108-9*side),r=6.8+u*19.5
   c.globalAlpha=(low?.052:.112)*(.75+.24*sin(m-u*14))*smooth(0,.14,u)*(1-smooth(.24,1,u))
   c.drawImage(mist.canvas,x-r,y-r*1.33,2*r,r*2.66)
 }
 c.restore()
}
function floatMotes(c,right,t,low){
 const start=right?15:0,end=right?30:15
 for(let i=start;i<end;i++){
   const m=roomMotes[i],p=t*pi/8
   const x=m.x+sin(p*m.f+m.ph)*16,y=170+((m.y-170+t*m.vy+7100)%710)
   const tw=.32+.68*(.5+.5*sin(p*(1+i%3)+m.ph))
   glow(c,x,y,m.r*3.6,m.r*3.6,'255,226,174',(low?.14:.34)*tw)
 }
}
function trainSprite(){
 const c=make(360,84)
 c.scale(2,2);c.translate(23,57/2)
 const car=railGradient(c,[0,-13,0,0],['#5663a7','#701f47','#bb244e','#921b3f','#311b44','#20204a'])
 fill(c,'M2 -2Q-.1 -10 6 -12L34 -12 L35 -2Z',car)
 for(let j=0;j<4;j++){
   const x=2+j*34
   if(j>0)fill(c,'M'+x+' -2v-10h32v10Z',car)
   line(c,'M'+(x+3)+' -11.8h29','rgba(182,197,247,.71)',.9)
   line(c,'M'+(x+2)+' -3.6h29','#de4763',.75)
   for(let i=0;i<5;i++) {
     const X=x+5.6+i*5.52
     c.fillStyle=['#ffc6aa','#ffedb7','#fff4d2','#ffce97','#ffe6c3'][(i+(j%3))%5]
     c.fillRect(X-1.35,-9.3,2.65,3.35)
     glow(c,X,-7,6.4,6.7,'255,80,67',.49)
     glow(c,X,-7.65,2.9,3.6,'255,243,180',.98)
   }
   glow(c,x+17,-6.5,29,10,'255,31,68',.18)
 }
 glow(c,2,-6,12,8,'255,115,95',.89);glow(c,.9,-5,4,3.5,'255,249,192',1)
 glow(c,135,-5,6,5,'251,37,54',.9)
 return c.canvas
}
const carImage=trainSprite()

function railGradient(c,coords,cols){
 const g=c.createLinearGradient(...coords);cols.forEach((v,i)=>g.addColorStop(i/(cols.length-1),v));return g
}
// The lantern, paper ticket and wind chime receive light from the same lamp.
// A second, warm reflection passes over the lower rim once, with the train.
function amber(t){
 const p=t*pi/8
 return .70+.16*sin(p*3)+.065*sin(p*7+.6)+.05*sin(p*2+1.12)
}
function fish(c,x,y,scale,t,pass,low){
 const p=t*pi/8,a=amber(t),turn=.46*sin(p*2-.3)+.14*sin(3*p)
 c.save();c.translate(x,y);c.scale(scale,scale)
 if(low)c.globalAlpha*=.65
 glow(c,0,1,48,41,'98,193,255',.085+.066*sin(p*2-.7))
 // The cold arc crosses just the existing hand-painted highlights.
 const z=-2.11+turn*.72
 const xx=44*cos(z),yy=39*sin(z)
 glow(c,xx,yy,13,13,'182,226,255',.23+.15*cos(2*p))
 glow(c,xx,yy,4.6,4.6,'239,250,255',.28+.19*cos(2*p))
 glow(c,-9,1,16,7,'144,218,255',.13+.11*sin(p*2-.4))
 glow(c,-32,26,14,10,'255,198,146',.43*a*a)
 glow(c,-19,101,10,26,'255,163,123',.22*a*a)
 if(pass>0&&pass<1){
   let m=sin(pi*pass)**2,dx=29-58*pass,dy=31+3.5*(dx/29)**2
   glow(c,dx,dy,22,11,'255,152,91',.58*m)
   glow(c,dx,dy,8.4,3,'255,237,154',.84*m)
   glow(c,-8,85,19,33,'255,171,119',.25*m)
 }
 c.restore()
}
function cabin(c,x,base,slope,scale,idx){
 c.save();c.transform(scale,scale*slope,0,scale,x,base)
 if(idx===0){glow(c,0,-6,20,11,'255,127,67',.43);glow(c,-6,-3,20,4,'255,216,136',.32)}
 let l=idx===0?15:0,r=idx===3?12:0
 c.drawImage(carImage,(23+idx*34-l)*2,0,(34+l+r)*2,84,-l,-28.5,34+l+r,42)
 glow(c,17,-1.3,18,3.9,'255,124,88',.42)
 c.restore()
}

// The track dives behind the snowy pines. All cars share an absolute position.
// Negative space between the two windows takes time to cross at the same speed.
const nearArch=new Path2D('M96 236H119V280H103L98 273L102 263L96 259Z M131 221H236V278H131Z M249 221H319L315 257H249Z')
const farArch=new Path2D('M1251 219H1284V284H1274L1269 270L1264 265L1268 263L1260 252L1251 247L1256 244L1251 241Z M1295 220H1393V249L1386 253L1381 260L1383 264L1377 269L1373 275L1377 279L1371 285H1295Z M1414 211H1444L1441 229L1431 237L1436 240L1427 245L1425 253L1418 263H1414Z M1492 232L1517 224V282H1510L1504 271L1506 266L1498 258L1501 254L1492 245Z')
const track=make(347,83)
const road=x=>243.6+.00049*(342-x)**2
function archPath(a,b,lo,hi){
 let d='M'+a+' '+(road(a)+lo)
 for(let x=a;x<b;x+=5)d+='L'+x+' '+(road(x)+lo)
 d+='L'+b+' '+(road(b)+lo)
 for(let x=b;x>a;x-=5)d+='L'+x+' '+(road(x)+hi)
 return d+'L'+a+' '+(road(a)+hi)+'Z'
}
function buildBridge(){
 const g=track;g.save();g.translate(0,-207)
 g.clip(nearArch)
 // Replace only the painted carriages and preserve the underlying masonry.
 for(let x=132;x<308;x+=1){
   let h=road(x),k=Math.min(1,(x-132)/12,(308-x)/12)
   g.fillStyle=railGradient(g,[x,h-20,x,h+1],['#142b6500','#192f62db','#142d60','#193369','#162c60','#33467a','#7d7596'])
   g.globalAlpha=k;g.fillRect(x,h-20,1.1,22)
 }
 g.globalAlpha=1
 for(let j=0;j<45;j++)glow(g,141+((j*71)%162),road(141+((j*71)%162))-3-((j*17)%15),1.8,2.7,'189,214,255',.11+.14*sin(3*j)**2)
 fill(g,archPath(99,315,-.9,2),'#424579');fill(g,archPath(99,315,-1.4,-.2),'#b589a0')
 for(let x=111;x<318;x+=16){
  const y=road(x)
  g.fillStyle='#a27e9d';g.fillRect(x,y-5,1.15,5)
  glow(g,x,y-4.6,4,5,'255,164,150',.69);glow(g,x,y-4.5,1.6,2.3,'255,221,180',.91)
 }
 g.restore()
}
buildBridge()
function train(c,age){
 c.drawImage(track.canvas,0,207)
 c.save();c.clip(farArch)
 // Far rails emerge for a few metres between branches. No second bridge.
 c.beginPath();c.rect(1230,199,293,99)
 c.moveTo(1356,219);c.lineTo(1339,220);c.quadraticCurveTo(1334,243,1313,267);c.lineTo(1340,270);c.quadraticCurveTo(1351,254,1356,219);c.closePath();c.clip('evenodd')
 const forest=railGradient(c,[0,245,0,285],['#12295de8','#182e62b7','#10275953','#11296800'])
 fill(c,'M1246 243 Q1390 248 1524 268 L1524 289 H1246Z',forest)
 line(c,'M1244 246 Q1393 249 1520 268','rgba(41,57,109,.92)',3.3)
 line(c,'M1244 244 Q1393 247 1520 267','rgba(166,188,244,.62)',1.1)
 for(let x=1263;x<1520;x+=23){
  let d=x-1258,y=244.4+.019*d+.00027*d*d
  line(c,'M'+x+' '+(y+2)+'v24','rgba(12,28,69,.47)',3)
  glow(c,x,y-1,3,3,'231,171,169',.47)
  glow(c,x,y-1,1.4,1.4,'255,222,179',.79)
 }
 
 const head=1544-52*age
 if(head>1085&&head<1551){
   c.save();c.globalAlpha=.76
   for(let i=0;i<4;i++){
     let x=head+i*25,d=x-1258
     cabin(c,x,244.6+.019*d+.00027*d*d,.019+.00054*d,.735,i)
   }
   c.restore()
 }
 c.restore()
 if(head>335||head<-60)return
 c.save();c.clip(nearArch)
 for(let i=0;i<4;i++){
   const x=head+i*25
   cabin(c,x,road(x),.00098*(x-329),.735,i)
 }
 c.restore()
}
function light(c,t,low,age){
 const ph=t*pi/8,pulse=amber(t)
 glow(c,579,273,137,132,'255,155,72',.12*pulse)
 glow(c,583,278,70,58,'255,224,146',.19*pulse)
 glow(c,500,516,21,17,'255,213,128',.036+.086*pulse)
 glow(c,1348,624,16,28,'255,205,101',.02+.14*pulse)
 fish(c,1348,187,.585,t,(age-2.18)/4.35,low)
 glow(c,1346,626,6,7,'255,241,163',.44*pulse**3)
 glow(c,492,518,11,6,'255,237,173',.39*pulse**3)
 glow(c,153,138,43,112,'255,179,119',.046*pulse)
 glow(c,1395,137,46,112,'255,179,119',.036*pulse)
 for(let i=0;i<2;i++){glow(c,i?1447:62,i?928:917,75,35,'254,183,109',.114*pulse);breath(c,i,ph,low)}
}

// The seam between two canvases runs through x=768 in the 1536x1024 painted room.
return function(c,im,right,page,time,mode,pre){
 c.drawImage(im,0,0,1086,1448);pre?.()
 c.save();c.scale(1448/H,1448/H)
 if(right)c.translate(-768,0)
 const t=time%16, reading=mode===1, age=reading?-1:(time%28)-.55
 train(c,age);snow(c,right?1:0,t,reading);light(c,t,reading,age);floatMotes(c,right,t,reading)
 if(!reading)faces(c,page,right?0:blinkAt(eyeTime(time,1.38),1.38),right?blinkAt(eyeTime(time,3.62),3.62):0)
 c.restore()
}
}

function makeReaderCat(){
'use strict'
const make=(w,h)=>{const v=document.createElement('canvas');v.width=w;v.height=h;return v.getContext('2d')}
const W=942,H=1670,pi=Math.PI, sin=Math.sin, cos=Math.cos
const sat=x=>Math.min(1,Math.max(0,x)),sm=x=>sat(x)**2*(3-2*sat(x)),smooth=(a,b,t)=>sm((t-a)/(b-a)),lerp=(a,b,x)=>a+(b-a)*x
const paint=(c,i)=>c.drawImage(i.canvas||i,0,0)
function clip(c,path){c.clip(new Path2D(path))}
function shape(c,path,col){c.fillStyle=col;c.fill(new Path2D(path))}
function stroke(c,path,col,size){c.lineWidth=size;c.strokeStyle=col;c.stroke(new Path2D(path))}
function grad(c,coords,cols){const g=c.createLinearGradient(...coords);cols.forEach((v,i)=>g.addColorStop(i/(cols.length-1),v));return g}
const stamps=new Map()
function glow(c,x,y,w,h,col,a,theta=0){
 if(a<=.00001||w<=0||h<=0)return
 let spot=stamps.get(col)
 if(!spot){
   const b=make(128,128),g=b.createRadialGradient(64,64,0,64,64,64)
   for(const [p,v] of [[0,1],[.22,.78],[.48,.30],[.77,.055],[1,0]])g.addColorStop(p,'rgba('+col+','+v+')')
   b.fillStyle=g;b.fillRect(0,0,128,128)
   spot=b.canvas;stamps.set(col,spot)
 }
 c.save();c.globalAlpha*=Math.min(1,a);c.translate(x,y)
 if(theta)c.rotate(theta)
 c.drawImage(spot,-w,-h,w*2,h*2);c.restore()
}


// Lids are drawn in the unrotated eye frame with independent upper and lower
// contours. Keep a thin lower rim and roll the lashes over the iris on closure.
function lids(c,p,profile){
 const blink=p.blink
 if(blink<.001)return
 function eye(x,y,r,s,w,far){
  const len=Math.hypot(r-x,s-y),z=Math.atan2(s-y,r-x)
  c.save();c.translate(x,y);c.rotate(z);c.scale(len/w,1)
  const q=blink,col=far?['#934165','#c16589','#f19db6','#f699ac']:['#a14761','#cd7288','#ee93a7','#ee92a6']
  const skin=grad(c,[0,-16,4,13],col)
  const a=far?lerp(-18,16,q):lerp(-15,profile?17:15,q)
  const b=far?lerp(-12,17,q):lerp(-12.5,profile?16.9:16,q)
  const end=far?lerp(.4,6.8,q):lerp(-2,.2,q)
  const x1=far?7:14,x2=far?26:52,rx=far?39:w
  const lash='M0 0 C'+[x1,a,x2,b,rx,end].join(' ')
  const top=far?' L37 -5 Q22 -24 6 -13 L1 -8Z':' L74 -8 Q39 -29 9 -12 L3 -6Z'
  c.globalAlpha=smooth(.01,.28,q)
  c.lineCap='round';c.lineJoin='round'
  if(q>.65){
   const lower=profile?'M8 1 Q12 18 20 16 Q48 16 61 5 L63 -2 L16 -5Z':far?'M1 0 Q10 16 15 16 Q30 16 39 10 L39 -3 L7 -4Z':
     'M8 1 Q12 12 16 13 Q51 14 59 4 L64 -3 L15 -5Z'
   c.save();c.globalAlpha*=smooth(.65,.94,q);c.filter='blur(.85px)'
   shape(c,lower,skin);stroke(c,lower,skin,2);c.restore()
  }
  c.save();c.filter='blur(1.15px)';shape(c,lash+top,skin);stroke(c,lash+top,skin,2);c.restore()
  shape(c,lash+top,skin)
  stroke(c,'M5 -5 Q'+w*.43+' '+(-20+12*q)+' '+w*.84+' -7','rgba(116,47,79,.22)',1.1)
  stroke(c,lash,'rgba(96,30,62,.23)',5.5)
  stroke(c,lash,'#451730',lerp(3.7,2.5,q))
  const ink=far?'M0 0 Q-3 -2 -5 -4 Q-3 2 4 '+a*.44+'Z':
    'M'+rx+' '+end+' q5 -1 8 -5 q-3 5 -11 7Z'
  shape(c,ink,'#42142f')
  for(let k=0;k<3;k++){
    let t=far?.04+.07*k:.79+.072*k,l=1-t
    let x0=3*l*l*t*x1+3*l*t*t*x2+t*t*t*rx,ey=3*l*l*t*a+3*l*t*t*b+t*t*t*end
    shape(c,'M'+x0+' '+ey+(far?' q-3 -1 -5 -5 q0 4 3 6Z':' q5 -1 7 -5 q-1 4 -5 6Z'),'#42172e')
  }
  c.restore()
 }
 if(profile){
  // In the side view the bridge occludes most of the rose eye.
  const q=blink
  c.save()
  clip(c,'M477 494 Q489 487 496 492 Q502 499 497.7 513 L494 514 Q492 505 481 497Z')
  c.globalAlpha=smooth(.04,.34,q)
  const h=lerp(493,512,q)
  const path='M480 490 L502 486 L502 '+h+' Q496 '+h+' 482 495Z'
  shape(c,path,grad(c,[488,490,496,513],['#45204b','#7c355a','#cc6a83','#f293a1']))
  stroke(c,'M486 494 Q493 '+(h-1)+' 500 '+h,'#411333',2.15)
  c.restore()
  c.save()
  c.translate(522.3,479.1);c.rotate(.135);c.scale(.941,1.14);c.translate(-546,-479)
  eye(546,479,618,438,77,false);c.restore()
 }else{
   eye(546,479,618,438,77,false);eye(477,518,513,505,40,true)
 }
}
// Deliberately independent clocks. Particles cross the field by whole cycles.
let seed=190319
function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
const panes=[
 'M497 69 Q504 21 548 0 L574 0 L573 54Z M586 0 H652 L653 45 L586 54Z M667 0 H741 L743 32 L666 44Z M760 0 H838 V21 L760 31Z M848 0 H924 L925 10 L848 21Z',
 'M487 84 L573 69 L572 150 L486 165Z M586 68 L652 57 L653 142 L587 150Z M666 57 L745 46 L745 128 L666 140Z M765 45 L922 23 L923 108 L765 126Z',
 'M485 179 L573 165 L575 277 L485 285Z M586 163 L652 155 L653 294 L586 289Z M666 154 L745 143 L745 301 L667 270Z M765 142 L925 121 L925 456 L782 463 L766 305Z'
].join(' ')
const bell='M831 0 H850 V81 Q884 84 890 113 Q894 158 848 165 L845 180 L858 180 Q836 245 810 266 L784 262 Q819 226 826 180 L837 177 L836 166 Q790 161 794 115 Q799 86 831 79Z'
const storms=[[450,1,.68,1.5,.48],[220,2,1.18,2.44,.72],[68,3,2.1,3.95,.86],[13,4,4.7,9.6,.64]]
const snow=storms.flatMap(([n,k,r,s,alpha],i)=>Array.from({length:n},()=>{
 let d=rnd();return {k,i,x:466+rnd()*482,y:rnd()*544,r:r+(s-r)*d,a:alpha*(.48+rnd()*.52),p:rnd()*6.283,tilt:rnd()*2-1}
}))
const particles=Array.from({length:4},(_,i)=>{
 const x=make(64,64)
 if(i>0)glow(x,32,32,32,32,'170,207,255',.7)
 if(i<3)glow(x,32,32,i===0?27:19,i===0?27:21,'230,247,255',.95)
 else glow(x,32,32,22,26,'201,227,255',.9)
 if(i<3){x.beginPath();x.ellipse(32,32,8.7,11,.22,0,pi*2);x.fillStyle=['#c3d9f8','#d6e7ff','#ebf5ff'][i];x.fill()}
 return x.canvas
})
const flurry=make(485,515)
function weather(c,p,profile){
 const q=flurry,t=p.t,phase=t*pi/8
 q.clearRect(0,0,485,515);q.save();q.translate(-456,0)
 clip(q,panes)
 glow(q,645+40*sin(phase),180,310,248,'125,166,248',.058+.03*sin(2*phase))
 for(let f of snow){
   let n=(f.y/544+f.k*t/16+sin(phase+f.p)*.009+.012*sin(phase*2+f.p)*f.i*.18)%1
   if(n<0)n+=1
   const y=-28+544*n
   if(p.low&&f.i===3)continue
   const walk=(4+f.i*2.3)*sin(f.p+phase*(2+f.i%2))+(9+f.i*9.5)*sin(phase-.34*f.i+.003*y)+5.5*sin(phase*2-.25*f.i)+(f.tilt*12+24+f.i*18)*n
   const x=457+((f.x-457+walk+536)%536)
   if(x<477||x>936)continue
   const z=f.r*(.77+.20*sin(phase*4+f.p)+.08*cos(3*phase+f.p))
   q.globalAlpha=f.a*(.8+.18*sin(phase*3+f.p))*(p.low?.62:1)
   q.drawImage(particles[f.i],x-z*1.7,y-z*2.1,z*3.4,z*4.2)
 }
 q.globalAlpha=1;q.globalCompositeOperation='destination-out'
 shape(q,bell,'white')
 shape(q,profile?
  'M464 277 L511 268 L544 257 L560 203 L570 204 L643 260 Q717 256 749 293 Q784 305 797 358 L795 419 L851 503 L456 517Z':
  'M464 263 L489 252 L535 259 L561 202 L570 204 L643 258 Q731 266 757 300 Q784 304 798 363 L796 417 L854 506 L456 517Z','white')
 stroke(q,profile?'M441 252 C453 218 543 179 537 228':'M438 228 C472 182 503 184 503 212','white',11)
 q.restore()
 c.drawImage(q.canvas,456,0)
}
const vapor=make(180,180),mist=make(96,96)
glow(mist,48,48,48,48,'252,221,220',.85)
const catMotes=Array.from({length:18},()=>({x:80+rnd()*780,y:260+rnd()*1100,r:2.2+rnd()*3.2,vy:-6-rnd()*10,ph:rnd()*6.283,f:.7+rnd()*1.1}))
function air(c,p){
 const g=vapor;g.clearRect(0,0,180,180); const t=pi*p.t/8
 for(let j=0;j<3;j++)for(let i=0;i<45;i++){
  const a=i/45,turn=3.8*a-t*4+j*.94
  const r=10.5+26*a, x=90+Math.sin(9*a-4*t+j*.6)*a*30+6*sin(turn)+6*(j-1)+a*12*sin(t)
  const y=155-138*a
  g.globalAlpha=(p.low?.68:1)*(.092+.028*sin(10*a-3*t+j))*(1-sm(a))*(j===1?1.45:.9)*smooth(0,.12,a)
  g.drawImage(mist.canvas,x-r,y-r*1.45,2*r,2.9*r)
 }
 g.globalAlpha=1;c.drawImage(g.canvas,564,1319)
 const strength=amber(p.t)
 glow(c,145,496,124,142,'255,171,84',.22*strength)
 glow(c,160,514,72,62,'255,227,157',.20*strength)
 glow(c,660,1487,107,49,'255,182,113',.135*strength)
 glow(c,56,1018,27,33,'255,193,110',.26*strength**2)
 glow(c,57,1018,8,10,'255,244,184',.54*strength**3)
 glow(c,617,113,45,104,'255,186,146',.065*strength,.064)
 fish(c,842,122,1,p.t,(p.age-1.18)/8.5,p.low)
 for(const m of catMotes){
  const x=m.x+sin(t*m.f+m.ph)*16,y=240+((m.y-240+p.t*m.vy+11200)%1120)
  const tw=.30+.70*(.5+.5*sin(t*1.6+m.ph))
  glow(c,x,y,m.r*3.8,m.r*3.8,'255,224,170',(p.low?.14:.34)*tw)
 }
}

// A single plate at all times. A held blink is a set of small local cels.
// A pause reveals the original untouched picture. The clock only drives the weather.
function prepare(pic){
 const scene=make(W,H);paint(scene,pic)
 const v=make(150,164)
 v.drawImage(pic,535,1320,81,142,0,0,150,164)
 const m=make(150,164);shape(m,'M32 19 Q80 14 100 59 L128 148 L17 148Z','white')
 v.globalCompositeOperation='destination-in';v.filter='blur(10px)';paint(v,m);v.filter='none'
 scene.drawImage(v.canvas,586,1320)
 return scene
}
function blinkAt(t,start){
 const f=t-start
 return f<0||f>=.25?0:smooth(0,.083,f)*(1-smooth(.111,.25,f))
}

const fill=shape,line=stroke
function trainSprite(){
 const c=make(360,84)
 c.scale(2,2);c.translate(23,57/2)
 const car=railGradient(c,[0,-13,0,0],['#5663a7','#701f47','#bb244e','#921b3f','#311b44','#20204a'])
 fill(c,'M2 -2Q-.1 -10 6 -12L34 -12 L35 -2Z',car)
 for(let j=0;j<4;j++){
   const x=2+j*34
   if(j>0)fill(c,'M'+x+' -2v-10h32v10Z',car)
   line(c,'M'+(x+3)+' -11.8h29','rgba(182,197,247,.71)',.9)
   line(c,'M'+(x+2)+' -3.6h29','#de4763',.75)
   for(let i=0;i<5;i++) {
     const X=x+5.6+i*5.52
     c.fillStyle=['#ffc6aa','#ffedb7','#fff4d2','#ffce97','#ffe6c3'][(i+(j%3))%5]
     c.fillRect(X-1.35,-9.3,2.65,3.35)
     glow(c,X,-7,6.4,6.7,'255,80,67',.49)
     glow(c,X,-7.65,2.9,3.6,'255,243,180',.98)
   }
   glow(c,x+17,-6.5,29,10,'255,31,68',.18)
 }
 glow(c,2,-6,12,8,'255,115,95',.89);glow(c,.9,-5,4,3.5,'255,249,192',1)
 glow(c,135,-5,6,5,'251,37,54',.9)
 return c.canvas
}
const carImage=trainSprite()

function railGradient(c,coords,cols){
 const g=c.createLinearGradient(...coords);cols.forEach((v,i)=>g.addColorStop(i/(cols.length-1),v));return g
}
// The lantern, paper ticket and wind chime receive light from the same lamp.
// A second, warm reflection passes over the lower rim once, with the train.
function amber(t){
 const p=t*pi/8
 return .70+.16*sin(p*3)+.065*sin(p*7+.6)+.05*sin(p*2+1.12)
}
function fish(c,x,y,scale,t,pass,low){
 const p=t*pi/8,a=amber(t),turn=.46*sin(p*2-.3)+.14*sin(3*p)
 c.save();c.translate(x,y);c.scale(scale,scale)
 if(low)c.globalAlpha*=.65
 glow(c,0,1,48,41,'98,193,255',.085+.066*sin(p*2-.7))
 // The cold arc crosses just the existing hand-painted highlights.
 const z=-2.11+turn*.72
 const xx=44*cos(z),yy=39*sin(z)
 glow(c,xx,yy,13,13,'182,226,255',.23+.15*cos(2*p))
 glow(c,xx,yy,4.6,4.6,'239,250,255',.28+.19*cos(2*p))
 glow(c,-9,1,16,7,'144,218,255',.13+.11*sin(p*2-.4))
 glow(c,-32,26,14,10,'255,198,146',.43*a*a)
 glow(c,-19,101,10,26,'255,163,123',.22*a*a)
 if(pass>0&&pass<1){
   let m=sin(pi*pass)**2,dx=29-58*pass,dy=31+3.5*(dx/29)**2
   glow(c,dx,dy,22,11,'255,152,91',.58*m)
   glow(c,dx,dy,8.4,3,'255,237,154',.84*m)
   glow(c,-8,85,19,33,'255,171,119',.25*m)
 }
 c.restore()
}
function cabin(c,x,base,slope,scale,idx){
 c.save();c.transform(scale,scale*slope,0,scale,x,base)
 if(idx===0){glow(c,0,-6,20,11,'255,127,67',.43);glow(c,-6,-3,20,4,'255,216,136',.32)}
 let l=idx===0?15:0,r=idx===3?12:0
 c.drawImage(carImage,(23+idx*34-l)*2,0,(34+l+r)*2,84,-l,-28.5,34+l+r,42)
 glow(c,17,-1.3,18,3.9,'255,124,88',.42)
 c.restore()
}
const inset=new Path2D('M766 274 L926 243 L926 334 L795 361 Q788 339 772 331 L766 330 Z')
const railStrip=make(168,116)
function viaduct(){
 const q=railStrip
 q.save();q.translate(-762,-242);q.clip(inset);q.transform(1,-.227,0,1,0,516.5)
 // Keep railings in the foreground and the pine silhouettes above the track.
 const sky=railGradient(q,[0,-40,0,3],['#19287000','#243475c9','#183277','#1b3484','#202f6a','#45437a','#976b85'])
 q.fillStyle=sky;q.fillRect(764,-40,165,43)
 glow(q,877,-30,29,9,'23,52,118',.84)
 glow(q,824,-13,36,14,'35,85,176',.72)
 for(let i=0;i<42;i++){
   let x=766+((i*749+37*i*i)%159),y=-5-(i*87+7*i*i)%33
   glow(q,x,y,1.4+i%4,2+i%4,'160,197,255',.09+.23*sin(3*i)**2)
 }
 stroke(q,'M765 .9H928','#9b7495',3.1)
 stroke(q,'M766 .5H928','#ffb9a0',1.32)
 stroke(q,'M768 3.6H928','#3f437a',1.3)
 q.restore()
}
viaduct()
function train(c,age){
 c.save();c.clip(inset)
 c.drawImage(railStrip.canvas,762,242)
 c.transform(1,-.227,0,1,0,516.5)
 if(age>=0&&age<11.7){
   let head=954-40.7*age
   for(let i=0;i<4;i++)cabin(c,head+55*i,1,0,55/34,i)
 }
 for(let x=770;x<929;x+=15){
   c.fillStyle='#805587';c.fillRect(x,-6,1.9,12)
   glow(c,x,-3,5.7,7,'255,169,130',.7)
   glow(c,x,-4,2.3,4.3,'255,225,154',.87)
 }
 c.restore()
 stroke(c,'M767 326Q782 334 789 346','rgba(184,157,247,.64)',1.35)
}

return function(im,page){
 const plate=prepare(im)
 return function(c,time,mode,pre){
  const p={t:time%16,blink:blinkAt(eyeTime(time,1.76),1.76),low:mode===1,age:mode===0?(time%24)-1.48:-1}
  paint(c,plate);pre?.();train(c,p.age);weather(c,p,!page);air(c,p)
  if(!p.low&&p.blink>0)lids(c,p,!page)
 }
}
}

function makeReaderDragon(){
const make=(w,h)=>{const node=document.createElement('canvas');node.width=w;node.height=h;return node.getContext('2d')}

'use strict'
// 雪夜书房 · 你回来了 | All positions use the original 1024 × 1536 coordinate system.
const W=1024,H=1536,TWO=Math.PI*2,{sin,cos}=Math,cap=x=>Math.min(1,Math.max(0,x)),mix=(a,b,p)=>a+(b-a)*p,smooth=(a,b,x)=>{let s=cap((x-a)/(b-a));return s*s*(3-2*s)}
function path(s){return new Path2D(s)}
function fill(c,p,k){c.fillStyle=k;c.fill(typeof p==='string'?path(p):p)}
function line(c,p,k,r){c.strokeStyle=k;c.lineWidth=r;c.stroke(typeof p==='string'?path(p):p)}
function color(c,xy,cols){const g=c.createLinearGradient(...xy); for(const [i,k] of cols.entries())g.addColorStop(i/(cols.length-1),k);return g}
const stamps=new Map()
function glow(c,x,y,w,h,col,a,theta=0){
 if(a<=.00001||w<=0||h<=0)return
 let spot=stamps.get(col)
 if(!spot){
   const b=make(128,128),g=b.createRadialGradient(64,64,0,64,64,64)
   for(const [p,v] of [[0,1],[.22,.78],[.48,.30],[.77,.055],[1,0]])g.addColorStop(p,'rgba('+col+','+v+')')
   b.fillStyle=g;b.fillRect(0,0,128,128)
   spot=b.canvas;stamps.set(col,spot)
 }
 c.save();c.globalAlpha*=Math.min(1,a);c.translate(x,y)
 if(theta)c.rotate(theta)
 c.drawImage(spot,-w,-h,w*2,h*2);c.restore()
}
function seeded(s){return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}}
function blinkAt(t,a){
 const z=t-a
 return z<0||z>=.246?0:smooth(-.004,.081,z)*(1-smooth(.108,.246,z))
}
function eyes(c,b){
 if(b<=.005)return
 const near=color(c,[611,359,628,395],['#a1546a','#cf6f83','#e48a9a','#ef9da6','#ec97a2'])
 const far=color(c,[723,320,740,349],['#b75a68','#df7d83','#f79799','#fa9fa0','#fda6a2'])
 c.save();c.lineCap='round';c.lineJoin='round'
 function lid(left,skin){
  const e=left?[608,390,618,374,651,346,672,369]:[720,349,717.6,329,744,308,755.2,319.3]
  const z=left?[608,390,626,400.5,654,389,672,369]:[720,349,732,352.5,752,343.5,755.2,319.3]
  const [x,y,p,q,r,s,u,v]=e.map((v,i)=>mix(v,z[i],b))
  const curve='M'+x+' '+y+' C'+[p,q,r,s,u,v].join(' ')
  const crown=left?' Q659 343 634 357 Q615 364 606 389Z':' Q744 301 724 322 Q716 332 720 349Z'
  const rim=left?' C660 374 648 398 622 394 Q612 392 608 390Z':' C756 339 733 350 720 350Z'
  c.save();c.globalAlpha=smooth(.01,.30,b)
  const cover=curve+crown
  if(b>.6){
    c.save();c.globalAlpha*=smooth(.6,.96,b)
    const lower='M'+x+' '+y+' C'+e.slice(2).join(' ')+rim
    fill(c,lower,skin);line(c,lower,skin,2.6);c.restore()
  }
  c.save();c.globalAlpha*=.38;line(c,cover,skin,4.4);c.restore()
  fill(c,cover,skin);line(c,cover,skin,1.35)
  const fold=left?'M615 379 Q643 '+(337+34*b)+' 662 364':'M723 339 Q729 '+(310+11*b)+' 748 316'
  line(c,fold,left?'rgba(96,40,73,.28)':'rgba(132,63,74,.25)',1.45)
  line(c,curve,'rgba(103,38,69,.30)',6)
  line(c,curve,left?'#371c39':'#471a32',mix(5.2,2.85,b))
  line(c,curve,left?'#2d1933':'#3c182c',mix(2.8,1.45,b))
  fill(c,left?'M610 388 Q604 393 593 393 Q602 391 611 384Z':'M752 317 Q760 317 768 311 Q762 319 754 322Z','#34172e')
  for(let i=0;i<4;i++){
    let t=left?.035+i*.073:.965-i*.084,l=1-t
    let X=l*l*l*x+3*l*l*t*p+3*l*t*t*r+t*t*t*u, Y=l*l*l*y+3*l*l*t*q+3*l*t*t*s+t*t*t*v
    let dx=(left?-1:1)*(7.5-i*1.04),dy=left?(-2+1.1*b):(-5+i*.36+2*b)
    fill(c,'M'+X+' '+(Y-1.75)+'q'+[dx*.7,.2,dx,dy].join(' ')+'q'+[-dx*.45,3.75,-dx,3.5-dy].join(' ')+'Z','#39182f')
  }
  if(b>.02&&left){
   line(c,'M657 350 Q655 360 650 364','rgba(249,211,221,.37)',.85)
   line(c,'M607 386 Q619 364 635 355','rgba(221,161,175,.23)',.9)
  }
  c.restore()
 }
 lid(true,near);lid(false,far);c.restore()
}


// Bridge height across two panes; the train remains behind the mullion.
// Render only the track strip, preserving the viaduct and the lights on the water.
function trackBed(g){
 g.save()
 g.transform(1,-.099,0,1,0,364.1)
 const tint=color(g,[175,-26,175,2],['#12266b','#263e83','#273378','#494685','#666aa0','#3a417a'])
 const here='M170 -1L175 -16 Q184 -22 206 -17 L259 -18 L296 -20 L301 -1 L296 4 L176 5Z'
 g.save();g.clip(path(here));g.fillStyle=tint;g.fillRect(168,-25,136,32)
 glow(g,216,-7,44,14,'19,44,95',.44);glow(g,235,-9,29,22,'93,105,170',.28)
 for(let i=0;i<4;i++){let a=185+29*i;glow(g,a,-3,9,7,'253,158,174',.47);glow(g,a,-5,5.8,4.8,'255,195,166',.45)}
 line(g,'M156 3.7L305 3.6','#374781',3.1)
 line(g,'M159 1.6L303 1','#444481',2.1)
 line(g,'M154 -.25L300 -.45','#9989ab',1)
 line(g,'M162 -1.35L307 -1.5','rgba(212,164,166,.74)',1.15)
 for(let i=0;i<7;i++){
  let a=179+17*i
  g.fillStyle='#544a85';g.fillRect(a,-4.7,1.2,4.5)
  glow(g,a,-4.1,4,4,'251,163,160',.9)
  glow(g,a,-4.4,2.5,2.55,'255,232,190',.9)
 }
 const random=seeded(7112)
 for(let i=0;i<19;i++){
  glow(g,181+random()*114,-16+random()*11,1.3+random()*1.5,1.6+random()*2.2,'196,211,254',.16+random()*.45)
 }
 g.restore()
 g.restore()
}
function trainSprite(){
 const c=make(360,84)
 c.scale(2,2);c.translate(23,57/2)
 const car=color(c,[0,-13,0,0],['#5663a7','#701f47','#bb244e','#921b3f','#311b44','#20204a'])
 fill(c,'M2 -2Q-.1 -10 6 -12L34 -12 L35 -2Z',car)
 for(let j=0;j<4;j++){
   const x=2+j*34
   if(j>0)fill(c,'M'+x+' -2v-10h32v10Z',car)
   line(c,'M'+(x+3)+' -11.8h29','rgba(182,197,247,.71)',.9)
   line(c,'M'+(x+2)+' -3.6h29','#de4763',.75)
   for(let i=0;i<5;i++) {
     const X=x+5.6+i*5.52
     c.fillStyle=['#ffc6aa','#ffedb7','#fff4d2','#ffce97','#ffe6c3'][(i+(j%3))%5]
     c.fillRect(X-1.35,-9.3,2.65,3.35)
     glow(c,X,-7,6.4,6.7,'255,80,67',.49)
     glow(c,X,-7.65,2.9,3.6,'255,243,180',.98)
   }
   glow(c,x+17,-6.5,29,10,'255,31,68',.18)
 }
 glow(c,2,-6,12,8,'255,115,95',.89);glow(c,.9,-5,4,3.5,'255,249,192',1)
 glow(c,135,-5,6,5,'251,37,54',.9)
 return c.canvas
}
const carImage=trainSprite()
function rail(g,age){
 if(age<0||age>=12.2)return
 const u=age/12.2
 const x=367-478*(u-.051*sin(TWO*u)), z=.84+.27*u
 g.save();g.globalAlpha=smooth(.25,1.36,age)*(1-smooth(11.55,12.18,age));g.transform(z,-.099*z,0,z,x,364.1-.099*x)
 glow(g,3,-6,27,13,'255,120,111',.27)
 glow(g,-8,-2,28,4,'255,163,130',.3)
 g.drawImage(carImage,-23,-28.5,180,42)
 for(let i=0;i<4;i++)glow(g,15+i*34,-.7,18,3,'255,95,96',.38+.045*sin(age*4+i))
 g.restore()
}
const railMask=path('M66.4 264 L252.5 263 L252.5 391 L66.5 383Z M274.3 246 L337 273 L347 318 Q340 362 319 388 H274.3 Z')
function bridge(c,age){
 c.save();c.clip(railMask)
 trackBed(c);rail(c,age)
 c.restore()
}

// Keep the shadow of the frame and the lit contour of each strand in front of the snowfall.
const glass=path([
'M0 3 L36 6 L37 33 L0 28Z M82 37 L108 0 H227 Q245 27 250 73Z M277 76 Q289 14 329 4 Q367 23 380 65 Q350 55 313 90Z M277 79 L317 87 Q349 60 383 69 L390 104Z M74 0 L90 0 L71 19Z',
'M282 0 L299 0 L282 19Z M353 0 H392 V46 Q379 18 353 0Z M444 0 H454 L444 11Z M460 48 Q465 30 484 25 L506 56 L484 82 L455 79Z',
'M1 45 L23 49 L20 193 L0 188Z M70 116 Q71 72 84 60 L250 97 L250 225 L71 199Z M276 100 L395 124 L397 196 Q364 212 372 239 L275 227Z',
'M0 216 L23 218 L24 354 L0 315Z M67 222 L251 248 L251 422 Q241 422 227 430 L199 438 L68 432Z',
'M275 252 L363 264 Q353 285 346 302 L343 324 Q320 336 316 362 L314 383 Q304 408 294 446 L276 445Z',
'M0 451 L34 455 L34 481 L0 481Z M67 454 L146 461 L122 493 L67 483Z'
].join(' '))
const windscreen=make(523,518)
fill(windscreen,glass,'#fff')
windscreen.globalCompositeOperation='destination-out'
line(windscreen,'M401 193 Q362 226 372 257 Q374 269 356 291 Q337 310 350 340','#fff',4)
line(windscreen,'M316 361 Q319 337 352 323','#fff',3.5)
fill(windscreen,'M313 90 C349 56 400 26 439 57 L447 121 L418 120 Q408 44 313 90Z','#fff')
const spray=make(523,518)
const flakeShapes=Array.from({length:4},(_,j)=>{
 const b=make(50,60)
 glow(b,25,30,24,29,'152,189,255',.72,.32)
 glow(b,25,30,18,24,'218,235,255',.92,.48)
 if(j<3){
  b.beginPath();b.ellipse(25,30,j===0?10.2:7.3,13.9,.53,0,TWO);b.fillStyle=['#abcafa','#d0ecff','#edf4ff'][j];b.fill()
 }
 return b.canvas
})
const noise=seeded(1217)
const crystals=[[570,1,.92,1.73,.50],[244,2,1.4,2.72,.79],[84,3,2.67,4.1,.93],[15,4,5.2,10.2,.71]].flatMap(([n,k,r,s,a],j)=>Array.from({length:n},()=>({x:noise()*662,y:noise(),j,k,tilt:noise()*29-16,phase:noise()*TWO,r:mix(r,s,noise()),a:a*(.60+.4*noise())})))
function storm(c,t,read){
 const g=spray,ph=t*TWO/16
 g.clearRect(0,0,523,518)
 glow(g,253+80*sin(ph+.3),190,310,305,'134,162,248',.086+.034*cos(ph*2))
 for(let f of crystals){
  const {j,k,phase}=f
  if(read&&(j===3||f.a<.34))continue
  const u=(1+f.y+k*t/16+.01*sin(2*ph+phase))%1,y=586*u-35
  const wind=(13+9*j)*sin(ph-.34*j+.003*y)+6*sin(2*ph-.27*j)
  const x=((f.x+wind+f.tilt*u-(.36+.028*j)*y+(5+1.2*j)*sin(phase+ph*(j%2+2))+662*2)%662)-62
  if(x< -13||x>514||y>517||y< -18)continue
  let r=f.r*(.87+.16*sin(4*ph+phase)+.09*cos(3*ph-phase))
  g.globalAlpha=f.a*(.87+.13*cos(3*ph-phase))*(read?.69:1)
  g.drawImage(flakeShapes[j],x-1.43*r,y-1.89*r,2.86*r,3.78*r)
 }
 g.globalAlpha=1;g.save();g.globalCompositeOperation='destination-in';g.drawImage(windscreen.canvas,0,0);g.restore()
 c.drawImage(g.canvas,0,0)
}
const vapour=make(70,70)
glow(vapour,35,35,35,35,'255,230,223',.92)
const drgMotes=Array.from({length:20},()=>({x:120+noise()*820,y:240+noise()*1080,r:2.2+noise()*3.2,vy:-6-noise()*9,ph:noise()*TWO,f:.7+noise()*1.1}))
function hotTea(c,ph,reading){
 c.save()
 for(let j=0;j<3;j++)for(let m=0;m<56;m++){
  let u=m/56,flow=3*ph+.59*j
  const y=1350-255*u-7*sin(7*u+ph)
  const x=843+21*j+112*u+u*(40*sin(8*u-flow)+15*cos(12*u+ph))+8*sin(10*u-2*ph+j)
  const r=13.5+32*u+3.1*cos(4*ph-7*u)
  c.globalAlpha=(reading?.048:.092)*(.80+.2*sin(flow-11*u))*smooth(0,.19,u)*(1-smooth(.31,1,u))
  c.drawImage(vapour.canvas,x-r*1.24,y-r*1.79,r*2.48,r*3.58)
 }
 c.restore()
}
function light(c,t,reading){
 const p=t*TWO/16,a=.56+.22*sin(3*p)+.14*sin(5*p+.9)+.05*cos(8*p)
 glow(c,994,363,176,164,'255,170,97',.14+.16*a)
 glow(c,994,361,92,86,'255,239,160',.22*a)
 glow(c,716,923,44,9,'255,222,150',.24*a,-.31)
 glow(c,688,938,18,24,'254,192,96',.18*a,.16)
 glow(c,568,501,14,17,'255,191,112',.17*a)
 glow(c,969,1359,94,35,'255,179,115',.18*a)
 for(const [x,y] of [[690,928],[812,445],[567,505]]){
   glow(c,x,y,13,12,'255,239,179',.22*a*a)
 }
 for(const m of drgMotes){
   const x=m.x+sin(p*m.f+m.ph)*16,y=220+((m.y-220+t*m.vy+11000)%1100)
   const tw=.30+.70*(.5+.5*sin(p*1.6+m.ph))
   glow(c,x,y,m.r*3.8,m.r*3.8,'255,224,170',(reading?.14:.34)*tw)
 }
 hotTea(c,p,reading)
}
function draw(c,im,clock,blink=0,age=-1,mode=0,pre){
 c.save();c.scale(1,1)
 c.drawImage(im,0,0,W,H);pre?.()
 if(mode!==2){
  const t=clock%16, reading=mode===1
  bridge(c,reading?-1:age)
  storm(c,t,reading);light(c,t,reading)
  if(!reading)eyes(c,blink)
 }
 c.restore()
}


return (c,im,time,mode,pre)=>draw(c,im,time,blinkAt(eyeTime(time,1.58),1.58),time%24-1.65,mode,pre)
}

// The game is a third illustration of the same scene. Values are measured
// on each original separately, including the asymmetric eyelid silhouettes.
function makeConsoleStudy(im,side){
 const {sin,cos,PI}=Math
 const data=side?{
  lamp:[83,445],fish:[842,125],ticket:[91,1266],cup:[658,1424],button:[402,849],
  arch:'M486 101 Q516 32 556 29 L928 1 V416 L904 420 L903 398 Q921 366 877 368 L792 412 L789 442 L571 452 L546 406 L489 421 Z',
  masks:[[570,0,16,458],[651,0,16,458],[744,0,22,460],[798,0,93,166],[780,166,79,105]],
  bars:['M478 174 L935 112','M484 362 L921 339','M524 75 L905 23'],
  track:[715,335,881,291],visors:[
   [287,669,295,651,331,644,338,662,307,685,322,680,294,646,330,640,'#a34968','#f4a3b0',-1],
   [381,628,381,605,413,595,431,587,396,636,428,613,378,600,413,589,'#c5586e','#faa0a5',1]]
 }:{
  lamp:[194,400],fish:[886,116],ticket:[209,1137],cup:[717,1278],button:[488,767],
  arch:'M562 94 Q592 21 684 2 H1060 V378 L949 386 L947 344 Q916 306 837 372 L834 397 L645 407 L616 374 L562 374 Z',
  masks:[[640,0,14,420],[712,0,14,420],[797,0,17,420],[961,0,20,412],[842,0,88,157],[827,157,72,84]],
  bars:['M558 159 L1061 79','M588 331 L1060 303','M581 72 L825 32'],
  track:[769,303,1042,249],visors:[
   [388,604,393,589,423,580,431,598,407,618,420,610,389,583,424,577,'#9b4165','#f5a3ae',-1],
   [470,568,470,545,503,534,518,528,487,571,511,558,469,539,503,529,'#bc576c','#faa0a3',1]]
 }
 const arch=new Path2D(data.arch),mask=new Path2D()
 mask.rect(0,0,im.width,im.height)
 // Remove the union of mullions, ribbon, and the glass ornament. Use separate
 // clips for intersecting silhouettes so that crossings stay fully occluded.
 const holes=data.masks.map(r=>{const p=new Path2D(mask);p.rect(...r);return p})
 for(const line of data.bars){
  const [x,y,X,Y]=line.match(/\d+/g).map(Number),p=new Path2D(mask)
  p.moveTo(x,y-5);p.lineTo(X,Y-5);p.lineTo(X,Y+5);p.lineTo(x,y+5);p.closePath();holes.push(p)
 }
 const cache=new Map()
 function glow(c,x,y,rx,ry,color,alpha){
   if(alpha<.001)return
   let s=cache.get(color)
   if(!s){
    s=document.createElement('canvas');s.width=s.height=96
    const g=s.getContext('2d'),a=g.createRadialGradient(48,48,0,48,48,48)
    for(const [r,v] of [[0,1],[.25,.7],[.58,.18],[1,0]])a.addColorStop(r,'rgba('+color+','+v+')')
    g.fillStyle=a;g.fillRect(0,0,96,96);cache.set(color,s)
   }
   const a=c.globalAlpha;c.globalAlpha=a*alpha;c.drawImage(s,x-rx,y-ry,rx*2,ry*2);c.globalAlpha=a
 }
 const warm='255,190,105',frost='185,222,255',screenCool='148,196,255'
 let seed=877215
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const flakes=Array.from({length:320},(_,j)=>[rand(),rand(),rand()*6.283,j%5===0?3:j%2===0?2:1,.75+rand()*1.9])
 const motes=Array.from({length:20},()=>[60+rand()*(side?820:960),200+rand()*(side?1120:980),2+rand()*3,-6-rand()*9,rand()*6.283,.7+rand()*1.1])
 const screenPos=side?[350,795]:[436,718]
 const ease=x=>x<0?0:x>=1?1:x*x*(3-2*x)
 function lids(c,b){
   if(b<.001)return
   for(const [x,y,u,v,w,h,X,Y,a,d,e,f,k,l,m,n,deep,soft,dir] of data.visors){
     c.save()
     const q=(z,t)=>z+(t-z)*b
     const g=c.createLinearGradient(x,y-14,x+8,y+6)
     g.addColorStop(0,deep);g.addColorStop(.74,soft);g.addColorStop(1,soft)
     const lid=new Path2D()
     lid.moveTo(x,y);lid.bezierCurveTo(q(u,a),q(v,d),q(w,e),q(h,f),X,Y)
     const area=new Path2D(lid)
     area.bezierCurveTo(m,n,k,l,x,y);area.closePath()
     c.globalAlpha=ease(b/.23);c.fillStyle=g;c.fill(area)
     if(b>.65){
       const alpha=c.globalAlpha
       c.globalAlpha*=ease((b-.65)/.3);c.strokeStyle=soft;c.lineWidth=dir>0?3.8:2.4
       c.beginPath();c.moveTo(x,y);c.bezierCurveTo(a,d,e,f,X,Y);c.stroke()
       c.globalAlpha=alpha
     }
     c.lineCap='round';c.strokeStyle='#431731';c.lineWidth=4.3-1.95*b;c.stroke(lid)
     for(const f0 of [.08,.17,.25]){
      const t=dir<0?f0:1-f0,i=1-t
      const A=x*i**3+3*q(u,a)*i*i*t+3*q(w,e)*i*t*t+X*t**3
      const B=y*i**3+3*q(v,d)*i*i*t+3*q(h,f)*i*t*t+Y*t**3
      c.beginPath();c.moveTo(A,B);c.quadraticCurveTo(A+2*dir,B+1,A+4*dir,B-2+5*b)
      c.lineWidth=1.25;c.stroke()
     }
     const endX=dir<0?x:X,endY=dir<0?y:Y
     c.beginPath();c.moveTo(endX-4*dir,endY+1)
     c.quadraticCurveTo(endX+3*dir,endY+2,endX+7*dir,endY-5)
     c.quadraticCurveTo(endX+2*dir,endY,endX-4*dir,endY-1);c.fillStyle='#40162d';c.fill()
     c.restore()
   }
 }
 return function(c,time,mode,pre){
   c.drawImage(im,0,0);pre?.()
   const read=mode===1,t=((time%16)+16)%16,p=PI*t/8,amp=read ? .42 : 1
   const age=(time%24)-1.25,sweep=read?0:ease(age/.85)*(1-ease((age-6.8)/1.2))
   c.save();c.clip(arch);for(const path of holes)c.clip(path,'evenodd')
   for(let i=0;i<(read?140:flakes.length);i++){
     const [u,v,s,r,w]=flakes[i],x=(side?465:545)+u*540+sin(p*(1+r*.35)+s)*(8+r*4)
     const y=((v+r*t/16)%1)*515-26
     glow(c,x,y,w*(r+.85),w*(r+.95),frost,amp*(.54+.22*cos(p*2+s)))
   }
   // The train is already on the illustration. Move light along its windows.
   if(sweep){
    const [x,y,X,Y]=data.track
    for(let i=0;i<26;i++){
     const f=i/25,a=Math.exp(-Math.pow((f-1.13+age*.175)*5,2))*sweep
     glow(c,x+f*(X-x),y+f*(Y-y),10.5,9,warm,a*.86)
    }
   }
   c.restore()
   const pulse=.55+.25*sin(2*p)+.2*sin(5*p+1.2)
   const gamePulse=.50+.24*sin(3.4*p+.6)+.18*sin(7*p+1.9)+.08*cos(11*p)
   glow(c,...data.lamp,162,142,warm,(.09+.20*pulse)*amp)
   glow(c,...screenPos,118,86,screenCool,(.05+.13*gamePulse)*amp)
   glow(c,screenPos[0],screenPos[1]-68,88,68,screenCool,(.03+.08*gamePulse)*amp)
   glow(c,...data.fish,36,24,frost,(.08+.16*pulse)*amp)
   glow(c,data.fish[0]-6,data.fish[1]+25,34,20,warm,sweep*.36)
   glow(c,...data.ticket,24,28,warm,(.05+.11*pulse)*amp)
   glow(c,...data.button,18,16,warm,(.05+.18*gamePulse)*amp)
   for(const [mx,my,mr,mvy,mph,mf] of motes){
    const x=mx+sin(p*mf+mph)*15,y=180+((my-180+t*mvy+11000)%1100)
    const tw=.30+.70*(.5+.5*sin(p*1.7+mph))
    glow(c,x,y,mr*3.6,mr*3.6,'255,226,174',(.14+.22*tw)*amp)
   }
   for(let i=0;i<24;i++){
    const f=i/23
    glow(c,data.cup[0]+18*sin(p*2+f*5),data.cup[1]-9-128*f,12+f*19,21,'244,232,250',.092*amp*sin(PI*f))
   }
   if(!read){
    const t0=eyeTime(time,3.62)-3.62
    lids(c,ease(t0/.089)*(1-ease((t0-.114)/.139)))
   }
 }
}

// Coordinates for different paintings must never be interchanged.
const presets=Object.freeze({
 fireplace_camp:[.5,.53],bailong:[.335,.31],study_bailong:[1,.42],study_gemini:[.42,.5]
})
const portrait={fireplace_camp:[841,1870,.5,.68],bailong:[841,1870,.28,.51],
 study_bailong:[1024,1536,.63,.45],study_gemini:[942,1670,.145,.43]}
const crop=(a,b)=>[0,1].map(i=>Number.isFinite(a?.[i])?Math.min(1,Math.max(0,a[i])):b[i])
function select(id,w,h,opts={}){
 const pair=Boolean(opts.paired),page=id!=='study_gemini'?0:
  opts.variant==='crunch'?2:opts.variant==='game'?0:opts.variant==='glance'||opts.glance?1:0
 const game=id==='study_gemini'&&page===0
 if(id==='gemini'&&pair)return {file:null,width:1086,height:1448,position:[0,.31],side:false,page,fit:'contain'}
 if(!Object.hasOwn(presets,id))throw new Error('Unknown scene '+id)
 const side=!pair&&(opts.sidebar??(w/h<.60))
 const [width,height,x,y]=side?(game?[941,1672,.4,.48]:portrait[id]):[1086,1448,...presets[id]]
 let position=[x,y]
 if(!game&&side&&id==='study_gemini'&&w/h<.43)position=[.06,y]
 if(!side&&!pair&&id.startsWith('study_'))position=id.endsWith('gemini')?[.40,.31]:[.5,.31]
 if(pair&&id==='bailong')position=[1,.31]
 const file=(side?'sidebar/':page?'alternate/':'art/')+id+(['','_glance','_crunch'][page])+'.png'
 if(!side&&!pair&&w/h>.79)position=[.5,.5]
 return {file,width,height,side,page,variant:id==='study_gemini'?['game','glance','crunch'][page]:undefined,position,fit:pair||(!side&&w/h>.79)?'contain':'cover'}
}
// Irregular intervals, independently phased. The repeated 16 s light cycle never triggers a blink.
function eyeTime(time,start){
 const local=(time-start+9600)%96
 const marks=start>3||start===1.76?catMarks:dragonMarks
 for(const at of marks)if(local>=at&&local-at<.32)return start+(local-at)
 return -1
}
const dragonMarks=[0,5.87,13.22,18.48,27.22,34.83,40.94,45.26,52.14,61.03,68.36,73.18,82.95,88.54]
const catMarks=[0,7.38,11.89,19.61,26.82,33.89,37.51,44.7,52.83,59.37,65.76,73.32,78.57,87.19,91.96]
function factory(id,img,s){
 if(id==='study_gemini'&&!s.page)return makeConsoleStudy(img,s.side)
 if(id==='fireplace_camp')return makeCamp()(img,!s.side)
 if(id==='bailong'||id==='gemini')return makeRail()(img,id==='gemini'?2:s.side?0:1)
 if(!s.side){
   const room=makeRoom()
   return (c,t,m,pre)=>room(c,img,id==='study_gemini',s.page===1?1:0,t,m,pre)
 }
 if(id==='study_gemini')return makeReaderCat()(img,s.page===1?1:0)
 const left=makeReaderDragon()
 return (c,t,m,pre)=>left(c,img,t,m,pre)
}
const _paintCache=new Map()
function _cachedPaint(key,id,img,spec){
 let rec=_paintCache.get(key)
 if(rec){_paintCache.delete(key);_paintCache.set(key,rec);return rec}
 rec={fn:factory(id,img,spec),paper:img}
 _paintCache.set(key,rec)
 while(_paintCache.size>2){
  const k=_paintCache.keys().next().value,old=_paintCache.get(k)
  _paintCache.delete(k)
  if(old?.paper){old.paper.width=0;old.paper.height=0}
 }
 return rec
}
function mount(canvas,options={}){
 const id=options.scene,ctx=canvas.getContext('2d')
 if(!Object.hasOwn(presets,id)&&!(id==='gemini'&&options.paired))throw new Error('Unsupported scene '+id)
 const reduced=root.matchMedia?.('(prefers-reduced-motion: reduce)')
 const get=()=>typeof options.image==='function'?options.image():options.image||canvas.parentElement?.querySelector('img')
 let img=null,cachedImg=false,spec=null,paint=null,src=null,srcKey='',position=options.position,ratio=0,dead=false
 let running=options.running!==false,visible=true,fps=options.fps||18,amount=options.amount??1
 let raf=0,prev=-Infinity,w=0,h=0,failed=false
 const live=()=>!dead&&visible&&!document.hidden&&running&&amount>0&&!reduced?.matches&&w>=8&&h>=8
 function reset(){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height)}
 function invalidate(){if(img&&!cachedImg&&'width' in img){img.width=0;img.height=0};paint=null;img=null;cachedImg=false;spec=null;srcKey='';failed=false}
 function size(){
   const cw=canvas.clientWidth,ch=canvas.clientHeight
   // Bound the animated backing store on large Retina panels. Small
   // sidebars keep full resolution. The background image is unchanged.
   const pixelBudget=options.paired?1500000:3000000
   const d=Math.min(2,root.devicePixelRatio||1,Math.sqrt(pixelBudget/Math.max(1,cw*ch)))
   if(cw===w&&ch===h&&d===ratio)return false
   w=cw;h=ch;ratio=d
   const ok=w>=8&&h>=8
   canvas.width=ok?Math.round(w*d):0;canvas.height=ok?Math.round(h*d):0
   return true
 }
 function prepare(){
   const im=get()
   if(src!==im){
    src?.removeEventListener?.('load',reload);src=im;src?.addEventListener?.('load',reload);invalidate()
   }
   if(!im||im.complete===false)return false
   const key=im.currentSrc||im.src||im
   if(key===srcKey&&img)return !failed
   if(key===srcKey&&failed)return false
   srcKey=key;failed=false;paint=null;img=null
   const iw=im.naturalWidth??im.width,ih=im.naturalHeight??im.height
   if(!iw||!ih){srcKey='';return false}
   const pair=id==='gemini'||options.paired
   const side=!pair&&(options.sidebar??(Math.abs(iw/ih-.75)>.012))
   spec=select(id,w,h,{paired:pair,sidebar:side,variant:options.variant,glance:options.glance})
   if(Math.abs((iw/ih)/(spec.width/spec.height)-1)>.005){
    failed=true;options.onError?.(new Error('Unexpected aspect ratio for '+id));return false
   }
   const paper=document.createElement('canvas')
   paper.width=spec.width;paper.height=spec.height
   paper.getContext('2d').drawImage(im,0,0,paper.width,paper.height)
   img=paper
   return true
 }
 function frame(t){
   if(dead)return
   size()
   if(w<8||h<8)return
   reset()
   if(!prepare())return
   const d=spec,clock=t??options.timeSource?.()??performance.now()/1000
   const mode=amount<=0||reduced?.matches?2:amount<=.55?1:0
   const [x,y]=crop(position,d.position)
   const fit=options.fit||d.fit,scale=(fit==='contain'?Math.min:Math.max)(canvas.width/d.width,canvas.height/d.height)
   const dx=(canvas.width-d.width*scale)*x,dy=(canvas.height-d.height*scale)*y
   const pre=options.beforeFrame?()=>{
     ctx.save()
     try{options.beforeFrame(ctx,clock,amount,id)}finally{ctx.restore();ctx.beginPath()}
   }:null
   ctx.save()
   try{
     ctx.translate(dx,dy);ctx.scale(scale,scale);ctx.beginPath();ctx.rect(0,0,d.width,d.height);ctx.clip()
     ctx.globalCompositeOperation='source-over'
     if(mode===2){ctx.drawImage(img,0,0);pre?.()}
     else{
       if(!paint){
         if(id==='bailong'||id==='fireplace_camp'){
           const rec=_cachedPaint(`${id}|${d.side?1:0}|${d.width}x${d.height}|${srcKey}`,id,img,spec)
           paint=rec.fn
           if(rec.paper===img)cachedImg=true
         }else{
           paint=factory(id,img,spec)
         }
       }
       paint(ctx,clock,mode,pre)
     }
     options.afterFrame?.(ctx,clock,amount,id)
   }catch(err){
     failed=true;paint=null;reset()
     if(options.onError)options.onError(err);else throw err
   }finally{ctx.restore()}
 }
 function next(){if(!raf&&live()&&!failed)raf=requestAnimationFrame(tick)}
 function stop(){if(raf)cancelAnimationFrame(raf);raf=0}
 function tick(stamp){
   raf=0;if(dead)return
   size()
   if(!live())return
   if(stamp-prev>=1000/Math.max(1,Math.min(fps,60))-.5){
    const step=1000/Math.max(1,Math.min(fps,60))
    prev=!Number.isFinite(prev)||stamp-prev>step*2?stamp:prev+step
    frame(options.timeSource?.(stamp)??stamp/1000)
   }
   next()
 }
 function previewPlate(){
   if(dead)return
   size()
   if(w<8||h<8)return
   reset()
   if(!prepare())return
   const d=spec,[x,y]=crop(position,d.position)
   const fit=options.fit||d.fit,scale=(fit==='contain'?Math.min:Math.max)(canvas.width/d.width,canvas.height/d.height)
   const dx=(canvas.width-d.width*scale)*x,dy=(canvas.height-d.height*scale)*y
   ctx.save()
   try{ctx.translate(dx,dy);ctx.scale(scale,scale);ctx.beginPath();ctx.rect(0,0,d.width,d.height);ctx.clip();ctx.drawImage(img,0,0)}
   finally{ctx.restore()}
 }
 function refresh(){if(dead)return;stop();size();if(document.hidden||!visible)return;frame();next()}
 function reload(){if(!dead){invalidate();refresh()}}
 function visibility(){if(document.hidden||!visible)stop();else refresh()}
 const ownLoop=options.running!==false
 const ro=ownLoop&&typeof ResizeObserver!=='undefined'?new ResizeObserver(refresh):null
 const io=ownLoop&&typeof IntersectionObserver!=='undefined'?new IntersectionObserver(e=>{visible=e[0]?.isIntersecting!==false;visibility()}):null
 if(ownLoop){
  ro?.observe(canvas);io?.observe(canvas);root.addEventListener('resize',refresh)
  reduced?.addEventListener?.('change',refresh);document.addEventListener('visibilitychange',visibility)
  refresh()
 }else if(options.deferBake){
  previewPlate()
 }else{
  refresh()
 }
 return {
   resize:refresh,render:frame,
   setPosition(p){if(position?.[0]!==p?.[0]||position?.[1]!==p?.[1]){position=p;refresh()}},
   setFPS(n){if(Number.isFinite(n)&&n>0)fps=n},
   setAmount(n){if(Number.isFinite(n)&&n!==amount){amount=n;refresh()}},
   setPlaying(b){if(running!==!!b){running=!!b;if(running)refresh();else stop()}},
   setSource(im,config={}){if(dead)return
     if(config.scene&&config.scene!==id)throw new Error('Remount to change scene')
     if('glance' in config&&!('variant' in config))options.variant=undefined
     options={...options,...config,image:im};position=config.position;reload()},
   destroy(){if(dead)return;dead=true;stop();ro?.disconnect();io?.disconnect()
    if(ownLoop){root.removeEventListener('resize',refresh);reduced?.removeEventListener?.('change',refresh)
    document.removeEventListener('visibilitychange',visibility)}
    src?.removeEventListener?.('load',reload);src=null;invalidate();options={};reset();canvas.width=0;canvas.height=0;w=0;h=0;ratio=0}
 }
}
root.FinaleMotion=Object.freeze({presets,select,mount})


})(typeof window==='undefined'?globalThis:window)
