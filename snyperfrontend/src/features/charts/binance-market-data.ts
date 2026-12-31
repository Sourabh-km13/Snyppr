import { isCandle, marketSegment, mergeCandles, nextCandleTime, parseKlineRows, type Candle, type Interval, type Market } from './market-domain.ts';

const endpoints = {
  SPOT: { candles: 'https://data-api.binance.vision/api/v3/klines', socket: 'wss://data-stream.binance.vision/ws/', blockedUntil: 0 },
  FUTURES: { candles: 'https://fapi.binance.com/fapi/v1/klines', socket: 'wss://fstream.binance.com/market/ws/', blockedUntil: 0 },
};
export const PAGE_SIZE = 340;
const MAX_HISTORY_PAGES = 12;
const cache = new Map<string, { at: number; bars: Candle[] }>();
const pending = new Map<string, { controller: AbortController; waiters: number; promise: Promise<Candle[]> }>();

export function invalidateLatestCandlePage(market: Market, interval: Interval) {
  cache.delete(`${market.symbol}:${interval}:latest:live`);
}

function cancelled() { return new DOMException('Market request cancelled.', 'AbortError'); }

export function fetchCandlePage(market: Market, interval: Interval, endTime?: number, archiveEnd?: number, signal?: AbortSignal): Promise<Candle[]> {
  if (signal?.aborted) return Promise.reject(cancelled());
  const end = archiveEnd === undefined ? endTime : Math.min(endTime ?? archiveEnd, archiveEnd);
  const key = `${market.symbol}:${interval}:${end ?? 'latest'}:${archiveEnd ?? 'live'}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < 30_000) return Promise.resolve(cached.bars);
  const venue = endpoints[marketSegment(market)];
  if (Date.now() < venue.blockedUntil) return Promise.reject(new Error('Binance market data is rate limited. Please retry shortly.'));
  let request = pending.get(key);
  if (!request) {
    const controller = new AbortController();
    const params = new URLSearchParams({ symbol: market.symbol, interval, limit: String(PAGE_SIZE) });
    if (end !== undefined) params.set('endTime', String(Math.floor(end)));
    const promise = (async () => {
      const response = await fetch(`${venue.candles}?${params}`, { signal: controller.signal });
      if (response.status === 429 || response.status === 418) {
        const seconds = Number(response.headers.get('Retry-After') ?? 60);
        venue.blockedUntil = Date.now() + Math.min(300, Math.max(1, Number.isFinite(seconds) ? seconds : 60)) * 1000;
      }
      if (!response.ok) throw new Error('Could not load Binance candle history.');
      const bars = parseKlineRows(await response.json(), archiveEnd);
      cache.set(key, { at: Date.now(), bars });
      if (cache.size > 96) cache.delete(cache.keys().next().value!);
      return bars;
    })().finally(() => { if (pending.get(key)?.controller === controller) pending.delete(key); });
    request = { controller, waiters: 0, promise };
    pending.set(key, request);
  }
  const entry = request;
  entry.waiters++;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return false;
      settled = true;
      signal?.removeEventListener('abort', abort);
      entry.waiters--;
      if (!entry.waiters && pending.get(key) === entry) { pending.delete(key); entry.controller.abort(); }
      return true;
    };
    const abort = () => { if (finish()) reject(cancelled()); };
    signal?.addEventListener('abort', abort, { once: true });
    entry.promise.then(bars => { if (finish()) resolve(bars); }, error => { if (finish()) reject(error); });
    if (signal?.aborted) abort();
  });
}

export async function fetchCandleRange(market: Market, interval: Interval, from: number | undefined, to: number | undefined, countBack = 0, archiveEnd?: number, signal?: AbortSignal): Promise<Candle[]> {
  const last = Math.min(to ?? Date.now(), archiveEnd ?? Infinity);
  if (!Number.isFinite(last) || (from !== undefined && from > last)) return [];
  let end: number | undefined = archiveEnd === undefined && Math.abs(last - Date.now()) < 5000 ? undefined : last;
  let bars: Candle[] = [];
  const requested = Math.min(PAGE_SIZE * MAX_HISTORY_PAGES, Math.max(0, Math.floor(countBack)));
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const batch = await fetchCandlePage(market, interval, end, archiveEnd, signal);
    if (!batch.length) break;
    bars = mergeCandles(batch, bars);
    const oldest = batch[0]!.time * 1000;
    if ((from === undefined || oldest <= from) && bars.length >= requested) break;
    if (batch.length < PAGE_SIZE - (archiveEnd === undefined ? 0 : 1)) break;
    if (end !== undefined && oldest >= end) break;
    end = oldest - 1;
  }
  const until = bars.filter(bar => bar.time * 1000 <= last);
  const inRange = from === undefined ? until : until.filter(bar => bar.time * 1000 >= from);
  return inRange.length < requested ? until.slice(-requested) : inRange;
}

export type StreamStatus = 'connecting' | 'live' | 'stale';
type CandleEvent = { kind: 'candle'; at: number; candle: Candle };
type TickerEvent = { kind: 'ticker'; at: number; price: number; change: number };
type PublicEvent = CandleEvent | TickerEvent;
type Listener = { state: (state: StreamStatus) => void; event: (event: PublicEvent, reconnected: boolean) => void };
type Channel = { listeners: Set<Listener>; stop: () => void; status: StreamStatus; last?: PublicEvent };
const channels = new Map<string, Channel>();

function subscribeChannel(name: string, market: Market, interval: Interval | undefined, listener: Listener) {
  let existing = channels.get(name);
  if (!existing) {
    const listeners = new Set<Listener>();
    let disposed = false, socket: WebSocket | undefined, attempts = 0, hadData = false, reconnecting = false;
    let retry: ReturnType<typeof setTimeout> | undefined, stale: ReturnType<typeof setTimeout> | undefined;
    const channel: Channel = { listeners, status: 'connecting', stop: () => {
      disposed = true;
      clearTimeout(retry); clearTimeout(stale); socket?.close();
    } };
    const setStatus = (status: StreamStatus) => {
      channel.status = status;
      for (const subscriber of listeners) subscriber.state(status);
    };
    const schedule = () => {
      if (disposed) return;
      reconnecting = hadData;
      setStatus('stale');
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(5, attempts++));
      retry = setTimeout(connect, delay * (.85 + Math.random() * .3));
    };
    function connect() {
      if (disposed) return;
      let current: WebSocket;
      try { current = new WebSocket(endpoints[marketSegment(market)].socket + name); } catch { schedule(); return; }
      socket = current;
      const resetTimeout = () => { clearTimeout(stale); stale = setTimeout(() => current.close(), 15_000); };
      resetTimeout();
      current.addEventListener('message', event => {
        if (disposed || socket !== current) return;
        let value: PublicEvent | undefined;
        try {
          const packet = JSON.parse(event.data);
          const data = packet.data ?? packet;
          if (data?.s !== market.symbol || !Number.isFinite(+data.E)) return;
          if (interval && data.e === 'kline' && data.k?.i === interval) {
            const k = data.k;
            const candle = { time: Math.trunc(+k.t / 1000), open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
            if (isCandle(candle)) value = { kind: 'candle', at: +data.E, candle };
          } else if (!interval && data.e === '24hrTicker' && Number.isFinite(+data.c) && +data.c > 0 && Number.isFinite(+data.P)) {
            value = { kind: 'ticker', at: +data.E, price: +data.c, change: +data.P };
          }
        } catch { return; /* malformed messages do not keep the stream alive */ }
        if (!value) return;
        const previous = channel.last;
        if (previous && value.at < previous.at) return;
        if (value.kind === 'candle' && previous?.kind === 'candle' && value.candle.time < previous.candle.time) return;
        resetTimeout(); attempts = 0;
        const reconnected = reconnecting;
        reconnecting = false; hadData = true;
        channel.last = value;
        if (channel.status !== 'live') setStatus('live');
        for (const subscriber of listeners) subscriber.event(value, reconnected);
      });
      current.addEventListener('error', () => current.close());
      current.addEventListener('close', () => { clearTimeout(stale); if (!disposed && socket === current) schedule(); });
    }
    existing = channel;
    channels.set(name, channel);
    connect();
  }
  const channel = existing;
  channel.listeners.add(listener);
  listener.state(channel.status);
  if (channel.status === 'live' && channel.last) listener.event(channel.last, false);
  return () => {
    channel.listeners.delete(listener);
    if (!channel.listeners.size && channels.get(name) === channel) {
      channel.stop(); channels.delete(name);
    }
  };
}

/** Reference-counted live bar subscription; recover missed candles before emitting newer bars. */
export function subscribeCandles(market: Market, interval: Interval, callbacks: {
  state?: (state: StreamStatus) => void; bar: (bar: Candle, at: number) => void;
  reset?: () => void; error?: (error: unknown) => void;
}) {
  let disposed = false, previous: Candle | undefined, queued: CandleEvent | undefined, recovering = false;
  let controller: AbortController | undefined;
  let lastAt = 0;
  const deliver = (event: CandleEvent) => {
    previous = event.candle; lastAt = event.at;
    callbacks.bar(event.candle, event.at);
    callbacks.state?.('live');
  };
  const recover = async () => {
    if (recovering || disposed || !queued || !previous) return;
    recovering = true; callbacks.state?.('stale');
    controller = new AbortController();
    try {
      const first = nextCandleTime(previous.time, interval);
      const end = queued.candle.time;
      const recovered = await fetchCandleRange(market, interval, first * 1000, end * 1000, 0, undefined, controller.signal);
      if (disposed || !queued || !previous) return;
      const latest = queued;
      const complete = recovered.filter(bar => bar.time > previous!.time && bar.time < latest.candle.time);
      let expected = nextCandleTime(previous.time, interval);
      for (const bar of complete) {
        if (bar.time !== expected) break;
        callbacks.bar(bar, lastAt); previous = bar; expected = nextCandleTime(bar.time, interval);
      }
      if (nextCandleTime(previous.time, interval) < latest.candle.time) {
        callbacks.reset?.();
        callbacks.error?.(new Error('Some candle history is still missing. Retrying on the next market update.'));
        return;
      }
      queued = undefined;
      deliver(latest);
    } catch (cause) {
      if (!disposed && !controller.signal.aborted) { callbacks.error?.(cause); callbacks.reset?.(); }
    } finally { recovering = false; }
  };
  const unsubscribe = subscribeChannel(`${market.symbol.toLowerCase()}@kline_${interval}`, market, interval, {
    state(status) { if (status !== 'live' || !recovering) callbacks.state?.(status); },
    event(event, reconnected) {
      if (event.kind !== 'candle' || disposed || event.at < lastAt) return;
      if (previous && event.candle.time < previous.time) return;
      if (reconnected) callbacks.reset?.();
      if (recovering || (previous && event.candle.time > nextCandleTime(previous.time, interval))) {
        queued = event; void recover(); return;
      }
      queued = undefined; deliver(event);
    },
  });
  return () => { disposed = true; controller?.abort(); unsubscribe(); };
}

export function subscribeTicker(market: Market, callbacks: { state: (state: StreamStatus) => void; ticker: (price: number, change: number, at: number) => void }) {
  return subscribeChannel(`${market.symbol.toLowerCase()}@ticker`, market, undefined, {
    state: callbacks.state,
    event(value) { if (value.kind === 'ticker') callbacks.ticker(value.price, value.change, value.at); },
  });
}
