import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimChunkReload, isChunkLoadError, recordVitePreloadError } from '../src/app/errors/chunk-recovery.ts';

test('recognizes browser import failures without treating API and rendering errors as missing chunks', () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://example.test/assets/page-old.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/page-old.css',
    'Loading chunk admin-f9ea.js failed.',
  ]) {
    assert.equal(isChunkLoadError(new TypeError(message)), true);
  }
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch')), false);
  assert.equal(isChunkLoadError(new Error('The service is unavailable')), false);
  assert.equal(isChunkLoadError(undefined), false);
});

test('recognizes the Vite preload error by identity and lets the original rejection propagate', () => {
  const payload = new Error('Asset unavailable');
  const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload });
  recordVitePreloadError(event);
  assert.equal(isChunkLoadError(payload), true);
  assert.equal(isChunkLoadError(new Error('Asset unavailable')), false);
  assert.equal(event.defaultPrevented, false);
});

test('allows one automatic reload per build in a tab, including after another build is served', () => {
  const markers = new Map<string, string>();
  const getStorage = () => ({
    getItem: (key: string) => markers.get(key) ?? null,
    setItem: (key: string, value: string) => { markers.set(key, value); },
  });
  assert.equal(claimChunkReload(getStorage, 'index-old.js'), true);
  assert.equal(claimChunkReload(getStorage, 'index-old.js'), false);
  assert.equal(claimChunkReload(getStorage, 'index-new.js'), true);
  assert.equal(claimChunkReload(getStorage, 'index-old.js'), false);
});

test('skips automatic reload if session storage cannot be accessed or written', () => {
  assert.equal(claimChunkReload(() => { throw new DOMException('Storage blocked', 'SecurityError'); }, 'index.js'), false);
  assert.equal(claimChunkReload(() => ({
    getItem: () => null,
    setItem: () => { throw new DOMException('Storage full', 'QuotaExceededError'); },
  }), 'index.js'), false);
});
