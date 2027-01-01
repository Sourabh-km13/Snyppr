import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { sessions } from '../../db/schemas/sessions.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../../db/schemas/setup-telegram.schema.ts';
import { telegramLinkChallenges } from '../../db/schemas/telegram-link-challenges.schema.ts';
import { telegramBotState, telegramConsentEvents, telegramRateEvents, telegramUpdates } from '../../db/schemas/telegram-worker.schema.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { lockAccount } from '../auth/repositories/credential.repository.ts';
import { findLiveSession } from '../auth/repositories/session.repository.ts';
import type { SessionIdentity } from '../auth/utils/access-token.util.ts';
import { canUseTelegram } from './setup-telegram-access.ts';
import type { TelegramConfig } from './setup-telegram.config.ts';
import { readTelegramCommand, type TelegramCommand, type TelegramUpdate } from './setup-telegram.transport.ts';
import { fail } from './setup-terms.ts';

const challenges = telegramLinkChallenges;
const links = setupTelegramLinks;
const proofLifetime = 10 * 60_000;
const hour = 60 * 60_000;
const invalidProof = () => fail(400, 'INVALID_INPUT', 'The verification code is invalid or expired.');
const unavailable = () => fail(503, 'TELEGRAM_UNAVAILABLE', 'Telegram linking is currently unavailable.');
const premiumRequired = () => fail(403, 'TELEGRAM_PREMIUM_REQUIRED', 'Telegram alerts are a Premium feature. Upgrade to use them.');
const conflict = () => fail(409, 'TELEGRAM_LINK_UNAVAILABLE', 'This Telegram chat cannot be connected. Try another chat or disconnect the existing link.');

export const telegramNow = sql<Date>`statement_timestamp()`;
export async function telegramTime(tx: Transaction) {
  const { rows: [row] } = await tx.execute<{ now_ms: string }>(sql`select (extract(epoch from statement_timestamp()) * 1000)::bigint as now_ms`);
  return new Date(Number(row!.now_ms));
}

function mac(key: Uint8Array, purpose: string, ...parts: (string | number)[]) {
  return createHmac('sha256', key).update(JSON.stringify([purpose, ...parts])).digest('hex');
}

export function telegramSubject(config: TelegramConfig, purpose: string, identity: string | number) {
  return mac(config.rateKey, purpose, config.botId, identity);
}

function sameMac(first: string | undefined, second: string) {
  return first?.length === 64 && /^[a-f0-9]+$/.test(first)
    && timingSafeEqual(Buffer.from(first, 'hex'), Buffer.from(second, 'hex'));
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

async function lockChat(tx: Transaction, botId: number, chatId: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'telegram-link:' + botId + ':' + chatId}, 0))`);
}

async function liveIdentity(tx: Transaction, identity: SessionIdentity) {
  // Serialize with single-session logout as well as account-wide session revocation.
  await tx.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, identity.sessionId),
    eq(sessions.userId, identity.userId))).for('share');
  return findLiveSession(tx, identity, await telegramTime(tx));
}

async function suppressPending(tx: Transaction, userId: string) {
  await tx.update(setupTelegramAlerts).set({ state: 'SUPPRESSED', recipientChatId: null, updatedAt: telegramNow })
    .where(and(eq(setupTelegramAlerts.userId, userId), eq(setupTelegramAlerts.state, 'PENDING')));
}

type ConsentAction = typeof telegramConsentEvents.$inferInsert.action;
async function recordConsent(tx: Transaction, userId: string, action: ConsentAction) {
  await tx.insert(telegramConsentEvents).values({ userId, action, at: telegramNow });
}

async function rateBudget(tx: Transaction, rules: { subject: string; maximum: number; cooldown?: number }[]) {
  for (const { subject } of [...rules].sort((a, b) => a.subject.localeCompare(b.subject))) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${subject}, 1))`);
  }
  const now = await telegramTime(tx);
  let wait = 0;
  for (const { subject, maximum, cooldown } of rules) {
    const events = await tx.select({ at: telegramRateEvents.at }).from(telegramRateEvents).where(and(
      eq(telegramRateEvents.subject, subject), gt(telegramRateEvents.at, new Date(+now - hour)),
    )).orderBy(desc(telegramRateEvents.at)).limit(maximum);
    if (events.length === maximum) wait = Math.max(wait, +events[maximum - 1]!.at + hour - +now);
    if (cooldown && events[0]) wait = Math.max(wait, +events[0].at + cooldown - +now);
  }
  if (wait > 0) throw new AuthError(429, 'TELEGRAM_RATE_LIMIT', 'Too many verification attempts.', Math.ceil(wait / 1000));
  return now;
}

async function recordRate(tx: Transaction, rules: { subject: string }[]) {
  await tx.insert(telegramRateEvents).values(rules.map(({ subject }) => ({ subject, at: telegramNow })));
}

export async function blockTelegramLink(tx: Transaction, link: { userId: string; generation: string; botId: number }, date?: Date) {
  const [updated] = await tx.update(links).set({
    reachable: false, enabled: false, consentVersion: sql`${links.consentVersion} + 1`,
    consentChangedAt: telegramNow, lifecycleAt: date ?? telegramNow,
  }).where(and(eq(links.userId, link.userId), eq(links.generation, link.generation),
    eq(links.botId, link.botId), eq(links.reachable, true))).returning({ userId: links.userId });
  if (updated) {
    await suppressPending(tx, link.userId);
    await recordConsent(tx, link.userId, 'BLOCK');
  }
}

export function createTelegramLinkService(db: Database, config?: TelegramConfig, disabledContextKey?: Uint8Array,
  guard?: (tx: Transaction, identity: SessionIdentity) => Promise<unknown>) {
  const contextKey = config?.contextKey ?? disabledContextKey;
  const context = ({ userId, sessionId }: SessionIdentity) => contextKey
    ? mac(contextKey, 'telegram-browser-session-v1', userId, sessionId) : undefined;
  async function checkSession(tx: Transaction, identity: SessionIdentity) {
    if (guard) await guard(tx, identity);
    else if (!await liveIdentity(tx, identity)) throw invalidSession();
  }
  function requireContext(identity: SessionIdentity, presented: string | undefined) {
    const expected = context(identity);
    if (expected && !sameMac(presented, expected)) throw fail(409, 'STALE_CONTEXT', 'Reload Telegram settings and try again.');
  }

  async function status(identity: SessionIdentity) {
    if (!await canUseTelegram(db, identity.userId)) {
      return { available: false, eligible: false, linked: false, state: 'disconnected',
        enabled: false, effective: false, reason: 'unavailable', context: context(identity) };
    }
    const [[link], [bot], [challenge]] = await Promise.all([
      db.select().from(links).where(eq(links.userId, identity.userId)),
      config ? db.select().from(telegramBotState).where(eq(telegramBotState.botId, config.botId)) : [],
      config ? db.select({ id: challenges.id }).from(challenges).where(and(
        eq(challenges.userId, identity.userId), eq(challenges.sessionId, identity.sessionId),
        eq(challenges.botId, config.botId), gt(challenges.expiresAt, telegramNow),
      )) : [],
    ]);
    const linked = !!link?.generation && (!config || link.botId === config.botId);
    const available = !!config && bot?.authorizationFailed === false;
    const enabled = linked && !!link.enabled;
    const state = linked ? (link.reachable ? 'linked' : 'blocked')
      : link?.chatId ? 'reverify' : challenge ? 'pending' : 'disconnected';
    const effective = enabled && !!link?.reachable && available && !config?.paused;
    const reason = state === 'blocked' ? 'blocked' : state === 'reverify' ? 'reverify'
      : !available ? 'unavailable' : config?.paused ? 'paused' : !effective ? 'disabled' : null;
    return { available, eligible: true, linked, state, enabled, effective, reason, context: context(identity) };
  }

  async function requireAvailable(tx: Transaction, bot: TelegramConfig) {
    const [state] = await tx.select({ authorizationFailed: telegramBotState.authorizationFailed }).from(telegramBotState)
      .where(eq(telegramBotState.botId, bot.botId));
    if (state?.authorizationFailed !== false) throw unavailable();
  }

  async function issue(identity: SessionIdentity, ip: string, presentedContext: string | undefined) {
    requireContext(identity, presentedContext);
    const token = 'v1_' + randomBytes(32).toString('base64url');
    return db.transaction(async tx => {
      await lockAccount(tx, identity.userId, 'update');
      if (!await canUseTelegram(tx, identity.userId)) throw premiumRequired();
      if (!config) throw unavailable();
      const rules = [
        { subject: telegramSubject(config, 'issue-account', identity.userId), maximum: 5, cooldown: 60_000 },
        { subject: telegramSubject(config, 'issue-ip', ip), maximum: 30 },
      ];
      await requireAvailable(tx, config);
      const [link] = await tx.select({ chatId: links.chatId }).from(links).where(eq(links.userId, identity.userId));
      if (link?.chatId != null) throw conflict();
      const now = await rateBudget(tx, rules);
      await checkSession(tx, identity);
      await tx.delete(challenges).where(eq(challenges.userId, identity.userId));
      const [created] = await tx.insert(challenges).values({
        userId: identity.userId, sessionId: identity.sessionId, botId: config.botId, tokenDigest: digest(token),
        createdAt: now, expiresAt: new Date(+now + proofLifetime),
      }).returning({ challengeId: challenges.id, expiresAt: challenges.expiresAt });
      await recordRate(tx, rules);
      const challenge = created!;
      return { ...challenge, expiresAt: challenge.expiresAt.toISOString(), startUrl: 'https://t.me/' + config.name + '?start=' + token };
    });
  }

  function proofMac(bot: TelegramConfig, challenge: typeof challenges.$inferSelect, code: string) {
    return mac(bot.codeKey, 'telegram-chat-proof-v1', bot.botId, challenge.id, challenge.userId,
      challenge.sessionId, challenge.candidateChatId!, +challenge.expiresAt, code);
  }

  async function confirm(identity: SessionIdentity, ip: string, presentedContext: string | undefined, id: string, code: string) {
    if (!config) throw unavailable();
    requireContext(identity, presentedContext);
    const rules = [
      { subject: telegramSubject(config, 'verify-account', identity.userId), maximum: 10 },
      { subject: telegramSubject(config, 'verify-ip', ip), maximum: 100 },
    ];
    const owned = and(eq(challenges.id, id), eq(challenges.userId, identity.userId),
      eq(challenges.sessionId, identity.sessionId), eq(challenges.botId, config.botId));
    const outcome = await db.transaction(async tx => {
      const [candidate] = await tx.select({ chatId: challenges.candidateChatId }).from(challenges).where(owned);
      if (candidate?.chatId) await lockChat(tx, config.botId, candidate.chatId);
      await lockAccount(tx, identity.userId, 'update');
      if (!await canUseTelegram(tx, identity.userId)) throw premiumRequired();
      const now = await rateBudget(tx, rules);
      await checkSession(tx, identity);
      const [challenge] = await tx.select().from(challenges).where(and(owned, gt(challenges.expiresAt, telegramNow)));
      if (!challenge?.candidateChatId || challenge.candidateChatId !== candidate?.chatId
        || !challenge.codeMac || !sameMac(challenge.codeMac, proofMac(config, challenge, code))) {
        await recordRate(tx, rules);
        if (challenge?.codeMac && challenge.candidateChatId === candidate?.chatId) {
          if (challenge.attempts === 4) await tx.delete(challenges).where(owned);
          else await tx.update(challenges).set({ attempts: challenge.attempts + 1 }).where(owned);
        }
        return 'invalid';
      }
      const chatId = challenge.candidateChatId;
      await tx.delete(challenges).where(owned);
      // Remove an empty row left by legacy code. Any connected destination requires explicit unlink.
      await tx.delete(links).where(and(eq(links.userId, identity.userId), sql`${links.chatId} is null`));
      const [linked] = await tx.insert(links).values({
        userId: identity.userId, chatId, telegramUserId: chatId, botId: config.botId, generation: randomUUID(),
        verifiedAt: telegramNow, reachable: true, enabled: false, consentChangedAt: now,
      }).onConflictDoNothing().returning({ id: links.userId });
      if (!linked) return 'conflict';
      await recordConsent(tx, identity.userId, 'LINK');
      return 'linked';
    });
    if (outcome === 'invalid') throw invalidProof();
    if (outcome === 'conflict') throw conflict();
    return status(identity);
  }

  async function preferences(identity: SessionIdentity, presentedContext: string | undefined, enabled: boolean) {
    requireContext(identity, presentedContext);
    await db.transaction(async tx => {
      await lockAccount(tx, identity.userId, 'update');
      await checkSession(tx, identity);
      const [link] = await tx.select().from(links).where(eq(links.userId, identity.userId));
      if (enabled) {
        if (!await canUseTelegram(tx, identity.userId)) throw premiumRequired();
        if (!contextKey) throw unavailable();
        if (!link?.generation || !link.reachable || (config && link.botId !== config.botId)) throw conflict();
      }
      if (!link || link.enabled === enabled) return;
      await tx.update(links).set({ enabled, consentVersion: link.consentVersion + 1, consentChangedAt: telegramNow })
        .where(eq(links.userId, identity.userId));
      if (!enabled) await suppressPending(tx, identity.userId);
      await recordConsent(tx, identity.userId, enabled ? 'ENABLE' : 'DISABLE');
    });
    return status(identity);
  }

  async function unlink(identity: SessionIdentity, presentedContext: string | undefined) {
    requireContext(identity, presentedContext);
    await db.transaction(async tx => {
      await lockAccount(tx, identity.userId, 'update');
      await checkSession(tx, identity);
      const [removed] = await tx.delete(links).where(eq(links.userId, identity.userId)).returning({ userId: links.userId });
      await tx.delete(challenges).where(eq(challenges.userId, identity.userId));
      await suppressPending(tx, identity.userId);
      if (removed) await recordConsent(tx, identity.userId, 'UNLINK');
    });
    return { linked: false as const };
  }

  async function claimCode(tx: Transaction, bot: TelegramConfig, event: Extract<TelegramCommand, { kind: 'start' }>) {
    const match = and(eq(challenges.botId, bot.botId), eq(challenges.tokenDigest, digest(event.token)));
    const [owner] = await tx.select({ userId: challenges.userId }).from(challenges).where(match);
    if (!owner) return;
    await lockChat(tx, bot.botId, event.chatId);
    await lockAccount(tx, owner.userId, 'update');
    if (!await canUseTelegram(tx, owner.userId)) return;
    const [challenge] = await tx.select().from(challenges).where(and(match, gt(challenges.expiresAt, telegramNow)));
    if (!challenge || event.date < Math.floor(+challenge.createdAt / 1000) || !await liveIdentity(tx, challenge)) return;
    const [destination] = await tx.select({ userId: links.userId }).from(links).where(eq(links.chatId, event.chatId));
    if (destination) return;
    const rules = [{ subject: telegramSubject(bot, 'code-chat', event.chatId), maximum: 5 }];
    try {
      await rateBudget(tx, rules);
    } catch (error) {
      if (!(error instanceof AuthError) || error.status !== 429) throw error;
      return;
    }
    const code = randomInt(100_000_000).toString().padStart(8, '0');
    const candidate = { ...challenge, candidateChatId: event.chatId };
    const [claimed] = await tx.update(challenges).set({
      tokenDigest: null, candidateChatId: event.chatId, candidateAt: telegramNow, codeMac: proofMac(bot, candidate, code),
    }).where(and(eq(challenges.id, challenge.id), gt(challenges.expiresAt, telegramNow))).returning({ id: challenges.id });
    if (!claimed) return;
    await recordRate(tx, rules);
    return { id: challenge.id, chatId: event.chatId, code };
  }

  async function lifecycle(tx: Transaction, bot: TelegramConfig, event: Exclude<TelegramCommand, { kind: 'start' }>) {
    await lockChat(tx, bot.botId, event.chatId);
    const candidate = and(eq(challenges.botId, bot.botId), eq(challenges.candidateChatId, event.chatId));
    const target = and(eq(links.botId, bot.botId), eq(links.chatId, event.chatId));
    const [pending, connected] = await Promise.all([
      tx.select({ userId: challenges.userId }).from(challenges).where(candidate),
      tx.select({ userId: links.userId }).from(links).where(target),
    ]);
    for (const userId of [...new Set([...pending, ...connected].map(row => row.userId))].sort()) await lockAccount(tx, userId, 'update');
    const date = new Date(event.date * 1_000);
    const afterSecond = new Date(+date + 1_000);
    if (event.kind !== 'unblocked') await tx.delete(challenges).where(and(candidate, lte(challenges.candidateAt, afterSecond)));
    const [link] = await tx.select().from(links).where(target);
    if (!link?.generation || !link.verifiedAt || link.verifiedAt >= afterSecond
      || (link.lifecycleAt && +date < Math.floor(+link.lifecycleAt / 1_000) * 1_000)) return;
    if (event.kind === 'blocked') {
      await blockTelegramLink(tx, { userId: link.userId, generation: link.generation, botId: bot.botId }, date);
    } else if (event.kind === 'stop') {
      await tx.update(links).set({
        enabled: false, consentVersion: link.consentVersion + 1, consentChangedAt: telegramNow, lifecycleAt: date,
      }).where(eq(links.userId, link.userId));
      await suppressPending(tx, link.userId);
      await recordConsent(tx, link.userId, 'STOP');
    } else {
      // A new /start and verification are required after a block.
      await tx.update(links).set({ lifecycleAt: date }).where(eq(links.userId, link.userId));
    }
  }

  async function receive(update: TelegramUpdate) {
    if (!config) return;
    const bot = config;
    return db.transaction(async tx => {
      const [fresh] = await tx.insert(telegramUpdates).values({ botId: bot.botId, updateId: update.update_id })
        .onConflictDoNothing().returning({ id: telegramUpdates.updateId });
      const command = fresh && readTelegramCommand(update, bot.botId);
      let code: Awaited<ReturnType<typeof claimCode>> = undefined;
      if (command) {
        const age = +(await telegramTime(tx)) - command.date * 1_000;
        if (age < 24 * hour && age >= -60_000) {
          if (command.kind === 'start') code = await claimCode(tx, bot, command);
          else await lifecycle(tx, bot, command);
        }
      }
      await tx.update(telegramBotState).set({
        lastUpdateId: sql`greatest(${telegramBotState.lastUpdateId}, ${update.update_id}::bigint)`,
        lastUpdateAt: telegramNow,
      }).where(eq(telegramBotState.botId, bot.botId));
      return code;
    });
  }

  async function invalidateCode(id: string) {
    await db.delete(challenges).where(eq(challenges.id, id));
  }

  return { status, issue, confirm, preferences, unlink, receive, invalidateCode };
}
