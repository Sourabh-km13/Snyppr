import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { plans } from '../src/db/schemas/plans.schema.ts';
import { roles } from '../src/db/schemas/roles.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { seedCatalogs } from '../src/db/seeds/catalog.seed.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db } = useTestDatabase();

function fixtureUser(email: string) {
  return {
    email,
    fullName: 'Integration Test',
    phone: '+919876543210',
    passwordHash: 'unusable-integration-fixture',
    emailVerifiedAt: new Date(),
  };
}

function violates(constraint: string) {
  return (error: unknown) => error instanceof Error
    && (error.cause as { constraint?: string } | undefined)?.constraint === constraint;
}

test('fresh migrations and repeated seeds yield the exact role and plan catalogs', async () => {
  const actualRoles = await db.select({ code: roles.code }).from(roles).orderBy(roles.code);
  const actualPlans = await db.select({ code: plans.code }).from(plans).orderBy(plans.code);
  assert.deepEqual(actualRoles.map(({ code }) => code), ['ADMIN', 'USER']);
  assert.deepEqual(actualPlans.map(({ code }) => code), ['FREE', 'PREMIUM', 'STANDARD']);
  assert.deepEqual(await db.select().from(users), []);
});

test('seeding preserves existing catalog values', async () => {
  await db.update(plans).set({ name: 'Free plan' }).where(eq(plans.code, 'FREE'));
  await seedCatalogs(db);
  const [free] = await db.select().from(plans).where(eq(plans.code, 'FREE'));
  assert.equal(free?.name, 'Free plan');
});

test('enforces unique canonical email and allows the same phone on multiple accounts', async () => {
  const first = fixtureUser('first@example.test');
  const second = fixtureUser('second@example.test');
  const accounts = await db.insert(users).values([first, second]).returning();
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0]?.phone, accounts[1]?.phone);
  assert.equal(accounts[0]?.roleCode, 'USER');
  await assert.rejects(db.insert(users).values(first), violates('users_email_unique'));
  await assert.rejects(
    db.insert(users).values(fixtureUser('FIRST@example.test')),
    violates('users_email_canonical'),
  );
});

test('requires paid expiry and disallows overlapping grants while allowing adjacent terms', async () => {
  const [user] = await db.insert(users).values(fixtureUser('grants@example.test')).returning();
  assert.ok(user);
  const startsAt = new Date('2026-01-01T00:00:00Z');
  const renewsAt = new Date('2026-02-01T00:00:00Z');
  const expiresAt = new Date('2026-03-01T00:00:00Z');
  const base = { userId: user.id, planCode: 'STANDARD', startsAt };

  await assert.rejects(db.insert(subscriptions).values(base), violates('subscriptions_plan_validity'));
  await db.insert(subscriptions).values({ userId: user.id, planCode: 'FREE', startsAt });
  await assert.rejects(
    db.insert(subscriptions).values({ ...base, endsAt: renewsAt, scheduledEndsAt: renewsAt }),
    violates('subscriptions_no_overlap'),
  );

  await db.transaction(async (tx) => {
    await tx.update(subscriptions).set({ endsAt: renewsAt }).where(eq(subscriptions.userId, user.id));
    await tx.insert(subscriptions).values({
      ...base, startsAt: renewsAt, endsAt: expiresAt, scheduledEndsAt: expiresAt,
    });
  });
  assert.equal((await db.select().from(subscriptions).where(eq(subscriptions.userId, user.id))).length, 2);
});

test('only one of two concurrent overlapping grants is accepted', async () => {
  const [user] = await db.insert(users).values(fixtureUser('race@example.test')).returning();
  assert.ok(user);
  const startsAt = new Date('2026-01-01T00:00:00Z');
  const endsAt = new Date('2026-02-01T00:00:00Z');
  const grant = { userId: user.id, startsAt, endsAt, scheduledEndsAt: endsAt };
  const results = await Promise.allSettled([
    db.insert(subscriptions).values({ ...grant, planCode: 'STANDARD' }).execute(),
    db.insert(subscriptions).values({ ...grant, planCode: 'PREMIUM' }).execute(),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.ok(violates('subscriptions_no_overlap')(rejected?.reason));
});
