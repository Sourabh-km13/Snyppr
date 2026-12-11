import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { setupChecks } from '../../db/schemas/setup-checks.schema.ts';
import { setupUnlocks } from '../../db/schemas/setup-unlocks.schema.ts';
import { tradeSetups, type SetupEvent } from '../../db/schemas/trade-setups.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import { fail, readDeadline, readId, readPublication } from './setup-terms.ts';

import { queueSetupAlert } from './setup-telegram.service.ts';

export const openStates = ['WAITING', 'ACTIVE'] as const;
export const openSetup = inArray(tradeSetups.state, [...openStates]);
type Setup = typeof tradeSetups.$inferSelect;
const startingCredits = 20;
const priceOfCheck = 3;

async function access(db: Database | Transaction, userId: string) {
  const [account] = await db.select({ role: users.roleCode, plan: effectivePlanCode })
    .from(users).leftJoin(subscriptions, effectiveSubscriptionJoin)
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE')));
  if (!account) throw fail(401, 'INVALID_SESSION', 'Sign in to continue.');
  return account.role === 'ADMIN' || account.plan !== 'FREE';
}

async function availableCredits(db: Database | Transaction, userId: string) {
  const [result] = await db.select({ spent: sql<number>`coalesce(sum(${setupChecks.debit}), 0)::int` })
    .from(setupChecks).where(eq(setupChecks.userId, userId));
  return startingCredits - (result?.spent ?? 0);
}

const summary = (setup: Setup) => ({
  id: setup.id, symbol: setup.symbol, direction: setup.direction, state: setup.state,
  publishedAt: setup.publishedAt, closedAt: setup.closedAt,
  events: setup.events.map(({ kind, time, reason }) => ({ kind, time, reason })),
});
export const detail = (setup: Setup) => ({
  ...summary(setup), deadline: setup.deadline, entryLow: setup.entryLow, entryHigh: setup.entryHigh,
  reference: setup.direction === 'LONG' ? setup.entryLow : setup.entryHigh,
  targetOne: setup.targetOne, targetTwo: setup.targetTwo, stop: setup.stop,
  events: setup.events.map(({ actor: _actor, ...event }) => event), explanation: setup.explanation,
});

export function createSetupService(db: Database) {
  async function readAccess(userId: string, symbol?: string) {
    const [unlocked] = symbol ? await db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
      .innerJoin(tradeSetups, eq(tradeSetups.id, setupUnlocks.setupId))
      .where(and(eq(setupUnlocks.userId, userId), eq(tradeSetups.symbol, symbol), openSetup)) : [];
    return { included: await access(db, userId), balance: await availableCredits(db, userId), unlockedSetupId: unlocked?.id };
  }

  async function check(userId: string, symbol: string, requestId: string) {
    return db.transaction(async tx => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [receipt] = await tx.select().from(setupChecks).where(and(eq(setupChecks.userId, userId), eq(setupChecks.requestId, requestId)));
      if (receipt) {
        if (receipt.symbol !== symbol) throw fail(409, 'CHECK_MISMATCH', 'That check belongs to a different pair.');
        return { setupId: receipt.setupId, balance: await availableCredits(tx, userId), debit: receipt.debit };
      }
      const included = await access(tx, userId);
      const balance = await availableCredits(tx, userId);
      const debit = included ? 0 : priceOfCheck;
      if (balance < debit) throw fail(409, 'CREDITS_REQUIRED', 'You need 3 credits for a new check.');
      const [setup] = await tx.select({ id: tradeSetups.id }).from(tradeSetups)
        .where(and(eq(tradeSetups.symbol, symbol), openSetup));
      const setupId = setup?.id ?? null;
      if (setupId && debit > 0) await tx.insert(setupUnlocks).values({ userId, setupId }).onConflictDoNothing();
      await tx.insert(setupChecks).values({ userId, requestId, symbol, setupId, debit, balance: balance - debit });
      return { setupId, balance: balance - debit, debit };
    });
  }

  async function open(userId: string, id: string) {
    const included = await access(db, userId);
    if (!included) {
      const [unlock] = await db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
        .where(and(eq(setupUnlocks.userId, userId), eq(setupUnlocks.setupId, id)));
      if (!unlock) throw fail(403, 'SETUP_LOCKED', 'Full details require a subscription or a previous unlock.');
    }
    const [setup] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, id));
    if (!setup) throw fail(404, 'SETUP_NOT_FOUND', 'This setup could not be found.');
    return detail(setup);
  }

  async function analytics(period: '30d' | '90d' | 'all') {
    const cutoff = period === 'all' ? undefined : new Date(Date.now() - (period === '30d' ? 30 : 90) * 86_400_000);
    return db.select({
      symbol: tradeSetups.symbol,
      direction: tradeSetups.direction,
      closed: sql<number>`count(*)::int`,
      entered: sql<number>`count(*) filter (where ${tradeSetups.events} @> '[{"kind":"ENTRY"}]'::jsonb)::int`,
      targetHits: sql<number>`count(*) filter (where ${tradeSetups.events} @> '[{"kind":"TP1"}]'::jsonb)::int`,
      stopped: sql<number>`count(*) filter (where ${tradeSetups.events} @> '[{"kind":"STOP"}]'::jsonb)::int`,
    }).from(tradeSetups).where(and(isNotNull(tradeSetups.closedAt), cutoff && gte(tradeSetups.closedAt, cutoff)))
      .groupBy(tradeSetups.symbol, tradeSetups.direction).orderBy(tradeSetups.symbol, tradeSetups.direction);
  }

  async function archive(userId: string, page: number) {
    const included = await access(db, userId);
    const rows = await db.select().from(tradeSetups).where(isNotNull(tradeSetups.closedAt))
      .orderBy(desc(tradeSetups.closedAt), desc(tradeSetups.id)).limit(26).offset(page * 25);
    const ids = rows.slice(0, 25).map(setup => setup.id);
    const unlocks = included || !ids.length ? [] : await db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
      .where(and(eq(setupUnlocks.userId, userId), inArray(setupUnlocks.setupId, ids)));
    return { items: rows.slice(0, 25).map(setup => ({ ...summary(setup), canOpen: included || unlocks.some(unlock => unlock.id === setup.id) })), hasMore: rows.length > 25 };
  }

  async function publish(userId: string, body: Record<string, unknown>) {
    const id = readId(body.requestId);
    return db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      const [existing] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, id));
      if (existing) {
        if (existing.publisherId !== userId) throw fail(409, 'REQUEST_CONFLICT', 'This publication ID is in use.');
        return detail(existing);
      }
      const input = readPublication(body);
      const [setup] = await tx.insert(tradeSetups).values({ ...input, publisherId: userId }).onConflictDoNothing().returning();
      if (!setup) throw fail(409, 'PAIR_OCCUPIED', 'This pair already has a waiting or active setup.');
      await queueSetupAlert(tx, setup.id);
      return detail(setup);
    });
  }

  async function adminList(symbol: string) {
    const [row] = await db.select().from(tradeSetups).where(and(eq(tradeSetups.symbol, symbol), openSetup));
    return row ? detail(row) : null;
  }

  async function manage(userId: string, id: string, action: unknown, value: unknown) {
    return db.transaction(async tx => {
      const [row] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, id)).for('update');
      if (!row) throw fail(404, 'SETUP_NOT_FOUND', 'This setup could not be found.');
      if (action === 'deadline' && row.state === 'WAITING') {
        const [updated] = await tx.update(tradeSetups).set({ deadline: readDeadline(value) }).where(eq(tradeSetups.id, id)).returning();
        return detail(updated!);
      }
      const kind = action === 'cancel' && row.state === 'WAITING' ? 'CANCELLED'
        : action === 'close' && row.state === 'ACTIVE' ? 'MANUALLY_CLOSED' : null;
      if (!kind) throw fail(409, 'SETUP_CHANGED', 'The setup changed. Reload its current status before trying again.');
      const reason = typeof value === 'string' ? value.trim() : '';
      if (kind === 'MANUALLY_CLOSED' && (!reason || reason.length > 500)) {
        throw fail(400, 'reason', 'Enter a closure reason of up to 500 characters.');
      }
      const now = new Date();
      const event: SetupEvent = { kind, time: now.toISOString(), actor: userId, reason: kind === 'MANUALLY_CLOSED' ? reason : undefined };
      const [updated] = await tx.update(tradeSetups).set({ state: kind, events: [...row.events, event], closedAt: now })
        .where(eq(tradeSetups.id, id)).returning();
      return detail(updated!);
    });
  }
  return { readAccess, check, open, archive, analytics, publish, adminList, manage };
}
