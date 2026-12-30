import { lazy, Suspense, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import type { LoomPointer } from './LoomArtwork';
import { featureDuringDrag } from './loom-features';
import poster from './loom.webp';
import './loom.css';

const LoomArtwork = lazy(() => import('./LoomArtwork'));

export function SignalLoom({ signedIn, showGuestActions }: { signedIn: boolean; showGuestActions: boolean }) {
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState(0);
  const pointer = useRef<LoomPointer>({ x: 0, y: 0, drag: 0 });
  const start = useRef<{ pointerId: number; x: number; width: number; feature: number } | null>(null);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    start.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      width: event.currentTarget.clientWidth,
      feature: selected,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function trackPointer(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    pointer.current.x = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    pointer.current.y = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    const drag = start.current;
    if (drag?.pointerId !== event.pointerId) return;
    const distance = event.clientX - drag.x;
    pointer.current.drag = Math.max(-1, Math.min(1, distance / (drag.width * .22)));
    setSelected(featureDuringDrag(drag.feature, distance, drag.width));
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (start.current?.pointerId !== event.pointerId) return;
    start.current = null;
    pointer.current.drag = 0;
    pointer.current.x = 0;
    pointer.current.y = 0;
  }

  return (
    <section className="signal-loom" aria-labelledby="loom-title">
      <div className="signal-loom-field">
        <div className="signal-loom-stage">
          <div className="signal-loom-art" aria-hidden="true"
            onPointerDown={startDrag} onPointerMove={trackPointer}
            onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}
            onPointerLeave={() => {
              if (!start.current) Object.assign(pointer.current, { x: 0, y: 0 });
            }}>
            <img src={poster} alt="" fetchPriority="high" draggable={false} />
            {!reducedMotion && (
              <Suspense fallback={null}>
                <LoomArtwork src={poster} paused={false} active={selected} preview={null} pointer={pointer} />
              </Suspense>
            )}
          </div>
        </div>
        <div className="signal-loom-intro">
          <h1 id="loom-title">Follow the <em>signal.</em></h1>
          <p>AI-powered market analysis. Explore setups, ask questions, and see what’s moving the market.</p>
          <div className="signal-loom-actions">
            {(signedIn || showGuestActions) && <Link className="signal-loom-cta motion-button" to={signedIn ? '/dashboard' : '/signup'}>
              {signedIn ? 'Open Dashboard' : 'Start Tracking Free'} <ArrowRight size={16} aria-hidden="true" />
            </Link>}
            <a className="signal-loom-pricing" href="#pricing">View Plans &amp; Pricing</a>
          </div>
        </div>
      </div>
    </section>
  );
}
