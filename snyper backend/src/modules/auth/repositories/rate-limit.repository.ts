import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Transaction } from '../../../db/client.ts';
import { otpRateEvents } from '../../../db/schemas/otp-rate-events.schema.ts';

export type RateScope = { emailKey: string; ipKey: string };
export type RateKind = (typeof otpRateEvents.$inferInsert)['kind'];

export async function lockRateScope(tx: Transaction, scope: RateScope) {
  for (const key of [scope.emailKey, scope.ipKey].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  }
  return scope;
}

export function listRateEvents(tx: Transaction, scope: RateScope, kind: RateKind, since: Date) {
  return tx.select().from(otpRateEvents).where(and(
    inArray(otpRateEvents.scopeKey, [scope.emailKey, scope.ipKey]),
    eq(otpRateEvents.kind, kind), gt(otpRateEvents.occurredAt, since),
  )).orderBy(otpRateEvents.occurredAt);
}

export async function recordRateEvent(tx: Transaction, scope: RateScope, kind: RateKind, now: Date) {
  await tx.insert(otpRateEvents).values([
    { scopeKey: scope.emailKey, kind, occurredAt: now },
    { scopeKey: scope.ipKey, kind, occurredAt: now },
  ]);
}

export async function deleteOldRateEvents(tx: Transaction, cutoff: Date) {
  await tx.delete(otpRateEvents).where(lte(otpRateEvents.occurredAt, cutoff));
}
