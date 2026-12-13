import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChartApi, ShapeInput } from './gocharting-loader.ts';
import { setupDrawingPane, syncSetupDrawings } from './gocharting-setup-drawings.ts';
import { setupLevels } from './setup-levels.ts';

const terms = { entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95' };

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
