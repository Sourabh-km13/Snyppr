import type { ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionCSS } from '@/lib/motion/tokens';

export function MotionProvider({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return <MotionConfig reducedMotion={reduce ? 'always' : 'never'}>
    <style>{motionCSS}</style>
    {children}
  </MotionConfig>;
}
