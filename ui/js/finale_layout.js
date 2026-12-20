/* Solis Reader • edge-to-edge responsive cover layout for Finale scenes. All values are CSS pixels.
 * Load after finale-motion.js. Geometry only, no DOM access. */
(function(root){
'use strict'
const SINGLE_POS={
  main:{
    fireplace_camp:[.50,.44],
    bailong:[.42,.25],
    study_bailong:[.54,.24],
    study_gemini_game:[.46,.28],
    study_gemini:[.46,.24],
  },
  side:{
    fireplace_camp:[.50,.56],
    bailong:[.38,.36],
    study_bailong:[.55,.28],
    study_gemini_game:[.45,.30],
    study_gemini:[.46,.28],
  },
}
const PAIR_POS={
  bailong:[.92,.24],
  gemini:[.08,.26],
  study_bailong:[.84,.26],
  study_gemini:[.16,.28],
}
function pickSinglePos(scene,side,variant){
  const tbl=side?SINGLE_POS.side:SINGLE_POS.main
  if(scene==='study_gemini'&&(variant==='game'||!variant))return tbl.study_gemini_game.slice()
  return (tbl[scene]||[.5,.30]).slice()
}
function arrange(ids,width,height,{glance=false,variant,prevSide}={}){
  const paired=ids.length===2
  const W=Math.floor(width),H=Math.floor(height)
  const bw=paired?Math.floor((W-2)/2):W
  if(bw<8||H<8)return []
  const ratio=bw/H
  // Hysteresis prevents rapid main<->sidebar image swaps while smoothly dragging the pane edge
  const useSide=!paired&&(prevSide===true?ratio<.65:prevSide===false?ratio<.58:ratio<.61)
  return ids.map((scene,i)=>{
    const d=root.FinaleMotion.select(scene,bw,H,{paired,sidebar:useSide,glance,variant})
    const x=paired?(i?bw+2:0):0
    const w=paired?(i?(W-bw-2):bw):W
    const y=0,h=H
    const position=paired
      ?(PAIR_POS[scene]||[i?0:1,.28]).slice()
      :pickSinglePos(scene,d.side,d.variant)
    // When each half becomes tall, keep the two faces in frame while
    // continuing to cover every pixel and preserving the two-pixel seam.
    if(paired&&(scene==='bailong'||scene==='gemini')&&ratio<.75){
      const visible=ratio/(d.width/d.height)
      if(visible<1){
        const focalX=scene==='bailong' ? .36 : .81
        const center=(focalX-.5*visible)/(1-visible)
        position[0]=Math.max(0,Math.min(1,center))
      }
    }
    return {...d,scene,paired,glance:d.page===1,x,y,w,h,position,fit:'cover'}
  })
}
root.FinaleLayout=Object.freeze({arrange})
})(typeof window==='undefined'?globalThis:window)
