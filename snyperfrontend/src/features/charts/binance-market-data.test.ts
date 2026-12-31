import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fetchCandlePage, fetchCandleRange, subscribeCandles, subscribeTicker } from './binance-market-data.ts';
import { findMarket, markets } from './market-domain.ts';

const start = 1_710_000_000;
const row = (time: number) => [time * 1000, '100', '110', '90', '105', '10', (time + 60) * 1000 - 1];
const originalFetch = globalThis.fetch, originalSocket = globalThis.WebSocket;

class FakeSocket extends EventTarget {
  static sockets: FakeSocket[] = [];
  closed = false;
  url: string;
  constructor(url: string) { super(); this.url = url; FakeSocket.sockets.push(this); }
  close() { if (!this.closed) { this.closed = true; this.dispatchEvent(new Event('close')); } }
  message(value: object) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) })); }
}

afterEach(() => { globalThis.fetch = originalFetch; globalThis.WebSocket = originalSocket; FakeSocket.sockets = []; });

test('identical history requests coalesce, and a cancelled waiter does not cancel the others', async () => {
  let resolveFetch: (response: Response) => void = () => {};
  let calls = 0;
  globalThis.fetch = (() => { calls++; return new Promise<Response>(resolve => { resolveFetch = resolve; }); }) as typeof fetch;
  const controller = new AbortController();
  const a = fetchCandlePage(markets[0], '1m', start * 1000, undefined, controller.signal);
  const b = fetchCandlePage(markets[0], '1m', start * 1000);
  const cancelled = assert.rejects(a, { name: 'AbortError' });
  controller.abort();
  resolveFetch(new Response(JSON.stringify([row(start)])));
  await cancelled;
  assert.equal((await b)[0].time, start);
  assert.equal(calls, 1);
});

test('history paging reaches countBack without duplicates or inverted order', async () => {
  let calls = 0;
  const end = start + 60 * 1000;
  globalThis.fetch = (async input => {
    calls++;
    const url = new URL(String(input));
    const seconds = Math.floor(Number(url.searchParams.get('endTime')) / 1000 / 60) * 60;
    return new Response(JSON.stringify(Array.from({ length: 340 }, (_, i) => row(seconds - (339 - i) * 60))));
  }) as typeof fetch;
  const bars = await fetchCandleRange(markets[1], '1m', (end - 60 * 20) * 1000, end * 1000, 500);
  assert.equal(bars.length, 500);
  assert.equal(calls, 2);
  assert.equal(new Set(bars.map(bar => bar.time)).size, 500);
  assert.ok(bars.every((bar, i) => i === 0 || bar.time > bars[i - 1].time));
});

test('metal candle history and live updates use Binance USDⓈ-M Futures', async () => {
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, 'https://fapi.binance.com/fapi/v1/klines');
    assert.equal(url.searchParams.get('symbol'), 'XAUUSDT');
    assert.equal(url.searchParams.get('interval'), '1h');
    return Response.json([row(start)]);
  };
  const gold = findMarket('XAUUSDT')!;
  assert.equal((await fetchCandlePage(gold, '1h'))[0]?.time, start);

  const times: number[] = [], prices: number[] = [];
  const stopCandles = subscribeCandles(gold, '1h', { bar: bar => times.push(bar.time) });
  const stopTicker = subscribeTicker(gold, { state() {}, ticker: price => prices.push(price) });
  try {
    const [candles, ticker] = FakeSocket.sockets;
    assert.equal(candles.url, 'wss://fstream.binance.com/market/ws/xauusdt@kline_1h');
    assert.equal(ticker.url, 'wss://fstream.binance.com/market/ws/xauusdt@ticker');
    candles.message({ e: 'kline', s: 'XAUUSDT', E: start * 1000, k: { i: '1h', t: start * 1000, o: '100', h: '110', l: '90', c: '105', v: '10' } });
    ticker.message({ e: '24hrTicker', s: 'XAUUSDT', E: start * 1000, c: '105', P: '1.2' });
    assert.deepEqual(times, [start]);
    assert.deepEqual(prices, [105]);
  } finally {
    stopCandles();
    stopTicker();
  }
});

test('subscribers share one ticker subscription and release it only when the last listener leaves', () => {
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  const prices: number[] = [], other: number[] = [];
  const stopA = subscribeTicker(markets[0], { state() {}, ticker: price => prices.push(price) });
  const stopB = subscribeTicker(markets[0], { state() {}, ticker: price => other.push(price) });
  assert.equal(FakeSocket.sockets.length, 1);
  const socket = FakeSocket.sockets[0];
  socket.message({ e: '24hrTicker', s: 'ETHUSDT', E: start * 1000, c: '100', P: '1.2' });
  assert.equal(prices.length, 0);
  socket.message({ e: '24hrTicker', s: 'BTCUSDT', E: start * 1000, c: '100', P: '1.2' });
  assert.deepEqual(prices, [100]); assert.deepEqual(other, [100]);
  stopA(); assert.equal(socket.closed, false);
  socket.message({ e: '24hrTicker', s: 'BTCUSDT', E: start * 1000 + 1, c: '102', P: '1.4' });
  assert.deepEqual(prices, [100]); assert.deepEqual(other, [100, 102]);
  stopB(); assert.equal(socket.closed, true);
});

test('a candle gap is backfilled before the later candle is delivered', async () => {
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  globalThis.fetch = (async () => new Response(JSON.stringify([row(start + 60), row(start + 120)]))) as typeof fetch;
  const times: number[] = [], states: string[] = [];
  const stop = subscribeCandles(markets[2], '1m', { state: value => states.push(value), bar: bar => times.push(bar.time) });
  const socket = FakeSocket.sockets[0];
  const emit = (time: number) => socket.message({ e: 'kline', s: 'SOLUSDT', E: time * 1000, k: { i: '1m', t: time * 1000, o: '100', h: '110', l: '90', c: '105', v: '10' } });
  try {
    emit(start); emit(start + 120);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(times, [start, start + 60, start + 120]);
    assert.ok(states.includes('stale'));
    assert.equal(states.at(-1), 'live');
  } finally { stop(); }
});
