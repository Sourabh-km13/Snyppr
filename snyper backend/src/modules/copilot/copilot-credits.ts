import { and, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { copilotCreditEvents as events } from '../../db/schemas/copilot-credits.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import type { EnabledCopilotConfig } from './copilot.config.ts';

export async function lockCreditAccount(tx: Transaction, userId: string) {
  const [account] = await tx.select({ status: users.status }).from(users).where(eq(users.id, userId)).for('update');
  if (!account) throw invalidSession();
  return account;
}

async function allocateMonthly(tx: Transaction, config: EnabledCopilotConfig, userId: string) {
  const [account] = await tx.select({ plan: effectivePlanCode }).from(users)
    .leftJoin(subscriptions, effectiveSubscriptionJoin).where(and(eq(users.id, userId), eq(users.status, 'ACTIVE')));
  if (!account || !config.paidPlanCodes.has(account.plan) || !config.monthlyPaidCredits) return;
  const start = sql`date_trunc('month', statement_timestamp(), 'UTC')`;
  await tx.insert(events).values({
    userId, kind: 'included', eventKey: sql`'included:' || to_char(${start} AT TIME ZONE 'UTC', 'YYYY-MM')`,
    amount: config.monthlyPaidCredits, expiresAt: sql`((${start} AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC'`,
  }).onConflictDoNothing();
}

async function activeLots(tx: Transaction, userId: string) {
  const result = await tx.execute<{ id: string; amount: number; expiresAt: Date | string | null }>(sql`
    SELECT lot.id, (lot.amount + coalesce(sum(CASE activity.kind
      WHEN 'reserve' THEN -1 WHEN 'release' THEN 1 ELSE 0 END), 0))::int AS amount, lot.expires_at AS "expiresAt"
    FROM copilot_credit_events lot LEFT JOIN copilot_credit_events activity
      ON activity.user_id = lot.user_id AND activity.source_id = lot.id
    WHERE lot.user_id = ${userId} AND lot.kind IN ('included', 'grant')
      AND (lot.expires_at IS NULL OR lot.expires_at > statement_timestamp())
    GROUP BY lot.id ORDER BY lot.expires_at NULLS LAST, lot.created_at, lot.id`);
  return result.rows;
}

export function readCredits(db: Database, config: EnabledCopilotConfig, userId: string) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    await allocateMonthly(tx, config, userId);
    const lots = await activeLots(tx, userId);
    return { available: lots.reduce((total, lot) => total + lot.amount, 0),
      includedExpiresAt: lots.find(lot => lot.expiresAt)?.expiresAt ?? null, rechargeAvailable: false };
  });
}

export async function reserveCredit(tx: Transaction, config: EnabledCopilotConfig, userId: string, turnId: string) {
  const { rows: [usage] } = await tx.execute<{ minute: number; day: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > statement_timestamp() - interval '1 minute')::int AS minute,
      count(*)::int AS day FROM copilot_credit_events
    WHERE user_id = ${userId} AND kind = 'reserve' AND created_at > statement_timestamp() - interval '24 hours'`);
  if ((usage?.minute ?? 0) >= 6 || (usage?.day ?? 0) >= config.dailyTurns) {
    throw new AuthError(429, 'COPILOT_RATE_LIMIT', 'You’ve reached a message limit. Please try again later.');
  }
  await allocateMonthly(tx, config, userId);
  const lot = (await activeLots(tx, userId)).find(item => item.amount > 0);
  if (!lot) throw new AuthError(402, 'COPILOT_CREDITS_REQUIRED', 'You’re out of Co-pilot credits. Open your wallet to see your options.');
  await tx.insert(events).values({ userId, kind: 'reserve', amount: 1, sourceId: lot.id, eventKey: `reserve:${turnId}` });
}

export async function resolveCredit(tx: Transaction, userId: string, turnId: string, success: boolean) {
  const [hold] = await tx.select({ sourceId: events.sourceId }).from(events)
    .where(and(eq(events.userId, userId), eq(events.eventKey, `reserve:${turnId}`)));
  if (hold?.sourceId) await tx.insert(events).values({ userId, sourceId: hold.sourceId, kind: success ? 'settle' : 'release',
    amount: 1, eventKey: `resolved:${turnId}` }).onConflictDoNothing();
}

export function grantCredits(db: Database, userId: string, actorId: string, amount: number, requestKey: string) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    const eventKey = `grant:${requestKey}`;
    await tx.insert(events).values({ userId, actorId, amount, eventKey, kind: 'grant' }).onConflictDoNothing();
    const [grant] = await tx.select({ id: events.id, amount: events.amount, actorId: events.actorId }).from(events)
      .where(and(eq(events.userId, userId), eq(events.eventKey, eventKey)));
    if (!grant || grant.amount !== amount || grant.actorId !== actorId) {
      throw new AuthError(409, 'COPILOT_GRANT_CONFLICT', 'This grant request already exists with different details.');
    }
    return { id: grant.id, amount: grant.amount };
  });
}
