import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUpRight, Coins } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { InstrumentQuote } from '../charts/InstrumentControls';
import { intervals, markets, useMarketFeed, type Interval, type Market } from '../charts/market';
import { readableDate, setupLabels, setupRequest, type CheckResult, type Setup, type SetupAccess } from '../charts/setup-api';
import { SetupTicket } from '../charts/SetupTicket';
import { SetupSkeleton } from '../charts/ChartLoading';
import { setupSearchDurationMs, ThinkingStatus } from '../charts/ThinkingStatus';
import { recentMarketContext } from '../charts/setup-levels';
import { isTelegramChartLink } from '../settings/telegram-model';

const accessKey = (id: string | undefined) => ['trade-setup-access', id];

export default function UserDashboardPage() {
  const [params, setParams] = useSearchParams();
  const userId = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const market = markets.find(item => item.symbol === params.get('pair')) ?? markets[0];
  const interval = intervals.find(value => value === params.get('interval')) ?? '1h';
  const selected = useRef(market.symbol);
  selected.current = market.symbol;
  const setupId = params.get('setup');
  const detailed = params.get('analysis') === 'details';
  const journey = !detailed && params.get('journey') === '1';
  const togglePanelOption = useCallback((key: 'analysis' | 'journey', value?: string) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (value && key === 'journey') next.delete('analysis');
      if (value && key === 'analysis') next.delete('journey');
      return next;
    }, { preventScrollReset: true });
  }, [setParams]);
  const alertId = params.get('alert');
  const fromTelegram = isTelegramChartLink(params);
  const activeChecks = useRef(new Set<Market['symbol']>());
  const [checks, setChecks] = useState<Partial<Record<Market['symbol'], { state: 'busy' | 'empty' | 'error'; message?: string }>>>({});
  const [dismissedSetup, setDismissedSetup] = useState<string>();
  const check = checks[market.symbol];
  const access = useQuery({ queryKey: [...accessKey(userId), market.symbol], queryFn: ({ signal }) => setupRequest<SetupAccess>('/access?symbol=' + market.symbol, undefined, signal) });
  const unlocked = access.isSuccess ? access.data.unlockedSetupId : undefined;
  const openableSetup = alertId ?? (fromTelegram ? unlocked : undefined);
  useEffect(() => {
    if (!unlocked || unlocked === dismissedSetup || setupId || alertId || fromTelegram || selected.current !== market.symbol) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('pair', market.symbol);
      next.set('setup', unlocked);
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [alertId, dismissedSetup, fromTelegram, market.symbol, setParams, setupId, unlocked]);
  const definition = useQuery({
    queryKey: ['trade-setup', userId, setupId, market.symbol],
    queryFn: ({ signal }) => setupRequest<Setup>('/' + encodeURIComponent(setupId!), undefined, signal),
    enabled: !!setupId,
    retry: false,
    refetchInterval: query => {
      const error = query.state.error;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return false;
      if (query.state.data?.closedAt && (query.state.data.explanation || query.state.data.analysisStatus === 'EXHAUSTED')) return false;
      return error ? 15_000 : 5000;
    },
  });
  const definitionDenied = definition.error instanceof ApiError && [401, 403, 404].includes(definition.error.status);
  const actualMarket = !definitionDenied && definition.data?.id === setupId ? definition.data.symbol : undefined;
  useEffect(() => {
    if (!actualMarket || actualMarket === market.symbol || !markets.some(candidate => candidate.symbol === actualMarket)) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (next.get('setup') === setupId) next.set('pair', actualMarket);
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [actualMarket, market.symbol, setParams, setupId]);
  const selectedSetup = !definitionDenied && definition.data?.symbol === market.symbol && definition.data.explanation
    && definition.data.releasedAt !== null ? definition.data : undefined;
  const closedAt = selectedSetup?.closedAt;
  const archived = params.get('archive') === '1';
  const setup = closedAt && !archived ? undefined : selectedSetup;
  const archiveEnd = closedAt && archived ? Date.parse(closedAt) : undefined;
  const archiveParams = new URLSearchParams(params);
  archiveParams.set('archive', '1');
  const feed = useMarketFeed(market, interval, archiveEnd);
  const current = feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close;
  const change = feed.stream?.change;
  const freshness = archiveEnd !== undefined ? 'Archive' : feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting';
  const bars = feed.history.data;
  const candleTime = feed.stream?.candle?.time;
  const marketContext = useMemo(() => detailed && setup && !setup.closedAt && freshness === 'Live'
    ? recentMarketContext(bars, interval, candleTime) : null, [detailed, setup, freshness, bars, interval, candleTime]);
  const knownError = definition.error instanceof Error ? definition.error.message
    : definition.isSuccess && !definition.data.explanation ? 'The setup analysis is unavailable right now.'
    : definition.isSuccess && definition.data.releasedAt === null ? 'This setup is awaiting approval.' : undefined;

  const selectMarket = useCallback((symbol: Market['symbol']) => {
    if (symbol === selected.current) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (isTelegramChartLink(previous)) next.delete('source');
      next.set('pair', symbol);
      for (const key of ['setup', 'alert', 'archive', 'analysis', 'levels', 'journey']) next.delete(key);
      return next;
    }, { preventScrollReset: true });
  }, [setParams]);
  const selectInterval = useCallback((value: Interval) => {
    setParams(previous => { const next = new URLSearchParams(previous); next.set('interval', value); return next; }, { preventScrollReset: true });
  }, [setParams]);
  function clearSetup() {
    if (setupId) setDismissedSetup(setupId);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('setup');
      next.delete('archive');
      next.delete('analysis');
      next.delete('levels');
      next.delete('journey');
      return next;
    }, { preventScrollReset: true });
    void access.refetch();
  }
  async function runCheck() {
    const symbol = market.symbol;
    if (!userId || activeChecks.current.has(symbol)) return;
    if (openableSetup) {
      setParams(previous => {
        const next = new URLSearchParams(previous);
        next.delete('alert');
        next.set('setup', openableSetup);
        return next;
      }, { replace: true, preventScrollReset: true });
      return;
    }
    activeChecks.current.add(symbol);
    const storageKey = 'snypper:check:' + userId + ':' + symbol;
    let id = crypto.randomUUID();
    try { const previous = sessionStorage.getItem(storageKey); if (previous) id = previous as typeof id; sessionStorage.setItem(storageKey, id); } catch { /* The current attempt still has a request ID. */ }
    setChecks(state => ({ ...state, [symbol]: { state: 'busy' } }));
    const started = performance.now();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const result = await setupRequest<CheckResult>('/check', { symbol, requestId: id }, controller.signal);
      window.clearTimeout(timeout);
      const remaining = setupSearchDurationMs - (performance.now() - started);
      if (remaining > 0) await new Promise<void>(resolve => window.setTimeout(resolve, remaining));
      void client.invalidateQueries({ queryKey: accessKey(userId) });
      if (result.setupId && selected.current === symbol && useAuthStore.getState().currentUser?.id === userId) {
        const opened = result.setupId;
        setParams(previous => {
          const next = new URLSearchParams(previous);
          next.set('pair', symbol);
          next.set('setup', opened);
          next.delete('archive');
          return next;
        }, { preventScrollReset: true });
      }
      try { sessionStorage.removeItem(storageKey); } catch { /* The receipt remains available. */ }
      setChecks(state => ({ ...state, [symbol]: result.setupId ? undefined : { state: 'empty' } }));
    } catch (error) {
      const message = controller.signal.aborted ? 'The setup request timed out. Try again.'
        : error instanceof Error ? error.message : 'Could not check. Try again.';
      setChecks(state => ({ ...state, [symbol]: { state: 'error', message } }));
      if (error instanceof ApiError && error.code === 'CREDITS_REQUIRED') void client.invalidateQueries({ queryKey: accessKey(userId) });
      if (error instanceof ApiError && error.code === 'SETUP_LOCKED') {
        try { sessionStorage.removeItem(storageKey); } catch { /* Access is still checked by the API. */ }
      }
    } finally {
      window.clearTimeout(timeout);
      activeChecks.current.delete(symbol);
    }
  }

  const { retryStream, history: { refetch: refetchHistory } } = feed;
  const retryChart = useCallback(() => { retryStream(); void refetchHistory(); }, [retryStream, refetchHistory]);

  return (
    <div className="analysis-workspace">
      <h1 className="sr-only">Charts</h1>
      <div className="analysis-chart-grid">
        <MarketChart quoteInRail market={market} interval={interval} current={current} change={change} freshness={freshness} at={feed.stream?.tickerAt ?? feed.stream?.at}
          archiveEnd={archiveEnd} onMarketChange={selectMarket} onIntervalChange={selectInterval}
          bars={feed.history.data} tick={feed.stream?.candle}
          terms={setup}
          termsKey={setup && `${setup.id}:${setup.termsRevision}`} onLoadEarlier={feed.loadEarlier}
          loading={feed.history.isPending} error={feed.history.isError} onRetry={retryChart} />
        <a className="analysis-jump" href="#trade-analysis">View market &amp; setup analysis <ArrowDown size={16} aria-hidden="true" /></a>
        <aside id="trade-analysis" className="analysis-rail" aria-label="Market quote and trade setup">
          <section className="analysis-panel analysis-market-summary">
            <InstrumentQuote market={market} current={current} change={change} freshness={freshness} at={feed.stream?.tickerAt ?? feed.stream?.at} archiveEnd={archiveEnd} />
          </section>
          <section className="analysis-panel analysis-setup-panel" aria-labelledby="setup-analysis-heading">
          <header className={setup ? 'sr-only' : 'setup-panel-heading'}>
            <h2 id="setup-analysis-heading">Trade setup</h2>
          </header>
          <div className="setup-panel-body">
            {setup ? <div key={setup.id} className="space-y-3.5">
              {definition.isError && <p className="ticket-warning" role="status">Showing the last confirmed setup. The latest update could not be loaded.</p>}
              <SetupTicket setup={setup} market={market} quote={feed.stream?.price}
                interval={interval} selectInterval={selectInterval}
                context={marketContext}
                detailed={detailed} toggleDetails={() => togglePanelOption('analysis', detailed ? undefined : 'details')}
                journey={journey} toggleJourney={() => togglePanelOption('journey', journey ? undefined : '1')} />
              {setup.closedAt && <Button variant="outline" className="min-h-11" onClick={clearSetup}>Return to current market</Button>}
            </div> : closedAt && selectedSetup ? (
              <div className="setup-empty">
                <div role="status">
                  <h3>{setupLabels[selectedSetup.state]}</h3>
                  <p className="setup-description">Closed {readableDate(closedAt)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" className="min-h-11">
                    <Link to={{ search: archiveParams.toString() }}>View setup archive</Link>
                  </Button>
                  <Button variant="ghost" className="min-h-11" onClick={clearSetup}>Back to current setups</Button>
                </div>
              </div>
            ) : (
              <div className="setup-empty">
                <div aria-live="polite">
                  {setupId && definition.isPending ? <SetupSkeleton />
                    : check?.state === 'busy' ? <ThinkingStatus mode="searching" label="Finding a setup…">Checking published setups for {market.coin}/USDT.</ThinkingStatus>
                    : knownError ? <><p className="text-sm font-semibold">Could not open setup</p><p className="mt-1 text-sm text-muted-foreground">{knownError}</p>
                      <Button variant="outline" className="mt-3 min-h-11" onClick={() => { void definition.refetch(); }}>Retry opening setup</Button>
                      <Button variant="ghost" className="mt-3 min-h-11" onClick={clearSetup}>Return to current market</Button></>
                    : check?.state === 'empty' ? <><p className="text-sm font-semibold">No current setup for this pair.</p><p className="mt-1 text-sm text-muted-foreground">You can continue exploring the chart.</p></>
                    : check?.state === 'error' ? <><p className="text-sm font-semibold">Could not check</p><p className="mt-1 text-sm text-muted-foreground">{check.message}</p></>
                    : <><p className="setup-pair-label">{market.coin}/USDT</p><h3>Check for a published setup</h3>
                      <p className="setup-description">See the entry, targets and the reasoning behind the trade.</p></>}
                </div>
              </div>
            )}
          </div>
          {!setup && !setupId && <footer className="setup-panel-footer">
            <Button className="setup-check-button h-11 w-full justify-between px-4" aria-busy={check?.state === 'busy'} disabled={check?.state === 'busy' || !access.data || (!openableSetup && !access.data.included && access.data.balance < 3 && check?.state !== 'error')} onClick={() => { void runCheck(); }}>
                    {openableSetup ? 'Open setup' : 'Find setup'} {check?.state !== 'busy' && <ArrowUpRight size={16} aria-hidden="true" />}
                  </Button>
            {access.isError ? <Button variant="outline" onClick={() => { void access.refetch(); }}>Retry loading access</Button>
              : fromTelegram && unlocked ? <span>You’ve already unlocked this setup.</span>
              : access.data?.included ? <span>Checks included with your access</span>
              : access.data ? <>
                <p className="flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5"><Coins size={14} aria-hidden="true" /> {access.data.balance} credits available</span><span className="tabular-nums">3 per check</span></p>
                <p>Credits apply even when there’s no setup.</p>
                {access.data.balance < 3 && <Link to="/subscriptions" className="inline-flex min-h-11 items-center font-semibold text-[var(--desk-purple)] hover:underline">View subscription options</Link>}
              </> : <span>Loading access…</span>}
          </footer>}
          </section>
        </aside>
      </div>
    </div>
  );
}
