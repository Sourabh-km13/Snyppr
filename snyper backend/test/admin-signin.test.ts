import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { activityEvents } from '../src/db/schemas/activity-events.schema.ts';
import { sessions } from '../src/db/schemas/sessions.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createAdminRouter } from '../src/modules/admin/admin.routes.ts';
import { createAuthRouter } from '../src/modules/auth/auth.routes.ts';
import { createAuthService } from '../src/modules/auth/services/auth.service.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { readAdminPolicy } from '../src/modules/auth/services/admin-session.config.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { createSetupRouter } from '../src/modules/trade-setups/setup.routes.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const origin = 'https://app.example.test';
const password = 'Disposable admin test password';
const runCommand = promisify(execFile);
const provisionCommand = fileURLToPath(new URL('../src/modules/admin/provision-admin.ts', import.meta.url));

test('the locally provisioned admin signs in with email and password and retains the hosted session limits', async t => {
  const adminEmail = 'verified-admin@example.test';
  const userEmail = 'ordinary-account@example.test';
  const env = {
    ADMIN_OPERATOR_DATABASE_URL: pool.options.connectionString, ADMIN_EMAIL: adminEmail, ADMIN_FULL_NAME: 'Fixture Admin',
    ADMIN_PHONE: '9000000001', ADMIN_INITIAL_PASSWORD: password, ADMIN_IDENTITY_CONFIRMED: 'true',
  };
  await assert.rejects(runCommand(process.execPath, [provisionCommand, '--create'], {
    env: { ...env, ADMIN_IDENTITY_CONFIRMED: 'false' }, timeout: 20_000,
  }), { code: 1 });
  assert.deepEqual(await db.select().from(users), []);

  const { stdout } = await runCommand(process.execPath, [provisionCommand, '--create'], { env, timeout: 20_000 });
  const [created] = await db.select().from(users).where(eq(users.email, adminEmail));
  assert.ok(created);
  const admin = created.id;
  assert.equal(stdout.trim(), `Administrator created. ADMIN_ACCOUNT_ID=${admin}`);
  assert.equal(created.roleCode, 'ADMIN');
  assert.equal(created.status, 'ACTIVE');
  assert.equal(created.phone, '+919000000001');
  assert.ok(created.emailVerifiedAt);
  assert.deepEqual(await db.select({ plan: subscriptions.planCode }).from(subscriptions).where(eq(subscriptions.userId, admin)), [{ plan: 'FREE' }]);
  assert.deepEqual(await db.select().from(sessions).where(eq(sessions.userId, admin)), []);

  const [customerAccount] = await db.insert(users).values({
    email: userEmail, fullName: 'Fixture Customer', phone: '+919000000002', passwordHash: await hashPassword(password), emailVerifiedAt: new Date(),
  }).returning({ id: users.id });
  assert.ok(customerAccount);
  await assert.rejects(runCommand(process.execPath, [provisionCommand, '--create'], {
    env: { ...env, ADMIN_EMAIL: 'another-admin@example.test' }, timeout: 20_000,
  }), { code: 1 });
  assert.equal((await db.select().from(users)).length, 2);

  let now = Date.now();
  const [paid] = await db.insert(subscriptions).values({ userId: customerAccount.id, planCode: 'PREMIUM', startsAt: new Date(now - 60_000),
    endsAt: new Date(now + 600_000), scheduledEndsAt: new Date(now + 600_000) }).returning({ id: subscriptions.id });
  assert.ok(paid);
  const dependencies = { db, accessSecret: Buffer.alloc(32, 52), rateSecret: Buffer.alloc(32, 33), issuer: origin, clock: () => new Date(now) };
  const configured = readAdminPolicy({ NODE_ENV: 'production', ADMIN_ACCOUNT_ID: admin }, origin, false);
  const service = createSessionService({ ...dependencies, adminPolicy: configured });
  await assert.rejects(service.signIn(adminEmail, 'Incorrect password', '192.0.2.5'), { code: 'INVALID_CREDENTIALS' });
  const local = createSessionService({ ...dependencies, adminPolicy: { development: true } });
  const old = await local.signIn(adminEmail, password, '192.0.2.5');
  assert.ok('accessToken' in old);
  const disabled = createSessionService(dependencies);
  await assert.rejects(disabled.signIn(adminEmail, password, '192.0.2.5'), { code: 'INVALID_CREDENTIALS' });
  const mismatched = createSessionService({ ...dependencies, adminPolicy: { userId: randomUUID() } });
  await assert.rejects(mismatched.signIn(adminEmail, password, '192.0.2.5'), { code: 'INVALID_CREDENTIALS' });
  const customer = await service.signIn(userEmail, password, '192.0.2.6');
  assert.ok('accessToken' in customer);
  const logger = pino({ level: 'silent' });
  const auth = createAuthService({ db, logger, clock: dependencies.clock, secret: dependencies.rateSecret, sessions: service,
    mailer: { async send() { throw new Error('Admin sign-in must not send email'); } } });
  const app = createApp({ logger, checkDatabase: async () => {}, setupRouter: createSetupRouter(db, service),
    adminRouter: configured ? createAdminRouter(db, service) : undefined,
    authRouter: createAuthRouter(auth, service, { allowedOrigins: [origin], secureCookies: true }) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  function request(path: string, token?: string, body?: Record<string, string>) {
    return fetch(baseUrl + path, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json', 'X-Role': 'ADMIN' },
    });
  }
  for (const [path, body] of [
    ['/setups/admin/pairs/BTCUSDT', undefined],
    ['/setups/admin/publish', { role: 'ADMIN' }],
    ['/setups/admin/' + randomUUID() + '/manage', { role: 'ADMIN' }],
    ['/admin/dashboard', undefined],
    ['/admin/users', undefined],
    [`/admin/subscriptions?userId=${customerAccount.id}`, undefined],
    [`/admin/activity?userId=${customerAccount.id}`, undefined],
    [`/admin/subscriptions/${paid.id}/revoke`, { reason: 'Hosted admin test' }],
  ] as const) {
    assert.equal((await request(path, undefined, body)).status, 401);
    assert.equal((await request(path, customer.accessToken, body)).status, 403);
    assert.equal((await request(path, old.accessToken, body)).status, 401);
  }

  const signin = `${baseUrl}/auth/signin`;
  const response = await fetch(signin, { method: 'POST', body: JSON.stringify({ email: adminEmail, password }),
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Snyper-Request': '1' } });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(Object.keys(result).sort(), ['accessToken', 'expiresIn']);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  assert.ok(cookie.includes('HttpOnly') && cookie.includes('Secure'));
  const refreshToken = cookie.match(/^__Host-snyper_refresh=([^;]+)/)?.[1];
  assert.ok(refreshToken);
  assert.equal((await request('/setups/admin/pairs/BTCUSDT', result.accessToken)).status, 200);
  const accounts = await request('/admin/users?plan=PREMIUM', result.accessToken);
  assert.equal(accounts.status, 200);
  assert.equal(accounts.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await accounts.json()).items.map((item: { id: string }) => item.id), [customerAccount.id]);
  const revoke = await request(`/admin/subscriptions/${paid.id}/revoke`, result.accessToken, { reason: 'Hosted admin test' });
  assert.equal(revoke.status, 204);
  const history = await request(`/admin/activity?userId=${customerAccount.id}`, result.accessToken);
  assert.equal(history.status, 200);
  assert.ok((await history.json()).items.some((item: { kind: string }) => item.kind === 'PAID_PLAN_REVOKED'));
  assert.ok((await db.select().from(activityEvents).where(eq(activityEvents.subjectUserId, admin)))
    .some(event => event.kind === 'ADMIN_SIGNED_IN'));
  assert.equal((await fetch(`${signin}/admin`, { method: 'POST' })).status, 404);
  const resumed = await service.refresh(refreshToken);
  now += 30 * 60_000;
  await assert.rejects(service.refresh(resumed.refreshToken), { code: 'SESSION_EXPIRED' });
  assert.equal((await request('/admin/users', resumed.accessToken)).status, 401);
});
