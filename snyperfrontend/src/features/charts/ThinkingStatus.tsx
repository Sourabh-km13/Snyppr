import { useEffect, useState, type ReactNode } from 'react';
import { ThinkingOrb } from 'thinking-orbs';
import { useUIStore } from '@/state/useUIStore';

export const setupSearchDurationMs = 4000;

export function ThinkingStatus({ mode, label, children }: {
  mode: 'working' | 'searching'; label: string; children?: ReactNode;
}) {
  const [takingLonger, setTakingLonger] = useState(false);
  const [paused, setPaused] = useState(false);
  const dark = useUIStore(state => state.theme === 'neo-dark');
  useEffect(() => {
    const pause = window.setTimeout(() => setPaused(true), 4500);
    const delay = mode === 'searching' ? window.setTimeout(() => setTakingLonger(true), 6500) : undefined;
    return () => {
      window.clearTimeout(pause);
      window.clearTimeout(delay);
    };
  }, [mode]);
  return <div className="setup-thinking" role="status">
    <div className="setup-orb" aria-hidden="true">
      <ThinkingOrb state={mode} size={64} theme={dark ? 'dark' : 'light'} paused={paused} />
    </div>
    <span><strong>{label}</strong><span className="setup-thinking-detail">
      {takingLonger ? 'The setup service is taking longer to respond.' : children}
    </span></span>
  </div>;
}
