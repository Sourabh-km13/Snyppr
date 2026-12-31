import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from 'radix-ui';
import { Link } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { authenticatedRequest, useAuthStore } from '@/state/useAuthStore';
import { telegramChallenge, telegramCode, telegramSession, telegramStatus, type TelegramChallenge } from './telegram-model';

const endpoint = '/setups/telegram';
type Action = 'issue' | 'confirm' | 'preferences' | 'reverify';

export default function TelegramSetupPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const token = useAuthStore(state => state.accessToken);
  const sessionId = telegramSession(token, userId);
  if (!userId || !sessionId) return <p role="status" className="profile-note">Loading Telegram settings…</p>;
  return <TelegramSettings key={userId + ':' + sessionId} userId={userId} sessionId={sessionId} />;
}

function TelegramSettings({ userId, sessionId }: { userId: string; sessionId: string }) {
  const client = useQueryClient();
  const key = ['telegram', userId];
  const [challenge, setChallenge] = useState<TelegramChallenge>();
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState<Action>();
  const write = useRef<AbortController>(null);
  const heading = useRef<HTMLHeadingElement>(null);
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
    if (write.current || !status?.eligible || !status.context || (action === 'confirm' && (!challenge || code.length !== 8))) return;
    const controller = new AbortController();
    write.current = controller;
    setPending(action);
    setFeedback(undefined);
    const startsVerification = action === 'issue' || action === 'reverify';
    const path = startsVerification ? '/link-challenges' : action === 'confirm'
      ? '/link-challenges/' + challenge!.challengeId + '/confirm' : '/' + action;
    try {
      if (action === 'reverify') {
        await authenticatedRequest(endpoint + '/unlink', {
          method: 'POST',
          headers: { 'X-Telegram-Context': status.context },
          body: '{}',
          cache: 'no-store',
          signal: controller.signal,
        }, acceptsToken);
      }
      const value = await authenticatedRequest(endpoint + path, {
        method: action === 'preferences' ? 'PATCH' : 'POST',
        headers: { 'X-Telegram-Context': status.context },
        body: JSON.stringify(action === 'confirm' ? { code } : action === 'preferences' ? { enabled } : {}),
        cache: 'no-store',
        signal: controller.signal,
      }, acceptsToken);
      if (startsVerification) {
        if (action === 'reverify') await result.refetch();
        setChallenge(telegramChallenge.parse(value));
        setCode('');
        heading.current?.focus({ preventScroll: true });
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
      if (error instanceof ApiError && error.code === 'TELEGRAM_PREMIUM_REQUIRED') {
        clearProof();
        await result.refetch();
        return;
      }
      if (action === 'reverify') await result.refetch();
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
  const needsVerification = status?.state === 'blocked' || status?.state === 'reverify';
  const disabled = !!pending;
  return <div className="profile">
    <header>
      <h1 className="account-title">Telegram alerts</h1>
      <p className="account-lede">Get a private message when a trade setup is published.</p>
    </header>
    {status?.eligible === false ? <section aria-labelledby="telegram-premium" className="profile-panel">
      <h2 id="telegram-premium">Premium feature</h2>
      <div className="profile-body">
        <p className="profile-note">Upgrade to Premium to connect Telegram and receive trade setup alerts.</p>
        <Link to="/#pricing" className="profile-link justify-self-start">View pricing</Link>
      </div>
    </section> : <section aria-labelledby="telegram-connection" className="profile-panel">
      <h2 id="telegram-connection" ref={heading} tabIndex={-1}>Telegram connection</h2>
      <div className="profile-body">
        {result.isPending && <p className="profile-note" role="status">Loading Telegram status…</p>}
        {!status && result.isError && <Button variant="outline" className="min-h-11 justify-self-start" onClick={() => void result.refetch()}>Retry loading status</Button>}
        {status?.state === 'blocked' && <p className="profile-note">
          The bot can’t reach this chat. Unblock it in Telegram before verifying again.
        </p>}
        {status && (!isConnection || needsVerification) && !status.available && <p className="profile-note">Telegram is temporarily unavailable.</p>}
        {isConnection && <div className="profile-split">
          {status?.state === 'linked'
            ? <p className="profile-verified" role="status"><Check size={14} strokeWidth={2.25} aria-hidden="true" />Connected</p>
            : <p className="profile-status" role="status">{status?.state === 'blocked' ? 'Chat unreachable' : 'Verification needed'}</p>}
          {needsVerification && status?.available && <Button variant="outline" className="min-h-11"
            disabled={disabled} loading={pending === 'reverify'} loadingText="Creating link…"
            onClick={() => void update('reverify')}>Verify again</Button>}
        </div>}
        {status?.available && !isConnection && !challenge && <Button className="min-h-11 justify-self-start" loading={pending === 'issue'}
          loadingText="Creating link…" onClick={() => void update('issue')}>{status.state === 'pending' ? 'Start again' : 'Connect Telegram'}</Button>}
        {challenge && !isConnection && <form className="profile-form" onSubmit={verify}>
          <p className="profile-note">Open the bot and tap Start. Enter the eight-digit code it sends to your chat.</p>
          <Button variant="outline" className="min-h-11 justify-self-start" asChild>
            <a href={challenge.startUrl} target="_blank" rel="noreferrer" onClick={() => codeInput.current?.focus()}>Open Telegram</a>
          </Button>
          <div className="profile-field">
            <label htmlFor="telegram-code">Verification code</label>
            <input id="telegram-code" ref={codeInput} value={code} onChange={event => setCode(telegramCode(event.target.value))}
              type="text" inputMode="numeric" autoComplete="one-time-code" aria-describedby="telegram-code-help"
              className="account-input" readOnly={disabled} />
            <p id="telegram-code-help" className="profile-hint">Use this code within 10 minutes of creating the link.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" loading={pending === 'confirm'} disabled={code.length !== 8 || disabled}
              loadingText="Verifying…">Verify chat</Button>
            <Button type="button" variant="ghost" className="min-h-11" disabled={disabled}
              onClick={() => void update('issue')}>Start again</Button>
          </div>
        </form>}
      </div>
      {status?.linked && <div className="profile-body profile-split">
        <div>
          <label htmlFor="telegram-alerts-enabled" className="profile-label">Setup alerts</label>
          <p id="telegram-alerts-status" className="profile-note" role="status">
            {status.effective ? 'On. You can also send /stop to the bot to turn alerts off.'
              : status.enabled ? 'On. Delivery is currently unavailable.' : 'Off'}
          </p>
        </div>
        <Switch.Root id="telegram-alerts-enabled" checked={status.enabled} aria-describedby="telegram-alerts-status"
          disabled={disabled || (!status.enabled && status.state === 'blocked')}
          onCheckedChange={enabled => void update('preferences', enabled)}
          className="account-switch group">
          <span aria-hidden="true" className="account-switch-track" />
          <Switch.Thumb className="account-switch-thumb" />
        </Switch.Root>
      </div>}
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={'profile-body profile-note' + (feedback.error ? ' profile-error' : '')}>
        {feedback.text}
      </p>}
    </section>}
  </div>;
}
