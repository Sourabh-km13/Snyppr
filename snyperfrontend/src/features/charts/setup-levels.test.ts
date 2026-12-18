import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChartApi, ShapeInput } from './gocharting-loader.ts';
import { setupDrawingPane, syncSetupDrawings } from './gocharting-setup-drawings.ts';
import { entryDistance, entryGauge, positionEstimate, recentMarketContext, rewardMultiple, setupLevelColor, setupLevelPalette, setupLevels } from './setup-levels.ts';

const terms = { entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95' };

test('both chart themes use purple entry and distinct green target levels', () => {
  const levels = setupLevels(terms);
  assert.deepEqual(levels.map(level => setupLevelColor(setupLevelPalette['neo-dark'], level)),
    ['#B17CFE', '#B17CFE', '#38D39F', '#7CE3B5', '#FF666E']);
  assert.deepEqual(levels.map(level => setupLevelColor(setupLevelPalette['neo-light'], level)),
    ['#6936BC', '#6936BC', '#167965', '#356A46', '#BC2539']);
});

test('live marker stays on the correct side of the entry band, even for single-price entries', () => {
  assert.equal(entryGauge(terms), null);
  const below = entryGauge(terms, 1)!;
  assert.ok(below.marker > 0 && below.marker < below.start);
  const above = entryGauge(terms, 5000)!;
  assert.ok(above.marker < 100 && above.marker > above.start + above.width);
  assert.equal(entryGauge(terms, 101)?.marker, 50);
  assert.equal(entryGauge({ ...terms, entryHigh: '100' }, 100)?.marker, 50);
});

test('position size covers both fees at the stop and rejects invalid inputs', () => {
  const estimate = positionEstimate(100, 95, 100, 0.1)!;
  assert.ok(Math.abs(estimate.quantity * 5 + estimate.fees - 100) < 1e-10);
  assert.equal(positionEstimate(100, 105, 100, 0)?.quantity, 20);
  assert.equal(positionEstimate(100, 100, 100, 0), null);
  assert.equal(positionEstimate(100, 95, 100, -1), null);
});

test('market context excludes the open candle and rejects gaps', () => {
  const bars = Array.from({ length: 16 }, (_, index) => ({
    time: (index + 1) * 60, open: 100 + index, high: 101 + index, low: 99 + index, close: 100 + index, volume: 1,
  }));
  bars[15]!.high = 999;
  assert.deepEqual(recentMarketContext(bars, '1m', 960), { averageRange: 2, structure: 'Higher highs and lows' });
  assert.equal(recentMarketContext(bars.filter(bar => bar.time !== 180), '1m', 960), null);
});

test('chart emphasis preserves prices and requires an actual measurement for EMA overlays', () => {
  const levels = setupLevels(terms, 'entry');
  assert.deepEqual(levels.map(level => level.width), [4, 4, 3, 2, 3]);
  assert.deepEqual(setupLevels(terms, 'ema20'), setupLevels(terms));
  assert.equal(setupLevels(terms, 'ema20', { ema20: 98, ema50: 96 }).at(-1)?.price, 98);
});

test('distance uses the nearest zone edge and requires a quote', () => {
  assert.equal(entryDistance(terms), null);
  assert.equal(entryDistance(terms, 99), -0.01);
  assert.equal(entryDistance(terms, 103), 1 / 102);
  for (const quote of [100, 101, 102]) assert.equal(entryDistance(terms, quote), 0);
});

test('reward multiples use the chosen entry on either side of the stop', () => {
  assert.equal(rewardMultiple('100', '95', '110'), 2);
  assert.equal(rewardMultiple('102', '95', '110'), 8 / 7);
  assert.equal(rewardMultiple('102', '105', '96'), 2);
  assert.equal(rewardMultiple('102', '102', '110'), null);
  assert.equal(rewardMultiple('', '95', '110'), null);
});

test('entry bounds share a label and targets and stop use different visual styles', () => {
  assert.deepEqual(setupLevels(terms).map(({ label, price, style }) => [label, price, style]), [
    ['Entry zone', 102, 'solid'], ['', 100, 'solid'], ['TP1', 105, 'dashed'], ['TP2', 110, 'dotted'], ['SL', 95, 'solid'],
  ]);
  assert.equal(setupLevels({ ...terms, entryHigh: '100.00' }).filter(mark => mark.kind === 'entry').length, 1);
  assert.equal(setupLevels({ ...terms, entryHigh: '' }).some(mark => mark.kind === 'entry'), false);
});

test('refreshes keep SDK drawing IDs stable and changing a level replaces only that drawing', () => {
  const objects: Record<string, unknown> = { personal: { shape: { y: 99 } } };
  let next = 0;
  let reportsRemoval = true;
  const api: ChartApi = {
    symbol: () => 'BTCUSDT', interval: () => '1h', setSymbol() {}, setInterval() {},
    getLineToolsState: () => ({ charts: { [setupDrawingPane]: { objects: { ...objects } } } }),
    createShape(spec) { const id = String(++next); objects[id] = spec; return id; },
    removeEntity(id, pane) {
      assert.equal(pane, setupDrawingPane);
      if (reportsRemoval) delete objects[id];
    },
  };
  const owned = new Map();
  const systemIds = new Set<string>();
  const desired = new Map<string, ShapeInput>(setupLevels(terms).map(mark => [
    mark.key, { type: 'HORIZONTAL_LINE', name: 'Horizontal Line', chartId: setupDrawingPane, shape: { y: mark.price } },
  ]));
  syncSetupDrawings(api, owned, desired, systemIds);
  const stop = owned.get('stop');
  objects[stop.id] = { shape: { y: 95.000000001 } };
  for (let zoom = 0; zoom < 8; zoom++) syncSetupDrawings({ ...api }, owned, desired, systemIds);
  assert.equal(next, desired.size);

  desired.set('stop', { ...desired.get('stop')!, shape: { y: 94 } });
  reportsRemoval = false;
  assert.throws(() => syncSetupDrawings(api, owned, desired, systemIds), /did not clear/);
  assert.equal(next, desired.size);
  reportsRemoval = true;
  syncSetupDrawings(api, owned, desired, systemIds);
  assert.notEqual(owned.get('stop').id, stop.id);
  assert.equal(Object.keys(objects).length, desired.size + 1);

  syncSetupDrawings(api, owned, new Map(), systemIds);
  assert.deepEqual(Object.keys(objects), ['personal']);
  assert.equal(systemIds.has('personal'), false);
});
