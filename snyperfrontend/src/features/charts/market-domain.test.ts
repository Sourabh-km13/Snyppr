import assert from 'node:assert/strict';
import { test } from 'node:test';
import { epochMilliseconds, findMarket, isCandle, markets, mergeCandles, nextCandleTime, parseKlineRows, resolveInterval, sdkBar, sdkInterval, sdkSymbol, type Candle } from './market-domain.ts';
import { persistErasedDrawings, personalDrawingState, preferenceKey, readChartLayout, restorePersonalDrawings, validateLineTools, writeChartLayout } from './gocharting-persistence.ts';
import type { ChartApi, LineToolsState } from './gocharting-loader.ts';

const second = 1_700_000_000;
const candle = (time: number, close = 100): Candle => ({ time, open: 100, high: 120, low: 90, close, volume: 10 });
const row = (time: number, close = 100) => [time * 1000, '100', '120', '90', String(close), '10', (time + 60) * 1000 - 1];

test('market keys are limited to the supported Binance markets and their venue', () => {
  assert.equal(findMarket('BTC/USDT'), markets[0]);
  assert.equal(findMarket('BINANCE:SPOT:BTCUSDT'), markets[0]);
  assert.equal(sdkSymbol(markets[0]), 'BINANCE:SPOT:BTCUSDT');
  assert.equal(findMarket('BINANCE:FUTURE:BTCUSDT'), undefined);
  assert.equal(findMarket('BYBIT:SPOT:BTCUSDT'), undefined);
  assert.equal(findMarket('PAXGUSDT'), undefined);
  for (const coin of ['XAU', 'XAG']) {
    const metal = findMarket(`${coin}/USDT`)!;
    const futuresKey = `BINANCE:FUTURES:${coin}USDT`;
    assert.equal(findMarket(futuresKey), metal);
    assert.equal(sdkSymbol(metal), futuresKey);
    assert.equal(findMarket(`BINANCE:SPOT:${coin}USDT`), undefined);
  }
  assert.equal(findMarket('BINANCE:FUTURES:BTCUSDT'), undefined);
});

test('interval conversion preserves monthly and minute semantics', () => {
  assert.equal(resolveInterval('1M'), '1M');
  assert.equal(resolveInterval('1m'), '1m');
  assert.equal(resolveInterval('1D'), '1d');
  assert.equal(resolveInterval('60'), '1h');
  assert.equal(resolveInterval('4H'), '4h');
  assert.equal(resolveInterval('5D'), undefined);
  assert.equal(resolveInterval({ scale: 'minutes', units: 30, type: '30m' }), '30m');
  assert.equal(resolveInterval({ scale: 'hours', units: 4, type: '4h' }), '4h');
  assert.equal(resolveInterval({ scale: 'days', units: 1, type: '1D' }), '1d');
  assert.equal(resolveInterval({ scale: 'weeks', units: 1, type: '1W' }), '1w');
  assert.equal(resolveInterval({ scale: 'months', units: 1, type: '1M' }), '1M');
  assert.equal(resolveInterval({ scale: 'minutes', units: 15 }), '15m');
  assert.equal(resolveInterval({ scale: 'months', units: 1 }), '1M');
  assert.equal(resolveInterval({ scale: 'months', units: 3 }), undefined);
  assert.equal(sdkInterval('1w'), '1W');
  assert.equal(sdkInterval('1M'), '1M');
});

test('SDK boundary converts timestamps to milliseconds once', () => {
  assert.equal(epochMilliseconds(second), second * 1000);
  assert.equal(epochMilliseconds(second * 1000), second * 1000);
  assert.equal(epochMilliseconds(new Date(second * 1000)), second * 1000);
  assert.equal(epochMilliseconds(NaN), undefined);
  assert.equal(sdkBar(candle(second)).time, second * 1000);
});

test('history is ordered, deduplicated and excludes unfinished archive buckets', () => {
  const bars = parseKlineRows([row(second + 120), row(second, 95), row(second + 60), row(second, 101)], (second + 118) * 1000);
  assert.deepEqual(bars.map(bar => bar.time), [second]);
  assert.equal(bars[0].close, 101);
});

test('invalid OHLCV is rejected and latest observations win', () => {
  assert.equal(isCandle({ ...candle(second), high: 95 }), false);
  assert.equal(isCandle({ ...candle(second), volume: -1 }), false);
  assert.throws(() => parseKlineRows([[second * 1000, '100', '90', '70', '100', '10', (second + 60) * 1000 - 1]]), /Invalid/);
  assert.deepEqual(mergeCandles([candle(second + 60), candle(second, 95)], [candle(second, 108)]), [candle(second, 108), candle(second + 60)]);
});

test('calendar-month boundaries and normal intervals do not rely on a fixed monthly duration', () => {
  assert.equal(nextCandleTime(second, '1h'), second + 3600);
  assert.equal(nextCandleTime(Date.UTC(2026, 1, 1) / 1000, '1M'), Date.UTC(2026, 2, 1) / 1000);
});

test('system setup drawings and associated group entries never enter personal storage', () => {
  const state = validateLineTools({ charts: { MAIN_CHART: { objects: { personal: { id: 'personal', shape: { y: 100 } }, setup: { id: 'setup', shape: { y: 999 } } }, objectGroups: { group: { objectIds: ['personal', 'setup'] }, setupOnly: { objectIds: ['setup'] } } } } });
  assert.ok(state);
  const clean = personalDrawingState(state, new Set(['setup']));
  assert.deepEqual(Object.keys(clean.charts.MAIN_CHART.objects), ['personal']);
  assert.deepEqual(clean.charts.MAIN_CHART.objectGroups?.group.objectIds, ['personal']);
  assert.equal(clean.charts.MAIN_CHART.objectGroups?.setupOnly, undefined);
  assert.equal(JSON.stringify(clean).includes('999'), false);
  assert.equal(validateLineTools({ charts: { invalid: { objects: [] } } }), undefined);
});

test('an explicit erase survives saved layout restoration and blocks legacy drawing reimport', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  try {
    const market = markets[0], userId = 'test-user', key = preferenceKey(userId, market, 'chart');
    storage.set(`snypper:mark:${userId}:${market.symbol}`, '100');
    storage.set(`snypper:trend:${userId}:${market.symbol}`, '[]');
    storage.set(`snypper:mark:another-user:${market.symbol}`, '200');
    const before: LineToolsState = { charts: { MAIN_CHART: { objects: { oldDrawing: { id: 'oldDrawing' } } } } };
    persistErasedDrawings(key, userId, market, before);
    assert.equal(storage.has(`snypper:mark:${userId}:${market.symbol}`), false);
    assert.equal(storage.has(`snypper:trend:${userId}:${market.symbol}`), false);
    assert.equal(storage.get(`snypper:mark:another-user:${market.symbol}`), '200');
    let drawings = before;
    const api = {
      removeAllShapes: () => { drawings = { charts: {} }; },
      applyLineToolsState: (next: LineToolsState) => { drawings = next; },
      createShape: () => assert.fail('A deliberately erased legacy drawing must not be imported'),
    } as unknown as ChartApi;
    restorePersonalDrawings(api, key, userId, market);
    assert.deepEqual(drawings, { charts: { MAIN_CHART: { objects: {}, objectGroups: {} } } });
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('legacy UTC chart displays migrate to IST without changing exchange time or layout data', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  try {
    const key = preferenceKey('test-user', markets[0], 'chart');
    const pane = (zone: string) => ({
      settings: { zone, showCrosshairPlusIcon: false },
      config: { settings: { zone } },
      security: { timezone: 'Etc/UTC', exchange_info: { zone: 'Etc/UTC' } },
      drawings: [{ x: second * 1000, y: 100 }],
    });
    const legacy = { version: 1, kind: 'gocharting-layout', charts: [pane('Etc/UTC'), pane('America/New_York'), null] };
    storage.set(key + ':layout', JSON.stringify(legacy));
    assert.deepEqual(readChartLayout(key), { ...legacy, charts: [pane('Asia/Kolkata'), pane('America/New_York'), null] });
    assert.deepEqual(JSON.parse(storage.get(key + ':layout')!), legacy);

    writeChartLayout(key, legacy);
    assert.deepEqual(readChartLayout(key), legacy, 'A newly saved UTC choice must be preserved');
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
