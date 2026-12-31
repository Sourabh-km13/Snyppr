import assert from 'node:assert/strict';
import test from 'node:test';
import { pino } from 'pino';
import type { Database } from '../src/db/client.ts';
import { comparisonTimeframes, createSnapshotReader, createSpotQuoteReader, explainMarket, marketReplyBlocks, marketSnapshot,
  requestedMarket, timeframeComparison, type MarketRequest } from '../src/modules/copilot/copilot-market.ts';
import { spotPositionInput, spotPositionReply } from '../src/modules/copilot/copilot-position.ts';
import { publicDataWindow } from '../src/modules/copilot/copilot-public-context.ts';
import { startSetupTracking } from '../src/modules/trade-setups/setup-tracking.service.ts';

const market: MarketRequest = { asset: 'ETH', interval: '1h' };
const hour = 3_600_000;
const now = Date.UTC(2026, 11, 24, 18, 45);

test('Binance trade streams validate their own symbols and clear independently on disconnect', async t => {
  const sockets: FixtureSocket[] = [];
  class FixtureSocket extends EventTarget {
    readonly url: string;
    constructor(url: string) { super(); this.url = url; sockets.push(this); }
    close() { this.dispatchEvent(new Event('close')); }
    emit(s: string, a: number, p: string, T: number) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ data: { s, a, p, T } }) }));
    }
  }
  t.mock.property(globalThis, 'WebSocket', FixtureSocket as unknown as typeof WebSocket);
  const db = { select: () => ({ from: () => ({ where: async () => [] }) }) } as unknown as Database;
  const tracking = startSetupTracking(db, pino({ level: 'silent' }));
  try {
    assert.equal(sockets.length, 2);
    const [spot, futures] = sockets;
    assert.ok(spot && futures);
    assert.match(spot.url, /^wss:\/\/data-stream\.binance\.vision\/.*ethusdt@aggTrade/);
    assert.equal(futures.url, 'wss://fstream.binance.com/market/stream?streams=xauusdt@aggTrade/xagusdt@aggTrade');
    const at = Date.now();
    spot.dispatchEvent(new Event('open'));
    futures.dispatchEvent(new Event('open'));
    spot.emit('UNKNOWN', 1, '12', at);
    spot.emit('ETHUSDT', 11, '0', at);
    spot.emit('XAUUSDT', 11, '3500', at);
    assert.equal(tracking.readLatestTrade('UNKNOWN'), undefined);
    assert.equal(tracking.readLatestTrade('ETHUSDT'), undefined);
    assert.equal(tracking.readLatestTrade('XAUUSDT'), undefined);
    spot.emit('ETHUSDT', 12, '1550.15', at);
    spot.emit('ETHUSDT', 11, '1499.99', at - 10);
    futures.emit('XAUUSDT', 12, '3550.15', at);
    assert.deepEqual(tracking.readLatestTrade('ETHUSDT'), { a: 12, p: '1550.15', T: at });
    spot.close();
    assert.equal(tracking.readLatestTrade('ETHUSDT'), undefined);
    assert.deepEqual(tracking.readLatestTrade('XAUUSDT'), { a: 12, p: '3550.15', T: at });
    futures.close();
    assert.equal(tracking.readLatestTrade('XAUUSDT'), undefined);
  } finally {
    await tracking.stop();
  }
});

test('Co-pilot uses a fresh Binance stream trade and falls back to a distinct, verified REST trade', async () => {
  const restCalls: string[] = [];
  const sockets: string[] = [];
  let tick: unknown = { a: 12, p: '1650.25', T: now - 500 };
  let rest: unknown = [{ a: 12, p: '1652.50', T: now - 200 }];
  const signal = new AbortController().signal;
  const reader = createSpotQuoteReader((symbol) => { sockets.push(symbol); return tick; }, async (path, params) => {
    restCalls.push(path);
    assert.deepEqual(params, { symbol: 'ETHUSDT', limit: '1' });
    return rest;
  }, () => now);
  assert.deepEqual(await reader(market, signal), { price: 1650.25, asOf: new Date(now - 500).toISOString() });
  assert.deepEqual(sockets, ['ETHUSDT']);
  assert.deepEqual(restCalls, []);
  tick = { a: 12, p: '1650.25', T: now - 61_000 };
  assert.deepEqual(await reader(market, signal), { price: 1652.5, asOf: new Date(now - 200).toISOString() });
  tick = undefined;
  rest = [{ p: '0', T: now - 200 }];
  assert.equal(await reader(market, signal), null);
  assert.deepEqual(restCalls, ['aggTrades', 'aggTrades']);
  await assert.rejects(reader(market, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(restCalls.length, 2);
});

test('technical analysis uses complete, contiguous Binance candles and computes true range deterministically', async () => {
  const latestOpen = Math.floor(now / hour) * hour;
  const bars = Array.from({ length: 16 }, (_, index) => {
    const start = latestOpen - (15 - index) * hour;
    const open = 1500 + index * 4;
    return [start, String(open), String(open + 3), String(open - 1), String(open + 2), '100', start + hour - 1];
  });
  const signal = new AbortController().signal;
  const result = await marketSnapshot(market, signal, async () => bars, () => now);
  assert.equal(result?.structure, 'rising');
  assert.equal(result.averageTrueRange, 5);
  assert.equal(result.simpleRsi, 100);
  assert.equal(result.sma20, undefined);
  assert.equal(result.close, 1558);
  assert.equal(result.rangeCandles, 15);
  assert.match(explainMarket(result, 'hinglish'), /Recent 7 candles ka high aur low dono pichhli 7 candles se upar/);
  const metrics = marketReplyBlocks(result, 'en')[0];
  assert.equal(metrics?.kind, 'metrics');
  assert.deepEqual(metrics.metrics.at(-1), { label: 'Average price range (14 candles)', value: '5 USDT' });
  const short = await marketSnapshot(market, signal, async () => bars.slice(-4), () => now);
  assert.equal(short?.structure, undefined);
  assert.equal(short?.averageTrueRange, undefined);
  assert.equal(short?.simpleRsi, undefined);
  assert.equal(await marketSnapshot(market, signal, async () => bars.filter((_, index) => index !== 7), () => now), null);
});

test('bounded timeframe comparisons preserve candle provenance and expire the cache before the next close', async () => {
  assert.deepEqual(comparisonTimeframes('Compare ETH 1h, 4h, 12h, 1d, and 1w', market), [
    { asset: 'ETH', interval: '4h' }, { asset: 'ETH', interval: '12h' },
  ]);
  const close = Math.floor(now / hour) * hour - 1;
  const snapshot = { pair: 'ETHUSDT', interval: '1h', asOf: new Date(close).toISOString(),
    close: 1500, changePct: 1, low: 1490, high: 1510, baseVolume: 100, volumeVsAverage: null } as const;
  const comparison = timeframeComparison([snapshot, { ...snapshot, interval: '4h', changePct: -1 }], 'en');
  assert.equal(comparison?.kind, 'comparison');
  assert.equal(comparison.rows[1]?.[1], '-1%');
  let clock = close + hour - 1000;
  let reads = 0;
  const reader = createSnapshotReader(async () => { reads++; return snapshot; }, () => clock);
  const signal = new AbortController().signal;
  await reader(market, signal);
  await reader(market, signal);
  assert.equal(reads, 1);
  clock = close + hour + 1;
  await reader(market, signal);
  assert.equal(reads, 2);
  await assert.rejects(reader(market, AbortSignal.abort()), { name: 'AbortError' });
});

test('an explicit user-provided spot entry and reference produce only a price-move result', () => {
  const input = spotPositionInput('ETH spot 1,570 pe liya. Binance quote 1,650 hai. Kitna upar?');
  assert.deepEqual(input, { entry: 1570, reference: 1650 });
  assert.match(spotPositionReply(input!, market, { price: 1655, asOf: new Date(now).toISOString() }, 'hinglish')!, /\+5\.1%.*Tumhara diya price 1,650 USDT.*quantity, fill price aur fees/);
  assert.deepEqual(spotPositionInput('My ETH Spot entry was 1570 USDT.'), { entry: 1570 });
  assert.match(spotPositionReply({ entry: 1570 }, market, { price: 1530, asOf: new Date(now).toISOString() }, 'en')!, /-2\.55%.*spot market.*UTC/);
  assert.equal(spotPositionReply({ entry: 1570 }, market, null, 'en'), null);
  assert.equal(spotPositionInput('ETH perp and spot entry 1570, price now 1650'), null);
  assert.equal(spotPositionInput('ETH spot entry 1570 INR, price now 1650 USD'), null);
  assert.deepEqual(spotPositionInput('BTC spot 1,23,456 pe liya.'), { entry: 123456 });
  assert.equal(spotPositionInput('ETH spot 1,2,345 pe liya. Binance quote 1,650 hai.'), null);
  assert.equal(spotPositionInput('ETH spot -1500 pe liya.'), null);
  assert.equal(spotPositionInput('ETH spot entry 1500. Current price -1650.'), null);
  assert.equal(spotPositionInput('ETH spot entry 1570, car price now 3000, spot price now 1650'), null);
  assert.equal(spotPositionInput('My trading balance is 1570 and my current account value is 1650'), null);
});

test('requested News and Calendar windows use a fixed clock and exact IST day boundaries', () => {
  assert.deepEqual(publicDataWindow('news', 'BTC ki pichhle 24 ghante ki news', now), {
    label: 'the past 24 hours', timeZone: 'UTC', start: '2026-12-23T18:45:00.000Z', end: '2026-12-24T18:45:00.001Z',
  });
  assert.deepEqual(publicDataWindow('calendar', 'CPI aaj IST mein hai kya?', now), {
    label: 'today (IST)', timeZone: 'Asia/Kolkata', start: '2026-12-24T18:30:00.000Z', end: '2026-12-25T18:30:00.000Z',
  });
  assert.deepEqual(publicDataWindow('calendar', 'FOMC tomorrow in IST', now), {
    label: 'tomorrow (IST)', timeZone: 'Asia/Kolkata', start: '2026-12-25T18:30:00.000Z', end: '2026-12-26T18:30:00.000Z',
  });
  assert.equal(publicDataWindow('calendar', 'The next 24 hours', now).end, '2026-12-25T18:45:00.000Z');
  assert.equal(publicDataWindow('news', 'last 99 days', now).label, 'the past 7 days');
  assert.deepEqual(requestedMarket([{ role: 'user', content: 'ETH current quote and news from last 24 hours' }]), { asset: 'ETH', interval: '4h' });
  assert.deepEqual(requestedMarket([{ role: 'user', content: 'ETH 1h candles and news from last 24 hours' }]), market);
  assert.equal(requestedMarket([{ role: 'user', content: 'ETH 1M candles' }]), null);
});
