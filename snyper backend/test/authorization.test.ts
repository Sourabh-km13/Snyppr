import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { and, eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { requireRole, requireSession } from '../src/modules/auth/auth.middleware.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { requireFeature } from '../src/modules/entitlements/entitlement.middleware.ts';
import { features } from '../src/db/schemas/features.schema.ts';
import { planFeatures } from '../src/db/schemas/plan-features.schema.ts';
import { createUsersRouter } from '../src/modules/users/users.routes.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const logger = pino({ level: 'silent' });
const password = 'Authorization fixture 12';
const planCodes = ['FREE', 'STANDARD', 'PREMIUM'] as const;
type PlanCode = (typeof planCodes)[number];
type TestAccount = Awaited<ReturnType<typeof createAccount>>;

async function createAccount(label: string, roleCode: 'USER' | 'ADMIN' = 'USER') {
  const [account] = await db.insert(users).values({
    email: `${label}@example.test`, fullName: label, phone: nextTestPhone(), roleCode,
    passwordHash: await hashPassword(password), emailVerifiedAt: new Date(),
  }).returning({ id: users.id, email: users.email, phone: users.phone });
  assert.ok(account);
  return account;
}

async function grant(account: TestAccount, planCode: PlanCode, startsAt: Date, endsAt: Date | null) {
  await db.insert(subscriptions).values({
    userId: account.id, planCode, startsAt, endsAt, scheduledEndsAt: planCode === 'FREE' ? null : endsAt,
  });
}

async function listen(t: TestContext, featureKeys: readonly string[]) {
  let time = Date.now();
  const sessions = createSessionService({
    db, accessSecret: Buffer.alloc(32, 29), rateSecret: Buffer.alloc(32, 37),
    issuer: 'https://app.example.test', clock: () => new Date(time), adminPolicy: { development: true },
  });
  const authenticate = requireSession(sessions);
  const router = createUsersRouter(db, sessions);
  // These endpoints exist only in the test app to exercise the production guards.
  router.get('/admin-check', authenticate, requireRole('ADMIN'), (_req, res) => { res.status(204).end(); });
  router.get('/role-without-session', requireRole('ADMIN'), (_req, res) => { res.status(204).end(); });
  router.get('/feature-without-session', requireFeature(db, featureKeys[0] ?? 'missing'), (_req, res) => { res.status(204).end(); });
  for (const key of featureKeys) {
    router.get(`/feature/${key}`, authenticate, requireFeature(db, key), (_req, res) => { res.status(204).end(); });
  }
  const app = createApp({ logger, usersRouter: router, checkDatabase: () => pool.query('SELECT 1') });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (path: string, token?: string) => fetch(`http://127.0.0.1:${address.port}/api/v1/users${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const signIn = async (account: TestAccount) => {
    const result = await sessions.signIn(account.email, password, '192.0.2.1');
    assert.ok('accessToken' in result);
    return result.accessToken;
  };
  return { get, signIn, expireAccess() { time += 15 * 60_000; } };
}

test('migration and repeated seed register the feature catalog and guards fail closed', async (t) => {
  assert.deepEqual((await db.select().from(features)).map(feature => feature.key).sort(),
    ['ONE_ON_ONE_CONSULTATION', 'ai_copilot', 'economic_calendar', 'market_news', 'telegram_setup_alerts']);
  assert.deepEqual(await db.select().from(planFeatures).where(eq(planFeatures.featureKey, 'telegram_setup_alerts')).orderBy(planFeatures.planCode),
    ['FREE', 'PREMIUM', 'STANDARD'].map(planCode => ({ planCode, featureKey: 'telegram_setup_alerts', enabled: planCode === 'PREMIUM' })));
  for (const featureKey of ['ai_copilot', 'economic_calendar', 'market_news']) {
    assert.deepEqual(await db.select().from(planFeatures).where(eq(planFeatures.featureKey, featureKey)).orderBy(planFeatures.planCode),
      [...planCodes].sort().map((planCode) => ({ planCode, featureKey, enabled: true })));
  }
  const { get, signIn } = await listen(t, ['unknown-feature']);
  const admin = await createAccount('empty-catalog-admin', 'ADMIN');
  const access = await signIn(admin);
  assert.equal((await get('/admin-check')).status, 401);
  assert.equal((await get('/feature/unknown-feature')).status, 401);
  assert.equal((await get('/role-without-session', access)).status, 401);
  assert.equal((await get('/feature-without-session', access)).status, 401);
  const denied = await get('/feature/unknown-feature', access);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, 'FEATURE_FORBIDDEN');
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, admin.id));
});

test('feature mappings require registered plans and features and one row per pair', async () => {
  await db.insert(features).values({ key: 'fixture-constraints' });
  const mapping = { planCode: 'FREE', featureKey: 'fixture-constraints', enabled: false };
  const pgError = (code: string) => (error: unknown) => error instanceof Error
    && (error.cause as { code?: string } | undefined)?.code === code;
  await db.insert(planFeatures).values(mapping);
  await assert.rejects(db.insert(planFeatures).values({ ...mapping, enabled: true }), pgError('23505'));
  await assert.rejects(db.insert(planFeatures).values({ ...mapping, planCode: 'UNKNOWN' }), pgError('23503'));
  await assert.rejects(db.insert(planFeatures).values({ ...mapping, featureKey: 'unregistered' }), pgError('23503'));
});

test('role checks use the current account role and me is scoped to the session owner', async (t) => {
  const { get, signIn, expireAccess } = await listen(t, []);
  const admin = await createAccount('role-admin', 'ADMIN');
  const premium = await createAccount('role-premium');
  await grant(premium, 'PREMIUM', new Date(Date.now() - 60_000), new Date(Date.now() + 60_000));
  const [adminAccess, paidAccess] = await Promise.all([signIn(admin), signIn(premium)]);
  assert.equal((await get('/admin-check', adminAccess)).status, 204);
  assert.equal((await get('/admin-check', paidAccess)).status, 403);

  const me = await get(`/me?userId=${admin.id}`, paidAccess);
  assert.deepEqual(await me.json(), { ...premium, fullName: 'role-premium', role: 'USER', plan: 'PREMIUM' });
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, admin.id));
  assert.equal((await get('/admin-check', adminAccess)).status, 401);
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, premium.id));
  assert.equal((await get('/admin-check', paidAccess)).status, 401);
  const promotedAccess = await signIn(premium);
  assert.equal((await get('/admin-check', promotedAccess)).status, 204);

  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, premium.id));
  assert.equal((await get('/admin-check', promotedAccess)).status, 401);
  assert.equal((await get('/me', promotedAccess)).status, 401);
  await db.update(users).set({ status: 'ACTIVE' }).where(eq(users.id, premium.id));
  assert.equal((await get('/admin-check', promotedAccess)).status, 401);
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, premium.id));
  expireAccess();
  assert.equal((await get('/me', adminAccess)).status, 401);
});

test('feature checks use explicit mappings for every plan and deny any missing or disabled mapping', async (t) => {
  const keys = ['fixture-free', 'fixture-standard', 'fixture-premium', 'fixture-unmapped'] as const;
  await db.insert(features).values(keys.map((key) => ({ key })));
  await db.insert(planFeatures).values(keys.slice(0, 3).flatMap((featureKey, index) =>
    planCodes.map((planCode, planIndex) => ({ featureKey, planCode, enabled: index === planIndex }))));
  const { get, signIn } = await listen(t, keys);
  const startsAt = new Date(Date.now() - 60_000);
  const endsAt = new Date(Date.now() + 60_000);

  for (const [planIndex, planCode] of planCodes.entries()) {
    const account = await createAccount('matrix-' + planCode.toLowerCase());
    await grant(account, planCode, startsAt, planCode === 'FREE' ? null : endsAt);
    const access = await signIn(account);
    for (const [featureIndex, key] of keys.entries()) {
      const result = await get('/feature/' + key, access);
      assert.equal(result.status, planIndex === featureIndex ? 204 : 403, `${planCode} and ${key}`);
    }
  }

  const admin = await createAccount('feature-admin', 'ADMIN');
  const adminAccess = await signIn(admin);
  for (const key of keys) assert.equal((await get('/feature/' + key, adminAccess)).status, 204, key);
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, admin.id));
  assert.equal((await get('/feature/fixture-premium', adminAccess)).status, 401);

  const premium = await createAccount('mapping-update');
  await grant(premium, 'PREMIUM', startsAt, endsAt);
  const access = await signIn(premium);
  assert.equal((await get('/feature/fixture-premium', access)).status, 204);
  await db.update(planFeatures).set({ enabled: false }).where(and(
    eq(planFeatures.planCode, 'PREMIUM'), eq(planFeatures.featureKey, 'fixture-premium'),
  ));
  assert.equal((await get('/feature/fixture-premium', access)).status, 403);
});

test('expiry, future grants, and immediate revocation resolve to FREE for both account and feature routes', async (t) => {
  const paidKey = 'fixture-paid-access';
  const freeKey = 'fixture-free-access';
  await db.insert(features).values([{ key: paidKey }, { key: freeKey }]);
  await db.insert(planFeatures).values(planCodes.flatMap((planCode) => [
    { planCode, featureKey: paidKey, enabled: planCode !== 'FREE' },
    { planCode, featureKey: freeKey, enabled: planCode === 'FREE' },
  ]));
  const { get, signIn } = await listen(t, [paidKey, freeKey]);
  const now = Date.now();

  async function expectFree(access: string) {
    assert.equal((await (await get('/me', access)).json()).plan, 'FREE');
    assert.equal((await get('/feature/' + paidKey, access)).status, 403);
    assert.equal((await get('/feature/' + freeKey, access)).status, 204);
  }

  const expired = await createAccount('plan-expired');
  await grant(expired, 'STANDARD', new Date(now - 120_000), new Date(now - 60_000));
  await expectFree(await signIn(expired));
  const future = await createAccount('plan-future');
  await grant(future, 'PREMIUM', new Date(now + 60_000), new Date(now + 120_000));
  await expectFree(await signIn(future));

  const revoked = await createAccount('plan-revoked');
  await grant(revoked, 'PREMIUM', new Date(now - 60_000), new Date(now + 120_000));
  const access = await signIn(revoked);
  assert.equal((await get('/feature/' + paidKey, access)).status, 204);
  assert.equal((await get('/feature/' + freeKey, access)).status, 403);
  await db.update(subscriptions).set({ endsAt: sql`statement_timestamp()`, terminationReason: 'revoked in test' })
    .where(eq(subscriptions.userId, revoked.id));
  await expectFree(access);
  const [history] = await db.select().from(subscriptions).where(eq(subscriptions.userId, revoked.id));
  assert.equal(history?.planCode, 'PREMIUM');
  assert.equal(history?.scheduledEndsAt?.getTime(), now + 120_000);
});
