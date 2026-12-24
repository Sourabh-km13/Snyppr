import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterChartStartupFailure, createChartStartup } from './gocharting-startup.ts';

test('early onReady and store errors are retried on the same widget', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const failures: string[] = [];
  const startup = createChartStartup({
    initialize() { if (++attempts < 3) throw new Error('Chart not ready (onDataLoaded)'); },
    onFailure: message => failures.push(message), pollInterval: 100,
  });
  startup.reportError('root store unavailable');
  startup.onReady(); startup.onReady();
  t.mock.timers.tick(0);
  t.mock.timers.tick(100);
  t.mock.timers.tick(100);
  t.mock.timers.tick(20_000);
  assert.equal(attempts, 3);
  assert.deepEqual(failures, []);
});

test('only a sustained readiness error requests a new widget', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const failures: string[] = [];
  const startup = createChartStartup({ initialize() { throw new Error('Invalid chart index'); }, onFailure: message => failures.push(message), settleTimeout: 500, pollInterval: 100 });
  startup.onReady();
  t.mock.timers.tick(0);
  t.mock.timers.tick(100);
  assert.deepEqual(failures, []);
  t.mock.timers.tick(500);
  assert.deepEqual(failures, ['Invalid chart index']);
  t.mock.timers.tick(1000);
  assert.equal(failures.length, 1);
});

test('a missing ready callback times out, but disposing cancels all probes', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const failures: string[] = [];
  const startup = createChartStartup({ initialize: () => assert.fail('Should not initialize'), onFailure: message => failures.push(message), readyTimeout: 200 });
  startup.reportError('CDN unavailable');
  t.mock.timers.tick(200);
  assert.deepEqual(failures, ['CDN unavailable']);
  const disposed = createChartStartup({ initialize: () => assert.fail('Should not run after disposal'), onFailure: () => assert.fail('Should not fail after disposal') });
  disposed.onReady(); disposed.dispose();
  t.mock.timers.tick(30_000);
});

test('the chart reports a terminal error only on the third exhausted attempt', () => {
  let state = { attempt: 0, error: '' };
  state = afterChartStartupFailure(state, 'first');
  assert.deepEqual(state, { attempt: 1, error: '' });
  state = afterChartStartupFailure(state, 'second');
  assert.deepEqual(state, { attempt: 2, error: '' });
  assert.equal(afterChartStartupFailure(state, '').error, 'GoCharting could not start.');
  state = afterChartStartupFailure(state, 'third');
  assert.deepEqual(state, { attempt: 2, error: 'third' });
  assert.equal(afterChartStartupFailure(state, 'late callback'), state);
});
