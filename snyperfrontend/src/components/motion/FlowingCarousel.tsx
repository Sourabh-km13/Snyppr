import { Children, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useAnimationFrame, useInView } from 'motion/react';
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { flowVelocity, wrapFlow } from '@/lib/motion/flow-physics';
import './flowing-carousel.css';

type FlowingCarouselProps = {
  label: string;
  children: ReactNode;
  speed?: number;
  direction?: 'left' | 'right';
  gap?: number;
  dragSensitivity?: number;
  inertia?: number;
  pauseOnHover?: boolean;
  hoverEffect?: boolean;
  showControls?: boolean;
};

export function FlowingCarousel({ label, children, speed = 24, direction = 'left', gap = 20,
  dragSensitivity = 1, inertia = .85, pauseOnHover = true, hoverEffect = true, showControls = true }: FlowingCarouselProps) {
  const items = Children.toArray(children);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const sequence = useRef<HTMLDivElement>(null);
  const width = useRef(0);
  const position = useRef(0);
  const velocity = useRef(0);
  const hovered = useRef(false);
  const focused = useRef(false);
  const suppressClick = useRef(false);
  const pointer = useRef<{ id: number; x: number; y: number; time: number; active: boolean; rejected: boolean } | null>(null);
  const [copies, setCopies] = useState(2);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const inView = useInView(viewport, { amount: 'some' });

  function draw() {
    if (track.current) track.current.style.transform = `translate3d(${position.current}px, 0, 0)`;
  }

  useLayoutEffect(() => {
    const area = viewport.current;
    const group = sequence.current;
    if (!area || !group) return;
    function measure() {
      width.current = group!.getBoundingClientRect().width;
      position.current = reduced ? 0 : wrapFlow(position.current, width.current);
      setCopies(Math.max(2, Math.ceil(area!.clientWidth / Math.max(1, width.current)) + 2));
      draw();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(group);
    return () => observer.disconnect();
  }, [gap, items.length, reduced]);

  useAnimationFrame((_time, delta) => {
    if (reduced || !inView || document.hidden || !width.current || pointer.current?.active) return;
    const target = paused || focused.current || (pauseOnHover && hovered.current) ? 0 : Math.max(0, speed) * (direction === 'left' ? -1 : 1);
    const elapsed = Math.min(delta / 1000, .05);
    velocity.current = flowVelocity(velocity.current, target, elapsed, inertia);
    if (Math.abs(velocity.current) < .01 && !target) { velocity.current = 0; return; }
    position.current = wrapFlow(position.current + velocity.current * elapsed, width.current);
    draw();
  });

  function move(amount: number) {
    if (reduced) {
      viewport.current?.scrollBy({ left: amount, behavior: 'instant' });
      return;
    }
    velocity.current = 0;
    position.current = wrapFlow(position.current - amount, width.current);
    draw();
  }
  function itemStep() {
    return (sequence.current?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 280;
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (reduced || event.button !== 0 || !event.isPrimary) return;
    suppressClick.current = false;
    focused.current = false;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, active: false, rejected: false };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const gesture = pointer.current;
    if (!gesture || gesture.id !== event.pointerId || gesture.rejected) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) { gesture.rejected = true; return; }
      gesture.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = 'true';
    }
    const elapsed = Math.max(8, event.timeStamp - gesture.time) / 1000;
    const distance = dx * dragSensitivity;
    velocity.current = Math.max(-1800, Math.min(1800, distance / elapsed));
    position.current = wrapFlow(position.current + distance, width.current);
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    gesture.time = event.timeStamp;
    draw();
  }
  function endPointer(event: PointerEvent<HTMLDivElement>) {
    const gesture = pointer.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    suppressClick.current = gesture.active;
    if (event.type === 'pointercancel' || event.timeStamp - gesture.time > 100) velocity.current = 0;
    pointer.current = null;
    delete event.currentTarget.dataset.dragging;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <div className="flow-carousel" data-hover-effect={hoverEffect} style={{ '--flow-gap': `${gap}px` } as CSSProperties}>
    {showControls && <div className="flow-carousel-controls" aria-label={`${label} controls`}>
      <button type="button" onClick={() => move(-itemStep() - gap)} aria-label={`Previous ${label}`}><ArrowLeft size={18} aria-hidden /></button>
      <button type="button" onClick={() => move(itemStep() + gap)} aria-label={`Next ${label}`}><ArrowRight size={18} aria-hidden /></button>
      {!reduced && <button type="button" className="flow-carousel-pause" onClick={() => { setPaused(value => !value); velocity.current = 0; }}>
        {paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}{paused ? 'Play' : 'Pause'}
      </button>}
    </div>}
    <div ref={viewport} className="flow-carousel-viewport" role="region" aria-label={label} aria-keyshortcuts="ArrowLeft ArrowRight" tabIndex={0}
      onKeyDown={event => {
        if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); move((event.key === 'ArrowLeft' ? -1 : 1) * (itemStep() + gap)); }
      }}
      onFocusCapture={event => {
        focused.current = pointer.current === null;
        if (focused.current) velocity.current = 0;
        const card = (event.target as HTMLElement).closest<HTMLElement>('.flow-carousel-item');
        if (!card || reduced) return;
        const box = card.getBoundingClientRect();
        const visible = event.currentTarget.getBoundingClientRect();
        if (box.left < visible.left || box.right > visible.right) {
          position.current = wrapFlow(position.current + (box.left < visible.left ? visible.left - box.left : visible.right - box.right), width.current);
          draw();
        }
      }}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focused.current = false; }}
      onPointerEnter={event => { if (event.pointerType !== 'touch') { hovered.current = true; if (pauseOnHover && !pointer.current?.active) velocity.current = 0; } }}
      onPointerLeave={event => { if (event.pointerType !== 'touch') hovered.current = false; }}
      onClickCapture={event => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; } }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPointer} onPointerCancel={endPointer} onLostPointerCapture={endPointer}>
      <div ref={track} className="flow-carousel-track">
        {Array.from({ length: reduced ? 1 : copies }, (_, copy) => <div key={copy} ref={copy === 0 ? sequence : undefined} className="flow-carousel-sequence" aria-hidden={copy > 0 || undefined} inert={copy > 0 || undefined}>
          {items.map((item, index) => <div className="flow-carousel-item" tabIndex={copy === 0 ? 0 : undefined} key={index}>{item}</div>)}
        </div>)}
      </div>
    </div>
  </div>;
}
