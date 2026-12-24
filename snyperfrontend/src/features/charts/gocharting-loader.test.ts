import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveGoChartingConfig } from './gocharting-loader.ts';

const local = { dev: true, production: false, origin: 'http://127.0.0.1:5173' };
const hosted = { dev: false, production: true, origin: 'https://snyppr.vercel.app' };

test('the public demo works by default locally and on the deployed origin', () => {
  const demo = resolveGoChartingConfig(local).config;
  assert.ok(demo);
  assert.match(demo.scriptUrl, /^https:\/\/gocharting\.com\/sdk\/library\/demo-/);
  assert.ok(resolveGoChartingConfig({ ...local, demo: 'false' }).error);
  assert.ok(resolveGoChartingConfig({ ...local, dev: false }).error);
  assert.ok(resolveGoChartingConfig({ ...hosted, dev: true }).error);
  assert.deepEqual(resolveGoChartingConfig(hosted), { config: demo });
  assert.ok(resolveGoChartingConfig({ ...hosted, demo: 'false' }).error);
  assert.deepEqual(resolveGoChartingConfig({ ...hosted, sdkUrl: demo.scriptUrl, browserKey: demo.licenseKey }), { config: demo });
  assert.ok(resolveGoChartingConfig({ ...hosted, production: false }).error);
});

test('a production build chooses the configured browser SDK and key', () => {
  const browserKey = 'browser-key-for-test';
  assert.deepEqual(resolveGoChartingConfig({ ...hosted, sdkUrl: ' /assets/chart-sdk.js ', browserKey: ` ${browserKey} `, demo: 'false' }), {
    config: { scriptUrl: 'https://snyppr.vercel.app/assets/chart-sdk.js', licenseKey: browserKey },
  });
  const sdkUrl = 'https://sdk.example.test/chart-sdk.js';
  assert.deepEqual(resolveGoChartingConfig({ ...hosted, sdkUrl, browserKey }), {
    config: { scriptUrl: sdkUrl, licenseKey: browserKey },
  });
  assert.ok(resolveGoChartingConfig({ ...hosted, dev: true, sdkUrl, browserKey }).error);
  assert.ok(resolveGoChartingConfig({ ...local, browserKey }).error);
  assert.ok(resolveGoChartingConfig({ ...hosted, sdkUrl }).error);
});

test('script sources must use HTTPS or a same-origin HTTP development server', () => {
  const browserKey = 'browser-key-for-test';
  for (const sdkUrl of ['http://sdk.example.test/sdk.js', 'https://user:pass@sdk.example.test/sdk.js', 'javascript:void(0)', 'blob:https://snyppr.vercel.app/sdk', 'https://[']) {
    assert.ok(resolveGoChartingConfig({ ...hosted, sdkUrl, browserKey }).error, sdkUrl);
  }
  assert.equal(resolveGoChartingConfig({ ...local, sdkUrl: '/chart-sdk.js', browserKey }).config?.scriptUrl, 'http://127.0.0.1:5173/chart-sdk.js');
});
