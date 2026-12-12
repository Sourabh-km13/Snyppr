import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUpRight, Coins, LoaderCircle } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { EconomicCalendarWidget } from '@/components/news/EconomicCalendar';
import { useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { formatPrice, intervals, markets, useMarketFeed, type Interval, type Market } from '../charts/market';
import { readableDate, setupLabels, setupRequest, type CheckResult, type Setup, type SetupAccess } from '../charts/setup-api';

const accessKey = (id: string | undefined) => ['trade-setup-access', id];

function SetupLevels({ setup, market }: { setup: Setup; market: Market }) {
  const entry = Number(setup.reference);
  const risk = Math.abs(entry - Number(setup.stop));
  const ratio = (target: string) => risk ? (Math.abs(Number(target) - entry) / risk).toLocaleString(undefined, { maximumFractionDigits: 2 }) + 'R' : '—';
  const pair = (price: string) => formatPrice(price, market);
  const levels = [
    ['Entry zone', pair(setup.entryLow) + (setup.entryHigh === setup.entryLow ? '' : ' – ' + pair(setup.entryHigh)), ''],
    ['Reference entry', pair(setup.reference), ''],
    ['TP1', pair(setup.targetOne), ratio(setup.targetOne)],
    ['TP2', pair(setup.targetTwo), ratio(setup.targetTwo)],
    ['Stop-loss', pair(setup.stop), ''],
  ];
  const milestoneLabels: Record<string, string> = { ENTRY: 'Entry observed', TP1: 'TP1 reached', TP2: 'TP2 reached', STOP: 'SL hit' };
  return <>
    <div className="flex items-center justify-between gap-2">
      <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">{setupLabels[setup.state]}</span>
      <span className="text-sm font-semibold">{setup.direction === 'LONG' ? 'Long' : 'Short'}</span>
    </div>
    <p className="text-xs text-muted-foreground">Published {readableDate(setup.publishedAt)}</p>
    <dl className="divide-y divide-border rounded-lg border border-border text-sm">
      {levels.map(([label, price, detail]) => <div key={label} className="grid grid-cols-[1fr_auto] gap-1 px-3 py-2">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="text-end font-medium tabular-nums">{price} {detail && <span className="ms-1 text-xs text-muted-foreground">{detail}</span>}</dd>
      </div>)}
    </dl>
    {setup.events.length > 0 && <ol aria-label="Setup milestones" className="space-y-2 border-s-2 border-border ps-3 text-sm">
      {setup.events.map(event => <li key={event.kind}><p className="font-medium">{milestoneLabels[event.kind] ?? setupLabels[setup.state]}</p><p className="text-xs text-muted-foreground">{readableDate(event.time)}{event.price && ' · ' + pair(event.price)}</p>{event.reason && <p className="break-words">{event.reason}</p>}</li>)}
    </ol>}
    {setup.explanation ? <section className="space-y-3 break-words text-sm">
      {Object.entries({ Thesis: setup.explanation.thesis, Evidence: setup.explanation.evidence, 'Entry conditions': setup.explanation.entry, Invalidation: setup.explanation.invalidation }).map(([heading, body]) =>
        <div key={heading}><h3 className="font-semibold">{heading}</h3><p className="mt-1 leading-relaxed text-muted-foreground">{body}</p></div>)}
    </section> : <p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm text-muted-foreground">Analysis is being prepared.</p>}
    {setup.closedAt && <Link to="/performance" className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--desk-purple)] hover:underline">View Performance <ArrowUpRight size={15} className="ms-1" aria-hidden="true" /></Link>}
  </>;
}

export default function UserDashboardPage() {
  const [params, setParams] = useSearchParams();
  const userId = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const reduced = useReducedMotion();
  const market = markets.find(item => item.symbol === params.get('pair')) ?? markets[0];
  const interval = intervals.find(value => value === params.get('interval')) ?? '1h';
  const selected = useRef(market.symbol);
  selected.current = market.symbol;
  const setupId = params.get('setup');
  const alertId = params.get('alert');
  const activeChecks = useRef(new Set<Market['symbol']>());
  const [checks, setChecks] = useState<Partial<Record<Market['symbol'], { state: 'busy' | 'empty' | 'error'; message?: string }>>>({});
  const check = checks[market.symbol];
  const access = useQuery({ queryKey: [...accessKey(userId), market.symbol], queryFn: ({ signal }) => setupRequest<SetupAccess>('/access?symbol=' + market.symbol, undefined, signal) });
  const definition = useQuery({
    queryKey: ['trade-setup', userId, setupId],
    queryFn: ({ signal }) => setupRequest<Setup>('/' + encodeURIComponent(setupId!), undefined, signal),
    enabled: !!setupId,
    retry: false,
    refetchInterval: query => query.state.error ? false : 5000,
  });
  const setup = !definition.isError && definition.data?.symbol === market.symbol ? definition.data : undefined;
  const archiveEnd = setup?.closedAt ? Date.parse(setup.closedAt) : undefined;
  const feed = useMarketFeed(market, interval, archiveEnd);
  const current = feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close;
  const change = feed.stream?.change;
  const freshness = archiveEnd !== undefined ? 'Archive' : feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting';
  const knownError = definition.error instanceof Error ? definition.error.message : undefined;

  function selectMarket(symbol: Market['symbol']) {
    if (symbol === market.symbol) return;
    setParams(previous => { const next = new URLSearchParams(previous); next.set('pair', symbol); next.delete('setup'); next.delete('alert'); return next; }, { preventScrollReset: true });
  }
  function selectInterval(value: Interval) {
    setParams(previous => { const next = new URLSearchParams(previous); next.set('interval', value); return next; }, { preventScrollReset: true });
  }
  async function runCheck() {
    const symbol = market.symbol;
    if (!userId || activeChecks.current.has(symbol)) return;
    if (alertId) {
      setParams(previous => {
        const next = new URLSearchParams(previous);
        next.delete('alert');
        next.set('setup', alertId);
        return next;
      }, { replace: true, preventScrollReset: true });
      return;
    }
    activeChecks.current.add(symbol);
    const storageKey = 'snypper:check:' + userId + ':' + symbol;
    let id = crypto.randomUUID();
    try { const previous = sessionStorage.getItem(storageKey); if (previous) id = previous as typeof id; sessionStorage.setItem(storageKey, id); } catch { /* The current attempt still has a request ID. */ }
    setChecks(state => ({ ...state, [symbol]: { state: 'busy' } }));
    try {
      const result = await setupRequest<CheckResult>('/check', { symbol, requestId: id });
      void client.invalidateQueries({ queryKey: accessKey(userId) });
      let found = false;
      if (result.setupId) {
        const opened = await client.fetchQuery({
          queryKey: ['trade-setup', userId, result.setupId],
          queryFn: ({ signal }) => setupRequest<Setup>('/' + result.setupId, undefined, signal),
        });
        found = opened.symbol === symbol;
        if (found && selected.current === symbol) {
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.set('pair', symbol);
            next.set('setup', result.setupId!);
            return next;
          }, { preventScrollReset: true });
        }
      }
      try { sessionStorage.removeItem(storageKey); } catch { /* The receipt remains available. */ }
      setChecks(state => ({ ...state, [symbol]: found ? undefined : { state: 'empty' } }));
    } catch (error) {
      setChecks(state => ({ ...state, [symbol]: { state: 'error', message: error instanceof Error ? error.message : 'Could not check. Try again.' } }));
      if (error instanceof ApiError && error.code === 'CREDITS_REQUIRED') void client.invalidateQueries({ queryKey: accessKey(userId) });
    } finally { activeChecks.current.delete(symbol); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-tight">Charts</h1>
        <a className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground lg:hidden" href="#trade-analysis">Analysis <ArrowDown size={14} aria-hidden="true" /></a>
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(275px,22%)]">
        <MarketChart market={market} interval={interval} current={current} change={change} freshness={freshness}
          archiveEnd={archiveEnd} onMarketChange={selectMarket} onIntervalChange={selectInterval}
          bars={feed.history.data} tick={feed.stream?.candle} terms={setup} onLoadEarlier={feed.loadEarlier}
          loading={feed.history.isPending} error={feed.history.isError} onRetry={() => { feed.retryStream(); void feed.history.refetch(); }} />
        <aside id="trade-analysis" className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-popover lg:max-h-[calc(100dvh-9rem)]">
          <header className="border-b border-border px-5 py-4">
            <h2 className="text-lg font-medium tracking-tight">Trade setup</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{market.name} · {market.coin}/USDT</p>
          </header>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
            {setup ? <div className="space-y-3.5"><SetupLevels setup={setup} market={market} /></div> : (
              <div className="space-y-4 py-2">
                <div aria-live="polite">
                  {setupId && definition.isPending ? <p className="text-sm text-muted-foreground">Opening setup…</p>
                    : knownError ? <><p className="text-sm font-semibold">Could not open setup</p><p className="mt-1 text-sm text-muted-foreground">{knownError}</p><Button variant="outline" className="mt-3 min-h-11" onClick={() => { void definition.refetch(); }}>Retry opening setup</Button></>
                    : check?.state === 'empty' ? <><p className="text-sm font-semibold">No current setup for this pair.</p><p className="mt-1 text-sm text-muted-foreground">You can continue exploring the chart.</p></>
                    : check?.state === 'error' ? <><p className="text-sm font-semibold">Could not check</p><p className="mt-1 text-sm text-muted-foreground">{check.message}</p></>
                    : <p className="text-sm leading-relaxed text-muted-foreground">Check the latest published setup for entry, targets and stop-loss.</p>}
                </div>
                {!alertId && access.data?.unlockedSetupId && <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--desk-purple)] hover:underline" to={'/dashboard?pair=' + market.symbol + '&interval=' + interval + '&setup=' + access.data.unlockedSetupId}>Reopen unlocked setup</Link>}
                <motion.div whileTap={reduced ? undefined : { scale: .985 }} transition={{ duration: .13 }}>
                  <Button className="h-11 w-full justify-between px-4" disabled={check?.state === 'busy' || !access.data || (!alertId && !access.data.included && access.data.balance < 3 && check?.state !== 'error')} onClick={() => { void runCheck(); }}>
                    {check?.state === 'busy' && <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />}
                    Check for setup {check?.state !== 'busy' && <ArrowUpRight size={16} aria-hidden="true" />}
                  </Button>
                </motion.div>
                {check?.state === 'busy' && <p className="sr-only" role="status">Checking for a setup…</p>}
              </div>
            )}
          </div>
          <footer className="space-y-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            {access.isError ? <Button variant="outline" onClick={() => { void access.refetch(); }}>Retry loading access</Button>
              : access.data?.included ? <span>Checks included with your access</span>
              : access.data ? <>
                <p className="flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5"><Coins size={14} aria-hidden="true" /> {access.data.balance} credits available</span><span className="tabular-nums">3 per check</span></p>
                <p>Credits apply even when there’s no setup.</p>
                {access.data.balance < 3 && <Link to="/subscriptions" className="inline-flex min-h-11 items-center font-semibold text-[var(--desk-purple)] hover:underline">View subscription options</Link>}
              </> : <span>Loading access…</span>}
          </footer>
        </aside>
      </div>
      <EconomicCalendarWidget />
    </div>
  );
}
