import { useEffect, useRef, useState, type RefObject } from 'react';
import { scroll } from 'motion';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { chapters, showcaseFrame, showcaseHandoff } from './timeline';
import './showcase.css';
import chat from './copilot.png';
import sessionsLondon from './sessions-london.png';
import sessionsNewYork from './sessions-new-york.png';
import calendarCapture from './calendar-user-capture.jpeg';
import newsFeed from './news-feed.png';
import chartCapture from './btc-published-setup.png';
import detailCapture from './btc-analysis-detail.png';
import consultationCapture from './consultation.png';

function FeatureTitle({ title }: { title: string }) {
  if (!title.endsWith('.')) return <h2>{title}</h2>;
  const lastWord = title.lastIndexOf(' ') + 1;
  return <h2>{title.slice(0, lastWord)}<span className="story-ending">{title.slice(lastWord, -1)}<span className="story-stop">.</span></span></h2>;
}

function Consultation() {
  return (
    <>
      <div className="meeting">
        <div className="portrait expert">
          <div className="person" />
          <div className="gesture" />
          <span>Expert</span>
        </div>
        <div className="portrait learner">
          <div className="person" />
          <div className="gesture" />
          <span>Learner</span>
        </div>
      </div>
      <div className="discussion-chart">
        <div className="meeting-chart-crop" style={{ backgroundImage: `url(${chartCapture})` }} />
        <span>Discussing the entry zone</span>
      </div>
      <div className="meeting-record">
        <small>Inside Snyppr</small>
        <img loading="lazy" src={consultationCapture} alt="" />
        <p>Request a consultation in Snyppr. Join the confirmed meeting via its Google Meet link.</p>
      </div>
    </>
  );
}

function Screen() {
  return (
    <div className="theatre" aria-hidden="true">
      <div className="rig">
        <div className="setup-mount">
          <div className="setup-plate">
            <img loading="lazy" src={chartCapture} alt="" />
          </div>
          <div className="setup-plate published-levels">
            <img loading="lazy" src={chartCapture} alt="" />
          </div>
          <div className="setup-plate published-ticket">
            <img loading="lazy" src={chartCapture} alt="" />
          </div>
        </div>
        <div className="product chat">
          <img loading="lazy" src={chat} alt="" />
        </div>
        <div className="product session">
          <div className="showcase-pair">
            <img loading="lazy" src={sessionsLondon} alt="" />
            <img loading="lazy" src={sessionsNewYork} alt="" />
          </div>
        </div>
        <div className="product event">
          <div className="showcase-pair">
            <img loading="lazy" src={newsFeed} alt="" />
            <img className="calendar-capture" loading="lazy" src={calendarCapture} alt="" />
          </div>
        </div>
        <Consultation />
        <div className="carrier" />
      </div>
    </div>
  );
}

export function FeatureShowcase({ missionRef }: { missionRef: RefObject<HTMLElement | null> }) {
  const track = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [chapter, setChapter] = useState(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    const section = track.current;
    const el = stage.current;
    if (!section || !el) return;
    const stories = el.querySelectorAll<HTMLElement>('.story');
    const theatre = el.querySelector<HTMLElement>('.theatre')!;
    const rig = el.querySelector<HTMLElement>('.rig')!;
    let release = 1;
    function measure() {
      if (!el || !section) return;
      release = 1 - el.offsetHeight / section.offsetHeight;
      const gap = el.offsetHeight - theatre.parentElement!.offsetTop - theatre.offsetTop - rig.offsetTop - rig.offsetHeight;
      el.style.setProperty('--edge-gap', gap + 'px');
    }
    measure();
    const observer = new ResizeObserver(measure);
    [el, section, theatre, rig].forEach(node => observer.observe(node));
    const stop = scroll(
      (progress) => {
        const { chapterProgress, dock, reveal } = showcaseHandoff(progress, release);
        const current = showcaseFrame(chapterProgress);
        el.style.setProperty('--dock', String(reduced ? Number(dock === 1) : dock));
        missionRef.current?.style.setProperty('--mission-offset', (reduced ? 0 : (1 - reveal) * 100) + '%');
        const stillAt = current.appointment > 0.5 ? 1 : chapters[current.chapter].at;
        const shot = reduced ? showcaseFrame(stillAt) : current;
        const { wipes, rail } = shot;
        const style = el.style;
        style.setProperty('--pitch', shot.pitch + 'deg');
        style.setProperty('--yaw', shot.yaw + 'deg');
        style.setProperty('--roll', shot.roll + 'deg');
        style.setProperty('--zoom', String(shot.scale));
        style.setProperty('--drift', shot.drift + '%');
        style.setProperty('--lift', String(reduced ? 0 : shot.spread));
        style.setProperty('--meeting', String(wipes[3]));
        style.setProperty('--gesture', String(Math.sin(Math.PI * shot.discussion)));
        style.setProperty('--explain', String(shot.discussion));
        style.setProperty('--record', String(shot.appointment));
        wipes.forEach((wipe, i) => style.setProperty('--wipe' + i, 100 - wipe * 100 + '%'));
        style.setProperty('--chat-pan', 8 * (1 - wipes[0]) + '%');
        style.setProperty('--cursor-x', 8 + 59 * rail + '%');
        style.setProperty('--cursor-y', 62 + 28 * wipes[0] - 75 * wipes[1] + 57 * wipes[2] + '%');
        style.setProperty('--cursor-turn', 90 * (wipes[1] - wipes[2]) + 'deg');
        stories.forEach((node, index) => {
          const distance = Math.max(-1, Math.min(1, index - shot.beat));
          node.style.transform = 'translateY(' + distance * 104 + '%)';
        });
        setChapter(current.chapter);
      },
      { target: section, offset: ['start start', 'end start'] },
    );
    return () => {
      stop();
      observer.disconnect();
    };
  }, [reduced, missionRef]);

  const current = chapters[chapter];
  return (
    <section className="landing-showcase" id="features" aria-label="Explore Snyppr features" ref={track}>
      <div className="stage workspace" ref={stage} data-chapter={current.name}>
        <div className="copy">
          <div className="eyeline">
            {chapter === 4 ? 'Premium · One-on-one consultation' : current.name}
          </div>
          <div className="mask">
            {chapters.map((item, i) => (
              <div className="story" key={item.name} aria-hidden={i !== chapter}>
                <FeatureTitle title={item.title} />
                <p>{item.copy}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="left">
          <a className="skip" href="#about">
            Skip feature showcase
          </a>
          <Screen />
          <div className="caption">
            <span className="note">{current.note}</span>
            {chapter === 0 && (
              <button className="inspect-capture" onClick={() => dialog.current?.showModal()}>
                Inspect capture ↗
              </button>
            )}
            <span>Scroll to explore ↓</span>
          </div>
        </div>
      </div>
      <dialog className="capture-dialog" ref={dialog} aria-labelledby="capture-title">
        <header>
          <h2 id="capture-title">BTC/USDT · Published demo setup</h2>
          <form method="dialog">
            <button>Close</button>
          </form>
        </header>
        <img
          loading="lazy"
          src={chartCapture}
          alt="BTC/USDT demo with entry at 45,590 to 45,730 USDT, targets at 46,100 and 46,370, and a stop at 45,320."
        />
        <details>
          <summary>Read the expanded analysis</summary>
          <img
            loading="lazy"
            src={detailCapture}
            alt="The setup requires a pullback into the entry zone. The shorter hourly trend measure exceeded the longer one, but volume was below average. The published stop defines invalidation after entry."
          />
        </details>
      </dialog>
    </section>
  );
}
