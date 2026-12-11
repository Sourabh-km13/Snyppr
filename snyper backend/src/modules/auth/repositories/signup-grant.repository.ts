import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import type { Transaction } from '../../../db/client.ts';
import { signupGrants } from '../../../db/schemas/signup-grants.schema.ts';

export async function insertSignupGrant(tx: Transaction, grant: typeof signupGrants.$inferInsert) {
  await tx.insert(signupGrants).values(grant);
}

export async function consumeSignupGrant(tx: Transaction, tokenHash: string, now: Date) {
  const [verified] = await tx.update(signupGrants).set({ consumedAt: now }).where(and(
    eq(signupGrants.tokenHash, tokenHash), isNull(signupGrants.consumedAt), gt(signupGrants.expiresAt, now),
  )).returning({ email: signupGrants.email, verifiedAt: signupGrants.verifiedAt });
  return verified;
}

export async function deleteOldSignupGrants(tx: Transaction, cutoff: Date) {
  await tx.delete(signupGrants).where(or(lte(signupGrants.expiresAt, cutoff), lte(signupGrants.consumedAt, cutoff)));
}
