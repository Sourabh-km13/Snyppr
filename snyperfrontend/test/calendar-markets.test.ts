import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markets } from '../src/features/calendar/calendar-model.ts';

test('rate decisions use equity markets that match the announcing currency', () => {
  const indexLabels = {
    AUD: 'Australian equity indices',
    CAD: 'Canadian equity indices',
    CHF: 'Swiss equity indices',
    EUR: 'Euro area equity indices',
    GBP: 'UK equity indices',
    JPY: 'Japanese equity indices',
    NZD: 'New Zealand equity indices',
  };
  for (const [currency, label] of Object.entries(indexLabels)) {
    assert.deepEqual(markets({ category: 'policy', currency }), [currency, label]);
  }
  assert.deepEqual(markets({ category: 'policy', currency: 'USD' }), ['USD', 'Gold', 'US equity indices', 'BTC']);
  assert.deepEqual(markets({ category: 'energy', currency: 'USD' }), ['Crude oil', 'USD']);
});
