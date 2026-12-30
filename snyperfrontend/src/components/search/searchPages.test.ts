import assert from 'node:assert/strict';
import test from 'node:test';
import { quickSearchPages, searchPages } from './searchPages.ts';

test('quick access returns the existing workspace destinations in task order', () => {
  assert.deepEqual(quickSearchPages().map(page => page.path), ['/dashboard', '/performance', '/ai-copilot', '/calendar']);
});

test('search preserves the existing keyword matching and two-character rule', () => {
  assert.deepEqual(searchPages(' p '), []);
  assert.equal(searchPages('  PERF  ')[0]?.path, '/performance');
  assert.equal(searchPages('economic')[0]?.path, '/calendar');
  assert.deepEqual(searchPages('subscriptions').map(page => page.path), ['/profile']);
  assert.deepEqual(searchPages('watchlist'), []);
  assert.deepEqual(searchPages('traders'), []);
  assert.deepEqual(searchPages('not-a-page'), []);
  assert.ok(searchPages('ar').length <= 6);
});
