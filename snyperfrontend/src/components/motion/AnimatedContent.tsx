import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { cssEasing, milliseconds, motionTokens } from '@/lib/motion/tokens';
import { motionVariants, type Direction } from '@/lib/motion/variants';

type Mode = 'fade' | 'rise' | 'directional' | 'highlight';
type Props = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'p' | 'span' | 'tr';
  transitionKey: string | number;
  mode?: Mode;
  direction?: Direction;
  ready?: boolean;
  animateOnMount?: boolean;
};

const frames: Record<Exclude<Mode, 'directional'>, Keyframe[]> = {
  fade: [motionVariants.crossfade.hidden, { opacity: 1 }],
  rise: [{ ...motionVariants.crossfade.hidden, translate: `0 ${motionTokens.distance.subtle}px` }, { opacity: 1, translate: '0 0' }],
  highlight: [{ backgroundColor: 'var(--desk-purple-bg)' }, { backgroundColor: 'transparent' }],
};

export function AnimatedContent({
  as: Element = 'div', transitionKey, mode = 'rise', direction = 1,
  ready = true, animateOnMount = false, ...props
}: Props) {
  const element = useRef<HTMLElement>(null);
  const last = useRef(animateOnMount ? undefined : transitionKey);
  const running = useRef<Animation | null>(null);
  const reduced = useReducedMotion();

  useLayoutEffect(() => () => running.current?.cancel(), []);
  useLayoutEffect(() => {
    if (reduced) running.current?.cancel();
    if (!ready || transitionKey === last.current || !element.current) return;
    last.current = transitionKey;
    running.current?.cancel();
    if (reduced) return;
    const { opacity, x } = motionVariants.directional.hidden(direction);
    const keyframes = mode === 'directional' ? [{ opacity, translate: `${x}px 0` }, { opacity: 1, translate: '0 0' }] : frames[mode];
    running.current = element.current.animate(keyframes, {
      duration: milliseconds(mode === 'highlight' ? motionTokens.duration.chart : motionTokens.duration.normal),
      easing: cssEasing(motionTokens.easing.standard),
    });
  }, [transitionKey, ready, mode, direction, reduced]);

  return <Element {...props} ref={(node: HTMLElement | null) => { element.current = node; }} />;
}
