import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { markets, useMarketFeed, type Market } from '../charts/market';
import { readableDate, setupLabels, setupRequest, type Setup, type SetupTerms } from '../charts/setup-api';

const fields = [['entryLow', 'Entry low'], ['entryHigh', 'Entry high'], ['targetOne', 'TP1'], ['targetTwo', 'TP2'], ['stop', 'Stop-loss']] as const;
const formControl = 'h-11 w-full rounded-md border border-border px-3 text-sm tabular-nums';
const initial = { entryLow: '', entryHigh: '', targetOne: '', targetTwo: '', stop: '' };

function PublicationForm({ market, refresh }: { market: Market; refresh: () => void }) {
  const [values, setValues] = useState<SetupTerms>(initial);
  const [direction, setDirection] = useState('LONG');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<{ field: string; message: string }>();
  const [preview, setPreview] = useState(false);
  const attempt = useRef<{ draft: string; id: string } | undefined>(undefined);
  const guard = useRef(false);
  const hasChanges = Object.values(values).some(value => value.trim()) || direction !== 'LONG';
  const blocker = useBlocker(hasChanges && !busy);
  useBeforeUnload(event => {
    if (hasChanges) event.preventDefault();
  });
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Discard the unpublished setup draft?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guard.current) return;
    const form = event.currentTarget;
    const dateValue = String(new FormData(form).get('deadline') || '');
    const when = dateValue ? new Date(dateValue) : null;
    if (when && !Number.isFinite(+when)) { setIssue({ field: 'deadline', message: 'Choose a valid entry deadline.' }); return; }
    const payload = { ...values, symbol: market.symbol, direction, deadline: when?.toISOString() };
    const draft = JSON.stringify(payload);
    if (attempt.current?.draft !== draft) attempt.current = { draft, id: crypto.randomUUID() };
    guard.current = true;
    setBusy(true);
    setIssue(undefined);
    try {
      await setupRequest<Setup>('/admin/publish', { ...payload, requestId: attempt.current.id });
      setValues(initial);
      setDirection('LONG');
      refresh();
    } catch (error) {
      setIssue({ field: error instanceof ApiError ? error.code : '', message: error instanceof Error ? error.message : 'Could not publish.' });
      if (error instanceof ApiError) {
        const field = form.elements.namedItem(error.code);
        if (field instanceof HTMLElement) field.focus();
      }
    } finally { guard.current = false; setBusy(false); }
  }
  const feed = useMarketFeed(market, '1h');
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
    <MarketChart market={market} bars={feed.history.data} tick={feed.stream?.candle} terms={preview ? values : undefined} onLoadEarlier={feed.loadEarlier} loading={feed.history.isPending} error={feed.history.isError} onRetry={() => { feed.retryStream(); void feed.history.refetch(); }} interval="1h" current={feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close}
      change={feed.stream?.change} freshness={feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting'} />
    <form noValidate onSubmit={publish} className="space-y-3 rounded-xl border border-border bg-popover p-4">
      <h2 className="text-base font-semibold">Publish setup</h2>
      <label className="block space-y-1.5 text-sm font-medium"><span>Direction</span>
        <select name="direction" className={formControl} value={direction} onChange={event => setDirection(event.target.value)}><option value="LONG">Long</option><option value="SHORT">Short</option></select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        {fields.map(([key, label]) => <label key={key} className="min-w-0 space-y-1.5 text-sm font-medium">
          <span>{label}</span>
          <input name={key} inputMode="decimal" autoComplete="off" value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={formControl} aria-invalid={issue?.field === key || undefined} aria-describedby={issue?.field === key ? 'publish-error' : undefined} />
          {issue?.field === key && <span id="publish-error" role="status" className="block text-xs text-[var(--desk-down)]">{issue.message}</span>}
        </label>)}
      </div>
      <label className="block space-y-1.5 text-sm font-medium"><span>Entry deadline <span className="text-muted-foreground">(optional)</span></span>
        <input name="deadline" type="datetime-local" autoComplete="off" className={formControl} aria-invalid={issue?.field === 'deadline' || undefined} aria-describedby={issue?.field === 'deadline' ? 'deadline-error' : undefined} />
        {issue?.field === 'deadline' && <span id="deadline-error" role="status" className="block text-xs text-[var(--desk-down)]">{issue.message}</span>}
      </label>
      {issue && !fields.some(([field]) => issue.field === field) && issue.field !== 'deadline' && <p role="status" className="text-sm text-[var(--desk-down)]">{issue.message}</p>}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button type="button" variant="outline" className="min-h-11" aria-pressed={preview} onClick={() => setPreview(value => !value)}>{preview ? 'Hide preview' : 'Preview levels'}</Button>
        <Button type="submit" className="min-h-11" disabled={busy}>{busy && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} Publish</Button>
      </div>
    </form>
  </div>;
}

function PublishedSetup({ market, setup, refresh }: { market: Market; setup: Setup; refresh: () => void }) {
  const feed = useMarketFeed(market, '1h');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waiting = setup.state === 'WAITING';
  async function manage(event: FormEvent<HTMLFormElement>, action: 'deadline' | 'cancel' | 'close') {
    event.preventDefault();
    if (busy) return;
    if (action !== 'deadline' && !window.confirm(action === 'cancel' ? 'Cancel this waiting setup?' : 'Close this active setup?')) return;
    const values = new FormData(event.currentTarget);
    const input = String(values.get(action === 'deadline' ? 'deadline' : 'reason') || '').trim();
    const date = action === 'deadline' ? new Date(input) : null;
    if (date && !Number.isFinite(+date)) { setError('Choose an entry deadline.'); return; }
    setBusy(true);
    setError('');
    try { await setupRequest('/admin/' + setup.id + '/manage', { action, value: date?.toISOString() ?? input }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update setup.'); }
    finally { setBusy(false); refresh(); }
  }
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
    <MarketChart market={market} bars={feed.history.data} tick={feed.stream?.candle} terms={setup} onLoadEarlier={feed.loadEarlier} loading={feed.history.isPending} error={feed.history.isError} onRetry={() => { feed.retryStream(); void feed.history.refetch(); }} interval="1h" current={feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close}
      change={feed.stream?.change} freshness={feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting'} />
    <section className="space-y-4 rounded-xl border border-border bg-popover p-4">
      <header>
        <h2 className="font-semibold">{setupLabels[setup.state]}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{setup.direction === 'LONG' ? 'Long' : 'Short'} · Published {readableDate(setup.publishedAt)}</p>
      </header>
      <dl className="grid grid-cols-2 gap-2 rounded-md border border-border p-3 text-sm">
        {fields.map(([key, label]) => <div key={key}><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{Number(setup[key]).toLocaleString(undefined, { maximumFractionDigits: market.precision })}</dd></div>)}
      </dl>
      {setup.events.map(event => <p key={event.kind} className="text-sm">{event.kind === 'ENTRY' ? 'Entry observed' : 'TP1 reached'} · {readableDate(event.time)} {event.price && '· ' + event.price}</p>)}
      {waiting && <form onSubmit={event => { void manage(event, 'deadline'); }} className="space-y-2">
        <label className="block text-sm">Entry deadline {setup.deadline && <span className="text-muted-foreground">· {readableDate(setup.deadline)}</span>}
          <input name="deadline" type="datetime-local" autoComplete="off" className={formControl + ' mt-1.5'} />
        </label>
        <Button type="submit" variant="outline" className="min-h-11" disabled={busy}>Set deadline</Button>
      </form>}
      <form onSubmit={event => { void manage(event, waiting ? 'cancel' : 'close'); }} className="space-y-2">
        {!waiting && <label className="block text-sm">Closure reason<textarea name="reason" maxLength={500} autoComplete="off" className="mt-1.5 w-full rounded-md border border-border p-2" onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} /></label>}
        <Button type="submit" variant="destructive" className="min-h-11" disabled={busy}>{busy && <LoaderCircle size={14} className="motion-safe:animate-spin" aria-hidden="true" />} {waiting ? 'Cancel setup' : 'Close setup'}</Button>
      </form>
      {error && <p role="status" className="text-sm text-[var(--desk-down)]">{error}</p>}
    </section>
  </div>;
}

export default function SetupAdminPage() {
  const [params, setParams] = useSearchParams();
  const userId = useAuthStore(state => state.currentUser?.id);
  const market = markets.find(entry => entry.symbol === params.get('pair')) ?? markets[0];
  const result = useQuery({
    queryKey: ['setup-admin', userId, market.symbol],
    queryFn: ({ signal }) => setupRequest<{ setup: Setup | null }>('/admin/pairs/' + market.symbol, undefined, signal),
    refetchInterval: 5000,
  });
  const refresh = () => { void result.refetch(); };
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="flex items-center gap-2 text-[27px] font-semibold tracking-tight"><ShieldCheck size={23} aria-hidden="true" /> Setups</h1><p className="text-sm text-muted-foreground">Research and publish educational setups for Binance Spot.</p></div>
      <select aria-label="Research pair" className="h-11 w-40 rounded-lg border border-border px-3 text-sm" value={market.symbol}
        onChange={event => setParams({ pair: event.target.value }, { preventScrollReset: true })}>
        {markets.map(coin => <option key={coin.symbol} value={coin.symbol}>{coin.coin}/USDT</option>)}
      </select>
    </header>
    {result.isPending ? <p role="status">Loading setup workspace…</p>
      : result.isError ? <div className="rounded-xl border border-border p-4" role="status"><p>Could not load this pair’s publishing workspace.</p><Button className="mt-2" onClick={refresh}>Retry</Button></div>
      : result.data.setup ? <PublishedSetup key={result.data.setup.id} market={market} setup={result.data.setup} refresh={refresh} />
      : <PublicationForm key={market.symbol} market={market} refresh={refresh} />}
  </div>;
}
