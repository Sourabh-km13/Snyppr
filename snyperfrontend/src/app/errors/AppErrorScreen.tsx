import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircleAlert, RefreshCw, WifiOff } from 'lucide-react';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { Button } from '@/components/workspace-ui/button';
import { motionCSS } from '@/lib/motion/tokens';
import { claimChunkReload, isChunkLoadError } from './chunk-recovery';

// The built module filename is content-hashed. Tabs get one automatic reload per build.
const build = new URL(import.meta.url).pathname.split('/').pop() ?? 'frontend';

function subscribeToConnection(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

const isOnline = () => navigator.onLine;

export function AppErrorScreen({ error, onRetry, description }: {
  error?: unknown; onRetry: () => void | Promise<void>; description?: string;
}) {
  const online = useSyncExternalStore(subscribeToConnection, isOnline);
  const [retrying, setRetrying] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const chunkFailure = isChunkLoadError(error);
  const Icon = online ? CircleAlert : WifiOff;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (!chunkFailure || !isOnline() || !claimChunkReload(() => window.sessionStorage, build)) return;
    setRetrying(true);
    window.location.reload();
  }, [chunkFailure, error]);

  async function retry() {
    if (retrying || !isOnline()) return;
    setRetrying(true);
    if (chunkFailure) {
      window.location.reload();
      return;
    }
    try {
      await onRetry();
    } catch {
      window.location.reload();
      return;
    }
    setRetrying(false);
    heading.current?.focus();
  }

  return (
    <main aria-labelledby="app-error-heading" className="grid min-h-dvh place-items-center bg-background px-5 py-12 text-center text-foreground [font-family:'IBM_Plex_Sans',system-ui,sans-serif]">
      <style>{motionCSS}</style>
      <AnimatedContent transitionKey="error" animateOnMount className="w-full max-w-md">
        <span className="mx-auto inline-grid size-14 place-items-center rounded-2xl bg-[color-mix(in_srgb,var(--desk-up)_12%,transparent)] text-[var(--desk-up)]">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <h1 ref={heading} tabIndex={-1} id="app-error-heading" aria-describedby="app-error-description" className="mt-6 text-3xl font-semibold tracking-tight outline-none sm:text-[2rem]">
          Something went wrong
        </h1>
        <p id="app-error-description" aria-live="polite" className="mt-2 text-base text-muted-foreground">
          {online ? description ?? "We couldn't load this page. Please try again." : 'You’re offline. Check your internet connection and try again.'}
        </p>
        <div className="mx-auto mt-7 flex max-w-xs flex-col justify-center gap-3 min-[380px]:flex-row">
          <Button type="button" className="min-h-11 px-4 text-sm" loading={retrying} loadingText="Trying again…" disabled={!online} onClick={() => void retry()}>
            <RefreshCw aria-hidden="true" /> Try again
          </Button>
          <Button asChild={online} variant="outline" className="min-h-11 px-4 text-sm" disabled={!online}>
            {online ? <a href="/">Go to homepage</a> : 'Go to homepage'}
          </Button>
        </div>
        <span role="status" className="sr-only">{retrying ? 'Trying again' : ''}</span>
      </AnimatedContent>
    </main>
  );
}
