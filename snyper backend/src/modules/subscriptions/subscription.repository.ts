import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Transaction } from '../../db/client.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';

const now = sql`statement_timestamp()`;

export const effectiveSubscriptionJoin = and(
  eq(subscriptions.userId, users.id),
  lte(subscriptions.startsAt, now),
  or(isNull(subscriptions.endsAt), gt(subscriptions.endsAt, now)),
);

export const effectivePlanCode = sql<string>`coalesce(${subscriptions.planCode}, 'FREE')`;

export async function assignFreeSubscription(tx: Transaction, userId: string, now: Date) {
  await tx.insert(subscriptions).values({ userId, planCode: 'FREE', startsAt: now });
}

export async function lockSubscription(tx: Transaction, id: string) {
  const [subscription] = await tx.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.id, id)).for('update');
  return subscription;
}

export async function closeCurrentPaidSubscription(tx: Transaction, id: string, reason: string) {
  // Take the timestamp after acquiring the row lock so a second request sees the closed term.
  const now = sql`date_trunc('milliseconds', statement_timestamp())`;
  const [revoked] = await tx.update(subscriptions).set({ endsAt: now, terminationReason: reason }).where(and(
    eq(subscriptions.id, id), ne(subscriptions.planCode, 'FREE'),
    lte(subscriptions.startsAt, now), gt(subscriptions.endsAt, now),
  )).returning({ userId: subscriptions.userId, plan: subscriptions.planCode, endsAt: subscriptions.endsAt });
  return revoked;
}
