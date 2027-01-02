import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { createContactRouter } from '../src/modules/contact/contact.routes.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();

test('sign-in support requests persist across API restarts and belong to their submitting account', async t => {
  const origin = 'https://app.example.test';
  const sessions = createSessionService({ db, issuer: origin, accessSecret: Buffer.alloc(32, 10), rateSecret: Buffer.alloc(32, 11) });
  const password = 'Support fixture 12';
  const passwordHash = await hashPassword(password);
  async function account(label: string) {
    const email = label + '@example.test';
    const [user] = await db.insert(users).values({
      email, fullName: label, phone: nextTestPhone(), passwordHash, emailVerifiedAt: new Date(), roleCode: 'USER',
    }).returning({ id: users.id });
    assert(user);
    await db.insert(subscriptions).values({ userId: user.id, planCode: 'FREE', startsAt: new Date() });
    const login = await sessions.signIn(email, password, '192.0.2.1');
    assert('accessToken' in login);
    return login.accessToken;
  }

  let failDelivery = false;
  let deliveries = 0;
  let delivered: { replyTo?: string; text: string } | undefined;
  async function startApi() {
    const router = createContactRouter({
      allowedOrigins: [origin], from: 'sender@example.test', to: 'support@example.test',
      transport: { async send(message) { deliveries++; if (failDelivery) throw new Error('Provider failure'); delivered = message; } },
      history: { db, sessions, onStatusUpdateFailure: () => assert.fail('Could not update status') },
      onDeliveryFailure: () => {},
    });
    const app = createApp({ logger: pino({ level: 'silent' }), checkDatabase: () => pool.query('SELECT 1'), contactRouter: router });
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    return 'http://127.0.0.1:' + address.port + '/api/v1/contact';
  }

  let base = await startApi();
  const owner = await account('support-owner');
  const other = await account('support-other');
  const input = {
    name: 'Visitor', email: 'reply@example.test', category: 'GENERAL',
    subject: 'Help with my account', message: 'I need help with my account.', source: 'in-app',
  };

  function request(path: string, token?: string, payload?: object) {
    const headers = new Headers({ Origin: origin, 'X-Snyper-Request': '1' });
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (payload) headers.set('Content-Type', 'application/json');
    return fetch(base + path, { headers, method: payload ? 'POST' : 'GET', ...(payload ? { body: JSON.stringify(payload) } : {}) });
  }

  assert.equal((await request('/requests')).status, 401);
  assert.equal((await request('/requests', undefined, input)).status, 401);
  assert.equal((await request('/requests', owner, { ...input, userId: 'untrusted' })).status, 400);
  assert.equal(deliveries, 0);
  assert.equal((await request('', undefined, { ...input, source: 'public' })).status, 202);
  assert.equal(delivered?.replyTo, input.email);
  assert.deepEqual(await (await request('/requests', owner)).json(), { items: [], hasMore: false });

  const sent = await request('/requests', owner, input);
  assert.equal(sent.status, 202);
  assert.equal(delivered?.replyTo, 'support-owner@example.test');
  assert.match(delivered?.text ?? '', /^Name: support-owner\nEmail: support-owner@example\.test\n/);
  const { id } = await sent.json() as { id: string };
  base = await startApi();
  const history = await (await request('/requests', owner)).json();
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].id, id);
  assert.equal(history.items[0].message, input.message);
  assert.ok(history.items[0].sentAt);
  assert.equal('email' in history.items[0], false);
  assert.deepEqual(await (await request('/requests', other)).json(), { items: [], hasMore: false });

  failDelivery = true;
  assert.equal((await request('/requests', owner, {
    category: input.category, subject: 'Unconfirmed send', message: input.message, source: input.source,
  })).status, 502);
  const afterFailure = await (await request('/requests', owner)).json();
  assert.equal(afterFailure.items.length, 2);
  assert.equal(afterFailure.items[0].sentAt, null);
  assert.equal(deliveries, 3);
});
