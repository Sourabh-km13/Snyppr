import { fetchCandleRange, subscribeCandles } from './binance-market-data.ts';
import { epochMilliseconds, findMarket, intervals, markets, marketSegment, marketVenue, resolveInterval, sdkBar, sdkInterval, sdkSymbol, type Candle, type Interval, type Market } from './market-domain.ts';

type SymbolInfo = ReturnType<typeof symbolInfo>;
type Bar = ReturnType<typeof sdkBar>;
type PeriodParameters = { from?: Date | number; to?: Date | number; countBack?: number; rows?: number; firstDataRequest?: boolean };
type SearchResult = { symbol: string; full_name: string; description: string; exchange: string; ticker: string; type: string; key: string };

function symbolInfo(market: Market, valid: string[]) {
  const segment = marketSegment(market);
  const isPerpetual = segment === 'FUTURES';
  const volumePrecision = 'volumePrecision' in market ? market.volumePrecision : 6;
  return {
    exchange: 'BINANCE', segment, symbol: market.symbol, name: `${market.name} (${market.coin}/USDT)`,
    asset_type: isPerpetual ? 'FUTURES' : 'CRYPTO', source_id: market.symbol, tradeable: false, is_index: false, is_formula: false,
    delay_seconds: 0, data_status: 'streaming', contract_size: 1,
    tick_size: 10 ** -market.precision, display_tick_size: 10 ** -market.precision,
    volume_size_increment: 10 ** -volumePrecision, max_tick_precision: market.precision, max_volume_precision: volumePrecision,
    quote_currency: 'USDT', supports: { footprint: false },
    exchange_info: {
      name: 'binance', code: 'BINANCE', country_cd: '', zone: 'Etc/UTC', has_unique_trade_id: true,
      holidays: null, hours: Array.from({ length: 7 }, () => ({ open: true, from: '0000', to: '2400' })),
      contains_ambiguous_symbols: false, valid_intervals: valid,
    },
    ticker: market.symbol, full_name: sdkSymbol(market), description: isPerpetual ? `${market.name} · ${marketVenue(market)}` : `${market.name} / Tether`,
    type: isPerpetual ? 'futures' : 'crypto',
    session: '24x7', session_label: '24x7', timezone: 'Etc/UTC', has_intraday: true, has_daily: true,
    supported_resolutions: valid,
  };
}

export function createGoChartingDatafeed({ archiveEnd, fixedInterval, onHistoryError, onHistoryLoaded }: { archiveEnd?: number; fixedInterval?: Interval; onHistoryError?: (message: string) => void; onHistoryLoaded?: (market: Market, interval: Interval) => void }) {
  const resolutions = (fixedInterval ? [fixedInterval] : intervals).map(sdkInterval);
  const configuration = { supported_resolutions: resolutions, supports_search: true, supports_marks: false, supports_timescale_marks: false, supports_time: true };
  const controllers = new Set<AbortController>();
  const subscriptions = new Map<string, () => void>();
  const loadedHistory = new Set<string>();
  let disposed = false;
  const cancelHistory = () => { controllers.forEach(controller => controller.abort()); controllers.clear(); };
  const allowedInterval = (value: unknown) => {
    const interval = resolveInterval(value);
    return interval && (!fixedInterval || interval === fixedInterval) ? interval : undefined;
  };
  const unsubscribeBars = (uid: string) => { subscriptions.get(uid)?.(); subscriptions.delete(uid); };

  const feed = {
    onReady(callback: (config: typeof configuration) => void) { queueMicrotask(() => { if (!disposed) callback(configuration); }); },
    getDatafeedConfiguration() { return configuration; },
    getIntervals() { return resolutions; },
    resolveSymbol(value: string, onResolve: (info: SymbolInfo) => void, onError: (message: string) => void) {
      queueMicrotask(() => {
        if (disposed) return;
        const market = findMarket(value);
        if (!market) { onError('This market is not supported by Snyprr.'); return; }
        const info = symbolInfo(market, resolutions);
        onResolve(archiveEnd === undefined ? info : { ...info, data_status: 'endofday' });
      });
    },
    searchSymbols(input: string, exchange: string, _type: string, callback: (results: { searchInProgress: boolean; items: SearchResult[] }) => void) {
      const query = input.trim().toLowerCase();
      const items = markets.filter(market => (!exchange || ['BINANCE', 'ALL'].includes(exchange.toUpperCase())) && `${market.symbol} ${market.name} ${market.coin}/USDT ${sdkSymbol(market)}`.toLowerCase().includes(query))
        .map(market => ({ symbol: market.symbol, ticker: market.symbol, exchange: 'BINANCE', description: market.name, full_name: sdkSymbol(market), type: marketSegment(market) === 'FUTURES' ? 'futures' : 'crypto', key: sdkSymbol(market) }));
      if (!disposed) callback({ searchInProgress: false, items });
    },
    async getBars(info: Pick<SymbolInfo, 'symbol' | 'ticker' | 'full_name'>, resolution: unknown, period: PeriodParameters) {
      const market = findMarket(info.full_name) ?? findMarket(info.symbol) ?? findMarket(info.ticker);
      const interval = allowedInterval(resolution);
      if (!market || !interval) throw new Error('Unsupported market or timeframe.');
      if (disposed) throw new DOMException('Chart disposed.', 'AbortError');
      const controller = new AbortController();
      controllers.add(controller);
      try {
        const from = epochMilliseconds(period.from), to = epochMilliseconds(period.to);
        const requestedCount = period.countBack ?? period.rows;
        const count = Number.isFinite(requestedCount) ? Math.max(0, Number(requestedCount)) : 0;
        const bars = await fetchCandleRange(market, interval, from, to, count, archiveEnd, controller.signal);
        if (controller.signal.aborted || disposed) throw new DOMException('Chart request cancelled.', 'AbortError');
        if (bars.length) {
          loadedHistory.add(`${market.symbol}:${interval}`);
          onHistoryError?.('');
          onHistoryLoaded?.(market, interval);
        }
        return { bars: bars.map(sdkBar) };
      } catch (error) {
        if (!controller.signal.aborted && !disposed) onHistoryError?.(error instanceof Error ? error.message : 'Could not load chart history.');
        throw error;
      } finally { controllers.delete(controller); }
    },
    subscribeBars(info: Pick<SymbolInfo, 'symbol' | 'ticker' | 'full_name'>, resolution: unknown, callback: (bar: Bar) => void, uid: string, reset?: () => void) {
      unsubscribeBars(uid);
      if (disposed || archiveEnd !== undefined) return;
      const market = findMarket(info.full_name) ?? findMarket(info.symbol) ?? findMarket(info.ticker);
      const interval = allowedInterval(resolution);
      if (!market || !interval) return;
      const stop = subscribeCandles(market, interval, {
        bar: (bar: Candle) => { if (!disposed) callback(sdkBar(bar)); },
        reset: () => { if (!disposed) reset?.(); },
        error: error => { if (!disposed) onHistoryError?.(error instanceof Error ? error.message : 'Live candle history is incomplete.'); },
      });
      subscriptions.set(uid, stop);
    },
    unsubscribeBars,
  };
  return { feed, cancelHistory, hasLoadedHistory(market: Market, interval: Interval) { return loadedHistory.has(`${market.symbol}:${interval}`); }, dispose() { disposed = true; cancelHistory(); loadedHistory.clear(); subscriptions.forEach(stop => stop()); subscriptions.clear(); } };
}
