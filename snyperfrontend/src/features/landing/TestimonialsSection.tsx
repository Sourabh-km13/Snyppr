import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { RisingArc } from '@/components/motion/RisingArc';
import { TESTIMONIALS } from './testimonials';

export function TestimonialsSection() {
  const [position, setPosition] = useState(0);
  const count = TESTIMONIALS.length;
  const active = ((position % count) + count) % count;

  function advance(step: number) {
    setPosition(n => n + step);
  }

  return <section id="testimonials" className="home-section testimonials" aria-labelledby="testimonial-title">
    <header className="testimonial-intro">
      <h2 id="testimonial-title">Testimonials</h2>
      <Link className="home-link" to="/testimonials">
        View all testimonials <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <div className="quote-controls">
        <button type="button" aria-label="Previous testimonial" onClick={() => advance(-1)}><ChevronLeft /></button>
        <button type="button" aria-label="Next testimonial" onClick={() => advance(1)}><ChevronRight /></button>
        <span className="quote-count">{active + 1} / {count}</span>
      </div>
    </header>
    <RisingArc position={position} role="group" tabIndex={0} aria-label="Testimonials. Use left and right arrow keys."

      onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          advance(event.key === 'ArrowRight' ? 1 : -1);
        }
      }}>
      {TESTIMONIALS.map((item, index) =>
        <figure key={item.name} aria-hidden={index !== active}>
          <span className="quote-mark" aria-hidden="true">“</span>
          <blockquote>{item.text}</blockquote>
          <figcaption><span><strong>{item.name}</strong><small>{item.role}</small></span>
            <span className="review-rating">{item.rating}/5</span>
          </figcaption>
        </figure>
      )}
    </RisingArc>
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {TESTIMONIALS[active].name}. {TESTIMONIALS[active].text}
    </p>
  </section>;
}
