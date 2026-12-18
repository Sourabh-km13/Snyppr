import React, { useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AudioLines, ChevronRight, Crosshair, Pause, Play } from 'lucide-react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { motionVariants } from '../../src/lib/motion/variants'
import { levels, markets, sessions } from './market.js'
import { drawChart } from './chart.js'
gsap.registerPlugin(ScrollTrigger)
const sampleLevels = [...levels.map((level, index) => ({ ...level, index })), { value: 81, label: '67,840', index: 1 }]

function Chart({ series, selected, light, showLevels = false, className }) {
  const canvas = useRef(null)
  useLayoutEffect(() => {
    const draw = () => {
      const element = canvas.current
      if (!element) return
      const { width, height } = element.getBoundingClientRect()
      if (width < 1 || height < 1) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      element.width = Math.round(width * dpr)
      element.height = Math.round(height * dpr)
      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.scale(dpr, dpr)
      drawChart(ctx, { x: 6, y: 11, width: width - (showLevels ? 55 : 12), height: height - 23 }, series, {
        levels: showLevels ? sampleLevels : [], light, selected, detailed: showLevels,
      })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [series, selected, light, showLevels])
  return <canvas ref={canvas} className={className} aria-hidden="true" />
}

export function Ticker({ reduced }) {
  const [paused, setPaused] = useState(false)
  const renderItems = () => markets.map(([name, price, change], index) =>
    <span className="quote" key={index}><strong>{name}</strong><span>{price}</span><span className={change.startsWith('+') ? 'positive' : 'negative'}>{change}</span></span>
  )
  return <div className="ticker" aria-label="Illustrative market prices">
    <div className="ticker-label"><AudioLines size={14} /> <span>Sample prices</span></div>
    <div className="ticker-window"><div className="ticker-track" data-paused={paused || reduced}>
      <div>{renderItems()}<div className="ticker-repeat" aria-hidden="true">{renderItems()}</div></div>
      <div aria-hidden="true">{renderItems()}<div className="ticker-repeat">{renderItems()}</div></div>
    </div></div>
    <button className="icon-button ticker-control" type="button" aria-label={paused ? 'Play price ticker' : 'Pause price ticker'}
      onClick={() => setPaused(value => !value)} disabled={reduced}>{paused || reduced ? <Play size={13} /> : <Pause size={13} />}</button>
  </div>
}

export function Setup({ light, reduced }) {
  const [active, setActive] = useState(0)
  const section = useRef(null)
  const panel = useRef(null)
  useLayoutEffect(() => {
    if (reduced) return
    const context = gsap.context(() => {
      gsap.fromTo(panel.current, { '--chart-tilt': '9deg', '--chart-angle': '-9deg', '--chart-lift': '20px' }, {
        '--chart-tilt': '0deg', '--chart-angle': '0deg', '--chart-lift': '0px', ease: 'none',
        scrollTrigger: { trigger: section.current, start: 'top 94%', end: 'center 64%', scrub: true },
      })
    }, section)
    return () => context.revert()
  }, [reduced])

  return <section id="setup" className="feature-section frame" ref={section}>
    <div className="section-intro">
      <div><p className="section-label"><Crosshair size={16} /> AI SETUP EXPLORER</p><h2>See the reasoning<br />on the chart.</h2></div>
      <p>Choose a level to see what it means in the AI analysis and where it sits on the chart.</p>
    </div>
    <div className="setup-panel" ref={panel}>
      <div className="setup-chart">
        <div className="screen-title"><span><strong>BTC / USD</strong><span> · 1h</span></span><span>Illustrative setup</span></div>
        <Chart series={sessions[1].series} light={light} selected={active} showLevels />
      </div>
      <div className="setup-analysis">
        <h3>Explore the levels</h3>
        <div className="level-options" aria-label="Setup levels">
          {levels.map((level, index) => <button className="level" type="button" key={level.name} aria-pressed={index === active} onClick={() => setActive(index)}><span>{level.name}</span><strong>{level.number}</strong><ChevronRight size={15} /></button>)}
        </div>
        <div className="level-description" aria-live="polite">
          <motion.p key={active} initial={reduced ? false : 'hidden'} animate="visible" variants={motionVariants.crossfade}>{levels[active].description}</motion.p>
        </div>
      </div>
    </div>
  </section>
}
