/* Solis Reader • one timer for a single view or a diptych.
 * Mount each canvas with running:false. Stop this clock before destroying those handles. */
(function(root){
'use strict'
function create(handles,{host,amount=1,paused=false,start=0,onFrame,clock,onError}={}){
 const media=root.matchMedia?.('(prefers-reduced-motion: reduce)')
 let dead=false,visible=true,raf=0,timer=0,prev=-Infinity,slow=0,lastCost=0
 let held=start,epoch=performance.now()
 const now=(stamp=performance.now())=>paused?held:(clock?clock(stamp):held+Math.max(0,(stamp-epoch)/1000))
 function cancel(){if(raf)root.cancelAnimationFrame(raf);if(timer)clearTimeout(timer);raf=0;timer=0}
 function active(){return !dead&&!document.hidden&&visible&&(!host||(host.clientWidth>=8&&host.clientHeight>=8))}
 function tick(stamp){
   raf=0
   if(!active()||paused||media?.matches||amount<=0)return
   const limit=amount<=.55?10:18
   const interval=1000/(slow?Math.min(limit,slow):limit)
   if(stamp-prev>=interval-4){
     prev=!Number.isFinite(prev)||stamp-prev>2*interval?stamp:prev+interval
     const before=performance.now()
     draw(now(stamp))
     lastCost=.9*lastCost+.1*(performance.now()-before)
     if(lastCost>64) slow=9
     else if(lastCost>39&&slow!==9)slow=12
     else if(lastCost<29)slow=0
   }
   enqueue()
 }
 function enqueue(){
   if(raf||timer||!active()||paused||media?.matches||amount<=0)return
   const limit=amount<=.55?10:18
   const interval=1000/(slow?Math.min(limit,slow):limit)
   const wait=Number.isFinite(prev)?Math.max(0,prev+interval-performance.now()-8):0
   if(wait>=14){
     timer=setTimeout(()=>{timer=0;if(active()&&!paused&&!media?.matches&&amount>0)raf=root.requestAnimationFrame(tick)},wait)
   }else{
     raf=root.requestAnimationFrame(tick)
   }
 }
 function draw(t){
   try{for(const h of handles)h.render(t);onFrame?.(t)}
   catch(e){cancel();paused=true;if(onError)onError(e);else throw e}
 }
 function refresh(){cancel();if(active()){prev=-Infinity;draw(now());enqueue()}}
 const io=host&&typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{visible=entries[entries.length-1].isIntersecting;refresh()}):null
 const ro=host&&typeof ResizeObserver!=='undefined'?new ResizeObserver(refresh):null
 if(host){ro?.observe(host);io?.observe(host)}
 document.addEventListener('visibilitychange',refresh)
 media?.addEventListener?.('change',refresh)
 for(const h of handles)h.setAmount(amount)
 refresh()
 return {
  time:now,refresh,
  seek(s){if(!dead&&!clock&&Number.isFinite(s)){held=Math.max(0,s);epoch=performance.now();refresh()}},
  setAmount(n){if(!dead&&Number.isFinite(n)){amount=n;for(const h of handles)h.setAmount(n);refresh()}},
  setPaused(b){if(!dead&&!!b!==paused){held=now();epoch=performance.now();paused=!!b;refresh()}},
  destroy(){if(dead)return;dead=true;cancel();ro?.disconnect();io?.disconnect()
   document.removeEventListener('visibilitychange',refresh);media?.removeEventListener?.('change',refresh);handles=[]}
 }
}
root.FinaleClock=Object.freeze({create})
})(typeof window==='undefined'?globalThis:window)
