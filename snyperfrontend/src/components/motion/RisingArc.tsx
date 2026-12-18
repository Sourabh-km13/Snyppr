import { Children, useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import { animate } from 'motion';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionTokens } from '@/lib/motion/tokens';
import './rising-arc.css';

type Props = HTMLAttributes<HTMLDivElement> & { position: number };

export function RisingArc({ position, children, className = '', ...props }: Props) {
  const scene = useRef<HTMLDivElement>(null);
  const displayed = useRef(position);
  const reduced = useReducedMotion();
  const count = Children.count(children);

  useLayoutEffect(() => {
    const cards = Array.from(scene.current!.children) as HTMLElement[];
    function draw(value: number) {
      displayed.current = value;
      cards.forEach((card, index) => {
        const angle = (index - value) * 2 * Math.PI / count;
        const side = Math.sin(angle);
        const depth = (1 - Math.cos(angle)) / 2;
        card.style.transform = `translate(${side * 94}%, ${-side * 42 - depth * 38}%) rotate(${-side * 10}deg) scale(${1 - depth * .34})`;
        card.style.opacity = String(Math.max(0, 1 - depth * 2.35));
        card.style.zIndex = String(Math.round((1 - depth) * 100));
      });
    }
    if (reduced || displayed.current === position) {
      draw(position);
      return;
    }
    const movement = animate(displayed.current, position, {
      duration: motionTokens.duration.chart,
      ease: motionTokens.easing.standard,
      onUpdate: draw,
    });
    return () => movement.stop();
  }, [position, count, reduced]);

  return <div {...props} ref={scene} className={`rising-arc ${className}`}>{children}</div>;
}
