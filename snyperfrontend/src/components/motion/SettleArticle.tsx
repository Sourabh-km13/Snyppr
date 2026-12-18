import { useRef, type ComponentPropsWithoutRef } from 'react';
import { useInView } from 'motion/react';
import { motionTokens } from '@/lib/motion/tokens';

export function SettleArticle({ order = 0, style, children, ...props }:
  ComponentPropsWithoutRef<'article'> & { order?: number }) {
  const ref = useRef<HTMLElement>(null);
  const entered = useInView(ref, { once: true, amount: .12 });
  return <article {...props} ref={ref} data-settle={entered}
    style={{ ...style, animationDelay: `${order * motionTokens.duration.instant / 2}s` }}>
    {children}
  </article>;
}
