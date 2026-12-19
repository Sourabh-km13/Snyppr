import { useState, type ComponentProps } from 'react';
import { Orb } from '@yogesharc/thinking-orbs';
import { AnimatePresence, motion as animated } from 'motion/react';
import { useReducedMotion } from '../../../hooks/use-reduced-motion';
import { motionTokens } from '../../../lib/motion/tokens';
import type { CopilotTurn } from '../../../api/copilot';

const motions = {
  idle: { state: 'idle', variant: 'blink' },
  waiting: { state: 'idle', variant: 'blink' },
  reasoning: { state: 'reasoning', variant: 'default' },
  searching: { state: 'searching', variant: 'lighthouse' },
  using: { state: 'working', variant: 'gyro' },
  working: { state: 'working', variant: 'default' },
  retrying: { state: 'retrying', variant: 'surge' },
  compacting: { state: 'compacting', variant: 'squeeze' },
  reviewing: { state: 'background', variant: 'spiral' },
  comparing: { state: 'reasoning', variant: 'twins' },
  carrying: { state: 'compacting', variant: 'fuse' },
  profile: { state: 'background', variant: 'spiral' },
} as const satisfies Record<CopilotTurn['phase'] | 'idle' | 'comparing' | 'carrying' | 'profile', ComponentProps<typeof Orb>>;

export function CopilotAvatar({ phase = 'idle', size = 28, focused = false, streamingRate = 0 }: {
  phase?: keyof typeof motions; size?: number; focused?: boolean; streamingRate?: number;
}) {
  const reducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const motion = motions[phase];
  const speed = streamingRate > 0 ? 1 + Math.min(.5, streamingRate / 1200) : focused ? 1.12 : 1;
  const tilt = focused ? 26 : 20;
  const visualKey = `${motion.state}/${motion.variant}/${size}/${speed}/${tilt}`;
  const orb = <Orb {...motion} size={size} speed={speed} tilt={tilt} paused={reducedMotion || paused} />;

  return <button type="button" className="copilot-avatar" aria-label="Anchor, AI mentor. Pause animation"
    aria-pressed={reducedMotion || paused} disabled={reducedMotion}
    title={reducedMotion ? 'Anchor avatar follows reduced motion' : paused ? 'Resume Anchor animation' : 'Pause Anchor animation'}
    data-orb-state={motion.state} data-orb-variant={motion.variant}
    onClick={() => setPaused(value => !value)}>
    <span className="copilot-orb-visual" data-large={size === 112} style={{ width: size, height: size }}>
      {reducedMotion ? orb : <AnimatePresence initial={false}>
        <animated.span key={visualKey} className="copilot-orb-layer"
          initial={{ opacity: 0, scale: .97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .97 }}
          transition={{ duration: motionTokens.duration.normal, ease: motionTokens.easing.standard }}>
          {orb}
        </animated.span>
      </AnimatePresence>}
    </span>
  </button>;
}
