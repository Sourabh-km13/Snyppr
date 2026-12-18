import assert from 'node:assert/strict';
import test from 'node:test';
import { flowVelocity, wrapFlow } from '../src/lib/motion/flow-physics.ts';

test('positions wrap continuously in either direction', () => {
  assert.equal(wrapFlow(0, 100), 0);
  assert.equal(wrapFlow(-101, 100), -1);
  assert.equal(wrapFlow(1, 100), -99);
  assert.equal(wrapFlow(-250, 100), -50);
  assert.equal(wrapFlow(50, 0), 0);
});

test('drag velocity decays smoothly towards the autonomous speed', () => {
  const fast = flowVelocity(1000, -24, .1, .9);
  const later = flowVelocity(fast, -24, .1, .9);
  assert.ok(fast < 1000 && fast > later && later > -24);
  assert.equal(flowVelocity(100, -24, .1, 0), -24);
  assert.ok(flowVelocity(-1000, 24, .1, .9) > -1000);
});
