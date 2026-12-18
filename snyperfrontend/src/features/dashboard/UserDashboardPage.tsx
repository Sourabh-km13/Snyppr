import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUpRight, Coins, FileSearch, LoaderCircle, ScanSearch } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { InstrumentQuote } from '../charts/InstrumentControls';
import { intervals, markets, useMarketFeed, type Interval, type Market } from '../charts/market';
import { readableDate, setupLabels, setupReadRetry, setupRequest, type CheckResult, type PairSetupStatus, type Setup, type SetupAccess } from '../charts/setup-api';
import { SetupTicket } from '../charts/SetupTicket';
import { SetupSkeleton } from '../charts/ChartLoading';
import { ThinkingStatus } from '../charts/ThinkingStatus';
import { recentMarketContext } from '../charts/setup-levels';
import { isTelegramChartLink } from '../settings/telegram-model';
import { WaitCard } from '../charts/WaitCard';

const accessKey = (id: string | undefined) => ['trade-setup-access', id];
const statusKey = (id: string | undefined, symbol: string) => ['trade-setup-status', id, symbol];
const minimumSetupSearchMs = 2500;
const slowSetupSearchMs = 4500;
const sketchCandles = [[15, 28], [22, 32], [29, 24], [24, 27], [36, 30], [44, 22], [52, 29]] as const;
type SetupCheck = { state: 'busy'; takingLonger?: boolean } | { state: 'empty' } | { state: 'error'; message: string };

function SetupIntro({ coin }: { coin: string }) {
  return <div className="setup-intro">
    <div>
      <h3>Find a setup with AI</h3>
      <p className="setup-description">Check {coin}/USDT for a trade idea and see the entry, targets and stop-loss on your chart.</p>
    </div>
    <div className="setup-level-diagram" aria-hidden="true">
      <div className="setup-diagram-candles">
        {sketchCandles.map(([low, range]) => <i key={low} style={{ insetBlockEnd: `${low}%`, blockSize: `${range}%` }} />)}
      </div>
      <div className="setup-diagram-level" data-level="target"><i /><span>Target</span></div>
      <div className="setup-diagram-level" data-level="entry"><i /><span>Entry</span></div>
      <div className="setup-diagram-level" data-level="stop"><i /><span>Stop</span></div>
    </div>
    <div className="setup-intro-analysis">
      <span className="setup-intro-icon"><FileSearch size={19} strokeWidth={1.65} aria-hidden="true" /></span>
      <div><h4>AI analysis</h4><p>See the market signals the AI identified for each setup.</p></div>
    </div>
    <p className="setup-education">For education only. Trading involves risk.</p>
  </div>;
}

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
  const mounted = useRef(false);
  const checkButton = useRef<HTMLButtonElement>(null);
  const resultPanel = useRef<HTMLDivElement>(null);
  const focusResultFor = useRef<string>(undefined);
  const [checks, setChecks] = useState<Partial<Record<Market['symbol'], SetupCheck>>>({});
  const [dismissedSetup, setDismissedSetup] = useState<string>();
  const check = checks[market.symbol];
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const access = useQuery({ queryKey: [...accessKey(userId), market.symbol], queryFn: ({ signal }) => setupRequest<SetupAccess>('/access?symbol=' + market.symbol, undefined, signal) });
  const liveStatus = useQuery({
    queryKey: statusKey(userId, market.symbol), enabled: !!userId,
    ...setupReadRetry,
    queryFn: ({ signal, queryKey }) => {
      const current = client.getQueryData<PairSetupStatus>(queryKey);
      return setupRequest<PairSetupStatus>('/status/' + market.symbol + (current ? '?after=' + encodeURIComponent(current.revision) : ''), undefined, signal);
    },
    refetchInterval: query => query.state.error ? 30_000 : 300,
  });
  const status = liveStatus.data;
  const statusRevision = status?.revision;
  const offerLocked = alertId ? status?.kind !== 'SETUP' || status.id !== alertId : status?.kind === 'LOCKED';
  useEffect(() => {
    if (!statusRevision) return;
    void client.invalidateQueries({ queryKey: [...accessKey(userId), market.symbol] });
    if (setupId) void client.invalidateQueries({ queryKey: ['trade-setup', userId, setupId, market.symbol] });
  }, [client, market.symbol, setupId, statusRevision, userId]);
  const unlocked = access.isSuccess ? access.data.unlockedSetupId : undefined;
  const openableSetup = fromTelegram && !alertId ? unlocked : undefined;
  useEffect(() => {
    if (!unlocked || unlocked === dismissedSetup || setupId || alertId || fromTelegram || check?.state === 'busy' || selected.current !== market.symbol) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('pair', market.symbol);
      next.set('setup', unlocked);
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [alertId, check?.state, dismissedSetup, fromTelegram, market.symbol, setParams, setupId, unlocked]);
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
  const wait = !setupId && !archived && check?.state !== 'busy' && status?.kind === 'WAIT' ? status : undefined;
  const visibleSignal = setup?.id ?? wait?.revision;
  useEffect(() => {
    if (!visibleSignal || focusResultFor.current !== visibleSignal) return;
    focusResultFor.current = undefined;
    if (document.activeElement === document.body) resultPanel.current?.focus({ preventScroll: true });
  }, [visibleSignal]);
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
        next.set('setup', openableSetup);
        return next;
      }, { replace: true, preventScrollReset: true });
      return;
    }
    if (!status && !alertId) return;
    const signalId = alertId ?? (status?.kind === 'LOCKED' ? status.signalId : status?.kind === 'SETUP' ? status.id : null);
    const key = statusKey(userId, symbol);
    async function refreshSignal(signal?: AbortSignal) {
      await client.cancelQueries({ queryKey: key, exact: true });
      return client.fetchQuery({ queryKey: key, queryFn: ({ signal: querySignal }) =>
        setupRequest<PairSetupStatus>('/status/' + symbol, undefined, signal ? AbortSignal.any([signal, querySignal]) : querySignal) });
    }
    activeChecks.current.add(symbol);
    const storageKey = 'snypper:check:' + userId + ':' + symbol;
    let id = crypto.randomUUID();
    try { const previous = sessionStorage.getItem(storageKey); if (previous) id = previous as typeof id; sessionStorage.setItem(storageKey, id); } catch { /* The current attempt still has a request ID. */ }
    const startedAt = performance.now();
    setChecks(state => ({ ...state, [symbol]: { state: 'busy' } }));
    const focusResult = document.activeElement === checkButton.current;
    const controller = new AbortController();
    const slowNotice = window.setTimeout(() => {
      setChecks(state => ({ ...state, [symbol]: { state: 'busy', takingLonger: true } }));
    }, slowSetupSearchMs);
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const result = await setupRequest<CheckResult>('/check', { symbol, requestId: id, signalId }, controller.signal);
      try { sessionStorage.removeItem(storageKey); } catch { /* The receipt remains available. */ }
      void client.invalidateQueries({ queryKey: accessKey(userId) });
      const latest = result.waitId ? await refreshSignal(controller.signal) : undefined;
      window.clearTimeout(slowNotice);
      const remaining = minimumSetupSearchMs - (performance.now() - startedAt);
      if (remaining > 0) await new Promise<void>(resolve => window.setTimeout(resolve, remaining));
      if (mounted.current && selected.current === symbol && useAuthStore.getState().currentUser?.id === userId) {
        if (focusResult) focusResultFor.current = result.setupId ?? result.waitId;
        if (result.setupId) {
          const opened = result.setupId;
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.set('pair', symbol);
            next.set('setup', opened);
            next.delete('alert');
            next.delete('archive');
            return next;
          }, { preventScrollReset: true });
        }
      }
      const message = result.waitId && (latest?.kind !== 'WAIT' || latest.revision !== result.waitId)
        ? 'That signal has ended. Check for the latest analysis.' : undefined;
      setChecks(state => ({ ...state, [symbol]: message ? { state: 'error', message }
        : result.setupId || result.waitId ? undefined : { state: 'empty' } }));
    } catch (error) {
      const message = controller.signal.aborted ? 'The setup request timed out. Try again.'
        : error instanceof Error ? error.message : 'Could not check. Try again.';
      setChecks(state => ({ ...state, [symbol]: { state: 'error', message } }));
      if (error instanceof ApiError && error.code === 'CREDITS_REQUIRED') void client.invalidateQueries({ queryKey: accessKey(userId) });
      if (error instanceof ApiError && ['SETUP_LOCKED', 'SIGNAL_CHANGED'].includes(error.code)) {
        try { sessionStorage.removeItem(storageKey); } catch { /* Access is still checked by the API. */ }
        if (error.code === 'SIGNAL_CHANGED') {
          void refreshSignal().catch(() => undefined);
          if (alertId && selected.current === symbol) setParams(previous => {
            const next = new URLSearchParams(previous);
            next.delete('alert');
            return next;
          }, { replace: true, preventScrollReset: true });
        }
      }
    } finally {
      window.clearTimeout(timeout);
      window.clearTimeout(slowNotice);
      activeChecks.current.delete(symbol);
    }
  }

  const { retryStream, history: { refetch: refetchHistory } } = feed;
  const retryChart = useCallback(() => { retryStream(); void refetchHistory(); }, [retryStream, refetchHistory]);
  const stage = wait ? wait.revision : setup ? setup.id : closedAt ? 'closed' : setupId && definition.isPending ? 'opening'
    : knownError ? 'unavailable' : check?.state ?? 'intro';

  return (
    <div className="analysis-workspace">
      <h1 className="sr-only">Charts</h1>
      <div className="analysis-chart-grid">
        <MarketChart quoteInRail market={market} interval={interval} current={current} change={change} freshness={freshness} at={feed.stream?.tickerAt ?? feed.stream?.at}
          archiveEnd={archiveEnd} onMarketChange={selectMarket} onIntervalChange={selectInterval}
          bars={feed.history.data} tick={feed.stream?.candle}
          terms={wait ? undefined : setup}
          waitZones={wait?.zones}
          termsKey={setup && `${setup.id}:${setup.termsRevision}`} onLoadEarlier={feed.loadEarlier}
          loading={feed.history.isPending} error={feed.history.isError} onRetry={retryChart} />
        <a className="analysis-jump" href="#trade-analysis">View market &amp; setup analysis <ArrowDown size={16} aria-hidden="true" /></a>
        <aside id="trade-analysis" className="analysis-rail" aria-label="Market quote and trade setup">
          <section className="analysis-panel analysis-market-summary">
            <InstrumentQuote market={market} current={current} change={change} freshness={freshness} at={feed.stream?.tickerAt ?? feed.stream?.at} archiveEnd={archiveEnd} />
          </section>
          <section className="analysis-panel analysis-setup-panel" aria-labelledby="setup-analysis-heading">
          <header className={setup || wait ? 'sr-only' : 'setup-panel-heading'}>
            <h2 id="setup-analysis-heading">Trade setup</h2>
          </header>
          <div className="setup-panel-body" data-stage={stage}>
            {(liveStatus.isError || liveStatus.failureCount > 0) && status && !archived && <p className="ticket-warning" role="status">Live updates interrupted. Showing the last confirmed status.</p>}
            <AnimatedContent mode="fade" transitionKey={stage} className="setup-stage-content">
            {wait ? <div key={wait.revision} ref={resultPanel} tabIndex={-1}><WaitCard wait={wait} market={market} /></div> : setup ? <div key={setup.id} ref={resultPanel} tabIndex={-1} className="setup-result space-y-3.5">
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
                <div>
                  {setupId && definition.isPending ? <SetupSkeleton />
                    : check?.state === 'busy' ? <ThinkingStatus key={market.symbol} mode="searching" label="Finding a setup…">
                        {check.takingLonger ? 'This check is taking longer than usual. Your result will appear here.' : `Checking available setups for ${market.coin}/USDT.`}
                      </ThinkingStatus>
                    : knownError ? <><p className="text-sm font-semibold">Could not open setup</p><p className="mt-1 text-sm text-muted-foreground">{knownError}</p>
                      <Button variant="outline" className="mt-3 min-h-11" onClick={() => { void definition.refetch(); }}>Retry opening setup</Button>
                      <Button variant="ghost" className="mt-3 min-h-11" onClick={clearSetup}>Return to current market</Button></>
                    : check?.state === 'empty' && status?.kind === 'NONE' ? <div role="status"><h3>No open setup for {market.coin}/USDT</h3><p className="setup-description">Switch pairs or check again later.</p></div>
                    : check?.state === 'error' ? <div role="status"><h3>Could not check for a setup</h3><p className="setup-description">{check.message}</p></div>
                    : !status && liveStatus.isError && !alertId ? <div role="status"><h3>Could not load setup status</h3><Button variant="outline" className="mt-3 min-h-11" onClick={() => { void liveStatus.refetch(); }}>Retry loading status</Button></div>
                    : <>{status && <p className="setup-live-label" role="status">{status.kind === 'NONE' ? 'No setup' : 'Signal available'}</p>}<SetupIntro coin={market.coin} /></>}
                </div>
              </div>
            )}
            </AnimatedContent>
          </div>
          {!wait && !setup && !setupId && <footer className="setup-panel-footer">
            <Button ref={checkButton} className="setup-check-button h-11 w-full justify-between px-4" aria-busy={check?.state === 'busy'} disabled={check?.state === 'busy' || !access.data || (!openableSetup && !status && !alertId) || (!openableSetup && offerLocked && !access.data.included && access.data.balance < 3 && check?.state !== 'error')} onClick={() => { void runCheck(); }}>
                    {openableSetup ? 'Open setup' : offerLocked ? 'Unlock signal' : alertId || status?.kind === 'SETUP' ? 'Open setup' : 'Find setup'} {check?.state === 'busy' ? <LoaderCircle size={16} className="setup-check-spinner motion-safe:animate-spin" aria-hidden="true" /> : openableSetup || alertId ? <ArrowUpRight size={16} aria-hidden="true" /> : <ScanSearch size={17} aria-hidden="true" />}
                  </Button>
            {access.isError ? <Button variant="outline" onClick={() => { void access.refetch(); }}>Retry loading access</Button>
              : fromTelegram && unlocked ? <span>You’ve already unlocked this setup.</span>
              : access.data?.included ? <span>Signal unlocks included with your plan</span>
              : access.data ? <>
                <p className="flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5"><Coins size={14} aria-hidden="true" /> {access.data.balance} credits available</span><span className="tabular-nums">3 per new unlock</span></p>
                {access.data.balance < 3 && <Link to="/subscriptions" className="inline-flex min-h-11 items-center font-semibold text-[var(--desk-purple)] hover:underline">View subscription options</Link>}
              </> : <span>Loading access…</span>}
          </footer>}
          </section>
        </aside>
      </div>
    </div>
  );
}
