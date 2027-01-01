import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { plans } from '../src/db/schemas/plans.schema.ts';
import { roles } from '../src/db/schemas/roles.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { seedCatalogs } from '../src/db/seeds/catalog.seed.ts';
import { createConsultationService } from '../src/modules/consultations/consultation.service.ts';
import { createConsultationEmail } from '../src/modules/consultations/consultation.email.ts';
import { consultations } from '../src/db/schemas/consultations.schema.ts';
import { findFeatureAccess } from '../src/modules/entitlements/entitlement.repository.ts';
import { consultationFeature } from '../src/modules/consultations/consultation.constants.ts';
import { listCalendarMeetings, readOwnedConsultation } from '../src/modules/consultations/consultation.repository.ts';
import { seedConsultationDemo } from '../src/db/seeds/consultation-demo.seed.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db } = useTestDatabase();

function fixtureUser(email: string) {
  return {
    email,
    fullName: 'Integration Test',
    phone: nextTestPhone(),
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

test('enforces unique canonical email and normalized phone across accounts', async () => {
  const first = fixtureUser('first@example.test');
  const second = fixtureUser('second@example.test');
  const accounts = await db.insert(users).values([first, second]).returning();
  assert.equal(accounts.length, 2);
  assert.notEqual(accounts[0]?.phone, accounts[1]?.phone);
  assert.equal(accounts[0]?.roleCode, 'USER');
  await assert.rejects(db.insert(users).values({ ...first, phone: nextTestPhone() }), violates('users_email_unique'));
  await assert.rejects(db.insert(users).values({ ...first, email: 'duplicate-phone@example.test' }), violates('users_phone_unique'));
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

test('consultation constraints and post-commit delivery hold on PostgreSQL', async () => {
  const [operator, owner, secondOwner] = await db.insert(users).values([
    fixtureUser('consultation-operator@example.test'), fixtureUser('consultation-owner@example.test'),
    fixtureUser('consultation-second-owner@example.test'),
  ]).returning();
  assert.ok(operator && owner && secondOwner);
  const subStart = new Date(Date.now() - 60_000);
  const subEnd = new Date(Date.now() + 24 * 60 * 60_000);
  await db.insert(subscriptions).values([
    { userId: owner.id, planCode: 'PREMIUM', startsAt: subStart, endsAt: subEnd, scheduledEndsAt: subEnd },
    { userId: secondOwner.id, planCode: 'PREMIUM', startsAt: subStart, endsAt: subEnd, scheduledEndsAt: subEnd },
  ]);
  let shouldFail = true;
  let sends = 0;
  const deliver = createConsultationEmail(db, { send: async () => {
    sends++;
    const [stored] = await db.select().from(consultations).where(eq(consultations.userId, owner.id));
    assert.equal(stored?.status, 'SCHEDULED');
    if (shouldFail) throw new Error('Transport unavailable');
  } }, { from: 'snyppr@example.test', origin: 'https://app.example.test' }, () => {});
  const service = createConsultationService(db, deliver, () => {});
  const first = await service.create(owner.id);
  const second = await service.create(secondOwner.id);
  await assert.rejects(service.create(owner.id), { code: 'ACTIVE_CONSULTATION' });
  const input = { startAt: new Date(Date.now() + 60 * 60_000), durationMinutes: 30 as const, meetingUrl: 'https://meet.google.com/abc-defg-hij' };
  const scheduled = await service.process(first.id, operator.id, { kind: 'schedule', input });
  assert.equal(scheduled.emailStatus, 'failed');
  assert.equal(scheduled.endAt?.getTime(), +input.startAt + 30 * 60_000);
  assert.equal(sends, 1);
  shouldFail = false;
  assert.equal((await service.retryEmail(first.id)).emailStatus, 'sent');
  assert.equal(sends, 2);
  await assert.rejects(service.process(first.id, operator.id, { kind: 'complete' }), { code: 'MEETING_NOT_ENDED' });
  await assert.rejects(service.process(second.id, operator.id, { kind: 'schedule', input }), { code: 'MEETING_CONFLICT' });
  const starting = (startAt: Date) => ({ status: 'SCHEDULED' as const, adminId: operator.id, startAt,
    endAt: new Date(+startAt + 30 * 60_000), durationMinutes: 30, meetingUrl: input.meetingUrl,
    scheduledAt: sql`statement_timestamp()`, updatedAt: sql`statement_timestamp()` });
  await assert.rejects(db.update(consultations).set(starting(input.startAt)).where(eq(consultations.id, second.id)), violates('consultations_no_overlap'));
  await db.update(consultations).set(starting(new Date(+input.startAt + 30 * 60_000))).where(eq(consultations.id, second.id));
});

test('consultation permissions use the effective plan and overlapping writes cannot both commit', async () => {
  const [premium, standard, expired, admin] = await db.insert(users).values([
    fixtureUser('consultation-live-premium@example.test'), fixtureUser('consultation-live-standard@example.test'),
    fixtureUser('consultation-expired-premium@example.test'), fixtureUser('consultation-calendar-admin@example.test'),
  ]).returning();
  assert.ok(premium && standard && expired && admin);
  const now = Date.now();
  const from = new Date(now - 120_000);
  const future = new Date(now + 120_000);
  const past = new Date(now - 60_000);
  await db.insert(subscriptions).values([
    { userId: premium.id, planCode: 'PREMIUM', startsAt: from, endsAt: future, scheduledEndsAt: future },
    { userId: standard.id, planCode: 'STANDARD', startsAt: from, endsAt: future, scheduledEndsAt: future },
    { userId: expired.id, planCode: 'PREMIUM', startsAt: from, endsAt: past, scheduledEndsAt: past },
  ]);
  const enabled = await Promise.all([premium, standard, expired, admin].map(user => findFeatureAccess(db, user.id, consultationFeature, false)));
  assert.deepEqual(enabled.map(Boolean), [true, false, false, false]);

  const startAt = new Date(now + 4 * 60 * 60_000);
  const meeting = { status: 'SCHEDULED' as const, adminId: admin.id, startAt, endAt: new Date(+startAt + 30 * 60_000),
    durationMinutes: 30, meetingUrl: 'https://meet.google.com/abc-defg-hij', scheduledAt: new Date(now), createdAt: new Date(now), updatedAt: new Date(now) };
  const competing = await Promise.allSettled([
    db.insert(consultations).values({ ...meeting, userId: premium.id }).execute(),
    db.insert(consultations).values({ ...meeting, userId: standard.id }).execute(),
  ]);
  assert.equal(competing.filter(result => result.status === 'fulfilled').length, 1);
  const losing = competing.find(result => result.status === 'rejected');
  const cause = (losing?.reason as Error | undefined)?.cause as { code?: string } | undefined;
  if (cause?.code === '40P01') {
    // GiST exclusion checks can deadlock when both inserts reach the index together.
    // The rejected insert must still collide after the winning transaction has committed.
    const rejectedUser = competing[0]?.status === 'rejected' ? premium : standard;
    await assert.rejects(db.insert(consultations).values({ ...meeting, userId: rejectedUser.id }).execute(),
      violates('consultations_no_overlap'));
  } else {
    assert.ok(violates('consultations_no_overlap')(losing?.reason), `Unexpected overlap rejection SQLSTATE: ${cause?.code ?? 'unknown'}`);
  }
});

test('local consultation examples are idempotent and never enqueue mail', async () => {
  await assert.rejects(seedConsultationDemo(db), /local development account seed/);
  await db.insert(users).values([
    { ...fixtureUser('admin@snyper.test'), roleCode: 'ADMIN', phone: '+919000000000' },
    { ...fixtureUser('demo.premium@snyper.test'), phone: '+919000000003' },
    { ...fixtureUser('demo.standard@snyper.test'), phone: '+919000000002' },
    { ...fixtureUser('demo.expired@snyper.test'), phone: '+919000000004' },
  ]);
  assert.equal(await seedConsultationDemo(db), 4);
  assert.equal(await seedConsultationDemo(db), 0);
  const { rows: [outbox] } = await db.execute<{ count: number }>(sql`select count(*)::int as count from consultation_emails
    where consultation_id::text like '2c8474e1-edc1-43a2-97dc-e4c47d3c203%'`);
  assert.equal(outbox?.count, 0);
});

test('a busy consultation calendar accepts adjacent slots, rejects competing writes and emails only confirmed bookings', async () => {
  const slotCount = 24;
  const racers = 8;
  const minute = 60_000;
  const day = 24 * 60 * minute;
  const date = new Date(Date.now() + 21 * day).toISOString().slice(0, 10);
  const startOfDay = new Date(`${date}T00:00:00+05:30`);
  const endOfDay = new Date(+startOfDay + day);
  const at = (time: string) => new Date(`${date}T${time}:00+05:30`);
  const [operator, ...customers] = await db.insert(users).values([
    fixtureUser('consultation-busy-operator@example.test'),
    ...Array.from({ length: slotCount + racers + 3 }, (_, index) => fixtureUser(`consultation-busy-${index}@example.test`)),
  ]).returning({ id: users.id, email: users.email });
  assert.ok(operator);
  const subStart = new Date(Date.now() - 60_000);
  const subEnd = new Date(Date.now() + 24 * 60 * 60_000);
  await db.insert(subscriptions).values(customers.map(customer => ({
    userId: customer.id, planCode: 'PREMIUM' as const, startsAt: subStart, endsAt: subEnd, scheduledEndsAt: subEnd,
  })));
  const sent: string[] = [];
  const attempts: string[] = [];
  const failedAddress = customers.at(-1)!.email;
  let fail = false;
  const deliver = createConsultationEmail(db, { send: async (message, key) => {
    attempts.push(key);
    if (fail && message.to === failedAddress) throw new Error('Fixture transport rejection');
    sent.push(key);
  } }, { from: 'snyppr@example.test', origin: 'https://app.example.test' }, () => {});
  const service = createConsultationService(db, deliver, () => {});
  const requests = await Promise.all(customers.map(customer => service.create(customer.id)));
  const meetingUrl = 'https://meet.google.com/abc-defg-hij';
  const schedule = (index: number, startAt: Date, durationMinutes: 15 | 30 = 15) => service.process(requests[index]!.id, operator.id, {
    kind: 'schedule', input: { startAt, durationMinutes, meetingUrl },
  });

  for (let index = 0; index < slotCount; index++) {
    const result = await schedule(index, new Date(+at('09:00') + index * 15 * minute));
    assert.equal(result.status, 'SCHEDULED');
    assert.equal(result.emailStatus, 'sent');
  }
  const contention = await Promise.allSettled(Array.from({ length: racers }, (_, index) => schedule(slotCount + index, at('21:00'), 30)));
  const winner = contention.find(result => result.status === 'fulfilled');
  assert.equal(contention.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(winner?.status === 'fulfilled');
  for (const result of contention) {
    if (result.status === 'rejected') assert.equal(result.reason.code, 'MEETING_CONFLICT');
  }
  assert.equal(attempts.length, slotCount + 1);

  const overnight = await schedule(slotCount + racers, at('23:55'), 30);
  await assert.rejects(schedule(slotCount + racers + 1, new Date(+endOfDay + 10 * minute)), { code: 'MEETING_CONFLICT' });
  const sameDay = await listCalendarMeetings(db, { from: startOfDay, to: endOfDay });
  assert.equal(sameDay.length, slotCount + 2);
  const followingDay = await listCalendarMeetings(db, { from: endOfDay, to: new Date(+endOfDay + day) });
  assert.deepEqual(followingDay.map(meeting => meeting.id), [overnight.id]);

  fail = true;
  const following = await schedule(requests.length - 1, new Date(+endOfDay + 25 * minute));
  const owner = await readOwnedConsultation(db, customers.at(-1)!.id, following.id);
  assert.equal(owner?.status, 'SCHEDULED');
  assert.equal(owner.meetingUrl, meetingUrl);
  assert.equal(owner.emailStatus, 'failed');
  assert.equal(sent.length, slotCount + 2);
  fail = false;
  assert.equal((await service.retryEmail(following.id)).emailStatus, 'sent');
  assert.equal(sent.length, slotCount + 3);
  assert.equal(attempts.length, slotCount + 4);
});
