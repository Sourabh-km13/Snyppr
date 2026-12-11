import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { setupRequest } from '../charts/setup-api';

export default function TelegramSetupPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const result = useQuery({
    queryKey: ['telegram-setup-link', userId],
    queryFn: ({ signal }) => setupRequest<{ available: boolean; eligible: boolean; linked: boolean }>('/telegram/status', undefined, signal),
    refetchInterval: link ? 3000 : false,
  });
  async function update(action: 'link' | 'unlink') {
    if (action === 'unlink' && !window.confirm('Disconnect Telegram setup alerts?')) return;
    setPending(true);
    setError('');
    try {
      if (action === 'link') {
        const response = await setupRequest<{ url: string }>('/telegram/link', {});
        setLink(response.url);
      } else {
        await setupRequest('/telegram/unlink', {});
        setLink('');
      }
      await result.refetch();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update Telegram.'); }
    finally { setPending(false); }
  }
  return <div className="mx-auto max-w-2xl space-y-4">
    <div><h1 className="text-[27px] font-semibold tracking-tight">Telegram alerts</h1><p className="text-sm text-muted-foreground">Paid accounts can receive a message when a new setup is published.</p></div>
    <section className="space-y-4 rounded-xl border border-border bg-popover p-4">
      {result.isPending ? <p role="status">Loading Telegram status…</p>
        : result.isError ? <Button variant="outline" onClick={() => { void result.refetch(); }}>Retry loading status</Button>
        : <>
          <p role="status" className="text-sm">{result.data.linked ? 'Telegram is linked.' : 'Telegram is disconnected.'}</p>
          {!result.data.available && <p className="text-sm text-muted-foreground">Telegram alerts are unavailable in this environment.</p>}
          {result.data.available && !result.data.eligible && <p className="text-sm text-muted-foreground">A paid subscription is required to receive alerts.</p>}
          {result.data.linked ? <Button variant="outline" className="min-h-11" disabled={pending} onClick={() => { void update('unlink'); }}>Disconnect Telegram</Button>
            : result.data.available && result.data.eligible && (link
              ? <a href={link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">Open Telegram and tap Start</a>
              : <Button className="min-h-11" disabled={pending} onClick={() => { void update('link'); }}>Connect Telegram</Button>)}
        </>}
      {error && <p role="status" className="text-sm text-[var(--desk-down)]">{error}</p>}
    </section>
  </div>;
}
