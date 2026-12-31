import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, lte, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { planFeatures } from '../../db/schemas/plan-features.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { setupTelegramAlerts as alerts, setupTelegramLinks as links } from '../../db/schemas/setup-telegram.schema.ts';
import { telegramBotState, telegramChatPacing } from '../../db/schemas/telegram-worker.schema.ts';
import { tradeSetups } from '../../db/schemas/trade-setups.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { lockAccount } from '../auth/repositories/credential.repository.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import { telegramFeature } from './setup-telegram-access.ts';
import type { TelegramConfig } from './setup-telegram.config.ts';
import { blockTelegramLink, telegramNow, telegramSubject, telegramTime } from './setup-telegram.service.ts';
import { chartAlert, type SendOutcome, type TelegramTransport } from './setup-telegram.transport.ts';
import { trackingFreshnessMs } from './setup-freshness.ts';

const leaseMs = 20_000;
const botInterval = 50;
const chatInterval = 1_000;
const telegramPlanJoin = and(eq(planFeatures.planCode, effectivePlanCode),
  eq(planFeatures.featureKey, telegramFeature), eq(planFeatures.enabled, true));

export async function queueSetupAlert(tx: Transaction, setupId: string, botId: number) {
  await tx.insert(alerts).select(tx.select({
    setupId: tradeSetups.id,
    userId: users.id,
    recipientChatId: links.chatId,
    state: sql<'PENDING'>`'PENDING'`.as('state'),
    updatedAt: sql<Date>`statement_timestamp()`.as('updated_at'),
    generation: links.generation,
    botId: links.botId,
    consentVersion: links.consentVersion,
    dueAt: sql<Date>`statement_timestamp()`.as('due_at'),
    expiresAt: sql<Date>`${tradeSetups.releasedAt} + interval '10 minutes'`.as('expires_at'),
    attemptCount: sql<number>`0`.as('attempt_count'),
    leaseId: sql<null>`null::uuid`.as('lease_id'),
    leaseUntil: sql<null>`null::timestamptz`.as('lease_until'),
  }).from(users).innerJoin(links, eq(users.id, links.userId)).innerJoin(tradeSetups, eq(tradeSetups.id, setupId))
    .leftJoin(subscriptions, effectiveSubscriptionJoin)
    .innerJoin(planFeatures, telegramPlanJoin)
    .where(and(eq(users.status, 'ACTIVE'), eq(links.botId, botId), eq(links.reachable, true), eq(links.enabled, true))))
    .onConflictDoNothing();
}

async function lockBotPacing(tx: Transaction, botId: number) {
  await tx.insert(telegramBotState).values({ botId }).onConflictDoNothing();
  const [state] = await tx.select().from(telegramBotState).where(eq(telegramBotState.botId, botId)).for('update');
  return state!;
}

function botWait(state: Awaited<ReturnType<typeof lockBotPacing>>, now: Date) {
  return state.authorizationFailed ? 5_000
    : Math.max(0, Number(state.nextSendAt) - +now, Number(state.cooldownUntil) - +now);
}

async function chatSlot(tx: Transaction, config: TelegramConfig, chatId: number) {
  const subject = telegramSubject(config, 'pacing-chat', chatId);
  const [pace] = await tx.select({ next: telegramChatPacing.nextSendAt }).from(telegramChatPacing)
    .where(and(eq(telegramChatPacing.botId, config.botId), eq(telegramChatPacing.subject, subject)));
  return { subject, next: pace?.next };
}

async function reserve(tx: Transaction, botId: number, subject: string, now: Date) {
  await tx.update(telegramBotState).set({ nextSendAt: new Date(+now + botInterval) }).where(eq(telegramBotState.botId, botId));
  const nextSendAt = new Date(+now + chatInterval);
  await tx.insert(telegramChatPacing).values({ botId, subject, nextSendAt }).onConflictDoUpdate({
    target: [telegramChatPacing.botId, telegramChatPacing.subject], set: { nextSendAt },
  });
}

export async function reserveTelegramCode(db: Database, config: TelegramConfig, chatId: number) {
  return db.transaction(async tx => {
    const bot = await lockBotPacing(tx, config.botId);
    const slot = await chatSlot(tx, config, chatId);
    const now = await telegramTime(tx);
    const wait = Math.max(botWait(bot, now), Number(slot.next ?? 0) - +now);
    if (wait === 0) await reserve(tx, config.botId, slot.subject, now);
    return wait;
  });
}

export async function recordTelegramProviderState(db: Database, botId: number, outcome: SendOutcome) {
  if (outcome.kind === 'throttled') {
    await db.update(telegramBotState).set({
      cooldownUntil: sql`greatest(${telegramBotState.cooldownUntil}, statement_timestamp() + ${outcome.retryMs} * interval '1 millisecond')`,
    }).where(eq(telegramBotState.botId, botId));
  } else if (outcome.kind === 'unauthorized') {
    await db.update(telegramBotState).set({ authorizationFailed: true }).where(eq(telegramBotState.botId, botId));
  }
}

type AlertKey = { setupId: string; userId: string };
type AlertAttempt = AlertKey & { leaseId: string; chatId: number; generation: string; symbol: string };
const byKey = ({ setupId, userId }: AlertKey) => and(eq(alerts.setupId, setupId), eq(alerts.userId, userId));

export function createTelegramSender(db: Database, config: TelegramConfig, transport: TelegramTransport) {
  async function claim(inFlightChats?: ReadonlySet<number>): Promise<{ wait: number } | AlertAttempt> {
    if (config.paused) return { wait: 1_000 };
    return db.transaction(async tx => {
      const bot = await lockBotPacing(tx, config.botId);
      const wait = botWait(bot, await telegramTime(tx));
      if (wait > 0) return { wait };
      const [next] = await tx.select({ setupId: alerts.setupId, userId: alerts.userId }).from(alerts).where(and(
        eq(alerts.botId, config.botId), eq(alerts.state, 'PENDING'), lte(alerts.dueAt, telegramNow), gt(alerts.expiresAt, telegramNow),
        inFlightChats?.size ? notInArray(alerts.recipientChatId, [...inFlightChats]) : undefined,
      )).orderBy(asc(alerts.dueAt), asc(alerts.setupId), asc(alerts.userId)).limit(1);
      if (!next) return { wait: 100 };
      const [setup] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, next.setupId)).for('share');
      await lockAccount(tx, next.userId, 'share');
      const [job] = await tx.select().from(alerts).where(and(byKey(next), eq(alerts.state, 'PENDING')))
        .for('update', { skipLocked: true });
      if (!job) return { wait: 0 };
      const [destination] = await tx.select({ link: links, status: users.status }).from(links)
        .innerJoin(users, eq(users.id, links.userId))
        .leftJoin(subscriptions, effectiveSubscriptionJoin).innerJoin(planFeatures, telegramPlanJoin)
        .where(eq(links.userId, job.userId));
      const now = await telegramTime(tx);
      const stop = async (state: 'SUPPRESSED' | 'EXPIRED') => {
        await tx.update(alerts).set({ state, recipientChatId: null, updatedAt: now }).where(byKey(job));
        return { wait: 0 };
      };
      const link = destination?.link;
      if (!job.expiresAt || job.expiresAt <= now) return stop('EXPIRED');
      if (!link?.chatId || !link.generation || link.botId !== config.botId || destination?.status !== 'ACTIVE'
        || link.chatId !== job.recipientChatId || link.generation !== job.generation || !link.reachable
        || !link.enabled || link.consentVersion !== job.consentVersion || !setup?.releasedAt || setup.closedAt
        || (setup.state !== 'WAITING' && setup.state !== 'ACTIVE')
        || (setup.state === 'WAITING' && setup.deadline && setup.deadline <= now)) return stop('SUPPRESSED');
      if (!setup.trackingReadyAt || !setup.trackedThroughAt || setup.trackingIssue
        || +now - +setup.trackedThroughAt > trackingFreshnessMs) {
        await tx.update(alerts).set({ dueAt: new Date(+now + 2_000) }).where(byKey(job));
        return { wait: 0 };
      }
      const slot = await chatSlot(tx, config, link.chatId);
      if (slot.next && slot.next > now) {
        await tx.update(alerts).set({ dueAt: slot.next }).where(byKey(job));
        return { wait: 0 };
      }
      const leaseId = randomUUID();
      await reserve(tx, config.botId, slot.subject, now);
      await tx.update(alerts).set({
        state: 'SENDING', updatedAt: now, leaseId, leaseUntil: new Date(+now + leaseMs), attemptCount: 1,
      }).where(byKey(job));
      return { ...next, chatId: link.chatId, generation: link.generation, symbol: setup.symbol, leaseId };
    });
  }

  async function complete(job: AlertAttempt, outcome: SendOutcome) {
    await recordTelegramProviderState(db, config.botId, outcome);
    return db.transaction(async tx => {
      if (outcome.kind === 'blocked') await lockAccount(tx, job.userId, 'update');
      const [updated] = await tx.update(alerts).set({
        state: outcome.kind === 'sent' ? 'SENT' : outcome.kind === 'uncertain' ? 'UNCERTAIN' : 'FAILED',
        recipientChatId: null, leaseId: null, leaseUntil: null, updatedAt: telegramNow,
      }).where(and(byKey(job), eq(alerts.botId, config.botId), eq(alerts.state, 'SENDING'),
        eq(alerts.leaseId, job.leaseId), gt(alerts.leaseUntil, sql<Date>`clock_timestamp()`))).returning({ id: alerts.setupId });
      if (updated && outcome.kind === 'blocked') await blockTelegramLink(tx, { ...job, botId: config.botId });
      return !!updated;
    });
  }

  async function send(job: AlertAttempt, signal: AbortSignal) {
    const [live] = await db.select({ status: users.status, eligible: planFeatures.enabled }).from(alerts)
      .innerJoin(users, eq(users.id, alerts.userId))
      .leftJoin(subscriptions, effectiveSubscriptionJoin).leftJoin(planFeatures, telegramPlanJoin)
      .where(and(byKey(job), eq(alerts.state, 'SENDING'), eq(alerts.leaseId, job.leaseId),
        gt(alerts.leaseUntil, sql<Date>`clock_timestamp()`)));
    if (live && (live.status !== 'ACTIVE' || !live.eligible)) {
      await db.update(alerts).set({ state: 'SUPPRESSED', recipientChatId: null, leaseId: null, leaseUntil: null, updatedAt: telegramNow })
        .where(and(byKey(job), eq(alerts.state, 'SENDING'), eq(alerts.leaseId, job.leaseId)));
      return { kind: 'suppressed' as const };
    }
    const outcome = !live || signal.aborted ? { kind: 'uncertain' as const }
      : await transport.send(chartAlert(config, job.chatId, job.symbol), signal).catch(() => ({ kind: 'uncertain' as const }));
    await complete(job, outcome);
    return outcome;
  }

  return { claim, send, complete };
}
