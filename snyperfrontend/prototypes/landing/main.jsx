import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowDownRight, Check, Moon, MousePointer2, Sun, Pause, Play, X } from 'lucide-react'
import '@fontsource-variable/ibm-plex-sans'
import mark from '../../public/favicon.svg'
import { motionCSS } from '../../src/lib/motion/tokens'
import { motionVariants } from '../../src/lib/motion/variants'
import { Setup, Ticker } from './shared'
import './styles.css'
import './studies.css'

const Artwork = lazy(() => import('./Artwork'))
const features = [
  ['AI setups', 'Read the reasoning behind each level.', 'Inspect an example entry zone, targets, and the price that would invalidate the idea.'],
  ['Copilot', 'Ask a second question.', 'Use chat to explore a setup, unpack an unfamiliar term, or ask what would change the analysis.'],
  ['Crypto charts', 'See where the idea meets price.', 'Study candles across timeframes and compare the AI explanation with the chart.'],
  ['News & calendar', 'Put a move in context.', 'Follow market news, scheduled releases, and the sessions in which they land.'],
  ['Consultations', 'Bring your questions to a session.', 'Use consultations to discuss what you are studying and build your understanding.'],
]
const loomSites = [[61,58],[77,32],[85,42],[81,60],[44,76]]
const title='Signal Loom'
const number=i=>String(i+1).padStart(2,'0')
const artwork=new URL('./assets/loom.webp',import.meta.url).href

function App(){
  const prefersReduced = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const still = Boolean(prefersReduced || paused)
  const [selected,setSelected] = useState(0)
  const [light,setLight] = useState(false)
  const [hover,setHover] = useState(null)
  const [visited,setVisited] = useState(new Set([0]))
  const [exploring,setExploring] = useState(false)
  const pointer = useRef({x:0,y:0,drag:0})
  const start = useRef(null)
  const dialog = useRef(null)
  const feature = features[selected]
  const sites = loomSites
  useEffect(()=>{
    document.documentElement.classList.toggle('dark',!light)
    document.title = title + ' · Snyppr.ai'
  },[light])
  function select(i){
    setSelected(i)
    setVisited(old=>old.has(i)?old:new Set([...old,i]))
    setExploring(true)
  }
  function point(event){
    const box=event.currentTarget.getBoundingClientRect()
    pointer.current.x=(event.clientX-box.left)/box.width*2-1
    pointer.current.y=(event.clientY-box.top)/box.height*2-1
    if(!start.current) return
    const dx=event.clientX-start.current.x
    if(Math.abs(dx)<5 && !start.current.moved) return
    start.current.moved=true
    {
      pointer.current.drag=Math.max(-1,Math.min(1,dx/(box.width*.22)))
      const steps=Math.round(dx/Math.max(44,box.width*.12))
      select(((start.current.index+steps)%5+5)%5)
    }
  }
  function finish(event){
    if(start.current && !start.current.moved && event.type==='pointerup'){
      const b=event.currentTarget.getBoundingClientRect()
      const x=(event.clientX-b.left)*100/b.width, y=(event.clientY-b.top)*100/b.height
      let near=0
      sites.forEach(([sx,sy],i)=>{if(Math.hypot(x-sx,y-sy)<Math.hypot(x-sites[near][0],y-sites[near][1]))near=i})
      select(near)
    }
    start.current=null; pointer.current.drag=0
  }
  function showSetup(){dialog.current?.showModal()}
  function chapterLine(i){return <button key={i} className="chapter-key" aria-pressed={selected===i} onClick={()=>select(i)} onPointerEnter={()=>setHover(i)} onPointerLeave={()=>setHover(null)}>
    <small>{number(i)}</small> {features[i][0]} {visited.has(i)&&exploring&&<Check size={12} aria-label="Visited" />}</button>}
  return <>
    <style>{motionCSS}</style>
    <a className="skip-link" href="#product-controls">Skip to product controls</a>
    <Ticker reduced={still}/>
    <main className={"study loom"+(light?" light-surround":"")}>
      <header className="mast">
        <a className="wordmark" href="/loom/"><img src={mark} alt=""/>snyppr.ai</a>
        <span className="direction-name">{title}</span>
        <button className="header-setup" onClick={showSetup}>Sample setup <ArrowDownRight size={15}/></button>
        <button className="pause-scene" aria-label={light?'Switch to dark theme':'Switch to light theme'} onClick={()=>setLight(v=>!v)}>{light?<Moon size={15}/>:<Sun size={15}/>}</button>
        <button className="pause-scene" disabled={prefersReduced} aria-label={still?'Resume scene motion':'Pause scene motion'} onClick={()=>setPaused(v=>!v)}>{still?<Play size={15}/>:<Pause size={15}/>}</button>
      </header>
      <div className="field">
        <div className="art" style={{backgroundImage:'url("'+artwork+'")'}} onPointerDown={e=>{
          if(e.button!==0)return
          start.current={x:e.clientX,index:selected,moved:false}
          e.currentTarget.setPointerCapture(e.pointerId)
        }} onPointerMove={point} onPointerUp={finish} onPointerCancel={finish}
          onPointerLeave={()=>{if(!start.current){pointer.current.x=0;pointer.current.y=0}}}>
          {!prefersReduced&&<Suspense fallback={null}><Artwork src={artwork} still={still} active={selected} hover={hover} pointer={pointer}/></Suspense>}
        </div>
        <div className="intro">
          <h1>Follow the<br/><em>signal.</em></h1>
          <p>AI-powered market analysis. Five ways to explore one setup.</p>
        </div>
        <div className="markers" aria-label="Explore the artwork">{sites.map(([x,y],i)=><button
          className="marker" style={{left:x+'%',top:y+'%'}} key={i}
          aria-label={'Inspect '+features[i][0]} aria-pressed={selected===i}
          onPointerEnter={()=>setHover(i)} onPointerLeave={()=>setHover(null)}
          onFocus={()=>setHover(i)} onBlur={()=>setHover(null)} onClick={()=>select(i)}>
          <span>{number(i)}</span><b className={hover===i?'visible':''}>{features[i][0]}</b></button>)}</div>
        <div className="hint"><MousePointer2 size={14}/>Drag to separate strands &middot; select a thread</div>
      </div>
      <div className="product-controls" id="product-controls">
        <div className="reading">
          <span className="reading-label">{number(selected)} / {feature[0]}</span>
          <motion.div key={selected} initial={still?false:'hidden'} animate="visible" variants={motionVariants.crossfade} aria-live="polite">
            <h2>{feature[1]}</h2>
            <p>{feature[2]}</p>
          </motion.div>
          {selected===0&&<button className="inspect" onClick={showSetup}>Inspect sample setup <ArrowDownRight size={16}/></button>}
        </div>
        <div className="navigation">
          <nav aria-label="Product features">{features.map((_,i)=>chapterLine(i))}</nav>
        </div>
      </div>
    </main>
    <dialog ref={dialog} className="setup-dialog" aria-label="Sample AI setup explorer" onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <div className="dialog-content"><button autoFocus className="close-dialog" aria-label="Close setup explorer" onClick={()=>dialog.current.close()}><X/></button>
      <Setup light={light} reduced={true}/></div>
    </dialog>
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
