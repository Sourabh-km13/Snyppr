import { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { mergeCandles, type Candle, type Interval, type Market } from './market-domain';
import { fetchCandlePage, invalidateLatestCandlePage, PAGE_SIZE, subscribeCandles, subscribeTicker, type StreamStatus } from './binance-market-data';

export { markets, intervals, formatPrice } from './market-domain';
export type { Market, Interval, Candle } from './market-domain';

type MarketStream = {
  key: string; candleStatus: StreamStatus; candle?: Candle; candleAt?: number;
};
type MarketTicker = { symbol: Market['symbol'] | ''; tickerStatus: StreamStatus; price?: number; change?: number; tickerAt?: number };

export function useMarketFeed(market: Market, interval: Interval, archiveEnd?: number) {
  const symbol = market.symbol;
  const history = useInfiniteQuery({
    queryKey: ['binance-candles', symbol, interval, archiveEnd],
    staleTime: 30_000,
    retry: 1,
    initialPageParam: (archiveEnd ?? null) as number | null,
    getNextPageParam: (oldest: Candle[], pages: Candle[][]) => oldest.length >= PAGE_SIZE - (archiveEnd === undefined ? 0 : 1) && pages.length < 12 ? oldest[0]!.time * 1000 - 1 : undefined,
    queryFn: async ({ signal, pageParam }) => {
      const bars = await fetchCandlePage(market, interval, pageParam ?? undefined, archiveEnd, signal);
      if ((pageParam === null || pageParam === archiveEnd) && !bars.length) throw new Error('No market history received.');
      return bars;
    },
  });
  const candles = useMemo(() => history.data ? mergeCandles(...[...history.data.pages].reverse()) : undefined, [history.data]);
  const { fetchNextPage, hasNextPage, isFetching, refetch } = history;
  const loadEarlier = useCallback(() => { if (hasNextPage && !isFetching) void fetchNextPage({ cancelRefetch: false }); }, [fetchNextPage, hasNextPage, isFetching]);
  const [retry, setRetry] = useState(0);
  const retryStream = useCallback(() => {
    invalidateLatestCandlePage(market, interval);
    setRetry(value => value + 1);
  }, [market, interval]);
  const feedKey = symbol + ':' + interval;
  const [state, setState] = useState<MarketStream>({ key: '', candleStatus: 'connecting' });
  const [ticker, setTicker] = useState<MarketTicker>({ symbol: '', tickerStatus: 'connecting' });
  useEffect(() => {
    if (archiveEnd !== undefined) { setState({ key: '', candleStatus: 'connecting' }); return; }
    let disposed = false;
    const patch = (next: Partial<MarketStream>) => {
      if (!disposed) setState(previous => ({ ...(previous.key === feedKey ? previous : { key: feedKey, candleStatus: 'connecting' }), ...next }));
    };
    patch({ candleStatus: 'connecting' });
    const stopCandles = subscribeCandles(market, interval, {
      state: candleStatus => patch({ candleStatus }),
      bar: (candle, candleAt) => patch({ candle, candleAt }),
      reset: () => { if (!disposed) { invalidateLatestCandlePage(market, interval); void refetch(); } },
    });
    return () => { disposed = true; stopCandles(); };
  }, [archiveEnd, feedKey, interval, market, refetch, retry]);
  // A timeframe change does not reconnect the instrument's independent ticker.
  useEffect(() => {
    if (archiveEnd !== undefined) { setTicker({ symbol: '', tickerStatus: 'connecting' }); return; }
    let disposed = false;
    const patch = (next: Partial<MarketTicker>) => { if (!disposed) setTicker(previous => ({ ...(previous.symbol === symbol ? previous : { symbol, tickerStatus: 'connecting' }), ...next })); };
    patch({ tickerStatus: 'connecting' });
    const stop = subscribeTicker(market, { state: tickerStatus => patch({ tickerStatus }), ticker: (price, change, tickerAt) => patch({ price, change, tickerAt }) });
    return () => { disposed = true; stop(); };
  }, [archiveEnd, market, retry, symbol]);
  const selectedTicker = ticker.symbol === symbol ? ticker : undefined;
  const tickerStatus = selectedTicker?.tickerStatus ?? 'connecting';
  const stream = archiveEnd === undefined && state.key === feedKey ? {
    ...state,
    tickerStatus,
    state: state.candleStatus === 'live' && tickerStatus === 'live' ? 'live' as const : state.candleStatus === 'stale' || tickerStatus === 'stale' ? 'stale' as const : 'connecting' as const,
    price: tickerStatus === 'live' ? selectedTicker?.price : undefined,
    change: tickerStatus === 'live' ? selectedTicker?.change : undefined,
    tickerAt: selectedTicker?.tickerAt,
    at: state.candleAt,
  } : undefined;
  return { history: { ...history, data: candles }, loadEarlier, stream, retryStream };
}
