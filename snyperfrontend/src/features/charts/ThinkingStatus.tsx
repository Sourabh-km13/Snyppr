import { useEffect, useState, type ReactNode } from 'react';
import { Orb } from '@yogesharc/thinking-orbs';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

export function ThinkingStatus({ mode, label, children }: {
  mode: 'working' | 'searching' | 'waiting'; label: string; children: ReactNode;
}) {
  const [paused, setPaused] = useState(false);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    const pause = window.setTimeout(() => setPaused(true), 4500);
    return () => window.clearTimeout(pause);
  }, []);
  return <div className="setup-thinking" role="status">
    <div className="setup-orb" aria-hidden="true"><Orb state={mode} size={112} paused={paused || reducedMotion || mode === 'waiting'} /></div>
    <div><strong>{label}</strong><p className="setup-thinking-detail">{children}</p></div>
  </div>;
}
