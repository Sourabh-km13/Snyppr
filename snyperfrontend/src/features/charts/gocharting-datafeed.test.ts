import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createGoChartingDatafeed } from './gocharting-datafeed.ts';
import { markets } from './market-domain.ts';

const first = 1_720_000_000;
const info = { symbol: 'BTCUSDT', ticker: 'BTCUSDT', full_name: 'BINANCE:SPOT:BTCUSDT' };
const row = (t: number) => [t * 1000, '100', '110', '90', '105', '10', (t + 60) * 1000 - 1];
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('symbol lookup and comparison search expose only supported spot markets', async () => {
  const datafeed = createGoChartingDatafeed({});
  try {
    const result = await new Promise((resolve, reject) => datafeed.feed.resolveSymbol(info.full_name, resolve, reject));
    assert.equal((result as { ticker: string }).ticker, 'BTCUSDT');
    assert.equal((result as { supports: { footprint: boolean } }).supports.footprint, false);
    const error = await new Promise(resolve => datafeed.feed.resolveSymbol('PAXGUSDT', () => assert.fail('Unexpected resolved symbol'), resolve));
    assert.equal(error, 'This market is not supported by Snyppr.');
    datafeed.feed.searchSymbols('ethereum', 'BINANCE', 'crypto', results => {
      assert.equal(results.items.length, 1);
      assert.equal(results.items[0].key, 'BINANCE:SPOT:ETHUSDT');
    });
  } finally { datafeed.dispose(); }
});

test('admin fixed interval is enforced in the SDK adapter', async () => {
  const datafeed = createGoChartingDatafeed({ fixedInterval: '1h' });
  try {
    assert.deepEqual(datafeed.feed.getIntervals(), ['1h']);
    await assert.rejects(datafeed.feed.getBars(info, '5m', {}), /Unsupported market or timeframe/);
  } finally { datafeed.dispose(); }
});

test('archive history is bounded and returned in the SDK milliseconds format', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify([row(first), row(first + 60), row(first + 120)]))) as typeof fetch;
  const datafeed = createGoChartingDatafeed({ archiveEnd: (first + 118) * 1000 });
  try {
    const result = await datafeed.feed.getBars(info, '1m', { from: new Date(first * 1000), to: first + 180 });
    assert.equal(result.bars.length, 1);
    assert.equal(result.bars[0].time, first * 1000);
    assert.equal('subscribeTicks' in datafeed.feed, false);
    datafeed.feed.subscribeBars(info, '1m', () => assert.fail('Archive emitted a live candle'), 'archive');
    datafeed.feed.unsubscribeBars('archive');
  } finally { datafeed.dispose(); }
});

test('getBars accepts GoCharting SDK interval objects and rows count', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify([row(first), row(first + 1800)]))) as typeof fetch;
  const datafeed = createGoChartingDatafeed({});
  try {
    const result = await datafeed.feed.getBars(
      info,
      { scale: 'minutes', units: 30, type: '30m' },
      { from: new Date(first * 1000), to: new Date((first + 3600) * 1000), rows: 2, firstDataRequest: true },
    );
    assert.equal(result.bars.length, 2);
    assert.equal(result.bars[0].time, first * 1000);
  } finally { datafeed.dispose(); }
});

test('only successfully loaded candle history marks the exact market and timeframe ready', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify([row(first)]))) as typeof fetch;
  const contexts: string[] = [];
  const datafeed = createGoChartingDatafeed({ onHistoryLoaded: (market, interval) => contexts.push(`${market.symbol}:${interval}`) });
  try {
    assert.equal(datafeed.hasLoadedHistory(markets[0], '1m'), false);
    await datafeed.feed.getBars(info, '1m', { from: first, to: first + 60 });
    assert.deepEqual(contexts, ['BTCUSDT:1m']);
    assert.equal(datafeed.hasLoadedHistory(markets[0], '1m'), true);
    assert.equal(datafeed.hasLoadedHistory(markets[0], '5m'), false);
    assert.equal(datafeed.hasLoadedHistory(markets[1], '1m'), false);
  } finally { datafeed.dispose(); }
  assert.equal(datafeed.hasLoadedHistory(markets[0], '1m'), false);
});

test('disposing a datafeed cancels outstanding history work', async () => {
  globalThis.fetch = ((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true }))) as typeof fetch;
  const datafeed = createGoChartingDatafeed({});
  const result = datafeed.feed.getBars(info, '1m', { to: first + 360 });
  const rejected = assert.rejects(result, { name: 'AbortError' });
  datafeed.dispose();
  await rejected;
});
