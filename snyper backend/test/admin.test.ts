import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { decodeJwt } from 'jose';
import { pino } from 'pino';
import { purgeActivity } from '../src/modules/activity/activity-retention.service.ts';
import { activityEvents } from '../src/db/schemas/activity-events.schema.ts';
import { createAdminRouter } from '../src/modules/admin/admin.routes.ts';
import { createApp } from '../src/app.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { createAuthRouter } from '../src/modules/auth/auth.routes.ts';
import { createAuthService } from '../src/modules/auth/services/auth.service.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { developmentAdmin, seedDevelopmentAdmin } from '../src/db/seeds/development.seed.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createUsersRouter } from '../src/modules/users/users.routes.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const logger = pino({ level: 'silent' });
const origin = 'http://127.0.0.1:4000';
const userPassword = 'Customer test password 26';

async function listen(t: TestContext, enableAdmin = true) {
  const sent: string[] = [];
  const rateSecret = Buffer.alloc(32, 51);
  const sessions = createSessionService({ db, rateSecret, accessSecret: Buffer.alloc(32, 52), issuer: origin, adminPolicy: { development: true } });
  const auth = createAuthService({ db, logger, secret: rateSecret, sessions, mailer: { async send({ code }) { sent.push(code); } } });
  const app = createApp({
    logger, checkDatabase: () => pool.query('select 1'),
    authRouter: createAuthRouter(auth, sessions, { allowedOrigins: [origin], secureCookies: false }),
    usersRouter: createUsersRouter(db, sessions), adminRouter: enableAdmin ? createAdminRouter(db, sessions, [origin]) : undefined,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const url = `http://127.0.0.1:${address.port}/api/v1`;
  const get = (path: string, access?: string) => fetch(url + path, { headers: access ? { Authorization: `Bearer ${access}` } : {} });
  const post = (path: string, data: object, access?: string, cookie?: string) => fetch(url + path, {
    method: 'POST', body: JSON.stringify(data), headers: {
      'Content-Type': 'application/json', Origin: origin, 'X-Snyper-Request': '1',
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  const signIn = async (email = developmentAdmin.email, password = developmentAdmin.password) => {
    const response = await post('/auth/signin', { email, password });
    assert.equal(response.status, 200);
    return (await response.json()).accessToken as string;
  };
  return { get, post, signIn, sent };
}

async function fixtureUser(label: string) {
  const [account] = await db.insert(users).values({
    email: label + '@example.test', fullName: label, phone: nextTestPhone(),
    passwordHash: await hashPassword(userPassword), emailVerifiedAt: new Date(),
  }).returning({ id: users.id, email: users.email, phone: users.phone });
  assert.ok(account);
  return account;
}

async function fixtureSubscription(userId: string, planCode: 'FREE' | 'STANDARD' | 'PREMIUM', startsAt: Date, endsAt: Date | null) {
  const [grant] = await db.insert(subscriptions).values({
    userId, planCode, startsAt, endsAt, scheduledEndsAt: planCode === 'FREE' ? null : endsAt,
  }).returning({ id: subscriptions.id });
  assert.ok(grant);
  return grant.id;
}

test('the development admin is created directly once and signs in through ordinary auth', async (t) => {
  await seedDevelopmentAdmin(db);
  await seedDevelopmentAdmin(db);
  const accounts = await db.select().from(users).where(eq(users.email, developmentAdmin.email));
  assert.equal(accounts.length, 1);
  const admin = accounts[0]!;
  assert.equal(admin.roleCode, 'ADMIN');
  assert.match(admin.passwordHash, /^\$argon2id\$/);
  assert.equal((await db.select().from(subscriptions).where(eq(subscriptions.userId, admin.id))).length, 1);
  const { get, post, signIn } = await listen(t);
  const access = await signIn();
  assert.equal((await get('/admin/dashboard', access)).status, 200);
  assert.equal((await post('/auth/admin-signup', { email: developmentAdmin.email })).status, 404);
  const disabled = await listen(t, false);
  assert.equal((await disabled.get('/admin/dashboard', access)).status, 404);
});

test('admin reads enforce the live ADMIN role, paginate, and minimize account fields', async (t) => {
  const { get, signIn } = await listen(t);
  const paid = await fixtureUser('admin-reads-paid');
  const suspended = await fixtureUser('admin-reads-suspended');
  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, suspended.id));
  await fixtureSubscription(paid.id, 'STANDARD', new Date(Date.now() - 60_000), new Date(Date.now() + 60_000));
  const paidAccess = await signIn(paid.email, userPassword);
  for (const path of ['/admin/users', '/admin/subscriptions', '/admin/activity']) {
    assert.equal((await get(path)).status, 401);
    assert.equal((await get(path, paidAccess)).status, 403);
  }
  const access = await signIn();
  const dashboard = await get('/admin/dashboard', access);
  assert.equal(dashboard.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await dashboard.json(), {
    users: { total: 3, active: 2, suspended: 1 }, subscriptions: { FREE: 2, STANDARD: 1, PREMIUM: 0 },
  });
  const response = await get('/admin/users?page=1&limit=1', access);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const first = await response.json();
  const second = await (await get('/admin/users?page=2&limit=1', access)).json();
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 1);
  assert.notEqual(first.items[0].id, second.items[0].id);
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['createdAt', 'email', 'fullName', 'id', 'phone', 'plan', 'role', 'status']);
  const paidAccount = [first.items[0], second.items[0]].find((item) => item.id === paid.id);
  assert.equal(paidAccount?.phone, paid.phone);
  const subscriptionResponse = await get('/admin/subscriptions?limit=1', access);
  assert.equal(subscriptionResponse.headers.get('cache-control'), 'no-store');
  const { items: grants } = await subscriptionResponse.json();
  assert.equal(grants.length, 1);
  assert.equal(grants[0].userId, paid.id);
  assert.deepEqual(grants[0].user, { fullName: 'admin-reads-paid', email: paid.email, phone: paid.phone });
  const nameMatches = await (await get('/admin/users?search=ADMIN-READS&plan=STANDARD', access)).json();
  assert.deepEqual(nameMatches.items.map((item: { id: string }) => item.id), [paid.id]);
  const emailMatches = await (await get(`/admin/users?search=${encodeURIComponent(paid.email.toUpperCase())}`, access)).json();
  assert.deepEqual(emailMatches.items.map((item: { id: string }) => item.id), [paid.id]);
  const freeMatches = await (await get('/admin/users?search=admin-reads&plan=FREE', access)).json();
  assert.deepEqual(freeMatches.items.map((item: { id: string }) => item.id), [suspended.id]);
  const literal = await (await get('/admin/users?search=admin%25reads', access)).json();
  assert.deepEqual(literal.items, []);
  const scopedGrants = await (await get(`/admin/subscriptions?userId=${paid.id}`, access)).json();
  assert.deepEqual(scopedGrants.items.map((item: { userId: string }) => item.userId), [paid.id]);
  assert.equal((await get('/admin/users?plan=ADMIN', access)).status, 400);
  assert.equal((await get('/admin/users?search=a&search=b', access)).status, 400);
  assert.equal((await get('/admin/subscriptions?userId=invalid', access)).status, 400);
  assert.equal((await get(`/admin/activity?userId=${paid.id}`, paidAccess)).status, 403);
  assert.equal((await get('/admin/activity?limit=101', access)).status, 400);
  assert.equal((await get('/admin/users?page=1&page=2', access)).status, 400);
  await assert.rejects(db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, paid.id)),
    (error: unknown) => (error as { cause?: { code?: string } }).cause?.code === '23505');
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.email, developmentAdmin.email));
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, paid.id));
  assert.equal((await get('/admin/users', paidAccess)).status, 401);
  const promoted = await signIn(paid.email, userPassword);
  assert.equal((await get('/admin/users', promoted)).status, 200);
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, paid.id));
  assert.equal((await get('/admin/users', promoted)).status, 401);
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.email, developmentAdmin.email));
});

test('concurrent paid revocations commit one audit event and remove access immediately', async (t) => {
  const { get, post, signIn } = await listen(t);
  const paid = await fixtureUser('revoke-paid');
  const now = Date.now();
  const id = await fixtureSubscription(paid.id, 'PREMIUM', new Date(now - 60_000), new Date(now + 60_000));
  const path = `/admin/subscriptions/${id}/revoke`;
  const paidAccess = await signIn(paid.email, userPassword);
  const access = await signIn();
  const reason = 'Requested by customer';
  assert.equal((await post(path, { reason }, paidAccess)).status, 403);
  assert.equal((await post(path, { reason: '  ' }, access)).status, 400);
  assert.equal((await post(path, { reason, actorUserId: paid.id }, access)).status, 400);
  assert.equal((await (await get('/users/me', paidAccess)).json()).plan, 'PREMIUM');
  await pool.query("alter table activity_events add constraint fixture_audit_failure check (kind <> 'PAID_PLAN_REVOKED')");
  try {
    assert.equal((await post(path, { reason }, access)).status, 500);
    assert.equal((await (await get('/users/me', paidAccess)).json()).plan, 'PREMIUM');
  } finally {
    await pool.query('alter table activity_events drop constraint fixture_audit_failure');
  }
  const concurrent = await Promise.all([post(path, { reason }, access), post(path, { reason }, access)]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [204, 409]);
  assert.equal((await (await get('/users/me', paidAccess)).json()).plan, 'FREE');
  const [closed] = await db.select().from(subscriptions).where(eq(subscriptions.id, id));
  assert.equal(closed?.scheduledEndsAt?.getTime(), now + 60_000);
  assert.equal(closed?.terminationReason, reason);
  const events = await db.select().from(activityEvents).where(and(
    eq(activityEvents.kind, 'PAID_PLAN_REVOKED'), eq(activityEvents.subscriptionId, id),
  ));
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.email, developmentAdmin.email));
  assert.equal(events.length, 1);
  assert.equal(events[0]?.actorUserId, admin?.id);
  assert.equal(events[0]?.subjectUserId, paid.id);
  assert.deepEqual(events[0]?.details, { plan: 'PREMIUM', reason });
  assert.equal(events[0]?.occurredAt.getTime(), closed?.endsAt?.getTime());
  const { items } = await (await get('/admin/activity', access)).json();
  const revocation = items.find((item: { id: string }) => item.id === events[0]?.id);
  assert.deepEqual(revocation?.actor, { fullName: 'Snyper Development Admin', email: developmentAdmin.email });
  assert.deepEqual(revocation?.subject, { fullName: 'revoke-paid', email: paid.email, phone: paid.phone });
  const freeId = await fixtureSubscription(paid.id, 'FREE', new Date(now + 60_000), null);
  assert.equal((await post(`/admin/subscriptions/${freeId}/revoke`, { reason }, access)).status, 409);
  assert.equal((await post('/admin/subscriptions/16c836d8-0013-4ee8-b865-168cfc858bc4/revoke', { reason }, access)).status, 404);
});

test('admin session controls identify the caller, require origin, and revoke only the selected admin sessions', async t => {
  const { get, post, signIn } = await listen(t);
  const acting = await signIn();
  const other = await signIn();
  const last = await signIn();
  const customer = await fixtureUser('session-admin-customer');
  const customerAccess = await signIn(customer.email, userPassword);
  const selectedId = String(decodeJwt(other).sid);
  const actorId = String(decodeJwt(acting).sid);
  const foreignId = String(decodeJwt(customerAccess).sid);
  assert.equal((await get('/admin/sessions', customerAccess)).status, 403);
  const list = await get('/admin/sessions?limit=2', acting);
  assert.equal(list.headers.get('cache-control'), 'no-store');
  const rows = await list.json();
  assert.equal(rows.hasMore, true);
  assert.equal(rows.items[0].id, actorId);
  assert.equal(rows.items[0].current, true);
  assert.equal(rows.items[1].current, false);
  assert.equal(rows.items[0].country, null);
  assert.ok(rows.items[0].lastActiveAt);
  assert.equal((await fetch(new URL('/api/v1/admin/sessions/revoke-others', list.url), {
    method: 'POST', headers: { Authorization: 'Bearer ' + acting },
  })).status, 403);
  assert.equal((await post('/admin/sessions/' + foreignId + '/revoke', {}, acting)).status, 404);
  assert.equal((await post('/admin/sessions/' + actorId + '/revoke', {}, acting)).status, 409);
  for (let retry = 0; retry < 2; retry++) {
    assert.equal((await post('/admin/sessions/' + selectedId + '/revoke', {}, acting)).status, 204);
  }
  assert.equal((await get('/admin/sessions', other)).status, 401);
  assert.equal((await post('/admin/sessions/revoke-others', {}, acting)).status, 204);
  assert.equal((await get('/admin/sessions', last)).status, 401);
  assert.equal((await (await get('/admin/sessions', acting)).json()).items.length, 1);
  assert.equal((await get('/users/me', customerAccess)).status, 200);
  const events = await db.select().from(activityEvents).where(eq(activityEvents.kind, 'ADMIN_SESSION_REVOKED'));
  assert.equal(events.length, 1);
});

test('activity records account, reset and direct database changes and retains only 90 days', async (t) => {
  const { get, post, signIn, sent } = await listen(t);
  const subject = await fixtureUser('activity-audit');
  const access = await signIn();
  assert.equal((await post('/auth/forgot-password', { email: developmentAdmin.email })).status, 202);
  assert.equal(sent.length, 0);
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.email, developmentAdmin.email));
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, subject.id));
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, subject.id));
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.email, developmentAdmin.email));
  const now = Date.now();
  const paidId = await fixtureSubscription(subject.id, 'PREMIUM', new Date(now - 120_000), new Date(now - 60_000));
  await fixtureSubscription(subject.id, 'STANDARD', new Date(now - 92 * 86_400_000), new Date(now - 91 * 86_400_000));
  assert.equal((await post('/auth/forgot-password', { email: subject.email })).status, 202);
  const recovery = await post('/auth/forgot-password/verify', { email: subject.email, code: sent[0] });
  assert.equal(recovery.status, 204);
  const cookie = recovery.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(cookie);
  assert.equal((await post('/auth/forgot-password/complete', { email: subject.email, newPassword: 'Changed fixture 12' }, undefined, cookie)).status, 204);

  const [old] = await db.insert(activityEvents).values({
    subjectUserId: subject.id, kind: 'PASSWORD_RESET', occurredAt: new Date(now - 91 * 86_400_000),
  }).returning({ id: activityEvents.id });
  assert.ok(old);
  assert.equal((await get('/admin/activity', access)).status, 401);
  const newAccess = await signIn();
  const response = await get('/admin/activity?limit=100', newAccess);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { items } = await response.json();
  const events = (items as Array<{ id: string; kind: string; subjectUserId: string; subscriptionId: string | null;
    databaseActor: string | null; actor: unknown; subject: unknown }>).filter(
    (item) => item.subjectUserId === subject.id,
  );
  const scoped = await (await get(`/admin/activity?userId=${subject.id}&limit=100`, newAccess)).json();
  assert.deepEqual(scoped.items, events);
  const found = new Set(events.map((item) => item.kind));
  assert.deepEqual(found, new Set(['ACCOUNT_CREATED', 'PASSWORD_RESET', 'ADMIN_ROLE_CHANGED', 'PAID_PLAN_ASSIGNED', 'PAID_PLAN_EXPIRED']));
  assert.ok(events.find((item) => item.kind === 'ADMIN_ROLE_CHANGED')?.databaseActor);
  const expirations = events.filter((item) => item.kind === 'PAID_PLAN_EXPIRED');
  assert.equal(expirations.length, 1);
  assert.equal(expirations[0]?.subscriptionId, paidId);
  assert.equal(expirations[0]?.actor, null);
  assert.deepEqual(expirations[0]?.subject, { fullName: 'activity-audit', email: subject.email, phone: subject.phone });
  assert.ok(events.every((item) => item.id !== old.id));
  await purgeActivity(db, new Date());
  assert.deepEqual(await db.select().from(activityEvents).where(eq(activityEvents.id, old.id)), []);
  assert.equal((await db.select().from(subscriptions).where(eq(subscriptions.userId, subject.id))).length, 2);
});
