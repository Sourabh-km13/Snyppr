import { and, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { creditEvents as events } from '../../db/schemas/credit-events.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';

export const freeTrialCredits = 20;
export const standardMonthlyCredits = 500;
export const premiumMonthlyCredits = 1500;
export const findSetupCost = 3;
export const copilotReplyCost = 1;
export const consultationCost = 100;

export type CreditBalance = {
  available: number;
  plan: string;
  includedCredits: number;
  validity: '7_days' | 'monthly';
  includedExpiresAt: string | null;
  trialExpiresAt: string | null;
  findSetupCost: number;
  copilotReplyCost: number;
  consultationCost: number;
  rechargeAvailable: false;
};

export function includedPlanCredits(plan: string) {
  if (plan === 'PREMIUM') return premiumMonthlyCredits;
  if (plan === 'STANDARD') return standardMonthlyCredits;
  if (plan === 'FREE') return freeTrialCredits;
  return 0;
}

export function includedMonthlyCredits(plan: string) {
  if (plan === 'PREMIUM') return premiumMonthlyCredits;
  if (plan === 'STANDARD') return standardMonthlyCredits;
  return 0;
}

function isoOrNull(value: Date | string | null | undefined) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function lockCreditAccount(tx: Transaction, userId: string) {
  const [account] = await tx.select({ status: users.status, createdAt: users.createdAt })
    .from(users).where(eq(users.id, userId)).for('update');
  if (!account) throw invalidSession();
  return account;
}

async function resolveAccountPlan(tx: Transaction, userId: string) {
  const [account] = await tx.select({ plan: effectivePlanCode, createdAt: users.createdAt, status: users.status })
    .from(users).leftJoin(subscriptions, effectiveSubscriptionJoin)
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE')));
  if (!account) throw invalidSession();
  return account;
}

async function allocateIncluded(tx: Transaction, userId: string) {
  const account = await resolveAccountPlan(tx, userId);
  if (account.plan === 'FREE') {
    await tx.execute(sql`
      INSERT INTO credit_events ("user_id", "kind", "event_key", "amount", "expires_at")
      SELECT ${userId}, 'included'::"credit_event_kind", 'free_trial', ${freeTrialCredits}, ${account.createdAt}::timestamptz + interval '7 days'
      WHERE NOT EXISTS (
        SELECT 1 FROM credit_events
        WHERE user_id = ${userId} AND (event_key = 'free_trial' OR event_key LIKE 'included:%')
      )
      ON CONFLICT ("user_id", "event_key") DO NOTHING`);
    return account;
  }

  const amount = includedMonthlyCredits(account.plan);
  if (amount > 0) {
    const start = sql`date_trunc('month', statement_timestamp(), 'UTC')`;
    await tx.insert(events).values({
      userId,
      kind: 'included',
      eventKey: sql`'included:' || to_char(${start} AT TIME ZONE 'UTC', 'YYYY-MM')`,
      amount,
      expiresAt: sql`((${start} AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC'`,
    }).onConflictDoNothing();
  }
  return account;
}

export async function activeLots(tx: Transaction, userId: string) {
  const result = await tx.execute<{ id: string; amount: number; expiresAt: Date | string | null }>(sql`
    SELECT lot.id, (lot.amount + coalesce(sum(CASE activity.kind
      WHEN 'reserve' THEN -1
      WHEN 'release' THEN 1
      WHEN 'debit' THEN -activity.amount
      WHEN 'refund' THEN activity.amount
      ELSE 0 END), 0))::int AS amount, lot.expires_at AS "expiresAt"
    FROM credit_events lot LEFT JOIN credit_events activity
      ON activity.user_id = lot.user_id AND activity.source_id = lot.id
    WHERE lot.user_id = ${userId} AND lot.kind IN ('included', 'grant')
      AND (lot.expires_at IS NULL OR lot.expires_at > statement_timestamp())
    GROUP BY lot.id ORDER BY lot.expires_at NULLS LAST, lot.created_at, lot.id`);
  return result.rows;
}

export async function readCreditsInTx(tx: Transaction, userId: string): Promise<CreditBalance> {
  const account = await allocateIncluded(tx, userId);
  const lots = await activeLots(tx, userId);
  const trialExpiresAt = account.plan === 'FREE'
    ? new Date(account.createdAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    : null;
  return {
    available: lots.reduce((total, lot) => total + Math.max(0, lot.amount), 0),
    plan: account.plan,
    includedCredits: includedPlanCredits(account.plan),
    validity: account.plan === 'FREE' ? '7_days' : 'monthly',
    includedExpiresAt: isoOrNull(lots.find(lot => lot.expiresAt)?.expiresAt),
    trialExpiresAt,
    findSetupCost,
    copilotReplyCost,
    consultationCost,
    rechargeAvailable: false,
  };
}

export async function readCredits(db: Database, userId: string): Promise<CreditBalance> {
  const result = await db.execute<{
    status: string;
    plan: string;
    createdAt: Date | string;
    hasLot: boolean;
    available: number;
    includedExpiresAt: Date | string | null;
  }>(sql`
    WITH account AS (
      SELECT u.id, u.status, u.created_at, coalesce(s.plan_code, 'FREE') AS plan
      FROM users u
      LEFT JOIN subscriptions s
        ON s.user_id = u.id
        AND s.starts_at <= statement_timestamp()
        AND (s.ends_at IS NULL OR s.ends_at > statement_timestamp())
      WHERE u.id = ${userId}
      ORDER BY CASE WHEN s.plan_code IS NULL THEN 1 ELSE 0 END, s.starts_at DESC
      LIMIT 1
    ), lot_key AS (
      SELECT id, status, created_at, plan,
        CASE
          WHEN plan = 'FREE' THEN 'free_trial'
          WHEN plan IN ('STANDARD', 'PREMIUM') THEN 'included:' || to_char(date_trunc('month', statement_timestamp(), 'UTC') AT TIME ZONE 'UTC', 'YYYY-MM')
          ELSE NULL
        END AS expected_key
      FROM account
    ), lots AS (
      SELECT lot.id,
        GREATEST(0, (lot.amount + coalesce(sum(CASE activity.kind
          WHEN 'reserve' THEN -1
          WHEN 'release' THEN 1
          WHEN 'debit' THEN -activity.amount
          WHEN 'refund' THEN activity.amount
          ELSE 0 END), 0))::int) AS net,
        lot.expires_at
      FROM credit_events lot
      LEFT JOIN credit_events activity
        ON activity.user_id = lot.user_id AND activity.source_id = lot.id
      WHERE lot.user_id = ${userId}
        AND lot.kind IN ('included', 'grant')
        AND (lot.expires_at IS NULL OR lot.expires_at > statement_timestamp())
      GROUP BY lot.id
    )
    SELECT lk.status,
      lk.plan,
      lk.created_at AS "createdAt",
      (lk.expected_key IS NULL OR EXISTS (
        SELECT 1 FROM credit_events ce
        WHERE ce.user_id = lk.id
          AND (ce.event_key = lk.expected_key OR (lk.plan = 'FREE' AND ce.event_key LIKE 'included:%'))
      )) AS "hasLot",
      coalesce((SELECT sum(net)::int FROM lots), 0) AS available,
      (SELECT min(expires_at) FROM lots WHERE expires_at IS NOT NULL) AS "includedExpiresAt"
    FROM lot_key lk`);

  const row = result.rows[0];
  if (!row || row.status !== 'ACTIVE') throw invalidSession();
  if (!row.hasLot) {
    return db.transaction(async tx => {
      await lockCreditAccount(tx, userId);
      return readCreditsInTx(tx, userId);
    });
  }
  const createdAt = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
  const trialExpiresAt = row.plan === 'FREE'
    ? new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    : null;
  return {
    available: row.available,
    plan: row.plan,
    includedCredits: includedPlanCredits(row.plan),
    validity: row.plan === 'FREE' ? '7_days' : 'monthly',
    includedExpiresAt: isoOrNull(row.includedExpiresAt),
    trialExpiresAt,
    findSetupCost,
    copilotReplyCost,
    consultationCost,
    rechargeAvailable: false,
  };
}

export async function spendCredits(
  tx: Transaction,
  userId: string,
  amount: number,
  eventKeyPrefix: string,
  insufficientMessage = `You need ${amount} credits to continue.`,
) {
  await allocateIncluded(tx, userId);
  const lots = await activeLots(tx, userId);
  const total = lots.reduce((sum, lot) => sum + Math.max(0, lot.amount), 0);
  if (total < amount) {
    throw new AuthError(409, 'CREDITS_REQUIRED', insufficientMessage);
  }
  let remaining = amount;
  for (const lot of lots) {
    if (remaining <= 0) break;
    if (lot.amount <= 0) continue;
    const take = Math.min(lot.amount, remaining);
    await tx.insert(events).values({
      userId,
      kind: 'debit',
      sourceId: lot.id,
      amount: take,
      eventKey: `${eventKeyPrefix}:${lot.id}`,
    });
    remaining -= take;
  }
  return { debit: amount, balance: total - amount };
}

export async function refundCredits(tx: Transaction, userId: string, eventKeyPrefix: string) {
  const result = await tx.execute<{
    sourceId: string;
    amount: number;
    eventKey: string;
    lotActive: boolean;
  }>(sql`
    SELECT debit.source_id AS "sourceId", debit.amount, debit.event_key AS "eventKey",
      (lot.expires_at IS NULL OR lot.expires_at > statement_timestamp()) AS "lotActive"
    FROM credit_events debit
    JOIN credit_events lot ON lot.user_id = debit.user_id AND lot.id = debit.source_id
    WHERE debit.user_id = ${userId}
      AND debit.kind = 'debit'
      AND debit.event_key LIKE ${eventKeyPrefix + ':%'}`);

  for (const row of result.rows) {
    const refundKey = `refund:${row.eventKey}`;
    if (row.lotActive) {
      await tx.insert(events).values({
        userId,
        kind: 'refund',
        sourceId: row.sourceId,
        amount: row.amount,
        eventKey: refundKey,
      }).onConflictDoNothing();
    } else {
      // Preserve refunded credits if the original lot expired while the request was open.
      await tx.insert(events).values({
        userId,
        kind: 'grant',
        amount: row.amount,
        eventKey: refundKey,
      }).onConflictDoNothing();
    }
  }
}

export async function reserveCredit(tx: Transaction, userId: string, turnId: string, dailyTurns: number) {
  const { rows: [usage] } = await tx.execute<{ minute: number; day: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > statement_timestamp() - interval '1 minute')::int AS minute,
      count(*)::int AS day FROM credit_events
    WHERE user_id = ${userId} AND kind = 'reserve' AND created_at > statement_timestamp() - interval '24 hours'`);
  if ((usage?.minute ?? 0) >= 6 || (usage?.day ?? 0) >= dailyTurns) {
    throw new AuthError(429, 'COPILOT_RATE_LIMIT', 'You’ve reached a message limit. Please try again later.');
  }
  await allocateIncluded(tx, userId);
  const lot = (await activeLots(tx, userId)).find(item => item.amount > 0);
  if (!lot) throw new AuthError(402, 'COPILOT_CREDITS_REQUIRED', 'You’re out of credits. Open your Credits dialog to see your balance and plan options.');
  await tx.insert(events).values({ userId, kind: 'reserve', amount: copilotReplyCost, sourceId: lot.id, eventKey: `reserve:${turnId}` });
}

export async function resolveCredit(tx: Transaction, userId: string, turnId: string, success: boolean) {
  const [hold] = await tx.select({ sourceId: events.sourceId }).from(events)
    .where(and(eq(events.userId, userId), eq(events.eventKey, `reserve:${turnId}`)));
  if (hold?.sourceId) {
    await tx.insert(events).values({
      userId,
      sourceId: hold.sourceId,
      kind: success ? 'settle' : 'release',
      amount: copilotReplyCost,
      eventKey: `resolved:${turnId}`,
    }).onConflictDoNothing();
  }
}

export function grantCredits(db: Database, userId: string, actorId: string, amount: number, requestKey: string,
  guard?: (tx: Transaction) => Promise<void>) {
  return db.transaction(async tx => {
    const userIds = guard ? [...new Set([actorId, userId])].sort() : [userId];
    for (const id of userIds) await lockCreditAccount(tx, id);
    await guard?.(tx);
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
