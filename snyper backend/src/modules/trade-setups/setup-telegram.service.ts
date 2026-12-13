import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database, Transaction } from '../../db/client.ts';
import { tradeSetups } from '../../db/schemas/trade-setups.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../../db/schemas/setup-telegram.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import { fail } from './setup-terms.ts';

type TelegramConfig = { token: string; name: string; linkOrigin: string };
const hashed = (input: string) => createHash('sha256').update(input).digest('hex');
const maxBatch = 6;

export function readSetupTelegram(env: NodeJS.ProcessEnv): TelegramConfig | undefined {
  const token = env.SETUP_TELEGRAM_BOT_TOKEN?.trim();
  const name = env.SETUP_TELEGRAM_BOT_USERNAME?.trim();
  const origin = env.SETUP_TELEGRAM_LINK_ORIGIN?.trim();
  if (!token || !name || !origin || !/^\d+:[\w-]+$/.test(token) || !/^\w{5,32}$/.test(name)) return;
  try {
    const url = new URL(origin);
    if (url.protocol === 'https:' && (url.origin === origin || url.origin + '/' === origin)) return { token, name, linkOrigin: url.origin };
  } catch { /* Incomplete Telegram configuration leaves linking unavailable. */ }
}

export async function queueSetupAlert(tx: Transaction, setupId: string) {
  await tx.insert(setupTelegramAlerts).select(
    tx.select({
      setupId: sql<string>`${setupId}::uuid`.as('setup_id'),
      userId: users.id,
      recipientChatId: setupTelegramLinks.chatId,
      state: sql<'PENDING'>`'PENDING'`.as('state'),
      updatedAt: sql<Date>`statement_timestamp()`.as('updated_at'),
    }).from(users).innerJoin(setupTelegramLinks, eq(setupTelegramLinks.userId, users.id))
      .innerJoin(subscriptions, effectiveSubscriptionJoin)
      .where(and(eq(users.status, 'ACTIVE'), ne(subscriptions.planCode, 'FREE'), isNotNull(setupTelegramLinks.chatId))),
  ).onConflictDoNothing();
}

export function createTelegramLinkService(db: Database, config?: TelegramConfig) {
  async function paid(userId: string) {
    const [account] = await db.select({ id: users.id }).from(users).innerJoin(subscriptions, effectiveSubscriptionJoin)
      .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE'), ne(subscriptions.planCode, 'FREE')));
    return !!account;
  }
  async function status(userId: string) {
    const [link] = await db.select({ chatId: setupTelegramLinks.chatId }).from(setupTelegramLinks).where(eq(setupTelegramLinks.userId, userId));
    return { available: !!config, eligible: await paid(userId), linked: link?.chatId != null };
  }
  async function issue(userId: string) {
    if (!config) throw fail(503, 'TELEGRAM_UNAVAILABLE', 'Telegram linking is not configured.');
    if (!await paid(userId)) throw fail(403, 'PAID_REQUIRED', 'Telegram setup alerts require a paid subscription.');
    const token = randomBytes(24).toString('base64url');
    const values = { linkHash: hashed(token), linkExpiresAt: new Date(Date.now() + 10 * 60_000) };
    await db.insert(setupTelegramLinks).values({ userId, ...values }).onConflictDoUpdate({ target: setupTelegramLinks.userId, set: values });
    return { url: 'https://t.me/' + config.name + '?start=' + token };
  }
  async function unlink(userId: string) {
    await db.update(setupTelegramLinks).set({ chatId: null, linkHash: null, linkExpiresAt: null }).where(eq(setupTelegramLinks.userId, userId));
    return { linked: false };
  }
  return { status, issue, unlink };
}

type TelegramUpdate = { update_id: number; message?: { chat?: { id: number; type: string }; text?: string } };
class TelegramRateLimit extends Error {
  readonly retryMs: number;
  constructor(retryMs: number) {
    super('Telegram rate limit');
    this.retryMs = retryMs;
  }
}

export function startSetupTelegram(db: Database, logger: Logger, config?: TelegramConfig) {
  if (!config) return async () => {};
  const { token, linkOrigin } = config;
  let blockedUntil = 0;
  async function call(method: string, body: object) {
    const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(6500),
    });
    const json = await response.json();
    if (response.status === 429) {
      const seconds = Number(json.parameters?.retry_after);
      throw new TelegramRateLimit(Number.isFinite(seconds) ? Math.max(1000, seconds * 1000) : 60_000);
    }
    if (response.status >= 500) throw new Error('Telegram delivery could not be confirmed');
    if (!response.ok || !json.ok) return null;
    return json.result as unknown;
  }
  let offset: number | undefined;
  async function readUpdates() {
    const updates = await call('getUpdates', { offset, allowed_updates: ['message'], timeout: 0 });
    if (!Array.isArray(updates)) throw new Error('Telegram updates unavailable');
    for (const update of updates as TelegramUpdate[]) {
      const msg = update.message;
      const linkToken = msg?.text?.match(/^\/start ([\w-]{32})$/)?.[1];
      if (msg?.chat?.type === 'private' && Number.isSafeInteger(msg.chat.id) && linkToken) {
        const chatId = msg.chat.id;
        await db.transaction(async tx => {
          await tx.execute(sql`select pg_advisory_xact_lock(${chatId}::bigint)`);
          const [linked] = await tx.select({ userId: setupTelegramLinks.userId }).from(setupTelegramLinks).where(eq(setupTelegramLinks.chatId, chatId));
          const [pending] = await tx.select().from(setupTelegramLinks)
            .where(and(eq(setupTelegramLinks.linkHash, hashed(linkToken)), gt(setupTelegramLinks.linkExpiresAt, new Date()))).for('update');
          if (pending && (!linked || linked.userId === pending.userId)) {
            const [eligible] = await tx.select({ id: users.id }).from(users).innerJoin(subscriptions, effectiveSubscriptionJoin)
              .where(and(eq(users.id, pending.userId), eq(users.status, 'ACTIVE'), ne(subscriptions.planCode, 'FREE')));
            if (!eligible) return;
            await tx.update(setupTelegramLinks).set({ chatId, linkHash: null, linkExpiresAt: null })
              .where(eq(setupTelegramLinks.userId, pending.userId));
          }
        });
      }
      if (Number.isSafeInteger(update.update_id)) offset = update.update_id + 1;
    }
  }

  async function deliverOne() {
    const alert = await db.transaction(async tx => {
      const [candidate] = await tx.select({ setupId: setupTelegramAlerts.setupId, userId: setupTelegramAlerts.userId, expectedChat: setupTelegramAlerts.recipientChatId })
        .from(setupTelegramAlerts).innerJoin(tradeSetups, eq(tradeSetups.id, setupTelegramAlerts.setupId))
        .where(and(eq(setupTelegramAlerts.state, 'PENDING'), lte(setupTelegramAlerts.updatedAt, new Date()),
          or(isNotNull(tradeSetups.closedAt), and(isNotNull(tradeSetups.releasedAt), isNotNull(tradeSetups.trackingReadyAt), isNull(tradeSetups.trackingIssue),
            gt(tradeSetups.trackedThroughAt, new Date(Date.now() - 15_000))))))
        .orderBy(asc(setupTelegramAlerts.updatedAt)).limit(1).for('update', { of: setupTelegramAlerts, skipLocked: true });
      if (!candidate) return null;
      const filter = and(eq(setupTelegramAlerts.setupId, candidate.setupId), eq(setupTelegramAlerts.userId, candidate.userId));
      await tx.update(setupTelegramAlerts).set({ state: 'SENDING', updatedAt: new Date() }).where(filter);
      return { ...candidate, filter };
    });
    if (!alert) return false;
    const [current] = await db.select({ chatId: setupTelegramLinks.chatId, symbol: tradeSetups.symbol, closedAt: tradeSetups.closedAt,
      trackingReadyAt: tradeSetups.trackingReadyAt, trackedThroughAt: tradeSetups.trackedThroughAt, trackingIssue: tradeSetups.trackingIssue })
      .from(users).innerJoin(setupTelegramLinks, eq(setupTelegramLinks.userId, users.id))
      .innerJoin(subscriptions, effectiveSubscriptionJoin)
      .innerJoin(tradeSetups, eq(tradeSetups.id, alert.setupId))
      .where(and(eq(users.id, alert.userId), eq(users.status, 'ACTIVE'), ne(subscriptions.planCode, 'FREE'), isNotNull(tradeSetups.releasedAt)));
    let state: typeof setupTelegramAlerts.$inferSelect.state = 'SUPPRESSED';
    let retryAt: Date | undefined;
    if (current?.chatId && current.chatId === alert.expectedChat && !current.closedAt) {
      if (!current.trackingReadyAt || current.trackingIssue || !current.trackedThroughAt || Date.now() - +current.trackedThroughAt > 15_000) {
        await db.update(setupTelegramAlerts).set({ state: 'PENDING', updatedAt: new Date(Date.now() + 3000) }).where(alert.filter);
        return false;
      }
      const link = new URL('/dashboard', linkOrigin);
      link.search = new URLSearchParams({ pair: current.symbol, alert: alert.setupId }).toString();
      try {
        const result = await call('sendMessage', {
          chat_id: current.chatId, text: 'A trade setup was published for ' + current.symbol.replace('USDT', '/USDT') + '.\n' + link,
          link_preview_options: { is_disabled: true },
        });
        state = result ? 'SENT' : 'FAILED';
      } catch (error) {
        if (error instanceof TelegramRateLimit) {
          state = 'PENDING';
          blockedUntil = Date.now() + error.retryMs;
          retryAt = new Date(blockedUntil);
        } else state = 'UNCERTAIN';
      }
    }
    await db.update(setupTelegramAlerts).set({ state, updatedAt: retryAt ?? new Date() }).where(alert.filter);
    return !retryAt;
  }

  async function deliverBatch() {
    if (Date.now() < blockedUntil) return;
    await db.update(setupTelegramAlerts).set({ state: 'UNCERTAIN', updatedAt: new Date() })
      .where(and(eq(setupTelegramAlerts.state, 'SENDING'), lt(setupTelegramAlerts.updatedAt, new Date(Date.now() - 60_000))));
    for (let index = 0; index < maxBatch; index++) {
      if (!await deliverOne()) break;
    }
  }

  let running = false;
  let task = Promise.resolve();
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    task = Promise.allSettled([readUpdates(), deliverBatch()]).then(results => {
      if (results.some(result => result.status === 'rejected')) logger.warn('A Telegram setup operation was deferred');
    }).finally(() => { running = false; });
  }, 3000);
  return async () => { clearInterval(timer); await task; };
}
