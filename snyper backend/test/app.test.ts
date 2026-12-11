import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';

async function startApp(t: TestContext, checkDatabase: () => Promise<unknown>) {
  const stream = new PassThrough();
  let logs = '';
  stream.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  const app = createApp({ logger: pino(stream), checkDatabase });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { url: 'http://127.0.0.1:' + address.port, getLogs: () => logs };
}

test('reports healthy when PostgreSQL responds', async (t) => {
  const { url } = await startApp(t, async () => undefined);
  const response = await fetch(url + '/health');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(response.headers.get('x-request-id'));
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('reports unavailable without exposing PostgreSQL errors', async (t) => {
  const { url, getLogs } = await startApp(t, async () => {
    throw new Error('private PostgreSQL connection details');
  });
  const response = await fetch(url + '/health');
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: 'unavailable' });
  assert.doesNotMatch(getLogs(), /private PostgreSQL/);
});

test('logs only request metadata and returns a consistent 404', async (t) => {
  const { url, getLogs } = await startApp(t, async () => undefined);
  const response = await fetch(url + '/private-path?email=private-query', {
    method: 'POST',
    body: 'private-body',
    headers: { Authorization: 'Bearer private-token', Cookie: 'refresh=private-cookie' },
  });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  const log = JSON.parse(getLogs().trim());
  assert.equal(log.route, 'unmatched');
  assert.equal(log.statusCode, 404);
  assert.equal(log.requestId, response.headers.get('x-request-id'));
  assert.doesNotMatch(getLogs(), /private-/);
});
