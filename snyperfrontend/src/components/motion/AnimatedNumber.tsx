import { animate } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionTokens } from '@/lib/motion/tokens';

const defaultFormat = new Intl.NumberFormat();

export function AnimatedNumber({
  value, format = defaultFormat, duration = motionTokens.duration.moderate, animateOnMount = false,
}: {
  value: number; format?: Intl.NumberFormat; duration?: number; animateOnMount?: boolean;
}) {
  const reduced = useReducedMotion();
  const current = useRef(animateOnMount ? 0 : value);
  const [shown, setShown] = useState(current.current);

  useLayoutEffect(() => {
    if (reduced || duration <= 0 || !Number.isFinite(value) || !Number.isFinite(current.current)) {
      current.current = value;
      setShown(value);
      return;
    }
    if (current.current === value) return;
    const controls = animate(current.current, value, {
      duration, ease: motionTokens.easing.standard,
      onUpdate(latest) { current.current = latest; setShown(latest); },
    });
    return () => controls.stop();
  }, [value, duration, reduced]);

  const exact = format.format(value);
  return <span className="motion-number">
    <span aria-hidden="true">{reduced ? exact : format.format(shown)}</span>
    <span className="sr-only">{exact}</span>
    <span className="motion-number-reserve" aria-hidden="true">{exact}</span>
  </span>;
}
