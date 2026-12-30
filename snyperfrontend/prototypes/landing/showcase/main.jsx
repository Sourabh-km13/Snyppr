import React, { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { scroll } from 'motion'
import '@fontsource-variable/ibm-plex-sans'
import mark from '../../../public/favicon.svg'
import chat from './copilot.png'
import sessions from './sessions.png'
import calendar from './calendar.png'
import chartCapture from './btc-published-setup.png'
import detailCapture from './btc-analysis-detail.png'
import headlineCapture from './headline.png'
import consultationCapture from './consultation.png'
import { chapters as workspaceChapters, depthChapters, frame } from './timeline.mjs'
import './style.css'

const deep=location.pathname.includes('depth')
const chapters=deep?depthChapters:workspaceChapters
const other=deep?'workspace':'depth'
const issue=deep?'B':'A'
const headline='BTC / USDT'
const relief=new URL('./relief.webp',import.meta.url).href

function Chart() {
  const trace=Array.from({length:55},(_,i)=>167-i*1.82+16*Math.sin(i*.28)+7*Math.cos(i*1.45)+5*Math.sin(i*.91))
  return <svg viewBox="0 0 660 230" preserveAspectRatio="none" aria-hidden="true">
    {trace.map((close,i)=>{const open=trace[i-1]??close+4,x=20+i*11.4,ink=close<open?'#bbded4':'#bd949e'
      return <g key={i} stroke={ink} fill={ink}><path d={`M${x} ${Math.min(open,close)-6}V${Math.max(open,close)+7}`}/><rect x={x-2.7} y={Math.min(open,close)} width="5.4" height={Math.max(2,Math.abs(open-close))}/><rect x={x-3} y={218-3*Math.abs(close-open)} width="6" height={3*Math.abs(close-open)+2} opacity=".22"/></g>})}
  </svg>
}

function Consultation() {
 return <><div className="meeting">
   <div className="portrait expert"><div className="person"/><div className="gesture"/><span>Expert</span></div>
   <div className="portrait learner"><div className="person"/><div className="gesture"/><span>Learner</span></div>
 </div><div className="discussion-chart">
   <div className="meeting-chart-crop" style={{backgroundImage:`url(${chartCapture})`}}/>
   <span>Discussing the entry zone</span>
 </div><div className="meeting-record"><small>Inside Snyppr</small><img src={consultationCapture} alt=""/><p>Request a consultation in Snyppr. Join the confirmed meeting via its Google Meet link.</p></div></>
}

function Screen() {
 return <div className="theatre" aria-hidden="true"><div className="rig">
   {deep ? <><div className="screen"><div className="inlay" style={{backgroundImage:`url(${relief})`}}/>
     <div className="screen-head"><span>{headline}</span><small>1H &nbsp; / &nbsp; PRICE STRUCTURE</small></div>
     <div className="levels">{['TP2','TP1','ENTRY ZONE','STOP'].map((v,i)=><div key={v} className={'level l'+i}><span>{v}</span></div>)}</div>
   </div>
   <div className="candles"><Chart/></div></> : <div className="setup-mount">
     <div className="setup-plate"><img src={chartCapture} alt=""/></div>
     <div className="setup-plate published-levels"><img src={chartCapture} alt=""/></div>
     <div className="setup-plate published-ticket"><img src={chartCapture} alt=""/></div>
   </div>}
   {deep && <div className="annotation"><span className="crosshair"/><div className="annotation-words"><span>Entry &amp; invalidation</span><span>How do I calculate risk/reward?</span></div></div>}
   <div className="product chat"><img src={chat} alt=""/></div>
   <div className="product session"><div className="city-symbol">TYO <i>/</i> LDN <i>/</i> NYC</div><img src={sessions} alt=""/></div>
   <div className="product event"><div className="event-date"><small>DECEMBER</small>23</div><div className="event-time">19:00 <small>GMT+5:30</small></div><img src={calendar} alt=""/>{!deep && <img src={headlineCapture} alt=""/>}</div>
   {!deep && <Consultation/>}
   <div className="carrier"/><div className="edge"/>
 </div></div>
}

function App() {
 const track=useRef(null), stage=useRef(null), last=useRef(0), captureDialog=useRef(null)
 function go(i) { const r=track.current; window.scrollTo({top:r.offsetTop+chapters[i].at*(r.offsetHeight-stage.current.offsetHeight),behavior:'instant'}) }
 useEffect(()=>{
   const reduced=matchMedia('(prefers-reduced-motion: reduce)')
   const el=stage.current,nav=el.querySelectorAll('nav button'), texts=el.querySelectorAll('.story')
   function paint(p){
     last.current=p
     const real=frame(p,deep)
     const reducedAt=!deep && real.appointment>.5?1:!deep && real.chapter===0 && real.chart>.5?.19:chapters[real.chapter].at
     const f=reduced.matches?frame(reducedAt,deep):real
     const set=(k,v)=>el.style.setProperty('--'+k,v)
     set('pitch',f.pitch+'deg');set('yaw',f.yaw+'deg');set('roll',f.roll+'deg');set('zoom',f.scale);set('drift',f.drift+'%')
     set('lift',f.spread+'');set('rail',f.rail);set('progress',p)
     set('chart-mask',100*(1-f.chart)+'%')
     set('meeting',f.wipes[3]??0)
     set('gesture',Math.sin(Math.PI*f.discussion))
     set('explain',f.discussion)
     set('record',f.appointment)
     f.wipes.forEach((v,i)=>set('wipe'+i,(100-v*100)+'%'))
     const question=f.wipes[0]
     set('question',question)
     set('ticket-bottom',100*f.wipes[1]+'%')
     set('question-roll',-100*question+'%')
     set('chat-pan',8*(1-question)+'%')
     set('cut',f.cut*205-105+'%')
     set('edge-visibility',f.cut>0 && f.cut<1?'visible':'hidden')
     set('cursor-x',(8+59*f.rail)+'%');set('cursor-y',(62+28*f.wipes[0]-75*f.wipes[1]+57*f.wipes[2])+'%')
     set('cursor-turn',90*(f.wipes[1]-f.wipes[2])+'deg')
     texts.forEach((node,i)=>{const dist=Math.max(-1,Math.min(1,i-f.beat));node.style.transform='translateY('+dist*104+'%)';node.setAttribute('aria-hidden',String(i!==real.chapter));})
     nav.forEach((n,i)=>n.setAttribute('aria-current',i===real.chapter?'step':'false'))
     el.querySelector('.note').textContent=chapters[real.chapter].note
     if (!deep) el.querySelector('.inspect-capture').hidden=real.chapter!==0
     el.querySelector('.eyeline-label').textContent=!deep && real.chapter===4?'Premium · One-on-one consultation':deep?'Depth & timeline':'Workspace transformation'
     el.dataset.chapter=chapters[real.chapter].name
     el.dispatchEvent(new CustomEvent('showcase:progress',{detail:real,bubbles:true}))
   }
   const stop=scroll(paint,{target:track.current,offset:['start start','end end']})
   const update=()=>paint(last.current);reduced.addEventListener('change',update);update()
   return ()=>{stop();reduced.removeEventListener('change',update)}
 },[])
 return <><a className="skip" href="#after">Skip showcase</a><main ref={track} className="track"><section ref={stage} className={'stage '+(deep?'deep':'workspace')} aria-label="Snyppr feature showcase"><div className="left">
   <header><span className="wordmark"><img src={mark} alt=""/>Snyppr<span>.ai</span></span><a href={'../'+other+'/'}>View study {deep?'A':'B'} ↗</a></header>
   <div className="copy"><div className="eyeline">Product study {issue} <b/> <span className="eyeline-label">{deep?'Depth & timeline':'Workspace transformation'}</span></div><div className="mask">{chapters.map(c=><div className="story" key={c.name}><h1>{c.title}</h1><p>{c.copy}</p></div>)}</div></div>
   <Screen/><div className="caption"><span className="note">{chapters[0].note}</span>{!deep && <button className="inspect-capture" onClick={()=>captureDialog.current.showModal()}>Inspect capture ↗</button>}<span>Scroll to explore ↓</span></div>
   {!deep && <p className="meeting-description">Premium members can request a one-on-one consultation in Snyppr. Confirmed meetings open through an external Google Meet link.</p>}
   <nav aria-label="Feature chapters">{chapters.map((c,i)=><button key={c.name} onClick={()=>go(i)}>{c.name}</button>)}</nav>
 </div><aside aria-hidden="true"/></section></main><footer id="after" tabIndex="-1"><a href={'../'+other+'/'}>Compare study {deep?'A':'B'} ↗</a><button onClick={()=>go(0)}>Replay ↑</button></footer>
 {!deep && <dialog className="capture-dialog" ref={captureDialog} aria-labelledby="capture-title"><header><h2 id="capture-title">BTC/USDT · Published demo setup</h2><form method="dialog"><button autoFocus>Close</button></form></header><img src={chartCapture} alt="User workspace with the entry zone at 45,590 to 45,730 USDT, targets at 46,100 and 46,370, and a stop at 45,320."/><details><summary>Read the expanded analysis</summary><img src={detailCapture} alt="Expanded customer analysis with trend and volume evidence, entry trigger and invalidation at the published stop-loss."/></details></dialog>}</>
}
createRoot(document.getElementById('root')).render(<App/>)
