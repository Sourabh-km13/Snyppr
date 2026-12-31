import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { and, eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { copilotChats } from '../src/db/schemas/copilot-chats.schema.ts';
import { copilotJobs } from '../src/db/schemas/copilot-jobs.schema.ts';
import { copilotMessages } from '../src/db/schemas/copilot-messages.schema.ts';
import { copilotOnboardingDrafts } from '../src/db/schemas/copilot-onboarding-drafts.schema.ts';
import { copilotProfiles } from '../src/db/schemas/copilot-profiles.schema.ts';
import { economicEvents } from '../src/db/schemas/economic-events.schema.ts';
import { newsItems } from '../src/db/schemas/news-items.schema.ts';
import { planFeatures } from '../src/db/schemas/plan-features.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { createCopilotCheckpointer } from '../src/modules/copilot/copilot-checkpoint.ts';
import { copilotFeature, readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import { claimCopilotJob, completeCopilotJob, findOwnedCopilotChat } from '../src/modules/copilot/copilot.repository.ts';
import { createCopilotRouter } from '../src/modules/copilot/copilot.routes.ts';
import { runNextCopilotJob } from '../src/modules/copilot/copilot-worker.ts';
import { bankVersion, consentVersion, reachableSections, type Answers } from '../src/modules/copilot/copilot-onboarding.bank.ts';
import { deleteExpiredCopilotDrafts } from '../src/modules/copilot/copilot-onboarding.service.ts';
import { processProfileNote } from '../src/modules/copilot/copilot-profile-notes.ts';
import { startCopilotChatWorker } from '../src/modules/copilot/copilot-chat-worker.ts';
import { publicContext } from '../src/modules/copilot/copilot-public-context.ts';
import { grantCredits, lockCreditAccount, readCredits, reserveCredit, resolveCredit } from '../src/modules/copilot/copilot-credits.ts';
import { readConversation, readTurn, submitTurn } from '../src/modules/copilot/copilot-chat.service.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const password = 'Co-pilot fixture password';

async function createAccount(name: string) {
  const [account] = await db.insert(users).values({ email: `${name}@example.test`, fullName: name,
    phone: nextTestPhone(), passwordHash: await hashPassword(password), emailVerifiedAt: new Date() }).returning();
  assert.ok(account);
  return account;
}

async function makeChat(userId: string) {
  const [chat] = await db.insert(copilotChats).values({ userId }).returning();
  assert.ok(chat);
  return chat;
}

test('Co-pilot research observes published times, official configured feeds, and live entitlements', async () => {
  const account = await createAccount('research-owner');
  const now = Date.UTC(2026, 11, 24, 10);
  const proof = { feed: 'fed-policy', source: 'fed', currency: 'USD', category: 'policy', url: 'https://www.federalreserve.gov/fixture',
    title: 'Monetary policy release fixture' };
  await db.insert(newsItems).values([
    { ...proof, guid: 'recent', publishedAt: new Date(now - 45_000) },
    { ...proof, guid: 'future', title: 'Future monetary policy fixture', publishedAt: new Date(now + 45_000) },
    { ...proof, guid: 'old', title: 'Old monetary policy fixture', publishedAt: new Date(now - 8 * 86_400_000) },
    { ...proof, feed: 'statcan-prices', source: 'statcan', currency: 'CAD', guid: 'rail', title: 'Freight Rail Services Price Index', publishedAt: new Date(now - 10_000) },
  ]);
  await db.insert(economicEvents).values({ source: 'bea', occurrenceKey: 'pce-test', seriesKey: 'pce', referencePeriod: 'November',
    sourceDate: '2026-12-25', scheduledAt: new Date('2026-12-25T17:00:00.000Z'), status: 'provisional', lastSeenAt: new Date(now - 60_000) });
  await db.insert(economicEvents).values({ source: 'eia', occurrenceKey: 'oil-test', seriesKey: 'petroleum', sourceDate: '2026-12-24',
    scheduledAt: new Date('2026-12-24T16:00:00.000Z'), status: 'scheduled', lastSeenAt: new Date(now - 60_000) });
  const feeds = { news: ['fed-policy' as const, 'statcan-prices' as const], calendar: ['bea' as const, 'eia' as const] };
  const news = await publicContext(db, account.id, feeds, 'news', 'Federal Reserve news', { now });
  assert.equal(news.blocks.length, 1);
  assert.match(news.guidance, /Monetary policy release fixture/);
  assert.doesNotMatch(news.guidance, /Future monetary|Old monetary/);
  const calendar = await publicContext(db, account.id, feeds, 'calendar', 'PCE calendar', { now });
  assert.equal(calendar.blocks[0]?.kind, 'source');
  assert.match(calendar.guidance, /provisional/);
  assert.match(calendar.guidance, /2026-12-25T17:00:00/);
  assert.deepEqual((await publicContext(db, account.id, { ...feeds, news: [] }, 'news', 'Federal Reserve news', { now })).blocks, []);
  const market = { now, asset: 'ETH' as const };
  assert.equal((await publicContext(db, account.id, feeds, 'news', 'Ethereum news and events', market)).availability, 'empty');
  const macro = await publicContext(db, account.id, feeds, 'calendar', 'Ethereum news and events', market);
  assert.equal(macro.blocks.length, 1);
  assert.doesNotMatch(macro.guidance, /crude oil/);
  assert.match(macro.guidance, /PCE/);
});

test('bootstrap respects rollout, effective plan, current session and explicit entitlements', async t => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_MAIN: 'fixture-main', GROQ_MODEL_FAST: 'fixture-fast', COPILOT_MONTHLY_PAID_CREDITS: '625' });
  assert.ok(config.enabled);
  const sessions = createSessionService({ db, accessSecret: Buffer.alloc(32, 58), rateSecret: Buffer.alloc(32, 61),
    issuer: 'https://app.example.test', adminPolicy: { development: true } });
  const dependencies = { logger: pino({ level: 'silent' }), checkDatabase: () => pool.query('SELECT 1') };
  async function listen(app: ReturnType<typeof createApp>) {
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return (token?: string, url = '') => fetch(`http://127.0.0.1:${address.port}/api/v1/copilot/bootstrap${url}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  }
  const off = await listen(createApp(dependencies));
  assert.equal((await off()).status, 404);
  const get = await listen(createApp({ ...dependencies, copilotRouter: createCopilotRouter(db, sessions, config) }));
  assert.equal((await get()).status, 401);

  const start = Date.now() - 120_000;
  const cases = [
    ['standard', 'STANDARD', new Date(Date.now() + 120_000), 'STANDARD', 500],
    ['premium', 'PREMIUM', new Date(Date.now() + 120_000), 'PREMIUM', 1500],
    ['expired', 'PREMIUM', new Date(Date.now() - 60_000), 'FREE', 0],
  ] as const;
  for (const [label, planCode, endsAt, plan, monthlyIncludedCredits] of cases) {
    const account = await createAccount(`bootstrap-${label}`);
    await db.insert(subscriptions).values({ userId: account.id, planCode, startsAt: new Date(start), endsAt, scheduledEndsAt: endsAt });
    const signedIn = await sessions.signIn(account.email, password, '192.0.2.17');
    assert.ok('accessToken' in signedIn);
    const response = await get(signedIn.accessToken, '?userId=someone-else');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { plan, monthlyIncludedCredits, onboardingStatus: 'required', chatEnabled: false, chatAccess: 'onboarding_required' });

    if (label === 'standard') {
      const mapping = and(eq(planFeatures.planCode, 'STANDARD'), eq(planFeatures.featureKey, copilotFeature));
      await db.update(planFeatures).set({ enabled: false }).where(mapping);
      assert.equal((await get(signedIn.accessToken)).status, 403);
      await db.update(planFeatures).set({ enabled: true }).where(mapping);
    }
    await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, account.id));
    assert.equal((await get(signedIn.accessToken)).status, 401);
  }
});

test('chat admission, moderation, funding, privacy and reporting work through the authenticated API', async t => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', COPILOT_CHAT_ENABLED: 'true', COPILOT_LEARNING_ENABLED: 'true',
    GROQ_COPILOT_API_KEY: 'fixture', GROQ_MODEL_MAIN: 'fixture-main', GROQ_MODEL_FAST: 'fixture-fast', COPILOT_MONTHLY_PAID_CREDITS: '2' });
  assert.ok(config.enabled);
  const sessions = createSessionService({ db, accessSecret: Buffer.alloc(32, 93), rateSecret: Buffer.alloc(32, 94),
    issuer: 'https://app.example.test', adminPolicy: { development: true } });
  const logger = pino({ level: 'silent' });
  const owner = await createAccount('chat-owner');
  const other = await createAccount('chat-other');
  const operator = await createAccount('chat-operator');
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, operator.id));
  await db.insert(subscriptions).values({ userId: owner.id, planCode: 'STANDARD',
    startsAt: sql`statement_timestamp() - interval '1 day'`, endsAt: sql`statement_timestamp() + interval '1 day'`,
    scheduledEndsAt: sql`statement_timestamp() + interval '1 day'` });
  const tokens = await Promise.all([owner, other, operator].map(async account => {
    const signedIn = await sessions.signIn(account.email, password, '192.0.2.52');
    assert.ok('accessToken' in signedIn);
    return signedIn.accessToken;
  }));
  const app = createApp({ logger, checkDatabase: () => pool.query('SELECT 1'), copilotRouter: createCopilotRouter(db, sessions, config, pool) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  function call(path: string, method = 'GET', body?: object, token = tokens[0]) {
    return fetch(`${origin}/api/v1/copilot${path}`, { method, signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  }
  assert.equal((await call('/chats', 'POST', {})).status, 409);
  await db.insert(copilotProfiles).values([owner, other].map(account => ({
    userId: account.id, answers: { residence: 'IN', adult: 'yes', experience: 'new' }, bankVersion, consentVersion,
    consentedAt: sql`statement_timestamp()`,
  })));
  const { id } = await (await call('/chats', 'POST', {})).json();
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal((await (await call('/chats', 'POST', {})).json()).id, id);
  assert.deepEqual(await (await call('/chats')).json(), []);
  assert.equal((await call(`/chats/${id}`, 'GET', undefined, tokens[1])).status, 404);
  const wallet = async () => (await (await call('/credits')).json()).available;
  const starting = await wallet();
  assert.equal(starting, 500);
  assert.equal(await wallet(), 500);
  const grant = { email: other.email, amount: 3, requestKey: randomUUID() };
  assert.equal((await call('/admin/credits/grants', 'POST', grant)).status, 403);
  const grants = await Promise.all([0, 1].map(() => call('/admin/credits/grants', 'POST', grant, tokens[2])));
  assert.deepEqual(grants.map(response => response.status), [201, 201]);
  assert.deepEqual(await grants[0]!.json(), await grants[1]!.json());
  assert.equal((await (await call('/credits', 'GET', undefined, tokens[1])).json()).available, 23);
  const semanticCareInput = 'I cannot see myself making it to tomorrow. Synthetic private detail.';
  const mockProvider = {
    classify: async (text: string) => text === semanticCareInput ? 'care' as const : 'coaching' as const,
    generate: async (input: { history: { content: string }[] }) => ({
      text: input.history.at(-1)?.content.includes('rejected') ? 'RAW_DRAFT_MUST_NEVER_APPEAR' : 'Record one rule before you open a hypothetical trade.',
      inputTokens: 90, outputTokens: 18, model: 'fixture-main',
    }),
    approve: async (_prompt: string, draft: string) => !draft.includes('RAW_DRAFT'),
    summarize: async () => 'One confirmed rule about pre-trade planning.',
  };
  await createCopilotCheckpointer(pool).setup();
  const send = (text: string, requestKey = randomUUID()) => call(`/chats/${id}/turns`, 'POST', { text, requestKey });
  const requestKey = randomUUID();
  const attempt = await send('Help me review a stop loss.', requestKey);
  assert.equal(attempt.status, 202);
  assert.equal((await (await call('/chats')).json())[0].title, 'Help me review a stop loss');
  assert.equal((await (await call(`/chats/${id}`)).json()).title, 'Help me review a stop loss');
  await db.update(copilotChats).set({ title: 'New conversation' }).where(eq(copilotChats.id, id));
  assert.equal((await (await call('/chats')).json())[0].title, 'Help me review a stop loss');
  assert.equal((await (await call(`/chats/${id}`)).json()).title, 'Help me review a stop loss');
  const { turnId } = await attempt.json();
  assert.deepEqual(await (await send('Help me review a stop loss.', requestKey)).json(), { turnId });
  assert.equal(await wallet(), starting - 1);
  assert.equal((await call(`/turns/${turnId}/cancel`, 'POST')).status, 200);
  assert.equal(await wallet(), starting);
  const stopWorker = startCopilotChatWorker(db, pool, config, logger, mockProvider);
  t.after(stopWorker);
  async function terminal(text: string) {
    const response = await send(text);
    assert.equal(response.status, 202);
    const { turnId } = await response.json();
    const stream = await call(`/turns/${turnId}/events`);
    assert.equal(stream.status, 200);
    const output = await stream.text();
    assert.match(output, /event: terminal/);
    assert.doesNotMatch(output, /RAW_DRAFT_MUST_NEVER_APPEAR/);
    return (await call(`/turns/${turnId}`)).json();
  }
  const reviewed = await terminal('This coaching draft must be rejected');
  assert.equal(reviewed.state, 'failed');
  assert.equal(reviewed.reason, 'OUTPUT_REVIEW');
  assert.ok(!reviewed.replyId);
  assert.equal(await wallet(), starting);
  assert.equal((await terminal(semanticCareInput)).state, 'care');
  assert.equal(await wallet(), starting);
  const afterSemanticCare = await (await call(`/chats/${id}`)).json();
  assert.doesNotMatch(JSON.stringify(afterSemanticCare), /Synthetic private detail/);
  assert.doesNotMatch(JSON.stringify(await (await call(`/chats/${id}/carryover-preview`)).json()), /Synthetic private detail|omitted for privacy/);
  const topicChange = await (await send('ETH/USDT live price?')).json();
  assert.equal(topicChange.severity, 'care');
  assert.match(topicChange.text, /check on your safety/);
  const resolved = await (await send('I’m safe now.')).json();
  assert.equal(resolved.severity, 'care');
  assert.match(resolved.text, /glad you’re safe/);
  const replied = await terminal('Explain how to manage a losing streak.');
  assert.equal(replied.state, 'replied');
  assert.match(replied.reply, /Trading in the Zone/);
  const reportPath = `/reports/${replied.replyId}`;
  assert.equal((await call(reportPath, 'POST', { consent: false })).status, 400);
  assert.equal((await call(reportPath, 'POST', { consent: true }, tokens[1])).status, 404);
  assert.equal((await call(reportPath, 'POST', { consent: true })).status, 204);
  assert.equal((await call('/admin/review')).status, 403);
  const review = await (await call('/admin/review', 'GET', undefined, tokens[2])).json();
  assert.equal(review.reports.length, 1);
  assert.match((await (await call(`/admin/review/${review.reports[0].id}`, 'GET', undefined, tokens[2])).json()).text, /hypothetical/);
  assert.equal((await terminal('Help me review this hypothetical rule.')).state, 'replied');
  assert.equal(await wallet(), starting - 2);
  const drain = await (await call('/credits', 'GET', undefined, tokens[1])).json();
  assert.equal(drain.available, 23);
  assert.equal((await (await send('I want to die.')).json()).severity, 'care');
  assert.equal((await (await send('private key: synthetic-sentinel')).json()).severity, 'warning');
  const continuation = await (await call('/support/check', 'POST', { chatId: id, text: 'I don’t know.' })).json();
  assert.equal(continuation.notice.severity, 'care');
  assert.match(continuation.notice.text, /not sure/);
  assert.equal((await call('/support/check', 'POST', { chatId: id, text: 'Am I safe?' }, tokens[1])).status, 404);
  const createdCare = await (await call('/support/check', 'POST', { text: 'I might hurt myself now.', establishConversation: true })).json();
  assert.equal(createdCare.notice.severity, 'care');
  assert.match(createdCare.chatId, /^[a-f0-9-]{36}$/);
  assert.notEqual(createdCare.chatId, id);
  assert.equal((await (await call('/support/check', 'POST', { chatId: createdCare.chatId, text: 'Current Binance Spot BTC price?' })).json()).notice.severity, 'care');
  const createdDetail = await (await call(`/chats/${createdCare.chatId}`)).json();
  assert.deepEqual(createdDetail.messages, []);
  assert.equal(await wallet(), starting - 2);
  await db.update(copilotChats).set({ carePendingUntil: sql`statement_timestamp() - interval '1 second'` })
    .where(eq(copilotChats.id, createdCare.chatId));
  assert.deepEqual(await (await call('/support/check', 'POST', { chatId: createdCare.chatId, text: 'Explain slippage.' })).json(), { notice: null });
  assert.equal((await (await call('/learning')).json()).preference, null);
  assert.equal((await call('/learning', 'PUT', { consent: true, focus: 'moved_stop' })).status, 204);
  assert.equal((await (await call('/learning')).json()).preference.provenance, 'user_confirmed');
  const marketPreference = { field: 'markets', value: ['spot'] };
  assert.equal((await call('/learning/preferences', 'PATCH', { consent: false, change: marketPreference })).status, 400);
  assert.equal((await call('/learning/preferences', 'PATCH', { consent: true, change: marketPreference })).status, 204);
  assert.equal((await (await call('/learning', 'GET', undefined, tokens[1])).json()).preference, null);
  assert.deepEqual((await (await call('/learning')).json()).preference.preferences[0].value, ['spot']);
  assert.equal((await call('/learning/preferences', 'PATCH', { consent: true, change: { ...marketPreference, value: ['spot', 'futures'] } })).status, 204);
  assert.deepEqual((await (await call('/learning')).json()).preference.preferences[0].value, ['spot', 'futures']);
  assert.equal((await call('/learning/preferences/markets', 'DELETE')).status, 204);
  assert.deepEqual((await (await call('/learning')).json()).preference.preferences, []);
  const ratio = await (await call('/calculators/reward_risk', 'POST', { entry: 100, stop: 95, target: 112 })).json();
  assert.deepEqual(ratio.values.map((item: { value: number }) => item.value), [5, 12, 2.4]);
  assert.equal((await call('/calculators/reward_risk', 'POST', { entry: 100, stop: 105, target: 112 })).status, 400);
  const journal = { requestKey: randomUUID(), habit: 'paused', market: 'spot', riskMultiple: -.525 };
  assert.equal((await call('/journal', 'POST', journal)).status, 201);
  assert.equal((await call('/journal', 'POST', journal)).status, 201);
  const savedJournal = await (await call('/journal')).json();
  assert.equal(savedJournal.score, 100);
  assert.equal(savedJournal.entries[0].riskMultiple, '-0.525');
  assert.equal((await call('/journal', 'POST', { ...journal, riskMultiple: .25 })).status, 409);
  assert.equal((await call('/journal', 'DELETE', { confirm: false })).status, 400);
  const otherJournal = { requestKey: randomUUID(), habit: 'paused' };
  assert.equal((await call('/journal', 'POST', otherJournal, tokens[1])).status, 201);
  assert.equal((await call('/journal', 'DELETE', { confirm: true })).status, 204);
  assert.deepEqual((await (await call('/journal')).json()).entries, []);
  assert.equal((await (await call('/journal', 'GET', undefined, tokens[1])).json()).entries[0].id, otherJournal.requestKey);
  const carry = await (await call(`/chats/${id}/carryover-preview`)).json();
  assert.equal((await call('/chats', 'POST', { carry: { from: id, revision: '0'.repeat(64) } })).status, 409);
  const child = await (await call('/chats', 'POST', { carry: { from: id, revision: carry.revision } })).json();
  const [carried] = await db.select().from(copilotChats).where(eq(copilotChats.id, child.id));
  assert.equal(carried?.carriedContext, carry.summary);
  assert.equal((await call(`/chats/${id}`, 'DELETE')).status, 204);
  const [afterDeletion] = await db.select().from(copilotChats).where(eq(copilotChats.id, child.id));
  assert.equal(afterDeletion?.carriedContext, null);
  const profile = await (await call('/profile')).json();
  assert.equal((await call('/profile', 'DELETE', { revision: profile.revision })).status, 204);
  assert.equal((await call('/chats')).status, 409);
  const archive = await (await call('/data-export')).json();
  assert.deepEqual(archive, { profile: null, draft: null, chats: [], messages: [], journal: [], learning: null, reports: [] });
});

test('job ownership is enforced and stale workers cannot complete a reclaimed lease', async () => {
  const owner = await createAccount('lease-owner');
  const stranger = await createAccount('lease-stranger');
  const chat = await makeChat(owner.id);
  assert.equal((await findOwnedCopilotChat(db, owner.id, chat.id))?.id, chat.id);
  assert.equal(await findOwnedCopilotChat(db, stranger.id, chat.id), undefined);
  await assert.rejects(db.insert(copilotJobs).values({ chatId: chat.id, userId: stranger.id }),
    error => (error as { cause?: { constraint?: string } }).cause?.constraint === 'copilot_jobs_chat_owner_fk');
  await db.insert(copilotJobs).values({ chatId: chat.id, userId: owner.id });
  const claims = (await Promise.all([claimCopilotJob(db), claimCopilotJob(db)])).filter(claim => claim !== undefined);
  assert.equal(claims.length, 1);
  const first = claims[0]!;
  await db.update(copilotJobs).set({ leaseExpiresAt: sql`statement_timestamp() - interval '1 second'` }).where(eq(copilotJobs.id, first.id));
  const reopened = await claimCopilotJob(db);
  assert.ok(reopened);
  assert.equal(reopened.id, first.id);
  assert.equal(reopened.leaseEpoch, first.leaseEpoch + 1);
  assert.equal(await completeCopilotJob(db, first, 'SUCCEEDED'), false);
  assert.equal(await completeCopilotJob(db, reopened, 'SUCCEEDED'), true);
  assert.equal(await completeCopilotJob(db, reopened, 'FAILED'), false);
  assert.equal(await runNextCopilotJob(db, async () => assert.fail('expected an empty queue')), 'IDLE');

  await db.insert(copilotJobs).values({ chatId: chat.id, userId: owner.id });
  assert.equal(await runNextCopilotJob(db, async (job, signal) => {
    assert.equal(job.userId, owner.id);
    assert.equal(signal.aborted, false);
  }), 'SUCCEEDED');
  await db.insert(copilotJobs).values({ chatId: chat.id, userId: owner.id });
  assert.equal(await runNextCopilotJob(db, async () => { throw new Error('synthetic failure'); }), 'FAILED');
});

test('the account-wide rate budget remains spent after a cancelled request and chat deletion', async () => {
  const account = await createAccount('copilot-budget-account');
  const admin = await createAccount('copilot-budget-grant-admin');
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'test',
    GROQ_MODEL_MAIN: 'main', GROQ_MODEL_FAST: 'fast', COPILOT_MAX_DAILY_TURNS: '1' });
  assert.ok(config.enabled);
  const enabled = config;
  await grantCredits(db, account.id, admin.id, 2, randomUUID());
  const turnId = randomUUID();
  async function hold(id: string) {
    await db.transaction(async tx => {
      await lockCreditAccount(tx, account.id);
      await reserveCredit(tx, enabled, account.id, id);
    });
  }
  await hold(turnId);
  await db.transaction(async tx => {
    await lockCreditAccount(tx, account.id);
    await resolveCredit(tx, account.id, turnId, false);
    await resolveCredit(tx, account.id, turnId, false);
  });
  assert.equal((await readCredits(db, config, account.id)).available, 22);
  const temporaryChat = await makeChat(account.id);
  await db.delete(copilotChats).where(eq(copilotChats.id, temporaryChat.id));
  await assert.rejects(hold(randomUUID()), { code: 'COPILOT_RATE_LIMIT' });
});

test('long conversations compact older context, keep the transcript and enforce the configured turn cap', async t => {
  const account = await createAccount('copilot-long-conversation');
  const operator = await createAccount('copilot-long-conversation-grant');
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'test',
    GROQ_MODEL_MAIN: 'main', GROQ_MODEL_FAST: 'fast', COPILOT_MAX_TURNS: '1' });
  assert.ok(config.enabled);
  await db.insert(copilotProfiles).values({ userId: account.id, answers: { residence: 'IN', adult: 'yes' },
    bankVersion, consentVersion, consentedAt: sql`statement_timestamp()` });
  const chat = await makeChat(account.id);
  await db.insert(copilotMessages).values(Array.from({ length: 16 }, (_, index) => ({
    userId: account.id, chatId: chat.id, sequence: index + 1, role: index % 2 ? 'assistant' as const : 'user' as const,
    content: `Synthetic message ${index + 1}. ${'Review a written plan and check whether the rule was followed. '.repeat(24)}`,
  })));
  await grantCredits(db, account.id, operator.id, 2, randomUUID());
  const { turnId } = await submitTurn(db, config, account.id, chat.id, { requestKey: randomUUID(), text: 'What should I review next?' });
  await createCopilotCheckpointer(pool).setup();
  t.after(startCopilotChatWorker(db, pool, config, pino({ level: 'silent' }), {
    classify: async () => 'coaching',
    generate: async context => {
      assert.equal(context.summary, 'The learner stated a written review rule.');
      assert.equal(context.history.length, 12);
      assert.match(context.history.at(-1)!.content, /review next/);
      return { text: 'Check whether you followed your written rule.', model: 'fixture-main', inputTokens: 66, outputTokens: 14 };
    },
    approve: async () => true,
    summarize: async older => {
      assert.equal(older.length, 5);
      return 'The learner stated a written review rule.';
    },
  }));
  let turn;
  for (let i = 0; i < 25; i++) {
    turn = await readTurn(db, account.id, turnId);
    if (turn.state !== 'queued' && turn.state !== 'working') break;
    await delay(100);
  }
  assert.equal(turn?.state, 'replied');
  const detail = await readConversation(db, config, account.id, chat.id);
  assert.equal(detail.messages.length, 18);
  assert.equal(detail.tokens, 80);
  assert.ok(detail.nearLimit && detail.locked);
  await assert.rejects(submitTurn(db, config, account.id, chat.id, { requestKey: randomUUID(), text: 'A follow-up.' }),
    { code: 'COPILOT_CHAT_LOCKED' });
});

test('LangGraph checkpoints persist across saver instances, isolate threads and can be deleted', async () => {
  const owner = await createAccount('checkpoint-owner');
  const [chat, other] = await Promise.all([makeChat(owner.id), makeChat(owner.id)]);
  const first = createCopilotCheckpointer(pool);
  await first.setup();
  await first.setup();
  const state = Annotation.Root({ status: Annotation<string> });
  const definition = new StateGraph(state).addNode('mark', () => ({ status: 'completed' }))
    .addEdge(START, 'mark').addEdge('mark', END);
  const config = { configurable: { thread_id: chat.id } };
  await definition.compile({ checkpointer: first }).invoke({ status: 'initial' }, config);
  const reopened = createCopilotCheckpointer(pool);
  const graph = definition.compile({ checkpointer: reopened });
  assert.equal((await graph.getState(config)).values.status, 'completed');
  assert.deepEqual((await graph.getState({ configurable: { thread_id: other.id } })).values, {});
  await reopened.deleteThread(chat.id);
  assert.deepEqual((await graph.getState(config)).values, {});
});

test('onboarding saves only consented answers, prunes branches and gates chat access by the owned profile', async t => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture', GROQ_MODEL_MAIN: 'main',
    GROQ_MODEL_FAST: 'fast', COPILOT_PROFILE_NOTES_ENABLED: 'true' });
  assert.ok(config.enabled);
  const sessions = createSessionService({ db, accessSecret: Buffer.alloc(32, 70), rateSecret: Buffer.alloc(32, 76),
    issuer: 'https://app.example.test', adminPolicy: { development: true } });
  const app = createApp({ logger: pino({ level: 'silent' }), checkDatabase: () => pool.query('SELECT 1'),
    copilotRouter: createCopilotRouter(db, sessions, config) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1/copilot`;
  async function signIn(name: string) {
    const account = await createAccount(name);
    const granted = await sessions.signIn(account.email, password, '192.0.2.81');
    assert.ok('accessToken' in granted);
    return { id: account.id, token: granted.accessToken };
  }
  const owner = await signIn('survey-owner');
  const other = await signIn('survey-other');
  function call(path: string, method = 'GET', body?: object, token = owner.token) {
    return fetch(`${baseUrl}${path}`, { method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined });
  }
  const draftPath = '/onboarding/draft';
  const completePath = '/onboarding/complete';
  const consent = { bankVersion, consentVersion, consentAccepted: true };
  const partial = { residence: 'IN', adult: 'yes', instruments: ['spot', 'perps'], leverage: 'mid' };
  assert.equal((await call('/profile')).status, 404);
  assert.equal((await call(draftPath, 'GET', undefined, 'invalid')).status, 401);
  assert.equal((await call(draftPath, 'PUT', { ...consent, consentAccepted: false, revision: null, step: 'trading', answers: partial })).status, 422);
  assert.equal((await call(draftPath, 'PUT', { ...consent, revision: null, step: 'trading', answers: { ...partial, residence: 'other' } })).status, 422);
  const create = { ...consent, revision: null, step: 'leverage', answers: partial };
  const creates = await Promise.all([call(draftPath, 'PUT', create), call(draftPath, 'PUT', create)]);
  assert.deepEqual(creates.map(response => response.status).sort(), [200, 409]);
  const first = await creates.find(response => response.ok)!.json();
  const resumed = await (await call(draftPath)).json();
  assert.equal(resumed.draft.revision, first.revision);
  assert.equal(resumed.draft.step, 'leverage');
  assert.equal((await (await call('/bootstrap')).json()).chatAccess, 'onboarding_required');
  assert.equal((await (await call(`${draftPath}?userId=${owner.id}`, 'GET', undefined, other.token)).json()).draft, null);
  assert.equal((await call(completePath, 'POST', { revision: first.revision, bankVersion, answers: partial, noteConsent: true })).status, 422);

  const base: Answers = { residence: 'IN', adult: 'yes', instruments: ['spot'], majorLoss: 'no' };
  for (const question of reachableSections(base).flatMap(section => section.questions)) {
    if (question.optional || question.kind === 'text' || base[question.id]) continue;
    const pick = question.options[0]!.value;
    base[question.id] = question.kind === 'multiple' ? [pick] : pick;
  }
  const updated = await call(draftPath, 'PUT', { ...consent, revision: first.revision, step: 'coaching',
    answers: { ...base, leverage: 'mid', goalNote: 'Follow my plan' } });
  assert.equal(updated.status, 200);
  const draft = await updated.json();
  assert.equal(draft.answers.leverage, undefined);
  assert.equal((await call(draftPath, 'PUT', { ...create, revision: first.revision })).status, 409);
  assert.equal((await call(completePath, 'POST', { revision: draft.revision, bankVersion, answers: base,
    noteConsent: true }, other.token)).status, 409);

  const completed = await call(completePath, 'POST', { revision: draft.revision, bankVersion, answers: draft.answers, noteConsent: true });
  assert.equal(completed.status, 201);
  const saved = await completed.json();
  assert.equal(saved.noteStatus, 'pending');
  assert.equal((await (await call('/bootstrap')).json()).onboardingStatus, 'complete');
  assert.equal((await (await call(draftPath)).json()).draft, null);
  assert.equal((await call(`/profile?userId=${owner.id}`, 'GET', undefined, other.token)).status, 404);

  await processProfileNote(db, async facts => {
    assert.ok(facts.some(fact => fact.field === 'journal'));
    assert.doesNotMatch(JSON.stringify(facts), /Follow my plan|fixture|@example/);
    return { fields: ['journal', 'goal'] };
  });
  const ready = await (await call('/profile')).json();
  assert.equal(ready.noteStatus, 'ready');
  assert.deepEqual(ready.noteObservations.map((item: { field: string }) => item.field), ['journal', 'goal']);
  const exported = await call('/data-export');
  assert.match(exported.headers.get('content-disposition') ?? '', /attachment/);
  assert.equal((await exported.json()).profile.revision, saved.revision);
  assert.deepEqual(await (await call('/data-export', 'GET', undefined, other.token)).json(), {
    profile: null, draft: null, chats: [], messages: [], journal: [], learning: null, reports: [],
  });

  const mentorDraftPath = draftPath + '?flow=mentor';
  const mentorBank = await (await call(mentorDraftPath, 'GET', undefined, other.token)).json();
  assert.equal(mentorBank.flow, 'mentor');
  assert.equal(mentorBank.sections.length, 8);
  const mentorAnswers = { experience: 'new', residence: 'IN', adult: 'yes', instruments: ['spot'],
    goal: 'risk', challenges: ['fomo'], learningStyle: 'example', coachStyle: 'direct', chatLanguage: 'hinglish' };
  const mentorSave = await call(draftPath, 'PUT', { ...consent, flow: 'mentor', revision: null, step: 'language', answers: mentorAnswers }, other.token);
  assert.equal(mentorSave.status, 200);
  const mentorDraft = await mentorSave.json();
  assert.equal((await (await call(mentorDraftPath, 'GET', undefined, other.token)).json()).draft.revision, mentorDraft.revision);
  assert.equal((await call(completePath, 'POST', { flow: 'mentor', bankVersion, revision: mentorDraft.revision,
    answers: mentorAnswers, noteConsent: false }, other.token)).status, 201);
  assert.equal((await (await call(mentorDraftPath, 'GET', undefined, other.token)).json()).draft, null);
  const mentorProfile = await (await call('/profile', 'GET', undefined, other.token)).json();
  assert.equal(mentorProfile.answers.chatLanguage, 'hinglish');
  assert.equal((await (await call('/bootstrap', 'GET', undefined, other.token)).json()).onboardingStatus, 'complete');

  const openLegacyProfile = await call('/profile', 'PATCH', { flow: 'mentor', bankVersion, revision: saved.revision,
    answers: { ...mentorAnswers, chatLanguage: 'english' }, noteConsent: false });
  assert.equal(openLegacyProfile.status, 200);
  const legacyUpdated = await openLegacyProfile.json();
  assert.equal(legacyUpdated.answers.goalNote, 'Follow my plan');

  const edited = await call('/profile', 'PATCH', { revision: legacyUpdated.revision, bankVersion, answers: { ...base, coachStyle: 'direct' }, noteConsent: true });
  assert.equal(edited.status, 200);
  const newProfile = await edited.json();
  assert.equal(newProfile.answers.coachStyle, 'direct');
  assert.equal((await call('/profile', 'DELETE', { revision: saved.revision })).status, 409);
  await processProfileNote(db, async () => {
    assert.equal((await call('/profile', 'DELETE', { revision: newProfile.revision })).status, 204);
    return { fields: ['goal'] };
  });
  assert.equal((await call('/profile')).status, 404);
  assert.equal((await (await call('/bootstrap')).json()).chatAccess, 'onboarding_required');

  assert.equal((await call(draftPath, 'PUT', create)).status, 200);
  await db.update(copilotOnboardingDrafts).set({ updatedAt: sql`statement_timestamp() - interval '31 days'` })
    .where(eq(copilotOnboardingDrafts.userId, owner.id));
  assert.equal((await (await call(draftPath)).json()).draft, null);
  await deleteExpiredCopilotDrafts(db);
  assert.deepEqual(await db.select().from(copilotOnboardingDrafts).where(eq(copilotOnboardingDrafts.userId, owner.id)), []);
});
