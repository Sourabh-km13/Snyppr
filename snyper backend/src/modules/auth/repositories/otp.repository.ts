import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import type { Database, Transaction } from '../../../db/client.ts';
import { otpChallenges } from '../../../db/schemas/otp-challenges.schema.ts';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';

export type OtpChallenge = typeof otpChallenges.$inferSelect;

function currentChallenge(purpose: OtpPurpose, email: string) {
  return and(eq(otpChallenges.purpose, purpose), eq(otpChallenges.email, email), isNull(otpChallenges.endedAt));
}

export async function endPreviousChallenge(tx: Transaction, purpose: OtpPurpose, email: string, now: Date) {
  const [previous] = await tx.update(otpChallenges).set({ endedAt: now }).where(currentChallenge(purpose, email)).returning();
  return previous;
}

export async function insertChallenge(tx: Transaction, challenge: typeof otpChallenges.$inferInsert) {
  await tx.insert(otpChallenges).values(challenge);
}

export async function lockCurrentChallenge(tx: Transaction, purpose: OtpPurpose, email: string) {
  const [challenge] = await tx.select().from(otpChallenges).where(currentChallenge(purpose, email)).for('update');
  return challenge;
}

export async function endChallenge(tx: Transaction, id: string, now: Date) {
  await tx.update(otpChallenges).set({ endedAt: now }).where(eq(otpChallenges.id, id));
}

export async function storeRecoveryGrant(tx: Transaction, id: string, tokenHash: string, expiresAt: Date) {
  await tx.update(otpChallenges).set({ recoveryTokenHash: tokenHash, expiresAt, endedAt: null })
    .where(eq(otpChallenges.id, id));
}

export async function consumeRecoveryGrant(tx: Transaction, tokenHash: string, email: string, now: Date) {
  const [challenge] = await tx.update(otpChallenges).set({ endedAt: now }).where(and(
    eq(otpChallenges.recoveryTokenHash, tokenHash),
    eq(otpChallenges.email, email),
    eq(otpChallenges.purpose, 'PASSWORD_RESET'),
    isNull(otpChallenges.endedAt),
    gt(otpChallenges.expiresAt, now),
  )).returning({ userId: otpChallenges.userId, email: otpChallenges.email });
  return challenge;
}

export async function updateChallengeAttempts(tx: Transaction, id: string, attempts: number, endedAt: Date | null) {
  await tx.update(otpChallenges).set({ attempts, endedAt }).where(eq(otpChallenges.id, id));
}

export async function invalidateUndeliveredChallenge(db: Database, id: string, now: Date) {
  await db.update(otpChallenges).set({ endedAt: now })
    .where(and(eq(otpChallenges.id, id), isNull(otpChallenges.endedAt), isNull(otpChallenges.recoveryTokenHash)));
}

export async function deleteOldChallenges(tx: Transaction, cutoff: Date) {
  await tx.delete(otpChallenges).where(or(lte(otpChallenges.expiresAt, cutoff), lte(otpChallenges.endedAt, cutoff)));
}
