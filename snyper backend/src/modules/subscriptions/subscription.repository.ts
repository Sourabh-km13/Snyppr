import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';

const now = sql`statement_timestamp()`;

export const effectiveSubscriptionJoin = and(
  eq(subscriptions.userId, users.id),
  lte(subscriptions.startsAt, now),
  or(isNull(subscriptions.endsAt), gt(subscriptions.endsAt, now)),
);

export const effectivePlanCode = sql<string>`coalesce(${subscriptions.planCode}, 'FREE')`;

export async function accountSessionPolicy(db: Database | Transaction, userId: string) {
  const [account] = await db.select({ role: users.roleCode, plan: effectivePlanCode, status: users.status })
    .from(users).leftJoin(subscriptions, effectiveSubscriptionJoin).where(eq(users.id, userId));
  return account;
}

export async function assignFreeSubscription(tx: Transaction, userId: string, now: Date) {
  await tx.insert(subscriptions).values({ userId, planCode: 'FREE', startsAt: now });
}

export async function findSubscriptionOwner(tx: Transaction, id: string) {
  const [subscription] = await tx.select({ id: subscriptions.id, userId: subscriptions.userId }).from(subscriptions).where(eq(subscriptions.id, id));
  return subscription;
}

export async function closeCurrentPaidSubscription(tx: Transaction, id: string, reason: string) {
  // The caller locks the account before closing its subscription.
  const now = sql`date_trunc('milliseconds', statement_timestamp())`;
  const [revoked] = await tx.update(subscriptions).set({ endsAt: now, terminationReason: reason }).where(and(
    eq(subscriptions.id, id), ne(subscriptions.planCode, 'FREE'),
    lte(subscriptions.startsAt, now), gt(subscriptions.endsAt, now),
  )).returning({ userId: subscriptions.userId, plan: subscriptions.planCode, endsAt: subscriptions.endsAt });
  return revoked;
}
