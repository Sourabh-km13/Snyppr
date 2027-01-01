import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { pino } from 'pino';
import { Router } from 'express';
import { createContactRouter } from '../src/modules/contact/contact.routes.ts';
import { EmailDeliveryError, type EmailTransport } from '../src/modules/email/email.transport.ts';
import { createApp } from '../src/app.ts';

async function startApp(t: TestContext, checkDatabase: () => Promise<unknown>, contactRouter?: Router) {
  const stream = new PassThrough();
  let logs = '';
  stream.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  const app = createApp({ logger: pino(stream), checkDatabase, ...(contactRouter ? { contactRouter } : {}) });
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

test('maps transient database query failures to a retryable error without credential changes', async t => {
  const router = Router();
  router.get('/fixture', () => {
    throw new Error('Failed query contains private details', {
      cause: Object.assign(new Error('private database address'), { code: 'ECONNRESET' }),
    });
  });
  const { url, getLogs } = await startApp(t, async () => undefined, router);
  const response = await fetch(url + '/api/v1/contact/fixture');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '2');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await response.json()).error.code, 'AUTH_UNAVAILABLE');
  assert.doesNotMatch(getLogs(), /private/);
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

test('contact emails use the configured inbox and a validated reply address', async (t) => {
  const origin = 'https://snyprr.example';
  const from = 'no-reply@example.test';
  const to = 'support@example.test';
  const deliveries: Parameters<EmailTransport['send']>[] = [];
  const failures: (number | null)[] = [];
  let providerFailed = false;
  const router = createContactRouter({
    allowedOrigins: [origin], from, to,
    onDeliveryFailure: status => { failures.push(status); },
    transport: { async send(...delivery) {
      deliveries.push(delivery);
      if (providerFailed) throw new EmailDeliveryError(403);
    } },
  });
  const { url, getLogs } = await startApp(t, async () => undefined, router);
  const body = {
    name: ' Visitor ', email: 'visitor@example.test', category: 'GENERAL', subject: ' Help ',
    message: 'A private support message.', source: 'public',
  };
  const send = (payload: object, requestOrigin = origin) => fetch(url + '/api/v1/contact', {
    method: 'POST',
    headers: { Origin: requestOrigin, 'X-Snyper-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  assert.equal((await send(body, 'https://other.example')).status, 403);
  assert.equal((await send({ ...body, email: 'invalid' })).status, 400);
  assert.equal((await send({ ...body, subject: 'Help\r\nBcc: other@example.test' })).status, 400);
  assert.equal((await send({ ...body, to: 'other@example.test' })).status, 400);
  assert.equal(deliveries.length, 0);

  const response = await send(body);
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { id } = await response.json() as { id: string };
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(deliveries, [[{
    from, to, replyTo: body.email, subject: '[Snyprr Contact] Help',
    text: 'Name: Visitor\nEmail: visitor@example.test\nTopic: GENERAL\nSource: public\n\nA private support message.',
  }, 'contact/' + id]]);

  providerFailed = true;
  const failed = await send(body);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /Resend|403/);
  assert.deepEqual(failures, [403]);
  providerFailed = false;

  for (let attempt = 2; attempt < 30; attempt++) assert.equal((await send(body)).status, 202);
  const limited = await send(body);
  assert.equal(limited.status, 429);
  assert(Number(limited.headers.get('retry-after')) > 0);
  assert.equal(deliveries.length, 30);
  assert.doesNotMatch(getLogs(), /private|visitor@example/);
});

test('contact is unavailable when email delivery is disabled', async (t) => {
  const origin = 'https://snyprr.example';
  const router = createContactRouter({
    allowedOrigins: [origin],
    from: 'no-reply@example.test',
    to: 'support@example.test',
    transport: undefined,
    onDeliveryFailure: () => assert.fail('No delivery should be attempted'),
  });
  const { url } = await startApp(t, async () => undefined, router);
  const response = await fetch(url + '/api/v1/contact', {
    method: 'POST',
    headers: { Origin: origin, 'X-Snyper-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test visitor', email: 'visitor@example.test', category: 'GENERAL',
      subject: 'Local test', message: 'A sample contact message.', source: 'public',
    }),
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: { code: 'CONTACT_UNAVAILABLE', message: 'Contact email is temporarily unavailable.' },
  });
});
