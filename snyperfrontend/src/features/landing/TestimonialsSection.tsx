import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useInView } from 'motion/react';
import { RisingArc } from '@/components/motion/RisingArc';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { TESTIMONIALS } from './testimonials';

const ROTATION_INTERVAL_MS = 3000;

export function TestimonialsSection() {
  const section = useRef<HTMLElement>(null);
  const inView = useInView(section);
  const reducedMotion = useReducedMotion();
  const [hoveredCard, setHoveredCard] = useState<number | null>(null);
  const [arcFocused, setArcFocused] = useState(false);
  const [paused, setPaused] = useState(false);
  const [{ position, announce }, setSelection] = useState({ position: 0, announce: false });
  const count = TESTIMONIALS.length;
  const active = ((position % count) + count) % count;
  const activeCardHovered = hoveredCard === active;

  useEffect(() => {
    if (!inView || reducedMotion || activeCardHovered || arcFocused || paused) return;

    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden) {
        timer = window.setTimeout(() => {
          setSelection(current => ({ position: current.position + 1, announce: false }));
        }, ROTATION_INTERVAL_MS);
      }
    }

    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [position, inView, reducedMotion, activeCardHovered, arcFocused, paused]);

  function advance(step: number) {
    setSelection(current => ({ position: current.position + step, announce: true }));
  }

  return <section ref={section} id="testimonials" className="home-section testimonials" aria-labelledby="testimonial-title">
    <header className="testimonial-intro">
      <h2 id="testimonial-title">Testimonials</h2>
      <Link className="home-link" to="/testimonials">
        View all testimonials <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <div className="quote-controls">
        <button type="button" aria-label="Previous testimonial" onClick={() => advance(-1)}><ChevronLeft /></button>
        <button type="button" aria-label="Next testimonial" onClick={() => advance(1)}><ChevronRight /></button>
        {!reducedMotion && <button type="button" aria-label={paused ? 'Resume testimonial rotation' : 'Pause testimonial rotation'}
          onClick={() => setPaused(value => !value)}>
          {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
        </button>}
        <span className="quote-count">{active + 1} / {count}</span>
      </div>
    </header>
    <RisingArc position={position} role="group" tabIndex={0} aria-label="Testimonials. Use left and right arrow keys."
      onFocus={() => setArcFocused(true)}
      onBlur={() => setArcFocused(false)}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          advance(event.key === 'ArrowRight' ? 1 : -1);
        }
      }}>
      {TESTIMONIALS.map((item, index) =>
        <figure key={item.name} aria-hidden={index !== active}
          onPointerEnter={event => { if (event.pointerType !== 'touch') setHoveredCard(index); }}
          onPointerLeave={event => {
            if (event.pointerType !== 'touch') setHoveredCard(current => current === index ? null : current);
          }}>
          <span className="quote-mark" aria-hidden="true">“</span>
          <blockquote>{item.text}</blockquote>
          <figcaption><span><strong>{item.name}</strong><small>{item.role}</small></span>
            <span className="review-rating">{item.rating}/5</span>
          </figcaption>
        </figure>
      )}
    </RisingArc>
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {announce && `${TESTIMONIALS[active].name}. ${TESTIMONIALS[active].text}`}
    </p>
  </section>;
}
