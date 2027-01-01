import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { milliseconds, motionTokens } from '@/lib/motion/tokens';

export function PageLoader({ defer = false }: { defer?: boolean }) {
  const [visible, setVisible] = useState(!defer);

  useEffect(() => {
    if (!defer) return;
    const timer = window.setTimeout(() => setVisible(true), milliseconds(motionTokens.duration.normal));
    return () => window.clearTimeout(timer);
  }, [defer]);

  if (!visible) return null;
  return createPortal(
    <div role="status" className="fixed inset-0 z-[9998] flex items-center justify-center bg-[var(--bg-base)]/60 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-4">
        <div aria-hidden="true" className="w-12 h-12 rounded-full border-[3px] border-[var(--brand-primary)]/20 border-t-[var(--brand-primary)] motion-safe:animate-spin shadow-[0_0_20px_var(--brand-primary)]" />
        <p className="text-xs font-semibold text-[var(--text-muted)] tracking-widest uppercase motion-safe:animate-pulse">Loading...</p>
      </div>
    </div>,
    document.body,
  );
}
