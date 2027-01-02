import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { pino } from 'pino';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { setupAnalysisAttempts, setupAnalysisJobs } from '../src/db/schemas/setup-analysis.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../src/db/schemas/setup-telegram.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSetupService } from '../src/modules/trade-setups/setup.service.ts';
import { startSetupAnalysis } from '../src/modules/trade-setups/setup-analysis.service.ts';
import { prepareSetupContext } from '../src/modules/trade-setups/setup-analysis.graph.ts';
import { updateFromTrades, reconcileSetup } from '../src/modules/trade-setups/setup-tracking.service.ts';
import { createWaitService } from '../src/modules/trade-setups/setup-wait.service.ts';
import { createSetupStatusFeed, readPerformanceRevision, readSetupStatus } from '../src/modules/trade-setups/setup-status.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';
import { developmentPaidEmails, seedDevelopmentPaidAccess } from '../src/db/seeds/development.seed.ts';

const { db } = useTestDatabase();
const telegramBotId = 12345;
const service = createSetupService(db, undefined, undefined, telegramBotId);
const makeUser = async (email: string, roleCode = 'USER') => (await db.insert(users)
  .values({ email: email + '@example.test', roleCode, fullName: 'Setup Tester', phone: nextTestPhone(), passwordHash: '-', emailVerifiedAt: new Date() })
  .returning({ id: users.id }))[0]!.id;
const terms = (symbol: string) => ({
  requestId: randomUUID(), symbol, direction: 'LONG', entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
});

test('a free account pays once per actual unlock, paid checks are included and archives respect unlocks', async () => {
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
  assert.deepEqual(await service.check(free, 'BTCUSDT', pendingCheck), { setupId: null, balance: 14, debit: 3 });
  assert.equal((await service.readAccess(free)).balance, 14);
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
  assert.deepEqual(await service.check(free, 'BTCUSDT', pendingCheck), { setupId: null, balance: 14, debit: 3 });
  assert.equal((await service.readAccess(free)).balance, 14);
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
  assert.deepEqual((await alerts()).map(row => row.userId), [paid]);
  await assert.rejects(service.manage(admin, a.id, 'release', undefined, randomUUID(), released.version), { code: 'SETUP_CHANGED' });
  const lastConfirmed = new Date(Date.now() - 60_000);
  await db.update(tradeSetups).set({ trackedThroughAt: lastConfirmed }).where(eq(tradeSetups.id, a.id));
  const paidRequest = randomUUID();
  const included = await service.check(paid, 'BTCUSDT', paidRequest);
  assert.deepEqual(included, { setupId: a.id, balance: 1497, debit: 3 });
  const unlockRequest = randomUUID();
  const receipt = await service.check(free, 'BTCUSDT', unlockRequest);
  assert.deepEqual(receipt, { setupId: a.id, balance: 11, debit: 3 });
  assert.deepEqual(await service.check(free, 'BTCUSDT', unlockRequest), receipt);
  assert.deepEqual(await service.check(free, 'BTCUSDT', randomUUID()), { setupId: a.id, balance: 11, debit: 0 });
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
  assert.equal((await service.readAccess(free)).balance, 11);
  assert.equal((await service.readAccess(free, 'BTCUSDT')).unlockedSetupId, undefined);
  assert.equal((await service.check(paid, 'BTCUSDT', randomUUID())).setupId, null);
  const archive = await service.archive(other, 0);
  const report = await service.analytics('30d');
  assert.deepEqual(report.find(row => row.symbol === 'BTCUSDT'), {
    symbol: 'BTCUSDT', direction: 'LONG', closed: 1, running: 0, entered: 0, targetHits: 0, tp2Hits: 0, stopped: 0,
  });
  assert.equal(archive.items[0]?.canOpen, false);
  assert.equal('entryLow' in archive.items[0]!, false);
  assert.equal('invalidationNote' in archive.items[0]!, false);
  assert.equal('price' in archive.items[0]!.events[0]!, false);
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, true);
  await db.update(subscriptions).set({ endsAt: new Date(now - 1000), terminationReason: 'fixture ended' }).where(eq(subscriptions.userId, paid));
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, true);
  assert.equal((await service.open(paid, a.id)).state, 'CANCELLED');
  assert.deepEqual(await service.check(paid, 'BTCUSDT', paidRequest), included);
  assert.equal((await service.readAccess(paid)).balance, 1494);
  assert.notEqual((await service.publish(admin, terms('BTCUSDT'))).id, a.id);
  for (let index = 0; index < 5; index++) await service.check(other, 'ETHUSDT', randomUUID());
  const concurrent = await Promise.allSettled([service.check(other, 'ETHUSDT', randomUUID()), service.check(other, 'ETHUSDT', randomUUID())]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await service.readAccess(other)).balance, 2);
});

test('Wait unlocks are private, paid once per revision, and end when a replacement is published', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const user = await makeUser('wait-reader');
  const premium = await makeUser('wait-premium');
  const endsAt = new Date(Date.now() + 60_000);
  await db.insert(subscriptions).values({ userId: premium, planCode: 'PREMIUM', startsAt: new Date(Date.now() - 60_000), endsAt, scheduledEndsAt: endsAt });
  const symbol = 'ADAUSDT';
  const wait = createWaitService(db, async () => 'Watch for a sustained move beyond the marked range.');
  const input = { requestId: randomUUID(), notes: 'Private review of yesterday’s limit orders.',
    zones: [{ name: 'Sell Wall', low: '100', high: '105', color: 'red' }] };
  assert.equal((await readSetupStatus(db, symbol)).kind, 'NONE');
  await assert.rejects(wait.prepare(symbol, { ...input, zones: Array(5).fill(input.zones[0]) }), { code: 'INVALID_WAIT' });
  await assert.rejects(wait.prepare(symbol, { ...input, zones: [{ ...input.zones[0], high: '90' }] }), { code: 'INVALID_WAIT_ZONE' });
  await assert.rejects(wait.prepare(symbol, { ...input, notes: '  ' }), { code: 'INVALID_WAIT' });
  const draft = await wait.prepare(symbol, input);
  assert.equal((await readSetupStatus(db, symbol)).kind, 'NONE');
  const feed = createSetupStatusFeed(db, () => {});
  await feed.start();
  try {
    const pending = feed.wait(symbol, 'none', AbortSignal.timeout(3000));
    await new Promise(resolve => setTimeout(resolve, 75));
    await wait.manage(symbol, draft.id, 'publish');
    const visible = await pending;
    assert.equal(visible.kind, 'WAIT');
    if (visible.kind !== 'WAIT') return;
    assert.equal(visible.zones[0]?.name, 'Sell Wall');
    assert.ok(!JSON.stringify(visible).includes(input.notes));
    assert.deepEqual(await db.select().from(tradeSetups).where(eq(tradeSetups.id, draft.id)), []);
    assert.deepEqual(await db.select().from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, draft.id)), []);
    const locked = { kind: 'LOCKED', signalId: draft.id, revision: draft.id };
    assert.deepEqual(await service.signalStatus(user, visible), locked);
    assert.deepEqual(await service.signalStatus(premium, visible), locked);
    await assert.rejects(service.check(user, symbol, randomUUID(), false, null), { code: 'SIGNAL_CHANGED' });
    const requestId = randomUUID();
    const first = await Promise.all([service.check(user, symbol, requestId, false, draft.id), service.check(user, symbol, requestId, false, draft.id)]);
    assert.deepEqual(first[0], { setupId: null, waitId: draft.id, balance: 17, debit: 3 });
    assert.deepEqual(first[1], first[0]);
    assert.deepEqual(await service.check(user, symbol, randomUUID(), false, draft.id), { setupId: null, waitId: draft.id, balance: 17, debit: 0 });
    assert.deepEqual(await service.signalStatus(user, visible), visible);
    assert.deepEqual(await service.signalStatus(premium, visible), locked);
    assert.deepEqual(await service.check(premium, symbol, randomUUID(), false, draft.id), { setupId: null, waitId: draft.id, balance: 1497, debit: 3 });
    assert.deepEqual(await service.signalStatus(premium, visible), visible);
    const direction = await service.publish(admin.id, { ...terms(symbol), direction: 'SHORT', stop: '110', targetOne: '98', targetTwo: '95' });
    assert.equal((await readSetupStatus(db, symbol)).kind, 'WAIT');
    const tracked = new Date();
    await db.update(tradeSetups).set({ trackingReadyAt: tracked, trackedThroughAt: tracked,
      explanation: { thesis: 'Reviewed trade.', evidence: 'Reviewed range.', entry: 'Watch the zone.', invalidation: 'See stop.' } }).where(eq(tradeSetups.id, direction.id));
    const nextStatus = feed.wait(symbol, visible.revision, AbortSignal.timeout(3000));
    const released = await service.manage(admin.id, direction.id, 'release', undefined, randomUUID(), direction.version);
    const status = await nextStatus;
    assert.equal(status.kind, 'SETUP');
    assert.equal(status.kind === 'SETUP' && status.direction, 'SHORT');
    assert.equal(await wait.read(symbol), null);
    assert.deepEqual(await service.signalStatus(user, status), { kind: 'LOCKED', signalId: direction.id, revision: status.revision });
    await assert.rejects(service.open(premium, direction.id), { code: 'SETUP_LOCKED' });
    await assert.rejects(service.check(user, symbol, randomUUID(), false, draft.id), { code: 'SIGNAL_CHANGED' });
    assert.deepEqual(await service.check(user, symbol, requestId, false, draft.id), first[0]);
    const requests = await Promise.all([service.check(user, symbol, randomUUID()), service.check(user, symbol, randomUUID())]);
    assert.deepEqual(requests.map(result => result.debit).sort(), [0, 3]);
    assert.ok(requests.every(result => result.setupId === direction.id && result.balance === 14));
    await service.manage(admin.id, direction.id, 'cancel', undefined, randomUUID(), released.version);
    assert.equal((await readSetupStatus(db, symbol)).kind, 'NONE');
    const noZones = await wait.prepare(symbol, { ...input, requestId: randomUUID(), zones: [] });
    await wait.manage(symbol, noZones.id, 'publish');
    assert.equal((await service.check(user, symbol, randomUUID(), false, noZones.id)).debit, 3);
    const replacement = await wait.prepare(symbol, { ...input, requestId: randomUUID() });
    await wait.manage(symbol, replacement.id, 'discard');
    const stillPublished = await readSetupStatus(db, symbol);
    assert.equal(stillPublished.revision, noZones.id);
    assert.deepEqual(stillPublished.kind === 'WAIT' && stillPublished.zones, []);
    assert.deepEqual(await service.signalStatus(user, stillPublished), stillPublished);
    const revision = await wait.prepare(symbol, { ...input, requestId: randomUUID() });
    await wait.manage(symbol, revision.id, 'publish');
    assert.deepEqual(await service.signalStatus(user, await readSetupStatus(db, symbol)), { kind: 'LOCKED', signalId: revision.id, revision: revision.id });
    assert.equal((await service.check(user, symbol, randomUUID(), false, revision.id)).debit, 3);
    await wait.manage(symbol, revision.id, 'clear');
    assert.equal((await readSetupStatus(db, symbol)).kind, 'NONE');
    assert.deepEqual(await service.check(user, symbol, randomUUID(), false, null), { setupId: null, balance: 5, debit: 3 });
  } finally { feed.stop(); }
});

test('Wait stays live through recoverable analysis, then Long and Short replace it on approval', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const customer = await makeUser('wait-recovery-reader');
  const wait = createWaitService(db, async () => 'Watch for the market to hold the range before assigning a direction.');
  let tradeId = 0;
  const quoted = createSetupService(db, undefined, async () => ({ a: ++tradeId, p: '101.25', T: Date.now() }));
  const modelCalls: string[] = [];
  const completedDuringWork: number[] = [];
  let jobId: string;
  let currentDirection: 'LONG' | 'SHORT';
  const modelTransport: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    assert.equal(url.hostname, 'api.groq.com');
    const { model, messages, response_format } = JSON.parse(String(init?.body));
    const summaryOnly = response_format.json_schema.name === 'setup_summary_recovery';
    modelCalls.push(summaryOnly ? `${model}:summary` : model);
    const [job] = await db.select().from(setupAnalysisJobs).where(eq(setupAnalysisJobs.setupId, jobId));
    completedDuringWork.push(job!.attemptCount);
    if (model === 'openai/gpt-oss-120b' && !summaryOnly) {
      return Response.json({ error: { message: 'Fixture could not produce the schema', code: 'json_validate_failed' } }, { status: 400 });
    }
    if (summaryOnly) {
      assert.deepEqual(Object.keys(response_format.json_schema.schema.properties), ['summary']);
      assert.equal(JSON.parse(messages[1].content).observations, undefined);
    } else {
      assert.match(messages[0].content, /prior result failed validation/);
      if (currentDirection === 'LONG') {
        return Response.json({ error: { message: 'Fixture fallback unavailable' } }, { status: 503 });
      }
    }
    return Response.json({
      id: 'mock-completion', created: 0, object: 'chat.completion', model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({
        summary: 'Holding the published entry zone would support a move in the reviewed direction.',
        ...(summaryOnly ? {} : { analysis: 'The hourly trend measures are close, giving limited confirmation.', evidenceIds: ['trend'] }),
      }) } }],
    });
  };
  const loadContext = async (setup: typeof tradeSetups.$inferSelect) => {
    const hour = 3_600_000;
    const end = Math.floor(+setup.publishedAt / hour) * hour;
    return prepareSetupContext(setup, Array.from({ length: 120 }, (_, index) => {
      const at = end - (120 - index) * hour;
      return [at, '100', '105', '99', '103', '12', at + hour - 1];
    }));
  };

  for (const [symbol, direction] of [['ADAUSDT', 'LONG'], ['ETHUSDT', 'SHORT']] as const) {
    currentDirection = direction;
    const watch = await wait.prepare(symbol, { requestId: randomUUID(), notes: 'Private range review.' });
    await wait.manage(symbol, watch.id, 'publish');
    assert.equal((await quoted.check(customer, symbol, randomUUID(), false, watch.id)).waitId, watch.id);
    const draft = await quoted.publish(admin.id, { ...terms(symbol), direction,
      ...(direction === 'SHORT' ? { stop: '110', targetOne: '98', targetTwo: '95' } : {}) });
    jobId = draft.id;
    const jobFilter = eq(setupAnalysisJobs.setupId, draft.id);
    const stillWait = await readSetupStatus(db, symbol);
    assert.equal(stillWait.revision, watch.id);
    await assert.rejects(quoted.manage(admin.id, draft.id, 'release', null, randomUUID(), draft.version), { code: 'ANALYSIS_NOT_READY' });
    await db.update(setupAnalysisJobs).set({ leaseId: randomUUID(), nextAttemptAt: new Date(Date.now() + 40_000) }).where(jobFilter);
    await assert.rejects(quoted.manage(admin.id, draft.id, 'retry_analysis', null, randomUUID(), draft.version), { code: 'ANALYSIS_NOT_RETRYABLE' });
    await db.update(setupAnalysisJobs).set({ nextAttemptAt: new Date(Date.now() - 20_000) }).where(jobFilter);
    assert.equal((await quoted.adminList(symbol))?.analysisDelayed, true);
    if (direction === 'LONG') {
      await quoted.manage(admin.id, draft.id, 'retry_analysis', null, randomUUID(), draft.version);
      assert.equal((await quoted.adminList(symbol))?.analysisDelayed, false);
    }
    await db.update(setupAnalysisJobs).set({ nextAttemptAt: new Date(Date.now() - 86_400_000),
      ...(direction === 'SHORT' ? { promptVersion: 'setup-evidence-analysis-v2' } : {}) }).where(jobFilter);
    const stop = startSetupAnalysis(db, pino({ level: 'silent' }), { GROQ_API_KEY: 'test-only' }, { loadContext, modelTransport });
    await stop();
    const review = await quoted.adminList(symbol);
    const outcomes = await db.select({ outcome: setupAnalysisAttempts.outcome }).from(setupAnalysisAttempts)
      .where(eq(setupAnalysisAttempts.setupId, draft.id));
    assert.equal(review?.analysisStatus, 'READY', JSON.stringify(outcomes));
    assert.equal(review?.analysisAttempts, 1);
    if (direction === 'LONG') assert.equal(review?.explanation?.evidence, 'Market evidence is omitted from this summary.');
    assert.equal((await readSetupStatus(db, symbol)).revision, watch.id);
    const released = await quoted.manage(admin.id, draft.id, 'release', null, randomUUID(), review!.version);
    assert.equal(released.state, 'ACTIVE');
    assert.equal(released.events[0]?.price, '101.25');
    assert.equal(released.events[0]?.time, released.releasedAt?.toISOString());
    const status = await readSetupStatus(db, symbol);
    assert.equal(status.kind, 'SETUP');
    assert.equal((await quoted.signalStatus(customer, status)).kind, 'LOCKED');
    await assert.rejects(quoted.check(customer, symbol, randomUUID(), false, watch.id), { code: 'SIGNAL_CHANGED' });
    assert.equal((await quoted.check(customer, symbol, randomUUID(), false, draft.id)).debit, 3);
    assert.equal((await quoted.open(customer, draft.id)).direction, direction);
    assert.equal(await wait.read(symbol), null);
    await quoted.manage(admin.id, draft.id, 'close', 'End the workflow fixture.', randomUUID(), released.version);
    assert.equal((await quoted.open(customer, draft.id)).state, 'MANUALLY_CLOSED');
  }
  assert.deepEqual(modelCalls, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b:summary',
    'openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  assert.deepEqual(completedDuringWork, [0, 0, 0, 0, 0]);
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

test('a failed run waits for a manual retry with the same setup, context and published Wait', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const symbol = 'AVAXUSDT';
  const wait = createWaitService(db, async () => 'The range needs confirmation before choosing a direction.');
  const watch = await wait.prepare(symbol, { requestId: randomUUID(), notes: 'Private review of the prior range.' });
  await wait.manage(symbol, watch.id, 'publish');
  const draft = await service.publish(admin.id, { ...terms(symbol), adminAnalysis: 'Watch for support around the published zone.' });
  const jobFilter = eq(setupAnalysisJobs.setupId, draft.id);
  const overdue = () => new Date(Date.now() - 86_400_000);
  const logger = pino({ level: 'silent' });
  const env = { GROQ_API_KEY: 'test-only' };
  let contextLoads = 0;
  let modelCalls = 0;
  let providerLimited = true;
  const loadContext = async (setup: typeof tradeSetups.$inferSelect) => {
    assert.equal(setup.id, draft.id);
    contextLoads++;
    const hour = 3_600_000;
    const end = Math.floor(+setup.publishedAt / hour) * hour;
    return prepareSetupContext(setup, Array.from({ length: 120 }, (_, index) => {
      const at = end - (120 - index) * hour;
      return [at, '100', '105', '99', '103', '12', at + hour - 1];
    }));
  };
  const modelTransport: typeof fetch = async (_input, init) => {
    modelCalls++;
    if (providerLimited) return Response.json({ error: { message: 'Fixture rate limit' } }, {
      status: 429, headers: { 'Retry-After': '90' },
    });
    const { model } = JSON.parse(String(init?.body));
    return Response.json({ id: 'mock-completion', created: 0, object: 'chat.completion', model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({
        summary: 'A steady hold in the entry zone could favor a continuation.', analysis: '', evidenceIds: [],
      }) } }],
    });
  };
  const runWorker = async () => {
    const stop = startSetupAnalysis(db, logger, env, { loadContext, modelTransport });
    await stop();
  };

  await db.update(setupAnalysisJobs).set({ nextAttemptAt: overdue() }).where(jobFilter);
  await runWorker();
  const failed = await service.adminList(symbol);
  assert.equal(failed?.analysisStatus, 'EXHAUSTED');
  assert.ok(failed.analysisRetryAvailableAt && +failed.analysisRetryAvailableAt > Date.now());
  await assert.rejects(service.manage(admin.id, draft.id, 'retry_analysis', null, randomUUID(), draft.version), { code: 'ANALYSIS_COOLDOWN' });
  const [blockedJob] = await db.select().from(setupAnalysisJobs).where(jobFilter);
  assert.equal(blockedJob?.attemptCount, 1);
  assert.ok(blockedJob?.contextHash);

  await db.update(setupAnalysisJobs).set({ nextAttemptAt: overdue() }).where(jobFilter);
  await runWorker();
  assert.equal(modelCalls, 1, 'Cooldown expiry must not start another run');
  assert.equal((await service.adminList(symbol))?.analysisRetryAvailableAt, null);

  // A saved automatic retry from an older server is also treated as waiting for the admin.
  await db.update(setupAnalysisJobs).set({ state: 'PENDING' }).where(jobFilter);
  assert.equal((await service.adminList(symbol))?.analysisStatus, 'EXHAUSTED');
  await runWorker();
  assert.equal(modelCalls, 1);
  const [pausedJob] = await db.select().from(setupAnalysisJobs).where(jobFilter);
  assert.equal(pausedJob?.state, 'EXHAUSTED');

  const manual = await service.manage(admin.id, draft.id, 'retry_analysis', null, randomUUID(), draft.version);
  assert.equal(manual.id, draft.id);
  assert.equal(manual.analysisStatus, 'PENDING');
  await db.update(setupAnalysisJobs).set({ nextAttemptAt: overdue() }).where(jobFilter);
  providerLimited = false;
  await runWorker();
  const ready = await service.adminList(symbol);
  const [readyJob] = await db.select().from(setupAnalysisJobs).where(jobFilter);
  assert.equal(ready?.analysisStatus, 'READY');
  assert.equal(ready?.releasedAt, null);
  assert.equal(readyJob?.contextHash, blockedJob.contextHash);
  assert.equal(contextLoads, 1);
  assert.equal(modelCalls, 2);
  assert.equal((await readSetupStatus(db, symbol)).revision, watch.id);
  await service.manage(admin.id, draft.id, 'cancel', null, randomUUID(), ready!.version);
  await wait.manage(symbol, watch.id, 'clear');
});

test('recovery after downtime checks the latest price directly and allows manual closure', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const now = Date.now();
  const staleAt = new Date(now - 3_600_000);
  const [setup] = await db.insert(tradeSetups).values({
    id: randomUUID(), publisherId: admin.id, symbol: 'ADAUSDT', direction: 'LONG',
    entryLow: '1.00', entryHigh: '1.05', targetOne: '1.10', targetTwo: '1.20', stop: '0.90',
    state: 'ACTIVE', publishedAt: staleAt, releasedAt: staleAt,
    trackingReadyAt: staleAt, trackedThroughAt: staleAt, trackingIssue: 'UNAVAILABLE', lastTradeId: 100, version: 3,
    events: [{ kind: 'ENTRY', time: staleAt.toISOString(), price: '1.02', tradeId: 50 }],
    explanation: { thesis: 'Saved setup.', evidence: 'Saved evidence.', entry: 'Published entry.', invalidation: 'Published stop.' },
  }).returning();
  assert.ok(setup);

  const calls: Array<{ path: string; params: Record<string, string> }> = [];
  await reconcileSetup(db, setup, [], {
    now: () => now,
    market: async (path, params) => {
      calls.push({ path, params });
      return [{ a: 500_000, p: '1.0300', T: now - 500 }];
    },
  });
  assert.deepEqual(calls, [{ path: 'aggTrades', params: { symbol: 'ADAUSDT', limit: '1' } }]);

  const [recovered] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, setup.id));
  assert.ok(recovered);
  assert.equal(recovered.lastTradeId, 500_000);
  assert.equal(recovered.trackingIssue, null);
  assert.equal(+recovered.trackedThroughAt!, now);

  const closed = await service.manage(admin.id, setup.id, 'close', 'Closed after recovery', randomUUID(), recovered.version);
  assert.equal(closed.state, 'MANUALLY_CLOSED');
});

test('recovery uses fresh live stream price without REST backfill and settles reached target', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const now = Date.now();
  const staleAt = new Date(now - 3_600_000);
  const [setup] = await db.insert(tradeSetups).values({
    id: randomUUID(), publisherId: admin.id, symbol: 'ETHUSDT', direction: 'LONG',
    entryLow: '2000', entryHigh: '2050', targetOne: '2100', targetTwo: '2200', stop: '1900',
    state: 'ACTIVE', publishedAt: staleAt, releasedAt: staleAt,
    trackingReadyAt: staleAt, trackedThroughAt: staleAt, lastTradeId: 200, version: 2,
    events: [{ kind: 'ENTRY', time: staleAt.toISOString(), price: '2020', tradeId: 150 }],
    explanation: { thesis: 'Saved setup.', evidence: 'Saved evidence.', entry: 'Published entry.', invalidation: 'Published stop.' },
  }).returning();
  assert.ok(setup);

  let restCalls = 0;
  await reconcileSetup(db, setup, [
    { a: 900_000, p: '2080.00', T: now - 2000 },
    { a: 900_001, p: '2205.00', T: now - 1000 },
  ], {
    now: () => now,
    market: async () => { restCalls++; return []; },
  });
  assert.equal(restCalls, 0);

  const [settled] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, setup.id));
  assert.ok(settled);
  assert.equal(settled.state, 'TP2');
  assert.equal(settled.lastTradeId, 900_001);
  assert.ok(settled.closedAt);
});

test('preparing an already triggered long or short uses the observed quote, including exact boundaries', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const long = terms('XRPUSDT');
  const short = { ...long, direction: 'SHORT', targetOne: '98', targetTwo: '95', stop: '105' };
  const cases = [[long, '103.2500'], [long, '100.0000'], [short, '99.7500'], [short, '102.0000']] as const;

  for (const [index, [levels, price]] of cases.entries()) {
    const quoted = createSetupService(db, undefined, async () => ({ a: 30 + index, T: Date.now() - 50, p: price }));
    const request = { ...levels, requestId: randomUUID() };
    const setup = await quoted.publish(admin.id, request);
    assert.equal(setup.state, 'ACTIVE');
    assert.equal(setup.trackingState, 'CURRENT');
    assert.equal(setup.events[0]?.price, price);
    assert.equal(setup.events[0]?.time, setup.publishedAt.toISOString());
    assert.deepEqual(setup.events.map(event => event.kind), ['ENTRY']);
    assert.deepEqual((await quoted.publish(admin.id, request)).events, setup.events);
    await quoted.manage(admin.id, setup.id, 'cancel', null, randomUUID(), setup.version);
  }
});

test('approving a waiting draft can activate at the publication quote during recovery', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  let price = '99.0000';
  let tradeId = 13;
  const quoted = createSetupService(db, undefined, async () => ({ a: tradeId, T: Date.now() - 20, p: price }));
  const setup = await quoted.publish(admin.id, terms('XRPUSDT'));
  assert.equal(setup.state, 'WAITING');
  const explanation = { thesis: 'Saved setup.', evidence: 'Saved evidence.', entry: 'Entry condition.', invalidation: 'Stop condition.' };
  await db.update(tradeSetups).set({ explanation, trackingIssue: 'UNAVAILABLE' }).where(eq(tradeSetups.id, setup.id));
  price = '104.1350';
  tradeId = 30000;
  const released = await quoted.manage(admin.id, setup.id, 'release', null, randomUUID(), setup.version);
  assert.equal(released.state, 'ACTIVE');
  assert.equal(released.trackingState, 'CURRENT');
  assert.equal(released.events[0]?.time, released.releasedAt?.toISOString());
  assert.equal(released.events[0]?.price, price);
  assert.equal(released.events[0]?.tradeId, tradeId);

  await quoted.manage(admin.id, setup.id, 'close', 'End fixture', randomUUID(), released.version);
  const privateActive = await quoted.publish(admin.id, terms('XRPUSDT'));
  price = '103.2300';
  tradeId++;
  await db.update(tradeSetups).set({ explanation }).where(eq(tradeSetups.id, privateActive.id));
  const publicActive = await quoted.manage(admin.id, privateActive.id, 'release', null, randomUUID(), privateActive.version);
  assert.equal(publicActive.state, 'ACTIVE');
  assert.equal(publicActive.events.length, 1);
  assert.equal(publicActive.events[0]?.price, price);
  assert.equal(publicActive.events[0]?.time, publicActive.releasedAt?.toISOString());
});

test('an old restart quote cannot advance tracking or block cancellation or other pairs', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const now = Date.now();
  const staleAt = new Date(now - 60_000);
  const [setup] = await db.insert(tradeSetups).values({
    id: randomUUID(), publisherId: admin.id, symbol: 'ADAUSDT', direction: 'LONG',
    entryLow: '1', entryHigh: '1.05', targetOne: '1.1', targetTwo: '1.2', stop: '0.9',
    publishedAt: staleAt, releasedAt: staleAt, trackedThroughAt: staleAt, trackingReadyAt: staleAt, lastTradeId: 40,
    explanation: { thesis: 'Saved setup.', evidence: 'Saved evidence.', entry: 'Entry condition.', invalidation: 'Stop condition.' },
  }).returning();
  assert.ok(setup);
  await assert.rejects(reconcileSetup(db, setup, [], {
    now: () => now, market: async () => [{ a: 41, p: '1.07', T: +staleAt }],
  }), { code: 'MARKET_UNAVAILABLE' });
  assert.equal((await service.adminList(setup.symbol))?.trackingState, 'STALE');
  const otherPair = await createSetupService(db, undefined, async () => ({ a: 1, p: '99', T: Date.now() }))
    .publish(admin.id, terms('ETHUSDT'));
  assert.equal(otherPair.trackingState, 'CURRENT');
  const cancelled = await service.manage(admin.id, setup.id, 'cancel', null, randomUUID(), setup.version);
  assert.equal(cancelled.state, 'CANCELLED');
  assert.deepEqual(cancelled.events.map(event => event.kind), ['CANCELLED']);
});

test('gold and silver setup drafts store the Futures venue and enforce the contract tick', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  for (const symbol of ['XAUUSDT', 'XAGUSDT']) {
    await assert.rejects(service.publish(admin.id, { ...terms(symbol), targetOne: '105.001' }), { code: 'targetOne' });
    const draft = await service.publish(admin.id, { ...terms(symbol), targetOne: '105.01' });
    const listed = await service.adminList(symbol);
    assert.equal(listed?.id, draft.id);
    assert.equal(listed.venue, 'BINANCE');
    assert.equal(listed.marketType, 'FUTURES');
    assert.equal(listed.tickSize, '0.01000000');
  }
});

test('performance shows active TP1 setups live, tracks TP2, excludes TP1_STOP from stopped counts, and notifies listeners', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  assert.ok(admin);
  const paid = await makeUser('perf-paid');
  const unlocked = await makeUser('perf-unlocked');
  const endsAt = new Date(Date.now() + 3600_000);
  await db.insert(subscriptions).values({ userId: paid, planCode: 'PREMIUM', startsAt: new Date(Date.now() - 60_000), endsAt, scheduledEndsAt: endsAt });

  const now = new Date();
  await db.update(tradeSetups).set({ state: 'CANCELLED', closedAt: new Date(+now - 20_000) })
    .where(and(inArray(tradeSetups.symbol, ['XAUUSDT', 'XAGUSDT']), isNull(tradeSetups.releasedAt)));
  const [tp1Setup] = await db.insert(tradeSetups).values({
    id: randomUUID(), publisherId: admin.id, symbol: 'XAUUSDT', direction: 'LONG',
    entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
    publishedAt: new Date(+now - 10_000), releasedAt: new Date(+now - 10_000),
    state: 'ACTIVE', trackingReadyAt: now, trackedThroughAt: now, lastTradeId: 10, version: 2,
    events: [{ kind: 'ENTRY', time: new Date(+now - 9000).toISOString(), price: '101', tradeId: 10 }],
    explanation: { thesis: 'Active setup.', evidence: 'Evidence.', entry: 'Zone.', invalidation: 'Stop.' },
  }).returning();
  assert.ok(tp1Setup);

  const beforeRev = await readPerformanceRevision(db, false);
  const feed = createSetupStatusFeed(db, () => {});
  await feed.start();
  try {
    const waiting = feed.waitPerformance(beforeRev, false, AbortSignal.timeout(3000));
    await new Promise(resolve => setTimeout(resolve, 75));
    await reconcileSetup(db, tp1Setup, [{ a: 11, T: +now, p: '105.00' }], {
      now: () => +now + 100,
      liveConnected: true,
    });
    const afterTp1 = await waiting;
    assert.notEqual(afterTp1.revision, beforeRev);

    const paidArchive = await service.archive(paid, 0);
    const liveItem = paidArchive.items.find(item => item.id === tp1Setup.id);
    assert.ok(liveItem, 'Active TP1 setup should appear in archive immediately');
    assert.equal(liveItem.state, 'ACTIVE');
    assert.equal(liveItem.closedAt, null);
    assert.equal(liveItem.canOpen, false, 'Paid user without explicit unlock cannot open live setup');

    await service.check(unlocked, 'XAUUSDT', randomUUID());
    const unlockedArchive = await service.archive(unlocked, 0);
    assert.equal(unlockedArchive.items.find(item => item.id === tp1Setup.id)?.canOpen, true);

    const runningCounts = (await service.analytics('30d')).find(row => row.symbol === 'XAUUSDT' && row.direction === 'LONG');
    assert.equal(runningCounts?.running, 1);
    assert.equal(runningCounts?.targetHits, 1);
    assert.equal(runningCounts?.tp2Hits, 0);
    assert.equal(runningCounts?.stopped, 0);

    // Same setup hits TP2
    const [reloaded] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, tp1Setup.id));
    await reconcileSetup(db, reloaded!, [{ a: 12, T: +now + 200, p: '110.00' }], {
      now: () => +now + 300,
      liveConnected: true,
    });
    const tp2Counts = (await service.analytics('30d')).find(row => row.symbol === 'XAUUSDT' && row.direction === 'LONG');
    assert.equal(tp2Counts?.running, 0);
    assert.equal(tp2Counts?.closed, 1);
    assert.equal(tp2Counts?.tp2Hits, 1);
    assert.equal(tp2Counts?.targetHits, 1);
    assert.equal(tp2Counts?.stopped, 0);

    // TP1 -> SL should count as TP1 hit (not stopped) and hide STOP event from customer archive
    const [tp1Stop] = await db.insert(tradeSetups).values({
      id: randomUUID(), publisherId: admin.id, symbol: 'XAGUSDT', direction: 'LONG',
      entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
      publishedAt: new Date(+now - 10_000), releasedAt: new Date(+now - 10_000), closedAt: now,
      state: 'TP1_STOP', trackingReadyAt: now, trackedThroughAt: now, lastTradeId: 30, version: 4,
      events: [
        { kind: 'ENTRY', time: new Date(+now - 9000).toISOString(), price: '101', tradeId: 20 },
        { kind: 'TP1', time: new Date(+now - 5000).toISOString(), price: '105', tradeId: 25 },
        { kind: 'STOP', time: now.toISOString(), price: '95', tradeId: 30 },
      ],
      explanation: { thesis: 'TP1 then SL.', evidence: 'Evidence.', entry: 'Zone.', invalidation: 'Stop.' },
    }).returning();
    assert.ok(tp1Stop);

    const xagCustomerItem = (await service.archive(paid, 0)).items.find(item => item.id === tp1Stop.id);
    assert.ok(xagCustomerItem);
    assert.deepEqual(xagCustomerItem.events.map(e => e.kind), ['ENTRY', 'TP1']);
    const xagAdminItem = (await service.archive(admin.id, 0, true)).items.find(item => item.id === tp1Stop.id);
    assert.deepEqual(xagAdminItem?.events.map(e => e.kind), ['ENTRY', 'TP1', 'STOP']);
    const xagCounts = (await service.analytics('30d')).find(row => row.symbol === 'XAGUSDT' && row.direction === 'LONG');
    assert.deepEqual(xagCounts, {
      symbol: 'XAGUSDT', direction: 'LONG', closed: 1, running: 0, entered: 1, targetHits: 1, tp2Hits: 0, stopped: 0,
    });
  } finally {
    feed.stop();
  }
});
