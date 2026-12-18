import assert from 'node:assert/strict';
import test from 'node:test';
import { featureDuringDrag, loomFeatures } from '../src/features/landing/loom/loom-features.ts';

test('the hero starts with AI setups, followed by the four related features', () => {
  assert.deepEqual(loomFeatures.map(feature => feature.name), [
    'AI setups', 'Copilot chat', 'Crypto charts', 'News & calendar', 'Consultations',
  ]);
});

test('a small movement preserves the selection and dragging can wrap in either direction', () => {
  assert.equal(featureDuringDrag(2, 10, 1440), 2);
  assert.equal(featureDuringDrag(2, -10, 1440), 2);
  assert.equal(featureDuringDrag(0, -150, 1000), 4);
  assert.equal(featureDuringDrag(4, 150, 1000), 0);
});

test('equal drags switch features consistently on small and large screens', () => {
  assert.equal(featureDuringDrag(2, -22, 320), 1);
  assert.equal(featureDuringDrag(2, 22, 320), 3);
  assert.equal(featureDuringDrag(2, -240, 1200), 0);
  assert.equal(featureDuringDrag(2, 240, 1200), 4);
});
