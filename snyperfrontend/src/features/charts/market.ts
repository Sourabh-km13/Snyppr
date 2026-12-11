import { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { UTCTimestamp } from 'lightweight-charts';

export const markets = [
  { symbol: 'BTCUSDT', coin: 'BTC', name: 'Bitcoin', precision: 2, color: '#d67d20' },
  { symbol: 'ETHUSDT', coin: 'ETH', name: 'Ethereum', precision: 2, color: '#6978dc' },
  { symbol: 'SOLUSDT', coin: 'SOL', name: 'Solana', precision: 2, color: '#168677' },
  { symbol: 'BNBUSDT', coin: 'BNB', name: 'BNB', precision: 2, color: '#ac7921' },
  { symbol: 'XRPUSDT', coin: 'XRP', name: 'XRP', precision: 4, color: '#5a6374' },
  { symbol: 'ADAUSDT', coin: 'ADA', name: 'Cardano', precision: 4, color: '#3a78cb' },
  { symbol: 'AVAXUSDT', coin: 'AVAX', name: 'Avalanche', precision: 2, color: '#c55160' },
  { symbol: 'DOGEUSDT', coin: 'DOGE', name: 'Dogecoin', precision: 5, color: '#98844a' },
] as const;
export const intervals = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
export type Market = typeof markets[number];
export type Interval = typeof intervals[number];
export type Candle = { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number };

export function formatPrice(value: number | string, market: Market) {
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: market.precision, maximumFractionDigits: market.precision }).format(Number(value));
}

export function useMarketFeed(market: Market, interval: Interval, archiveEnd?: number) {
  const symbol = market.symbol;
  const history = useInfiniteQuery({
    queryKey: ['binance-candles', symbol, interval, archiveEnd],
    staleTime: 30_000,
    retry: 1,
    initialPageParam: (archiveEnd ?? null) as number | null,
    getNextPageParam: (oldest: Candle[], pages: Candle[][]) => oldest.length === 340 && pages.length < 12 ? Number(oldest[0]!.time) * 1000 - 1 : undefined,
    queryFn: async ({ signal, pageParam }): Promise<Candle[]> => {
      const params = new URLSearchParams({ symbol, interval, limit: '340' });
      if (pageParam !== null) params.set('endTime', String(pageParam));
      const response = await fetch('https://data-api.binance.vision/api/v3/klines?' + params, { signal });
      if (!response.ok) throw new Error('Could not load Binance candle history.');
      const rows: unknown = await response.json();
      if (!Array.isArray(rows) || ((pageParam === null || pageParam === archiveEnd) && !rows.length)) throw new Error('No market history received.');
      const candles = rows.map(row => ({
        time: (Number(row[0]) / 1000) as UTCTimestamp,
        open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]),
      }));
      if (candles.some(candle => Object.values(candle).some(value => !Number.isFinite(value)))) throw new Error('Invalid market history received.');
      return candles;
    },
  });
  const candles = useMemo(() => {
    const pages = history.data?.pages;
    if (!pages) return undefined;
    return [...pages].reverse().flat();
  }, [history.data]);
  const { fetchNextPage, hasNextPage, isFetching } = history;
  const loadEarlier = useCallback(() => {
    if (hasNextPage && !isFetching) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, hasNextPage, isFetching]);
  const [retry, setRetry] = useState(0);
  const retryStream = useCallback(() => setRetry(value => value + 1), []);
  const feedKey = symbol + ':' + interval;
  const [stream, setStream] = useState<{
    key: string; state: 'connecting' | 'live' | 'stale'; candle?: Candle; price?: number; change?: number; at?: number;
  }>({ key: '', state: 'connecting' });
  const { refetch } = history;
  useEffect(() => {
    if (archiveEnd !== undefined) return;
    let disposed = false;
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let stale: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const pair = symbol.toLowerCase();
    const patch = (next: Partial<typeof stream>) => {
      if (!disposed) setStream(previous => ({ ...(previous.key === feedKey ? previous : { key: feedKey, state: 'connecting' }), ...next }));
    };
    const connect = () => {
      if (disposed) return;
      const current = new WebSocket('wss://data-stream.binance.vision/stream?streams=' + pair + '@kline_' + interval + '/' + pair + '@ticker');
      socket = current;
      stale = setTimeout(() => current.close(), 12000);
      current.addEventListener('message', (event) => {
        if (disposed || socket !== current) return;
        try {
          const data = JSON.parse(event.data).data;
          if (data?.s !== symbol) return;
          clearTimeout(stale);
          stale = setTimeout(() => current.close(), 12000);
          attempts = 0;
          if (data.e === 'kline' && data.k?.i === interval) {
            const k = data.k;
            const candle = { time: (Number(k.t) / 1000) as UTCTimestamp, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
            if (Object.values(candle).every(Number.isFinite)) patch({ candle, state: 'live', at: Number(data.E) });
          } else if (data.e === '24hrTicker' && Number.isFinite(+data.c) && Number.isFinite(+data.P)) {
            patch({ price: +data.c, change: +data.P, state: 'live', at: Number(data.E) });
          }
        } catch { /* Ignore malformed exchange messages. */ }
      });
      current.addEventListener('error', () => current.close());
      current.addEventListener('close', () => {
        clearTimeout(stale);
        if (disposed || socket !== current) return;
        patch({ state: 'stale' });
        timer = setTimeout(() => { void refetch(); connect(); }, Math.min(16000, 1000 * 2 ** attempts++));
      });
    };
    patch({ state: 'connecting' });
    connect();
    return () => { disposed = true; clearTimeout(timer); clearTimeout(stale); socket?.close(); };
  }, [archiveEnd, feedKey, interval, refetch, retry, symbol]);
  return { history: { ...history, data: candles }, loadEarlier, stream: archiveEnd === undefined && stream.key === feedKey ? stream : undefined, retryStream };
}
