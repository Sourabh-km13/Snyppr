import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';

export function LoadingIndicator({ className = '' }: { className?: string }) {
  return <LoaderCircle aria-hidden="true" className={`motion-spinner ${className}`} />;
}

export function ButtonFeedback({ children, loading, loadingText, showSpinner }: {
  children: ReactNode; loading: boolean; loadingText?: string; showSpinner: boolean;
}) {
  return <span className="motion-button-label">
    <span className="motion-button-label-inner" aria-hidden={loading || undefined} data-hidden={loading}>{children}</span>
    <span className="motion-button-label-inner" aria-hidden={!loading || undefined} data-hidden={!loading}>
      {showSpinner && <LoadingIndicator />}
      {loadingText ?? children}
    </span>
  </span>;
}
