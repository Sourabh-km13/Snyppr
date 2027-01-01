import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { sessions } from '../src/db/schemas/sessions.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../src/db/schemas/setup-telegram.schema.ts';
import { telegramLinkChallenges } from '../src/db/schemas/telegram-link-challenges.schema.ts';
import { telegramBotState, telegramChatPacing, telegramUpdates } from '../src/db/schemas/telegram-worker.schema.ts';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { createAccessTokens } from '../src/modules/auth/utils/access-token.util.ts';
import { createSetupRouter } from '../src/modules/trade-setups/setup.routes.ts';
import { readSetupTelegram } from '../src/modules/trade-setups/setup-telegram.config.ts';
import { createTelegramSender } from '../src/modules/trade-setups/setup-telegram-delivery.ts';
import { createTelegramLinkService } from '../src/modules/trade-setups/setup-telegram.service.ts';
import type { SendOutcome, TelegramTransport } from '../src/modules/trade-setups/setup-telegram.transport.ts';
import { maintainTelegram, startSetupTelegram } from '../src/modules/trade-setups/setup-telegram-worker.ts';
import { createSetupService } from '../src/modules/trade-setups/setup.service.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const config = readSetupTelegram({
  SETUP_TELEGRAM_ENABLED: 'true', SETUP_TELEGRAM_BOT_TOKEN: '12345:fixture-only',
  SETUP_TELEGRAM_BOT_USERNAME: 'snyppr_test_bot', SETUP_TELEGRAM_LINK_ORIGIN: 'https://workspace.example.test',
  SETUP_TELEGRAM_LINK_SECRET: 'a'.repeat(64),
})!;
const links = createTelegramLinkService(db, config);
const ip = '127.0.0.1';

async function addSession(userId: string) {
  const sessionId = randomUUID();
  await db.insert(sessions).values({
    id: sessionId, userId, refreshHash: sessionId.replaceAll('-', '').repeat(2), createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60 * 60_000), lastRefreshedAt: new Date(),
  });
  return { userId, sessionId };
}

async function account(roleCode = 'USER', planCode = 'PREMIUM') {
  const [user] = await db.insert(users).values({
    email: randomUUID() + '@example.test', fullName: 'Telegram fixture', roleCode,
    phone: nextTestPhone(), passwordHash: '-', emailVerifiedAt: new Date(),
  }).returning({ id: users.id });
  const endsAt = new Date(Date.now() + 60 * 60_000);
  if (planCode !== 'FREE') await db.insert(subscriptions).values({
    userId: user!.id, planCode, startsAt: new Date(Date.now() - 60_000), endsAt, scheduledEndsAt: endsAt,
  });
  return addSession(user!.id);
}

test('Telegram stays unavailable until a worker verifies and takes over after the owner stops', { timeout: 8_000 }, async () => {
  const bot = { ...config, botId: config.botId + 1, paused: true };
  const service = createTelegramLinkService(db, bot);
  const owner = await account();
  const initial = await service.status(owner);
  assert.equal(initial.available, false);
  await assert.rejects(service.issue(owner, ip, initial.context), { code: 'TELEGRAM_UNAVAILABLE' });

  const logger = pino({ level: 'silent' });
  const workerApi = (onPoll: () => void): TelegramTransport => ({
    verify: async () => true,
    poll: async (_offset, signal) => { onPoll(); await delay(10_000, undefined, { signal }); return []; },
    send: async () => { throw new Error('No Telegram requests expected'); },
  });
  let firstPolled = false;
  let standbyPolled = false;
  const stopFirst = startSetupTelegram(db, pool, logger, bot, workerApi(() => { firstPolled = true; }));
  let stopNext: (() => Promise<void>) | undefined;
  async function waitForPoll(polled: () => boolean) {
    const signal = AbortSignal.timeout(5_000);
    while (!polled()) await delay(25, undefined, { signal });
  }
  try {
    await waitForPoll(() => firstPolled);
    assert.equal((await service.status(owner)).available, true);
    stopNext = startSetupTelegram(db, pool, logger, bot, workerApi(() => { standbyPolled = true; }));
    await delay(250);
    assert.equal(standbyPolled, false);
    await stopFirst();
    await waitForPoll(() => standbyPolled);
    assert.equal(standbyPolled, true);
    assert.equal((await service.status(owner)).available, true);
  } finally {
    await stopFirst();
    await stopNext?.();
  }
  assert.equal((await service.status(owner)).available, false);
});

function start(update_id: number, chatId: number, startUrl: string) {
  return { update_id, message: {
    chat: { type: 'private', id: chatId }, from: { id: chatId, is_bot: false },
    text: '/start ' + new URL(startUrl).searchParams.get('start'), date: Math.floor(Date.now() / 1000),
  } };
}

test('a PREMIUM user verifies in the original session, then opts in explicitly', async () => {
  await db.insert(telegramBotState).values({ botId: config.botId });
  const owner = await account();
  const otherSession = await addSession(owner.userId);
  const initial = await links.status(owner);
  assert.equal(initial.eligible, true);
  const challenge = await links.issue(owner, ip, initial.context);
  const update = start(100, 5100, challenge.startUrl);
  const proof = await links.receive(update);
  assert.match(proof?.code ?? '', /^\d{8}$/);
  assert.equal(await links.receive(update), undefined);
  assert.equal((await links.status(owner)).linked, false);
  await assert.rejects(links.confirm(otherSession, ip, initial.context, challenge.challengeId, proof!.code), { code: 'STALE_CONTEXT' });
  const otherContext = (await links.status(otherSession)).context;
  await assert.rejects(links.confirm(otherSession, ip, otherContext, challenge.challengeId, proof!.code), { code: 'INVALID_INPUT' });
  const confirmed = await links.confirm(owner, ip, initial.context, challenge.challengeId, proof!.code);
  assert.equal(confirmed.linked, true);
  assert.equal(confirmed.enabled, false);
  assert.equal((await links.preferences(owner, initial.context, true)).effective, true);
  const [destinationBefore] = await db.select().from(setupTelegramLinks).where(eq(setupTelegramLinks.userId, owner.userId));
  await db.update(telegramBotState).set({ authorizationFailed: true }).where(eq(telegramBotState.botId, config.botId));
  try {
    assert.equal((await links.preferences(owner, initial.context, false)).enabled, false);
    const restored = await links.preferences(owner, initial.context, true);
    assert.equal(restored.linked, true);
    assert.equal(restored.enabled, true);
    assert.equal(restored.available, false);
    assert.equal(restored.effective, false);
    const [destinationAfter] = await db.select().from(setupTelegramLinks).where(eq(setupTelegramLinks.userId, owner.userId));
    assert.equal(destinationAfter?.generation, destinationBefore?.generation);
  } finally {
    await db.update(telegramBotState).set({ authorizationFailed: false }).where(eq(telegramBotState.botId, config.botId));
  }
  assert.equal((await links.status(owner)).effective, true);
  await assert.rejects(links.confirm(owner, ip, initial.context, challenge.challengeId, proof!.code), { code: 'INVALID_INPUT' });
  assert.deepEqual(await db.select().from(telegramLinkChallenges).where(eq(telegramLinkChallenges.userId, owner.userId)), []);
  await links.unlink(owner, initial.context);
});

test('wrong attempts persist and the fifth attempt consumes the challenge', async () => {
  const owner = await account();
  const { context } = await links.status(owner);
  const challenge = await links.issue(owner, ip, context);
  const proof = (await links.receive(start(101, 5101, challenge.startUrl)))!;
  const wrong = proof.code === '00000000' ? '00000001' : '00000000';
  const afterRestart = createTelegramLinkService(db, config);
  for (let index = 0; index < 5; index++) {
    await assert.rejects(afterRestart.confirm(owner, ip, context, challenge.challengeId, wrong), { code: 'INVALID_INPUT' });
    const rows = await db.select({ attempts: telegramLinkChallenges.attempts }).from(telegramLinkChallenges)
      .where(eq(telegramLinkChallenges.userId, owner.userId));
    assert.deepEqual(rows, index === 4 ? [] : [{ attempts: index + 1 }]);
  }
  await assert.rejects(links.confirm(owner, ip, context, challenge.challengeId, proof.code), { code: 'INVALID_INPUT' });
});

test('revoking the current session prevents a Telegram candidate from linking', async () => {
  const owner = await account();
  const { context } = await links.status(owner);
  const challenge = await links.issue(owner, ip, context);
  await db.update(sessions).set({ revokedAt: sql`statement_timestamp()` }).where(eq(sessions.id, owner.sessionId));
  assert.equal(await links.receive(start(102, 5102, challenge.startUrl)), undefined);
  await assert.rejects(links.confirm(owner, ip, context, challenge.challengeId, '00000000'), { code: 'INVALID_SESSION' });
});

test('a failed checkpoint rolls back both deduplication and the challenge mutation', async () => {
  const ip = '127.0.0.2';
  const owner = await account();
  const { context } = await links.status(owner);
  const challenge = await links.issue(owner, ip, context);
  await db.insert(telegramBotState).values({ botId: config.botId }).onConflictDoNothing();
  await db.execute(sql`alter table telegram_bot_state add constraint telegram_checkpoint_fixture check (last_update_id is distinct from 109)`);
  const event = start(109, 5109, challenge.startUrl);
  try {
    await assert.rejects(links.receive(event));
    assert.deepEqual(await db.select().from(telegramUpdates).where(eq(telegramUpdates.updateId, event.update_id)), []);
    const [pending] = await db.select().from(telegramLinkChallenges).where(eq(telegramLinkChallenges.id, challenge.challengeId));
    assert.ok(pending?.tokenDigest);
    assert.equal(pending.codeMac, null);
  } finally {
    await db.execute(sql`alter table telegram_bot_state drop constraint telegram_checkpoint_fixture`);
  }
  assert.match((await links.receive(event))!.code, /^\d{8}$/);
});

test('concurrent verified claims of one chat have one owner, and /stop and block disable delivery', async () => {
  const owners = await Promise.all([account(), account()]);
  const requests = await Promise.all(owners.map(async (owner, index) => {
    const { context } = await links.status(owner);
    const challenge = await links.issue(owner, ip, context);
    const proof = (await links.receive(start(103 + index, 5103, challenge.startUrl)))!;
    return { owner, context, challenge, proof };
  }));
  const confirmations = await Promise.allSettled(requests.map(({ owner, context, challenge, proof }) =>
    links.confirm(owner, ip, context, challenge.challengeId, proof.code)));
  assert.equal(confirmations.filter(result => result.status === 'fulfilled').length, 1);
  const denied = confirmations.find(result => result.status === 'rejected');
  assert.equal(denied?.reason.code, 'TELEGRAM_LINK_UNAVAILABLE');
  const winner = requests[confirmations.findIndex(result => result.status === 'fulfilled')]!;
  await links.preferences(winner.owner, winner.context, true);
  const date = Math.floor(Date.now() / 1000);
  const chat = { id: 5103, type: 'private' };
  const from = { id: 5103, is_bot: false };
  const bot = { user: { id: config.botId, is_bot: true } };
  await links.receive({ update_id: 105, message: { chat, from, date, text: '/stop' } });
  assert.equal((await links.status(winner.owner)).enabled, false);
  await links.preferences(winner.owner, winner.context, true);
  await links.receive({ update_id: 105, message: { chat, from, date, text: '/stop' } });
  assert.equal((await links.status(winner.owner)).enabled, true);
  await links.receive({ update_id: 107, my_chat_member: { chat, from, date, old_chat_member: { ...bot, status: 'member' }, new_chat_member: { ...bot, status: 'kicked' } } });
  await links.receive({ update_id: 106, my_chat_member: { chat, from, date, old_chat_member: { ...bot, status: 'kicked' }, new_chat_member: { ...bot, status: 'member' } } });
  const blocked = await links.status(winner.owner);
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.effective, false);
  await assert.rejects(links.preferences(winner.owner, winner.context, true), { code: 'TELEGRAM_LINK_UNAVAILABLE' });
  await links.unlink(winner.owner, winner.context);
});

async function destination(chatId: number, enabled = true) {
  const owner = await account();
  await db.insert(setupTelegramLinks).values({
    userId: owner.userId, botId: config.botId, chatId, telegramUserId: chatId, generation: randomUUID(),
    verifiedAt: new Date(), reachable: true, enabled,
  });
  return owner;
}

async function release(symbol: string) {
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  const adminId = existing?.id ?? (await account('ADMIN', 'FREE')).userId;
  const setup = createSetupService(db, undefined, undefined, config.botId);
  const draft = await setup.publish(adminId, {
    requestId: randomUUID(), symbol, direction: 'LONG', entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
  });
  const trackedAt = new Date();
  await db.update(tradeSetups).set({
    explanation: { thesis: 'Fixture explanation.', evidence: 'Fixture evidence.', entry: 'Entry zone.', invalidation: 'Stop.' },
    trackingReadyAt: trackedAt, trackedThroughAt: trackedAt,
  }).where(eq(tradeSetups.id, draft.id));
  await setup.manage(adminId, draft.id, 'release', undefined, randomUUID(), draft.version);
  return draft.id;
}

function transport(outcomes: SendOutcome[]) {
  const messages: Parameters<TelegramTransport['send']>[0][] = [];
  const api: TelegramTransport = {
    verify: async () => true,
    poll: async () => [],
    send: async message => { messages.push(message); return outcomes.shift() ?? { kind: 'sent' }; },
  };
  return { messages, api };
}

async function nextAttempt(sender: ReturnType<typeof createTelegramSender>) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = await sender.claim();
    if (!('wait' in result)) return result;
    if (result.wait > 100) return;
    if (result.wait) await delay(result.wait + 1);
  }
}

test('a release sends to two opted-in accounts once, including after a failed or uncertain send', async () => {
  const recipients = await Promise.all([destination(5201), destination(5202)]);
  const optedOut = await destination(5203, false);
  const suppressed = await destination(5204);
  const id = await release('ETHUSDT');
  const { api, messages } = transport([{ kind: 'uncertain' }, { kind: 'failed' }]);
  const sender = createTelegramSender(db, config, api);
  const paused = createTelegramSender(db, { ...config, paused: true }, api);
  assert.deepEqual(await paused.claim(), { wait: 1_000 });
  const oldOptIn = (await links.status(suppressed)).context;
  await links.preferences(suppressed, oldOptIn, false);
  await links.preferences(suppressed, oldOptIn, true);
  const firstWave = await Promise.all([sender.claim(), sender.claim()]);
  const claims = firstWave.flatMap(result => 'wait' in result ? [] : [result]);
  assert.ok(claims.length >= 1);
  assert.equal(new Set(claims.map(claim => claim.userId)).size, claims.length);
  const [first, alreadyClaimed] = claims;
  const signal = new AbortController().signal;
  assert.equal((await sender.send(first!, signal)).kind, 'uncertain');
  const restarted = createTelegramSender(db, config, api);
  // A slow first claim can consume the bot interval. The other worker may then claim a different recipient.
  const second = alreadyClaimed ?? await nextAttempt(restarted);
  assert.equal((await restarted.send(second!, signal)).kind, 'failed');
  const jobs = await db.select().from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, id));
  assert.deepEqual(jobs.map(job => job.state).sort(), ['FAILED', 'SUPPRESSED', 'UNCERTAIN']);
  assert.deepEqual(jobs.map(job => job.attemptCount).sort(), [0, 1, 1]);
  assert.ok(jobs.every(job => job.recipientChatId === null));
  assert.deepEqual(messages.map(message => message.chat_id).sort(), [5201, 5202]);
  for (const message of messages) {
    assert.equal(message.text, 'A trade setup was published for ETH/USDT.');
    assert.equal(message.reply_markup?.inline_keyboard[0]?.[0]?.url, 'https://workspace.example.test/dashboard?pair=ETHUSDT&source=telegram');
    assert.equal('allow_paid_broadcast' in message, false);
  }
  for (const owner of [...recipients, optedOut, suppressed]) await links.unlink(owner, (await links.status(owner)).context);
});

test('sender defers stale tracking, records 429 without retrying and fences a lost send', async () => {
  const owner = await destination(5205);
  const old = await release('SOLUSDT');
  const { api, messages } = transport([{ kind: 'throttled', retryMs: 60_000 }]);
  const sender = createTelegramSender(db, config, api);
  await db.update(tradeSetups).set({ trackedThroughAt: new Date(0) }).where(eq(tradeSetups.id, old));
  await db.update(telegramBotState).set({ nextSendAt: new Date(0) }).where(eq(telegramBotState.botId, config.botId));
  const { rows: [beforeClaim] } = await db.execute<{ at: Date | string }>(sql`select statement_timestamp() as at`);
  assert.deepEqual(await sender.claim(), { wait: 0 });
  let [job] = await db.select().from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, old));
  assert.equal(job?.attemptCount, 0);
  assert.ok(job!.dueAt!.getTime() > new Date(beforeClaim!.at).getTime());
  await db.update(tradeSetups).set({ trackedThroughAt: sql`statement_timestamp()` }).where(eq(tradeSetups.id, old));
  await db.update(setupTelegramAlerts).set({ dueAt: sql`statement_timestamp()` }).where(eq(setupTelegramAlerts.setupId, old));
  const attempt = (await nextAttempt(sender))!;
  await sender.send(attempt, new AbortController().signal);
  [job] = await db.select().from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, old));
  assert.equal(job?.state, 'FAILED');
  assert.equal(job?.attemptCount, 1);
  const pending = await release('BNBUSDT');
  const newSender = createTelegramSender(db, config, api);
  const cooldown = await newSender.claim();
  assert.ok('wait' in cooldown && cooldown.wait > 0);
  const [pacing] = await db.select({ cooldownActive: sql<boolean>`${telegramBotState.cooldownUntil} > statement_timestamp()` })
    .from(telegramBotState).where(eq(telegramBotState.botId, config.botId));
  assert.equal(pacing?.cooldownActive, true);
  await db.update(telegramBotState).set({ cooldownUntil: new Date(0), nextSendAt: new Date(0) })
    .where(eq(telegramBotState.botId, config.botId));
  await db.update(telegramChatPacing).set({ nextSendAt: new Date(0) }).where(eq(telegramChatPacing.botId, config.botId));
  const lost = (await nextAttempt(newSender))!;
  assert.equal(lost.setupId, pending);
  await db.update(setupTelegramAlerts).set({ leaseUntil: new Date(0) }).where(eq(setupTelegramAlerts.setupId, pending));
  assert.equal(await newSender.complete(lost, { kind: 'sent' }), false);
  await maintainTelegram(db, pino({ level: 'silent' }));
  [job] = await db.select().from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, pending));
  assert.equal(job?.state, 'UNCERTAIN');
  assert.equal(messages.length, 1);
  await links.unlink(owner, (await links.status(owner)).context);
});

test('Telegram denies lower plans and stops a claimed delivery after Premium expires', async () => {
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.roleCode, 'ADMIN'));
  const lowerPlans = [await account('USER', 'FREE'), await account('USER', 'STANDARD'),
    admin ? await addSession(admin.id) : await account('ADMIN', 'FREE')];
  for (const owner of lowerPlans) {
    const status = await links.status(owner);
    assert.equal(status.eligible, false);
    assert.equal(status.available, false);
    await assert.rejects(links.issue(owner, ip, status.context), { code: 'TELEGRAM_PREMIUM_REQUIRED' });
    await assert.rejects(links.confirm(owner, ip, status.context, randomUUID(), '12345678'), { code: 'TELEGRAM_PREMIUM_REQUIRED' });
    await assert.rejects(links.preferences(owner, status.context, true), { code: 'TELEGRAM_PREMIUM_REQUIRED' });
  }
  const owner = await destination(5206);
  const id = await release('XRPUSDT');
  const { api, messages } = transport([]);
  const sender = createTelegramSender(db, config, api);
  const attempt = (await nextAttempt(sender))!;
  assert.equal(attempt.setupId, id);
  await db.update(subscriptions).set({ endsAt: sql`statement_timestamp()`, terminationReason: 'Fixture revocation' })
    .where(eq(subscriptions.userId, owner.userId));
  const status = await links.status(owner);
  assert.equal(status.eligible, false);
  assert.equal(status.effective, false);
  assert.equal((await sender.send(attempt, new AbortController().signal)).kind, 'suppressed');
  assert.equal(messages.length, 0);
  await links.unlink(owner, status.context);
});

test('the Telegram API requires a live session and rechecks Premium for each write', async t => {
  const accessSecret = Buffer.alloc(32, 29);
  const issuer = 'https://workspace.example.test';
  const sessionService = createSessionService({ db, accessSecret, issuer, rateSecret: Buffer.alloc(32, 37) });
  const tokens = createAccessTokens(accessSecret, issuer);
  const app = createApp({ logger: pino({ level: 'silent' }), setupRouter: createSetupRouter(db, sessionService, config),
    checkDatabase: () => pool.query('SELECT 1') });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const endpoint = `http://127.0.0.1:${address.port}/api/v1/setups/telegram`;

  function request(path: string, token?: string, method = 'GET', body?: object, context?: string) {
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (context) headers.set('X-Telegram-Context', context);
    if (body) headers.set('Content-Type', 'application/json');
    return fetch(endpoint + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  }

  async function expectDenied(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }

  await expectDenied(await request('/status'), 401, 'INVALID_SESSION');
  await expectDenied(await request('/link-challenges', undefined, 'POST', {}), 401, 'INVALID_SESSION');
  for (const plan of ['FREE', 'STANDARD']) {
    const owner = await account('USER', plan);
    const token = await tokens.issue(owner, new Date());
    const response = await request('/status', token);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control') ?? '', /no-store/);
    const status = await response.json();
    assert.equal(status.eligible, false);
    assert.equal(status.linked, false);
    assert.equal(status.effective, false);
    await expectDenied(await request('/link-challenges', token, 'POST', {}, status.context), 403, 'TELEGRAM_PREMIUM_REQUIRED');
    await expectDenied(await request('/preferences', token, 'PATCH', { enabled: true }, status.context), 403, 'TELEGRAM_PREMIUM_REQUIRED');
  }

  for (const downgrade of [false, true]) {
    const owner = await account();
    const token = await tokens.issue(owner, new Date());
    const { context, eligible } = await (await request('/status', token)).json();
    assert.equal(eligible, true);
    const issued = await request('/link-challenges', token, 'POST', {}, context);
    assert.equal(issued.status, 201);
    const challenge = await issued.json();
    const proof = await links.receive(start(downgrade ? 901 : 900, downgrade ? 5302 : 5301, challenge.startUrl));
    assert.ok(proof);
    if (downgrade) {
      await db.update(subscriptions).set({ endsAt: sql`statement_timestamp()`, terminationReason: 'Fixture revocation' })
        .where(eq(subscriptions.userId, owner.userId));
    }
    const confirmation = await request('/link-challenges/' + challenge.challengeId + '/confirm', token, 'POST', { code: proof.code }, context);
    if (downgrade) {
      await expectDenied(confirmation, 403, 'TELEGRAM_PREMIUM_REQUIRED');
      assert.deepEqual(await db.select().from(setupTelegramLinks).where(eq(setupTelegramLinks.userId, owner.userId)), []);
    } else {
      assert.equal(confirmation.status, 200);
      assert.equal((await confirmation.json()).enabled, false);
      const enabled = await request('/preferences', token, 'PATCH', { enabled: true }, context);
      assert.equal(enabled.status, 200);
      assert.equal((await enabled.json()).effective, true);
    }
    const disconnected = await request('/unlink', token, 'POST', {}, context);
    assert.equal(disconnected.status, 200);
    assert.deepEqual(await disconnected.json(), { linked: false });
  }
});
