import { useLayoutEffect, useRef, type ElementType } from 'react';
import { animate, useInView } from 'motion/react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionTokens } from '@/lib/motion/tokens';

export function EditorialHeading({ as: Tag = 'h2', lines, className = '' }: {
  as?: ElementType;
  lines: string[];
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const entered = useInView(ref, { once: true, amount: .2 });
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    if (reduced) { heading.style.setProperty('--mission-offset', '0%'); return; }
    if (!entered) { heading.style.setProperty('--mission-offset', '100%'); return; }
    const reveal = animate(100, 0, { duration: motionTokens.duration.chart, ease: motionTokens.easing.standard,
      onUpdate: value => heading.style.setProperty('--mission-offset', `${value}%`) });
    return () => reveal.stop();
  }, [entered, reduced]);
  return <Tag ref={ref} className={className}>{lines.map(line => <span className="mission-mask" key={line}><span>{line}</span></span>)}</Tag>;
}
