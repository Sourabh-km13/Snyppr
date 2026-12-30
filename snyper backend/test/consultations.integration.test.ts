import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { consultations } from '../src/db/schemas/consultations.schema.ts';
import { consultationEmails } from '../src/db/schemas/consultation-emails.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { consultationDurations } from '../src/modules/consultations/consultation.constants.ts';
import { createConsultationRouters } from '../src/modules/consultations/consultation.routes.ts';
import { readCredits, spendCredits } from '../src/modules/credits/credit.service.ts';
import type { EmailTransport } from '../src/modules/email/email.transport.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const password = 'Consultation fixture 12';
const day = 86_400_000;
const booking = (startAt: Date, durationMinutes = 30) => ({ startAt: startAt.toISOString(), durationMinutes, meetingUrl: 'https://meet.google.com/abc-defg-hij' });

test('consultations enforce access, calendar invariants, transitions and post-commit notification delivery', async t => {
  const sessions = createSessionService({ db, issuer: 'https://app.example.test', accessSecret: Buffer.alloc(32, 10),
    rateSecret: Buffer.alloc(32, 11), adminPolicy: { development: true } });
  const passwordHash = await hashPassword(password);
  const deliveries: Array<{ message: Parameters<EmailTransport['send']>[0]; key: string }> = [];
  let failMail = false;
  let failureCount = 0;
  const transport: EmailTransport = { async send(message, key) {
    const [, id, state] = key.split('/');
    assert.ok(id);
    const [row] = await db.select().from(consultations).where(eq(consultations.id, id));
    assert.equal(row?.status, state);
    deliveries.push({ message, key });
    if (failMail) throw new Error('Test mail failure');
  } };
  const app = createApp({ logger: pino({ level: 'silent' }), checkDatabase: () => pool.query('SELECT 1'),
    consultationRouters: createConsultationRouters(db, sessions, transport, 'snyppr@example.test', () => { failureCount++; }) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;

  async function account(label: string, plan: 'FREE' | 'STANDARD' | 'PREMIUM', options: { admin?: boolean; expired?: boolean } = {}) {
    const email = `${label}@example.test`;
    const [user] = await db.insert(users).values({ email, fullName: `<${label}>`, phone: '+919876543210', passwordHash,
      emailVerifiedAt: new Date(), roleCode: options.admin ? 'ADMIN' : 'USER' }).returning({ id: users.id });
    const end = plan === 'FREE' ? null : new Date(Date.now() + (options.expired ? -day : day));
    await db.insert(subscriptions).values({ userId: user!.id, planCode: plan, startsAt: new Date(Date.now() - 2 * day), endsAt: end, scheduledEndsAt: end });
    const login = await sessions.signIn(email, password, '192.0.2.1');
    assert.ok('accessToken' in login);
    return { id: user!.id, token: login.accessToken };
  }

  const base = '/consultations';
  const feed = `${base}/notifications`;
  const adminBase = '/admin' + base;
  async function api(path: string, token?: string, method = 'GET', body?: object) {
    const response = await fetch(`${origin}/api/v1${path}`, { method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: response.status === 204 ? null : await response.json() };
  }
  const admin = await account('consultation-admin', 'FREE', { admin: true });
  const free = await account('consultation-free', 'FREE');
  const standard = await account('consultation-standard', 'STANDARD');
  const expired = await account('consultation-expired', 'PREMIUM', { expired: true });
  const premium = await account('consultation-premium', 'PREMIUM');
  const create = (token: string) => api(base, token, 'POST', { userNote: 'Risk management' });
  const action = (id: string, name: string, body: object = {}) => api(`${adminBase}/${id}/${name}`, admin.token, name === 'retry-email' ? 'POST' : 'PATCH', body);
  const add = async (label: string) => {
    const user = await account(label, 'PREMIUM');
    const result = await create(user.token);
    assert.equal(result.status, 201);
    return result.data.consultation.id as string;
  };

  assert.equal((await api(base, undefined, 'POST', {})).status, 401);
  assert.equal((await api(feed)).status, 401);
  for (const user of [free, standard, expired, admin]) assert.equal((await create(user.token)).status, 403);
  const requests = await Promise.all([create(premium.token), create(premium.token)]);
  assert.deepEqual(requests.map(r => r.status).sort(), [201, 409]);
  const id = requests.find(r => r.status === 201)!.data.consultation.id as string;
  assert.equal((await api(`${base}/${id}`, free.token)).status, 404);
  assert.equal((await api(`${adminBase}/${id}/schedule`, premium.token, 'PATCH', {})).status, 403);
  const expiredAt = new Date(Date.now() - 1000);
  await db.update(subscriptions).set({ endsAt: expiredAt, scheduledEndsAt: expiredAt }).where(eq(subscriptions.userId, premium.id));
  assert.equal((await create(premium.token)).status, 403);
  assert.equal((await api(base, premium.token)).data.active.id, id);
  assert.equal((await api(`${base}/${id}`, premium.token)).status, 200);
  assert.deepEqual((await api(feed, premium.token)).data, { items: [], unreadCount: 0, hasMore: false });

  assert.equal((await action(id, 'reject', { reason: ' ' })).status, 400);
  assert.equal((await action(id, 'schedule', booking(new Date(Date.now() - day)))).status, 400);
  const first = new Date(Date.now() + 2 * day);
  assert.equal((await action(id, 'schedule', { ...booking(first), meetingUrl: 'https://meet.google.com.attacker.test/abc-defg-hij' })).status, 400);
  assert.equal((await action(id, 'schedule', booking(first, 22))).status, 400);
  assert.equal((await action(id, 'complete')).status, 409);
  const firstBooking = await action(id, 'schedule', booking(first));
  assert.equal(firstBooking.status, 200, JSON.stringify(firstBooking.data));
  assert.equal(firstBooking.data.consultation.emailStatus, 'sent');
  assert.match(deliveries[0]!.message.html!, /&lt;consultation-premium&gt;/);
  assert.match(deliveries[0]!.message.text, /India Standard Time/);
  const scheduledFeed = (await api(`${feed}?unread=true`, premium.token)).data;
  assert.equal(scheduledFeed.unreadCount, 1);
  assert.deepEqual(scheduledFeed.items.map((item: { consultationId: string; event: string; read: boolean }) =>
    [item.consultationId, item.event, item.read]), [[id, 'SCHEDULED', false]]);
  assert.equal(new Date(scheduledFeed.items[0].startAt).getTime(), +first);
  assert.deepEqual((await api(feed, free.token)).data.items, []);
  const read = `${feed}/${id}/SCHEDULED/read`;
  assert.equal((await api(read, free.token, 'POST')).status, 404);
  assert.equal((await api(`${feed}/${id}/CANCELLED/read`, premium.token, 'POST')).status, 404);
  assert.equal((await api(read, premium.token, 'POST')).status, 204);
  assert.equal((await api(read, premium.token, 'POST')).status, 204);
  assert.deepEqual((await api(`${feed}?unread=true`, premium.token)).data.items, []);
  assert.equal((await api(feed, premium.token)).data.items[0].read, true);
  assert.equal((await action(id, 'complete')).data.error.code, 'MEETING_NOT_ENDED');
  assert.equal((await action(id, 'cancel', { reason: '' })).status, 400);
  assert.equal((await action(id, 'reject', { reason: 'Unavailable' })).status, 409);

  const adjacentOwner = await account('consultation-adjacent', 'PREMIUM');
  const adjacent = (await create(adjacentOwner.token)).data.consultation.id as string;
  assert.equal((await action(adjacent, 'schedule', booking(new Date(+first + 15 * 60_000)))).data.error.code, 'MEETING_CONFLICT');
  assert.equal((await action(adjacent, 'schedule', booking(new Date(+first + 30 * 60_000)))).status, 200);
  const overlappingRange = new URLSearchParams({ from: new Date(+first + 60_000).toISOString(), to: new Date(+first + 120_000).toISOString() });
  assert.deepEqual((await api(`${adminBase}/calendar?${overlappingRange}`, admin.token)).data.meetings.map((row: { id: string }) => row.id), [id]);
  assert.equal((await api(`${adminBase}/calendar?from=invalid`, admin.token)).status, 400);

  const raceStart = new Date(Date.now() + 8 * day);
  const racers = [await add('consultation-race-one'), await add('consultation-race-two')];
  const races = await Promise.all(racers.map(item => action(item, 'schedule', booking(raceStart))));
  assert.deepEqual(races.map(r => r.status).sort(), [200, 409]);
  assert.equal(deliveries.filter(mail => racers.some(item => mail.key.includes(item))).length, 1);
  const same = await add('consultation-same');
  const sameRace = await Promise.all([action(same, 'reject', { reason: 'No availability' }), action(same, 'reject', { reason: 'No availability' })]);
  assert.deepEqual(sameRace.map(r => r.status).sort(), [200, 409]);
  assert.match(deliveries.find(mail => mail.key.includes(same))!.message.text, /No availability/);
  const sameOwner = (await db.select({ userId: consultations.userId }).from(consultations).where(eq(consultations.id, same)))[0]!.userId;
  assert.equal((await readCredits(db, sameOwner)).available, 1500);

  const limited = await account('consultation-limit', 'PREMIUM');
  const firstLimited = await create(limited.token);
  assert.equal(firstLimited.status, 201);
  assert.equal((await readCredits(db, limited.id)).available, 1400);
  const firstLimitedId = firstLimited.data.consultation.id as string;
  const firstLimitedStart = new Date(Date.now() + 25 * day);
  assert.equal((await action(firstLimitedId, 'schedule', booking(firstLimitedStart))).status, 200);
  await db.update(consultations).set({ createdAt: new Date(Date.now() - 34 * 60_000), scheduledAt: new Date(Date.now() - 33 * 60_000),
    startAt: new Date(Date.now() - 32 * 60_000), endAt: new Date(Date.now() - 2 * 60_000) }).where(eq(consultations.id, firstLimitedId));
  assert.equal((await action(firstLimitedId, 'complete')).status, 200);
  const secondLimited = await create(limited.token);
  assert.equal(secondLimited.status, 201);
  assert.equal((await readCredits(db, limited.id)).available, 1300);
  const secondLimitedId = secondLimited.data.consultation.id as string;
  assert.equal((await action(secondLimitedId, 'schedule', booking(new Date(Date.now() + 26 * day)))).status, 200);
  await db.update(consultations).set({ createdAt: new Date(Date.now() - 34 * 60_000), scheduledAt: new Date(Date.now() - 33 * 60_000),
    startAt: new Date(Date.now() - 32 * 60_000), endAt: new Date(Date.now() - 2 * 60_000) }).where(eq(consultations.id, secondLimitedId));
  assert.equal((await action(secondLimitedId, 'complete')).status, 200);
  const thirdLimited = await create(limited.token);
  assert.equal(thirdLimited.status, 409);
  assert.equal(thirdLimited.data.error.code, 'CONSULTATION_MONTHLY_LIMIT');
  assert.equal((await readCredits(db, limited.id)).available, 1300);

  const broke = await account('consultation-broke', 'PREMIUM');
  assert.equal((await readCredits(db, broke.id)).available, 1500);
  await db.transaction(async tx => { await spendCredits(tx, broke.id, 1450, 'fixture:drain'); });
  assert.equal((await readCredits(db, broke.id)).available, 50);
  const denied = await create(broke.token);
  assert.equal(denied.status, 409);
  assert.equal(denied.data.error.code, 'CREDITS_REQUIRED');
  assert.equal(denied.data.error.message, "You don't have enough credits.");
  assert.equal((await readCredits(db, broke.id)).available, 50);

  for (const [index, duration] of consultationDurations.entries()) {
    const item = await add(`consultation-duration-${duration}`);
    const midnight = new Date(Date.now() + (index + 10) * day);
    midnight.setUTCHours(18, 25, 0, 0);
    const result = await action(item, 'schedule', booking(midnight, duration));
    assert.equal(result.status, 200);
    assert.equal(result.data.consultation.endAt, new Date(+midnight + duration * 60_000).toISOString());
  }

  await db.update(consultations).set({ createdAt: new Date(Date.now() - 3 * day), scheduledAt: new Date(Date.now() - 2 * day),
    startAt: new Date(Date.now() - day), endAt: new Date(Date.now() - day + 30 * 60_000) }).where(eq(consultations.id, id));
  assert.deepEqual((await api(`${adminBase}?section=awaiting`, admin.token)).data.items.map((row: { id: string }) => row.id), [id]);
  assert.equal((await api(`${base}/${id}`, premium.token)).data.consultation.status, 'SCHEDULED');
  assert.equal((await action(id, 'complete')).data.consultation.status, 'COMPLETED');
  const ownerHistory = (await api(base, premium.token)).data;
  assert.equal(ownerHistory.active, null);
  assert.equal(ownerHistory.items[0].status, 'COMPLETED');
  assert.equal(ownerHistory.items[0].meetingUrl, null);

  failMail = true;
  const failed = await action(adjacent, 'cancel', { reason: 'Consultant unavailable' });
  assert.equal(failed.status, 200);
  assert.equal(failed.data.consultation.status, 'CANCELLED');
  assert.equal(failed.data.consultation.emailStatus, 'failed');
  assert.equal((await readCredits(db, adjacentOwner.id)).available, 1500);
  assert.equal(failureCount, 1);
  const cancelFeed = (await api(`${feed}?limit=1`, adjacentOwner.token)).data;
  assert.equal(cancelFeed.unreadCount, 2);
  assert.equal(cancelFeed.hasMore, true);
  assert.equal(cancelFeed.items[0].event, 'CANCELLED');
  assert.equal(cancelFeed.items[0].reason, 'Consultant unavailable');
  assert.equal((await api(`${feed}?limit=1&page=2`, adjacentOwner.token)).data.items[0].event, 'SCHEDULED');
  assert.equal((await api(`${feed}/read-all`, adjacentOwner.token, 'POST')).status, 204);
  assert.deepEqual((await api(`${feed}?unread=true`, adjacentOwner.token)).data, { items: [], unreadCount: 0, hasMore: false });
  failMail = false;
  assert.equal((await action(adjacent, 'retry-email')).data.consultation.emailStatus, 'sent');
  assert.equal((await action(adjacent, 'retry-email')).status, 409);
  assert.equal(deliveries.filter(mail => mail.key === `consultation/${adjacent}/CANCELLED`).length, 2);
  const emails = await db.select().from(consultationEmails).where(eq(consultationEmails.consultationId, adjacent));
  assert.equal(emails.find(email => email.event === 'CANCELLED')?.attempts, 2);
});
