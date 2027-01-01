import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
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
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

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
  async function startApi() {
    const consultationRouters = createConsultationRouters(db, sessions, transport, {
      from: 'snyppr@example.test', origin: 'https://app.example.test',
    }, () => { failureCount++; });
    const app = createApp({ logger: pino({ level: 'silent' }), checkDatabase: () => pool.query('SELECT 1'), consultationRouters });
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return { origin: `http://127.0.0.1:${address.port}`, consultationRouters };
  }
  let { origin, consultationRouters } = await startApi();

  async function account(label: string, plan: 'FREE' | 'STANDARD' | 'PREMIUM', options: { admin?: boolean; expired?: boolean } = {}) {
    const email = `${label}@example.test`;
    const [user] = await db.insert(users).values({ email, fullName: `<${label}>`, phone: nextTestPhone(), passwordHash,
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
  assert.match(deliveries[0]!.message.html!, /<img src="https:\/\/app\.example\.test\/tab%20bar%20logo\.png"/);
  assert.match(deliveries[0]!.message.html!, /<strong>Time zone<\/strong><br>India Standard Time \(IST\)/);
  assert.match(deliveries[0]!.message.html!, /href="https:\/\/meet\.google\.com\/abc-defg-hij"[^>]*>Join on Google Meet/);
  assert.match(deliveries[0]!.message.text, /Join on Google Meet: https:\/\/meet\.google\.com\/abc-defg-hij/);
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
  const recentlyEndedMeeting = {
    createdAt: sql`statement_timestamp() - interval '34 minutes'`,
    scheduledAt: sql`statement_timestamp() - interval '33 minutes'`,
    startAt: sql`statement_timestamp() - interval '32 minutes'`,
    endAt: sql`statement_timestamp() - interval '2 minutes'`,
  };
  await db.update(consultations).set(recentlyEndedMeeting).where(eq(consultations.id, firstLimitedId));
  assert.equal((await action(firstLimitedId, 'complete')).status, 200);
  const secondLimited = await create(limited.token);
  assert.equal(secondLimited.status, 201);
  assert.equal((await readCredits(db, limited.id)).available, 1300);
  const secondLimitedId = secondLimited.data.consultation.id as string;
  assert.equal((await action(secondLimitedId, 'schedule', booking(new Date(Date.now() + 26 * day)))).status, 200);
  await db.update(consultations).set(recentlyEndedMeeting).where(eq(consultations.id, secondLimitedId));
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

  await db.update(consultations).set({
    createdAt: sql`statement_timestamp() - interval '3 days'`,
    scheduledAt: sql`statement_timestamp() - interval '2 days'`,
    startAt: sql`statement_timestamp() - interval '1 day'`,
    endAt: sql`statement_timestamp() - interval '1 day' + interval '30 minutes'`,
  }).where(eq(consultations.id, id));
  assert.deepEqual((await api(`${adminBase}?section=awaiting`, admin.token)).data.items.map((row: { id: string }) => row.id), [id]);
  const pendingReview = (await api(base, premium.token)).data;
  assert.equal(pendingReview.active, null);
  assert.equal(pendingReview.items[0].status, 'AWAITING_OUTCOME');
  assert.equal((await api(`${base}/${id}`, premium.token)).data.consultation.meetingUrl, null);
  assert.equal((await create(premium.token)).status, 403);
  assert.equal((await action(id, 'cancel', { reason: 'Ended' })).status, 409);
  const completion = await action(id, 'complete');
  assert.equal(completion.data.consultation.status, 'COMPLETED');
  assert.equal(completion.data.consultation.adminId, admin.id);
  assert.ok(completion.data.consultation.completedAt);
  assert.equal((await api(feed, premium.token)).data.items[0].event, 'COMPLETED');
  const ownerHistory = (await api(base, premium.token)).data;
  assert.equal(ownerHistory.active, null);
  assert.equal(ownerHistory.items[0].status, 'COMPLETED');
  assert.equal(ownerHistory.items[0].meetingUrl, null);

  failMail = true;
  const cancelReason = 'Consultant unavailable\nPlease try <another date>.';
  const failed = await action(adjacent, 'cancel', { reason: cancelReason });
  assert.equal(failed.status, 200);
  assert.equal(failed.data.consultation.status, 'CANCELLED');
  assert.equal(failed.data.consultation.emailStatus, 'failed');
  assert.equal((await readCredits(db, adjacentOwner.id)).available, 1500);
  assert.equal(failureCount, 1);
  const cancelFeed = (await api(`${feed}?limit=1`, adjacentOwner.token)).data;
  assert.equal(cancelFeed.unreadCount, 2);
  assert.equal(cancelFeed.hasMore, true);
  assert.equal(cancelFeed.items[0].event, 'CANCELLED');
  assert.equal(cancelFeed.items[0].reason, cancelReason);
  const cancellation = deliveries.find(mail => mail.key === `consultation/${adjacent}/CANCELLED`)!.message;
  assert.match(cancellation.html!, /<strong>Reason<\/strong><br>Consultant unavailable<br>Please try &lt;another date&gt;\./);
  assert.match(cancellation.html!, /href="https:\/\/app\.example\.test\/consultations"/);
  assert.ok(cancellation.text.includes('View consultations: https://app.example.test/consultations'));
  assert.doesNotMatch(cancellation.html!, /meet\.google\.com/);
  assert.ok(cancellation.text.includes(cancelReason));
  assert.equal((await api(`${feed}?limit=1&page=2`, adjacentOwner.token)).data.items[0].event, 'SCHEDULED');
  assert.equal((await api(`${feed}/read-all`, adjacentOwner.token, 'POST')).status, 204);
  assert.deepEqual((await api(`${feed}?unread=true`, adjacentOwner.token)).data, { items: [], unreadCount: 0, hasMore: false });
  failMail = false;
  assert.equal((await action(adjacent, 'retry-email')).data.consultation.emailStatus, 'sent');
  assert.equal((await action(adjacent, 'retry-email')).status, 409);
  assert.equal(deliveries.filter(mail => mail.key === `consultation/${adjacent}/CANCELLED`).length, 2);
  const emails = await db.select().from(consultationEmails).where(eq(consultationEmails.consultationId, adjacent));
  assert.equal(emails.find(email => email.event === 'CANCELLED')?.attempts, 2);

  const queueIds = await Promise.all(['oldest', 'middle', 'newest'].map(label => add(`queue-${label}`)));
  for (const [index, queueId] of queueIds.entries()) {
    await db.update(consultations).set({ createdAt: sql`statement_timestamp() - (${45 - index * 10}::int * interval '1 hour')` })
      .where(eq(consultations.id, queueId));
  }
  for (const [index, queueId] of queueIds.entries()) {
    const queue = await api(`${adminBase}?section=requested&search=queue-&sort=newest&limit=1&page=${index + 1}`, admin.token);
    assert.equal(queue.data.items[0].id, queueId);
    assert.equal(queue.data.hasMore, index < queueIds.length - 1);
    assert.equal(+new Date(queue.data.items[0].requestExpiresAt) - +new Date(queue.data.items[0].createdAt), 2 * day);
  }

  // Exercise the deadline scenarios with a fresh instance of the admin write rate limiter.
  ({ origin, consultationRouters } = await startApi());
  const rebooker = await account('consultation-rebook', 'PREMIUM');
  const requestId = (await create(rebooker.token)).data.consultation.id;
  await db.update(consultations).set({ createdAt: sql`statement_timestamp() - interval '48 hours'` }).where(eq(consultations.id, requestId));
  assert.equal((await action(requestId, 'schedule', booking(new Date(Date.now() + 20 * day)))).status, 409);
  assert.equal((await action(requestId, 'reject', { reason: 'Unavailable' })).status, 409);
  const expiredHistory = (await api(base, rebooker.token)).data;
  assert.equal(expiredHistory.active, null);
  assert.equal(expiredHistory.items[0].status, 'EXPIRED');
  const newRequests = await Promise.all([create(rebooker.token), create(rebooker.token)]);
  assert.deepEqual(newRequests.map(result => result.status).sort(), [201, 409]);
  assert.equal((await api(feed, rebooker.token)).data.items[0].event, 'EXPIRED');
  await Promise.all([consultationRouters.maintain(), consultationRouters.maintain()]);
  assert.equal(deliveries.filter(mail => mail.key === `consultation/${requestId}/EXPIRED`).length, 1);

  async function backdateMeeting(meetingId: string, endedHoursAgo: number) {
    await db.update(consultations).set({
      createdAt: sql`statement_timestamp() - interval '10 days'`,
      scheduledAt: sql`statement_timestamp() - interval '8 days'`,
      startAt: sql`statement_timestamp() - (${endedHoursAgo}::int * interval '1 hour') - interval '30 minutes'`,
      endAt: sql`statement_timestamp() - (${endedHoursAgo}::int * interval '1 hour')`,
    }).where(eq(consultations.id, meetingId));
  }
  const pastMeeting = newRequests.find(result => result.status === 201)!.data.consultation.id;
  assert.equal((await action(pastMeeting, 'schedule', booking(new Date(Date.now() + 21 * day)))).status, 200);
  assert.equal((await action(pastMeeting, 'did-not-take-place', { reason: 'No meeting' })).data.error.code, 'MEETING_NOT_ENDED');
  await backdateMeeting(pastMeeting, 1);

  const timeoutOwner = await account('consultation-timeout', 'PREMIUM');
  const timeout = (await create(timeoutOwner.token)).data.consultation.id;
  assert.equal((await action(timeout, 'schedule', booking(new Date(Date.now() + 22 * day)))).status, 200);
  await backdateMeeting(timeout, 2);
  const awaiting = (await api(`${adminBase}?section=awaiting&limit=1`, admin.token)).data;
  assert.equal(awaiting.items[0].id, timeout);
  assert.equal(awaiting.hasMore, true);
  assert.equal((await api(`${adminBase}?section=awaiting&limit=1&page=2`, admin.token)).data.items[0].id, pastMeeting);

  const openSlot = (await api(base, rebooker.token)).data;
  assert.equal(openSlot.active, null);
  assert.equal(openSlot.items.find((item: { id: string }) => item.id === pastMeeting).status, 'AWAITING_OUTCOME');
  assert.equal((await create(rebooker.token)).status, 201);
  assert.equal((await api(`${adminBase}/${pastMeeting}/complete`, rebooker.token, 'PATCH', {})).status, 403);
  assert.equal((await api(`${adminBase}/${pastMeeting}/did-not-take-place`, rebooker.token, 'PATCH', { reason: 'No meeting' })).status, 403);
  assert.equal((await api(`${adminBase}/${pastMeeting}/did-not-take-place`, undefined, 'PATCH', { reason: 'No meeting' })).status, 401);
  assert.equal((await action(pastMeeting, 'did-not-take-place', { reason: '  ' })).status, 400);

  failMail = true;
  const outcomes = await Promise.all([
    action(pastMeeting, 'did-not-take-place', { reason: 'Host reported that the call did not happen' }),
    action(pastMeeting, 'did-not-take-place', { reason: 'Duplicate' }),
  ]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
  const outcome = outcomes.find(result => result.status === 200)!.data.consultation;
  assert.equal(outcome.status, 'DID_NOT_TAKE_PLACE');
  assert.equal(outcome.adminId, admin.id);
  assert.ok(outcome.didNotTakePlaceAt);
  assert.equal(outcome.emailStatus, 'failed');
  assert.equal((await action(pastMeeting, 'complete')).status, 409);
  const outcomeFeed = (await api(feed, rebooker.token)).data.items[0];
  assert.equal(outcomeFeed.event, 'DID_NOT_TAKE_PLACE');
  assert.equal(outcomeFeed.reason, outcome.didNotTakePlaceReason);
  assert.equal((await api(`${feed}/${pastMeeting}/DID_NOT_TAKE_PLACE/read`, rebooker.token, 'POST')).status, 204);
  failMail = false;
  assert.equal((await action(pastMeeting, 'retry-email')).data.consultation.emailStatus, 'sent');

  await backdateMeeting(timeout, 73);
  assert.equal((await action(timeout, 'complete')).status, 409);
  assert.equal((await action(timeout, 'did-not-take-place', { reason: 'Too late' })).status, 409);
  assert.equal((await api(base, timeoutOwner.token)).data.items[0].status, 'UNVERIFIED');
  await consultationRouters.maintain();
  assert.equal((await create(timeoutOwner.token)).status, 201);
  assert.equal(deliveries.filter(mail => mail.key === `consultation/${timeout}/UNVERIFIED`).length, 1);
  assert.equal((await api(feed, timeoutOwner.token)).data.items[0].event, 'UNVERIFIED');
});
