import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from 'radix-ui';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { authenticatedRequest, useAuthStore } from '@/state/useAuthStore';
import { telegramChallenge, telegramCode, telegramSession, telegramStatus, type TelegramChallenge } from './telegram-model';

const endpoint = '/setups/telegram';
type Action = 'issue' | 'confirm' | 'preferences' | 'unlink';

export default function TelegramSetupPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const token = useAuthStore(state => state.accessToken);
  const sessionId = telegramSession(token, userId);
  if (!userId || !sessionId) return <p role="status">Loading Telegram settings…</p>;
  return <TelegramSettings key={userId + ':' + sessionId} userId={userId} sessionId={sessionId} />;
}

function TelegramSettings({ userId, sessionId }: { userId: string; sessionId: string }) {
  const client = useQueryClient();
  const key = ['telegram', userId];
  const [challenge, setChallenge] = useState<TelegramChallenge>();
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState<Action>();
  const [disconnect, setDisconnect] = useState(false);
  const write = useRef<AbortController>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const disconnectButton = useRef<HTMLButtonElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  function acceptsToken(token: string) {
    const auth = useAuthStore.getState();
    return auth.currentUser?.id === userId && telegramSession(token, userId) === sessionId
      && telegramSession(auth.accessToken, userId) === sessionId;
  }
  const result = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => telegramStatus.parse(await authenticatedRequest(endpoint + '/status', { signal }, acceptsToken)),
    retry: false, gcTime: 0, refetchOnWindowFocus: true,
  });
  const status = result.data;

  useEffect(() => () => { write.current?.abort(); }, []);
  useEffect(() => {
    if (!challenge) return;
    const timer = window.setTimeout(() => {
      setChallenge(undefined);
      setCode('');
      setFeedback({ text: 'The code expired. Start again to get a new code.' });
      heading.current?.focus({ preventScroll: true });
    }, Math.max(0, Date.parse(challenge.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [challenge]);

  function clearProof() {
    setChallenge(undefined);
    setCode('');
  }

  async function update(action: Action, enabled?: boolean) {
    if (write.current || !status || (action === 'confirm' && (!challenge || code.length !== 8))) return;
    const controller = new AbortController();
    write.current = controller;
    setPending(action);
    setFeedback(undefined);
    const path = action === 'issue' ? '/link-challenges' : action === 'confirm'
      ? '/link-challenges/' + challenge!.challengeId + '/confirm' : '/' + action;
    try {
      const value = await authenticatedRequest(endpoint + path, {
        method: action === 'preferences' ? 'PATCH' : 'POST',
        headers: { 'X-Telegram-Context': status.context },
        body: JSON.stringify(action === 'confirm' ? { code } : action === 'preferences' ? { enabled } : {}),
        cache: 'no-store',
        signal: controller.signal,
      }, acceptsToken);
      if (action === 'issue') {
        setChallenge(telegramChallenge.parse(value));
        setCode('');
        heading.current?.focus({ preventScroll: true });
      } else if (action === 'unlink') {
        clearProof();
        setDisconnect(false);
        setFeedback({ text: 'Telegram disconnected.' });
        await result.refetch();
      } else {
        client.setQueryData(key, telegramStatus.parse(value));
        if (action === 'confirm') {
          clearProof();
          setFeedback({ text: 'Telegram connected. You can now turn on setup alerts.' });
          heading.current?.focus({ preventScroll: true });
        }
      }
    } catch (error) {
      if (controller.signal.aborted || telegramSession(useAuthStore.getState().accessToken, userId) !== sessionId) return;
      setFeedback({ text: error instanceof ApiError ? error.message : 'Could not save your Telegram settings. Try again.', error: true });
      if (action === 'confirm') codeInput.current?.focus({ preventScroll: true });
      if (action === 'confirm' || (error instanceof ApiError && error.code === 'STALE_CONTEXT')) {
        const updated = await result.refetch();
        if (updated.data?.linked || (error instanceof ApiError && error.code === 'STALE_CONTEXT')) clearProof();
        if (updated.data?.linked) setFeedback({ text: 'Telegram connected. You can now turn on setup alerts.' });
      }
    } finally {
      if (!controller.signal.aborted) setPending(undefined);
      write.current = null;
    }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void update('confirm');
  }

  const isConnection = status?.linked || status?.state === 'reverify';
  const disabled = !!pending;
  return <div className="mx-auto max-w-2xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight md:text-[2rem]">Telegram alerts</h1>
      <p className="text-sm text-muted-foreground">Get a private message when a trade setup is published.</p>
    </header>
    <section aria-labelledby="telegram-connection" className="rounded-xl border border-border bg-popover p-4 sm:p-5">
      <div className="space-y-4">
        <h2 id="telegram-connection" ref={heading} tabIndex={-1} className="text-base font-semibold">Telegram connection</h2>
        {result.isPending && <p className="text-sm text-muted-foreground" role="status">Loading Telegram status…</p>}
        {!status && result.isError && <Button variant="outline" onClick={() => void result.refetch()}>Retry loading status</Button>}
        {status?.state === 'blocked' && <p className="text-sm text-muted-foreground">
          The bot can’t reach this chat. Unblock it in Telegram, then disconnect and verify the chat again.
        </p>}
        {status?.state === 'reverify' && <p className="text-sm text-muted-foreground">Disconnect this saved chat to verify a new connection.</p>}
        {status && !isConnection && !status.available && <p className="text-sm text-muted-foreground">Telegram is temporarily unavailable.</p>}
        {isConnection && <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" role="status">{status?.state === 'linked' ? 'Connected' : status?.state === 'blocked' ? 'Chat unreachable' : 'Verification needed'}</p>
          <Button ref={disconnectButton} variant="outline" className="min-h-11" disabled={disabled}
            onClick={() => setDisconnect(true)}>Disconnect Telegram</Button>
        </div>}
        {status?.available && !isConnection && !challenge && <Button className="min-h-11" loading={pending === 'issue'}
          loadingText="Creating link…" onClick={() => void update('issue')}>{status.state === 'pending' ? 'Start again' : 'Connect Telegram'}</Button>}
        {challenge && !isConnection && <form className="space-y-4" onSubmit={verify}>
          <p className="text-sm text-muted-foreground">Open the bot and tap Start. Enter the eight-digit code it sends to your chat.</p>
          <Button variant="outline" className="min-h-11" asChild>
            <a href={challenge.startUrl} target="_blank" rel="noreferrer" onClick={() => codeInput.current?.focus()}>Open Telegram</a>
          </Button>
          <div className="space-y-1">
            <label className="block text-sm font-medium" htmlFor="telegram-code">Verification code</label>
            <input id="telegram-code" ref={codeInput} value={code} onChange={event => setCode(telegramCode(event.target.value))}
              type="text" inputMode="numeric" autoComplete="one-time-code" aria-describedby="telegram-code-help"
              className="h-11 w-40 max-w-full rounded-lg border border-muted-foreground/70 bg-background px-3 font-mono text-base tabular-nums text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              readOnly={disabled} />
            <p id="telegram-code-help" className="text-xs text-muted-foreground">Use this code within 10 minutes of creating the link.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" loading={pending === 'confirm'} disabled={code.length !== 8 || disabled}
              loadingText="Verifying…">Verify chat</Button>
            <Button type="button" variant="ghost" className="min-h-11" disabled={disabled}
              onClick={() => void update('issue')}>Start again</Button>
          </div>
        </form>}
      </div>
      {status?.linked && <div className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-5">
        <div className="space-y-1">
          <label htmlFor="telegram-alerts-enabled" className="text-sm font-medium">Setup alerts</label>
          <p id="telegram-alerts-status" className="text-sm text-muted-foreground" role="status">
            {status.effective ? 'On. You can also send /stop to the bot to turn alerts off.'
              : status.enabled ? 'On. Delivery is temporarily paused.' : 'Off'}
          </p>
        </div>
        <Switch.Root id="telegram-alerts-enabled" checked={status.enabled} aria-describedby="telegram-alerts-status"
          disabled={disabled || (!status.enabled && (!status.available || status.state === 'blocked'))}
          onCheckedChange={enabled => void update('preferences', enabled)}
          className="relative flex h-11 w-12 shrink-0 cursor-pointer items-center rounded-lg outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60">
          <span aria-hidden="true" className="pointer-events-none absolute h-6 w-12 rounded-full border border-muted-foreground bg-muted" />
          <Switch.Thumb className="pointer-events-none relative ms-1 block size-4 rounded-full bg-muted-foreground data-[state=checked]:translate-x-6 data-[state=checked]:bg-primary" />
        </Switch.Root>
      </div>}
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={'mt-4 text-sm ' + (feedback.error ? 'text-[var(--desk-down)]' : 'text-muted-foreground')}>
        {feedback.text}
      </p>}
    </section>
    <WorkspaceDialog open={disconnect} onOpenChange={setDisconnect} busy={pending === 'unlink'} returnFocus={disconnectButton}
      fallbackFocus={() => heading.current}>
      <DialogHeading title="Disconnect Telegram?" description="Setup alerts will stop. You can connect and verify a chat again anytime." busy={pending === 'unlink'} />
      <div className="flex flex-wrap justify-end gap-2 p-4">
        <Button variant="outline" onClick={() => setDisconnect(false)} disabled={disabled}>Cancel</Button>
        <Button onClick={() => void update('unlink')} loading={pending === 'unlink'} loadingText="Disconnecting…">Disconnect</Button>
      </div>
      {disconnect && feedback?.error && <p role="alert" className="px-4 pb-4 text-sm text-[var(--desk-down)]">{feedback.text}</p>}
    </WorkspaceDialog>
  </div>;
}
