import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { setupAnalysisAttempts, setupAnalysisJobs } from '../src/db/schemas/setup-analysis.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../src/db/schemas/setup-telegram.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSetupService } from '../src/modules/trade-setups/setup.service.ts';
import { startSetupAnalysis } from '../src/modules/trade-setups/setup-analysis.service.ts';
import { updateFromTrades } from '../src/modules/trade-setups/setup-tracking.service.ts';
import { useTestDatabase } from './database-fixture.ts';
import { developmentPaidEmails, seedDevelopmentPaidAccess } from '../src/db/seeds/development.seed.ts';

const { db } = useTestDatabase();
const telegramBotId = 12345;
const service = createSetupService(db, undefined, telegramBotId);
const makeUser = async (email: string, roleCode = 'USER') => (await db.insert(users)
  .values({ email: email + '@example.test', roleCode, fullName: 'Setup Tester', phone: '+919876543210', passwordHash: '-', emailVerifiedAt: new Date() })
  .returning({ id: users.id }))[0]!.id;
const terms = (symbol: string) => ({
  requestId: randomUUID(), symbol, direction: 'LONG', entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
});

test('free checks debit once, paid checks are included and archives respect unlocks', async () => {
  const admin = await makeUser('admin', 'ADMIN');
  const free = await makeUser('free');
  const other = await makeUser('other');
  const paid = await makeUser('paid');
  const now = Date.now();
  const expiry = new Date(now + 3600000);
  await db.insert(subscriptions).values({ userId: paid, planCode: 'PREMIUM', startsAt: new Date(now - 3600000), endsAt: expiry, scheduledEndsAt: expiry });
  await db.insert(setupTelegramLinks).values([
    { userId: paid, chatId: 21454, telegramUserId: 21454, botId: telegramBotId, generation: randomUUID(), verifiedAt: new Date(), reachable: true, enabled: true },
    { userId: free, chatId: 21455, telegramUserId: 21455, botId: telegramBotId, generation: randomUUID(), verifiedAt: new Date(), reachable: true, enabled: true },
    { userId: other, chatId: 31784 },
  ]);
  const pending = randomUUID();
  const empty = await Promise.all([service.check(free, 'BTCUSDT', pending), service.check(free, 'BTCUSDT', pending)]);
  assert.deepEqual(empty, [{ setupId: null, balance: 17, debit: 3 }, { setupId: null, balance: 17, debit: 3 }]);
  const draft = { ...terms('BTCUSDT'), adminAnalysis: 'Looking for a retest.', analysisInterval: '4h', invalidationNote: 'Reconsider if the prior range breaks.' };
  const [a, b] = await Promise.all([service.publish(admin, draft), service.publish(admin, draft)]);
  assert.equal(a.id, b.id);
  const alerts = () => db.select({ userId: setupTelegramAlerts.userId }).from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, a.id));
  assert.deepEqual(await alerts(), []);
  await assert.rejects(service.manage(admin, a.id, 'release', undefined, randomUUID(), a.version), { code: 'ANALYSIS_NOT_READY' });
  await assert.rejects(service.publish(admin, terms('BTCUSDT')), { code: 'PAIR_OCCUPIED' });
  await assert.rejects(service.publish(admin, { ...draft, targetTwo: '111' }), { code: 'REQUEST_CONFLICT' });
  await assert.rejects(service.publish(admin, { ...draft, analysisInterval: '1h' }), { code: 'REQUEST_CONFLICT' });
  await assert.rejects(service.publish(admin, { ...draft, invalidationNote: 'x'.repeat(241) }), { code: 'invalidationNote' });
  await assert.rejects(service.open(free, a.id), { code: 'SETUP_LOCKED' });
  await assert.rejects(service.open(paid, a.id), { code: 'SETUP_ANALYSIS_UNAVAILABLE' });
  const pendingCheck = randomUUID();
  await assert.rejects(service.check(free, 'BTCUSDT', pendingCheck), { code: 'SETUP_ANALYSIS_UNAVAILABLE' });
  assert.equal((await service.readAccess(free)).balance, 17);
  assert.equal((await service.readAccess(free, 'BTCUSDT')).unlockedSetupId, undefined);
  assert.equal((await service.adminList('BTCUSDT'))?.analysisStatus, 'PENDING');
  const jobs = () => db.select().from(setupAnalysisJobs).where(eq(setupAnalysisJobs.setupId, a.id));
  assert.equal((await jobs()).length, 1);
  assert.equal((await jobs())[0]?.attemptCount, 0);
  const explanation = { thesis: 'Retest of the range.', evidence: 'Price returned to the range.', entry: 'Watch the published zone.', invalidation: 'See the stop-loss.' };
  // Model output fixture. No provider calls or Telegram deliveries in this test.
  await db.transaction(async tx => {
    await tx.update(tradeSetups).set({ explanation }).where(eq(tradeSetups.id, a.id));
    await tx.update(setupAnalysisJobs).set({ state: 'READY', completedAt: new Date() }).where(eq(setupAnalysisJobs.setupId, a.id));
  });
  const privateDraft = await service.adminList('BTCUSDT');
  assert.deepEqual(privateDraft?.explanation, explanation);
  assert.equal(privateDraft?.releasedAt, null);
  assert.deepEqual(await alerts(), []);
  await assert.rejects(service.open(paid, a.id), { code: 'SETUP_AWAITING_APPROVAL' });
  await assert.rejects(service.check(free, 'BTCUSDT', pendingCheck), { code: 'SETUP_AWAITING_APPROVAL' });
  assert.equal((await service.readAccess(free)).balance, 17);
  const approve = randomUUID();
  await assert.rejects(service.manage(admin, a.id, 'release', undefined, approve, a.version), { code: 'SETUP_TRACKING_UNAVAILABLE' });
  const tracked = new Date();
  await db.update(tradeSetups).set({ trackingReadyAt: tracked, trackedThroughAt: tracked }).where(eq(tradeSetups.id, a.id));
  const [released, replayed] = await Promise.all([
    service.manage(admin, a.id, 'release', undefined, approve, a.version),
    service.manage(admin, a.id, 'release', undefined, approve, a.version),
  ]);
  assert.ok(released.releasedAt);
  assert.deepEqual(JSON.parse(JSON.stringify(released)), JSON.parse(JSON.stringify(replayed)));
  assert.deepEqual((await alerts()).map(row => row.userId).sort(), [free, paid].sort());
  await assert.rejects(service.manage(admin, a.id, 'release', undefined, randomUUID(), released.version), { code: 'SETUP_CHANGED' });
  const lastConfirmed = new Date(Date.now() - 60_000);
  await db.update(tradeSetups).set({ trackedThroughAt: lastConfirmed }).where(eq(tradeSetups.id, a.id));
  const paidRequest = randomUUID();
  const included = await service.check(paid, 'BTCUSDT', paidRequest);
  assert.deepEqual(included, { setupId: a.id, balance: 20, debit: 0 });
  const receipt = await service.check(free, 'BTCUSDT', pendingCheck);
  assert.deepEqual(receipt, { setupId: a.id, balance: 14, debit: 3 });
  assert.deepEqual(await service.check(free, 'BTCUSDT', pendingCheck), receipt);
  assert.equal((await service.readAccess(free, 'BTCUSDT')).unlockedSetupId, a.id);
  const [paidSetup, freeSetup] = await Promise.all([service.open(paid, a.id), service.open(free, a.id)]);
  assert.deepEqual(paidSetup, freeSetup);
  assert.equal(freeSetup.state, 'WAITING');
  assert.equal(freeSetup.trackingState, 'STALE');
  assert.deepEqual(freeSetup.trackedThroughAt, lastConfirmed);
  await assert.rejects(service.open(other, a.id), { code: 'SETUP_LOCKED' });
  assert.deepEqual(freeSetup.explanation, explanation);
  assert.equal(freeSetup.analysisInterval, '4h');
  assert.equal('invalidationNote' in freeSetup, false);
  assert.equal('adminAnalysis' in freeSetup, false);
  const adminSetup = await service.open(admin, a.id, true);
  assert.equal(adminSetup.invalidationNote, draft.invalidationNote);
  assert.equal(adminSetup.adminAnalysis, draft.adminAnalysis);
  assert.equal((await jobs()).length, 1);
  assert.equal((await jobs())[0]?.attemptCount, 0);
  await db.update(tradeSetups).set({ trackedThroughAt: new Date() }).where(eq(tradeSetups.id, a.id));
  const cancelRequest = randomUUID();
  const canceled = await service.manage(admin, a.id, 'cancel', undefined, cancelRequest, released.version);
  assert.equal(canceled.state, 'CANCELLED');
  assert.equal((await service.manage(admin, a.id, 'cancel', undefined, cancelRequest, released.version)).state, 'CANCELLED');
  await assert.rejects(service.manage(admin, a.id, 'cancel', undefined, randomUUID(), released.version), { code: 'SETUP_CHANGED' });
  assert.equal((await service.open(free, a.id)).reference, '100.00000000');
  assert.equal((await service.readAccess(free)).balance, 14);
  assert.equal((await service.readAccess(free, 'BTCUSDT')).unlockedSetupId, undefined);
  assert.equal((await service.check(paid, 'BTCUSDT', randomUUID())).setupId, null);
  const archive = await service.archive(other, 0);
  const report = await service.analytics('30d');
  assert.deepEqual(report.find(row => row.symbol === 'BTCUSDT'), {
    symbol: 'BTCUSDT', direction: 'LONG', closed: 1, entered: 0, targetHits: 0, stopped: 0,
  });
  assert.equal(archive.items[0]?.canOpen, false);
  assert.equal('entryLow' in archive.items[0]!, false);
  assert.equal('invalidationNote' in archive.items[0]!, false);
  assert.equal('price' in archive.items[0]!.events[0]!, false);
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, true);
  await db.update(subscriptions).set({ endsAt: new Date(now - 1000), terminationReason: 'fixture ended' }).where(eq(subscriptions.userId, paid));
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, false);
  await assert.rejects(service.open(paid, a.id), { code: 'SETUP_LOCKED' });
  await assert.rejects(service.check(paid, 'BTCUSDT', paidRequest), { code: 'SETUP_LOCKED' });
  assert.equal((await service.readAccess(paid)).balance, 20);
  assert.notEqual((await service.publish(admin, terms('BTCUSDT'))).id, a.id);
  for (let index = 0; index < 5; index++) await service.check(other, 'ETHUSDT', randomUUID());
  const concurrent = await Promise.allSettled([service.check(other, 'ETHUSDT', randomUUID()), service.check(other, 'ETHUSDT', randomUUID())]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await service.readAccess(other)).balance, 2);
});

test('published setups remain findable through reconciliation, TP1 and review until a confirmed outcome', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const paid = await makeUser('tracker-paid');
  const endsAt = new Date(Date.now() + 3600_000);
  await db.insert(subscriptions).values({ userId: paid, planCode: 'PREMIUM', startsAt: new Date(Date.now() - 60_000), endsAt, scheduledEndsAt: endsAt });
  const now = new Date();
  const [setup] = await db.insert(tradeSetups).values({
    id: randomUUID(), publisherId: admin.id, symbol: 'BNBUSDT', direction: 'LONG',
    entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
    releasedAt: now,
    explanation: { thesis: 'Saved setup.', evidence: 'Saved evidence.', entry: 'Published entry.', invalidation: 'Published stop.' },
  }).returning();
  assert.ok(setup);
  const discover = () => service.check(paid, 'BNBUSDT', randomUUID());
  assert.equal((await discover()).setupId, setup.id);
  assert.equal((await service.open(paid, setup.id)).trackingState, 'RECONCILING');

  const trades = ['101', '105', '110'].map((p, index) => ({ a: index + 1, T: +setup.publishedAt + index + 1, p }));
  const partial = updateFromTrades(setup, trades.slice(0, 2), false);
  await db.update(tradeSetups).set({ ...partial, trackingIssue: 'GAP' }).where(eq(tradeSetups.id, setup.id));
  assert.equal((await discover()).setupId, setup.id);
  const reviewed = await service.open(paid, setup.id);
  assert.equal(reviewed.state, 'ACTIVE');
  assert.equal(reviewed.trackingState, 'REVIEW');
  assert.deepEqual(reviewed.events.map(event => event.kind), ['ENTRY', 'TP1']);

  for (const [price, state] of [['110', 'TP2'], ['95', 'TP1_STOP']] as const) {
    const terminal = updateFromTrades({ ...setup, ...partial }, [{ ...trades[2]!, p: price }], true);
    await db.update(tradeSetups).set(terminal).where(eq(tradeSetups.id, setup.id));
    assert.equal((await discover()).setupId, null);
    assert.equal((await service.open(paid, setup.id)).state, state);
  }
});

test('an admin can discard an unpublished draft while tracking is delayed and prepare another', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const draft = await service.publish(admin.id, terms('DOGEUSDT'));
  await db.update(setupAnalysisJobs).set({ leaseId: randomUUID() }).where(eq(setupAnalysisJobs.setupId, draft.id));
  const discarded = await service.manage(admin.id, draft.id, 'cancel', undefined, randomUUID(), draft.version);
  assert.equal(discarded.state, 'CANCELLED');
  assert.equal(discarded.releasedAt, null);
  assert.equal(discarded.events[0]?.reason, 'Unpublished draft discarded.');
  const [job] = await db.select().from(setupAnalysisJobs).where(eq(setupAnalysisJobs.setupId, draft.id));
  assert.equal(job?.state, 'EXHAUSTED');
  assert.equal(job?.leaseId, null);
  assert.notEqual((await service.publish(admin.id, terms('DOGEUSDT'))).id, draft.id);
});

test('exact trade touches record entry, TP1, and stop without guessing across a jumped zone', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const publication = await service.publish(admin.id, terms('SOLUSDT'));
  const [setup] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, publication.id));
  assert.ok(setup);
  const start = +setup.publishedAt;
  const trades = ['99', '103', '100.4', '105', '94.9', '110'].map((p, index) => ({ a: index + 1, T: start + index + 1, p }));
  const result = updateFromTrades(setup, trades, true);
  assert.equal(result.state, 'TP1_STOP');
  assert.deepEqual(result.events.map(event => [event.kind, event.tradeId]), [['ENTRY', 3], ['TP1', 4], ['STOP', 5]]);
  const direct = updateFromTrades(setup, [trades[2]!, trades[5]!], true);
  assert.equal(direct.state, 'TP2');
  assert.deepEqual(direct.events.map(event => event.kind), ['ENTRY', 'TP1', 'TP2']);
});

test('developer paid fixtures use ordinary subscription terms and are safe to repeat', async () => {
  const user = await makeUser('developer');
  await db.insert(subscriptions).values({ userId: user, planCode: 'FREE', startsAt: new Date(Date.now() - 60_000) });
  const addresses = developmentPaidEmails(' Developer@Example.test , developer@example.test ');
  assert.deepEqual(addresses, ['developer@example.test']);
  await seedDevelopmentPaidAccess(db, addresses);
  await seedDevelopmentPaidAccess(db, addresses);
  const grants = await db.select().from(subscriptions).where(eq(subscriptions.userId, user));
  assert.equal(grants.length, 2);
  const paid = grants.find(term => term.planCode === 'PREMIUM');
  const preceding = grants.find(term => term.planCode === 'FREE');
  assert.equal(+paid!.startsAt, +preceding!.endsAt!);
  assert.ok(paid?.endsAt && paid.endsAt > new Date());
  assert.equal((await service.readAccess(user)).included, true);
  assert.throws(() => developmentPaidEmails('invalid-address'));
});

test('short setup deadlines and concurrent manual closure preserve the recorded outcome', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const publication = await service.publish(admin.id, {
    ...terms('XRPUSDT'), direction: 'SHORT', targetOne: '98', targetTwo: '94', stop: '104',
  });
  const [waiting] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, publication.id));
  assert.ok(waiting);
  const enteredAt = +waiting.publishedAt + 10;
  const trade = { a: 1, p: '101.90', T: enteredAt };
  const expired = updateFromTrades({ ...waiting, deadline: new Date(enteredAt) }, [trade], true);
  assert.equal(expired.state, 'EXPIRED');
  assert.deepEqual(expired.events.map(event => event.kind), ['EXPIRED']);
  const entered = updateFromTrades(waiting, [trade], true);
  assert.equal(entered.state, 'ACTIVE');
  const version = waiting.version + 1;
  await db.update(tradeSetups).set({ ...entered, version, trackingReadyAt: new Date(), trackedThroughAt: new Date() })
    .where(eq(tradeSetups.id, waiting.id));
  const commands = await Promise.allSettled([
    service.manage(admin.id, waiting.id, 'close', 'First review', randomUUID(), version),
    service.manage(admin.id, waiting.id, 'close', 'Second review', randomUUID(), version),
  ]);
  const result = commands.find(command => command.status === 'fulfilled');
  assert.equal(commands.filter(command => command.status === 'fulfilled').length, 1);
  assert.ok(result?.status === 'fulfilled');
  assert.equal(result.value.state, 'MANUALLY_CLOSED');
  assert.equal(result.value.reference, '102.00000000');
  assert.equal(result.value.events[0]?.price, '101.90');
  assert.equal(result.value.events[1]?.kind, 'MANUALLY_CLOSED');
});

test('an unapproved closed setup stays out of customer Performance even with a draft', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const customer = await makeUser('archive-customer');
  const setup = await service.publish(admin.id, terms('AVAXUSDT'));
  const tracked = new Date();
  await db.update(tradeSetups).set({ trackingReadyAt: tracked, trackedThroughAt: tracked,
    explanation: { thesis: 'Review the prior range.', evidence: 'Fixture evidence.', entry: 'Fixture entry.', invalidation: 'Fixture invalidation.' },
  }).where(eq(tradeSetups.id, setup.id));
  await service.manage(admin.id, setup.id, 'cancel', undefined, randomUUID(), setup.version);

  const [publicArchive, adminArchive, publicCounts, adminCounts] = await Promise.all([
    service.archive(customer, 0), service.archive(admin.id, 0, true),
    service.analytics('all'), service.analytics('all', true),
  ]);
  assert.equal(publicArchive.items.some(item => item.id === setup.id), false);
  assert.equal(adminArchive.items.some(item => item.id === setup.id), true);
  assert.equal(publicCounts.some(item => item.symbol === 'AVAXUSDT'), false);
  assert.equal(adminCounts.find(item => item.symbol === 'AVAXUSDT')?.closed, 1);
});

test('misconfigured analysis fails visibly and admin retry requeues the same job once', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const setup = await service.publish(admin.id, terms('BNBUSDT'));
  const jobFilter = eq(setupAnalysisJobs.setupId, setup.id);
  await db.update(setupAnalysisJobs).set({
    nextAttemptAt: new Date(Date.now() - 86_400_000), promptVersion: 'short-admin-analysis-v1',
  }).where(jobFilter);
  const stop = startSetupAnalysis(db, pino({ level: 'silent' }), {});
  await stop();
  const failed = await service.adminList('BNBUSDT');
  assert.equal(failed?.analysisStatus, 'EXHAUSTED');
  assert.equal(failed?.analysisConfigurationIssue, true);
  assert.equal(failed?.analysisAttempts, 1);
  assert.equal(failed?.releasedAt, null);
  const request = randomUUID();
  const [retried, replayed] = await Promise.all([
    service.manage(admin.id, setup.id, 'retry_analysis', undefined, request, setup.version),
    service.manage(admin.id, setup.id, 'retry_analysis', undefined, request, setup.version),
  ]);
  assert.equal(retried.version, replayed.version);
  assert.equal(retried.analysisStatus, 'PENDING');
  const [job] = await db.select().from(setupAnalysisJobs).where(jobFilter);
  assert.equal(job?.state, 'PENDING');
  assert.equal(job?.attemptCount, 0);
  assert.equal(job?.leaseId, null);
  const attempts = await db.select().from(setupAnalysisAttempts).where(eq(setupAnalysisAttempts.setupId, setup.id));
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0]?.outcome, 'PROVIDER_CONFIGURATION');
  await assert.rejects(service.manage(admin.id, setup.id, 'retry_analysis', undefined, randomUUID(), retried.version), { code: 'ANALYSIS_NOT_RETRYABLE' });
});
