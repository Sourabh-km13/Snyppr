import { and, eq } from 'drizzle-orm';
import type { Transaction } from '../../../db/client.ts';
import { users } from '../../../db/schemas/users.schema.ts';

export async function findAccountByEmail(tx: Transaction, email: string) {
  const [account] = await tx.select({ id: users.id, status: users.status, role: users.roleCode }).from(users).where(eq(users.email, email));
  return account;
}

export async function findPasswordCredential(tx: Transaction, email: string) {
  const [account] = await tx.select({ id: users.id, status: users.status, passwordHash: users.passwordHash })
    .from(users).where(eq(users.email, email));
  return account;
}

export async function lockVerifiedAccount(tx: Transaction, id: string, passwordHash: string) {
  const [account] = await tx.select({ id: users.id, email: users.email, role: users.roleCode }).from(users).where(and(
    eq(users.id, id), eq(users.status, 'ACTIVE'), eq(users.passwordHash, passwordHash),
  )).for('update');
  return account;
}

export async function lockRecoveryAccount(tx: Transaction, id: string, email: string) {
  const [account] = await tx.select({ id: users.id, role: users.roleCode }).from(users).where(and(
    eq(users.id, id), eq(users.email, email), eq(users.status, 'ACTIVE'),
  )).for('update');
  return account;
}

export async function lockAccount(tx: Transaction, id: string, strength: 'share' | 'update') {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for(strength);
}

export async function createVerifiedUser(tx: Transaction, account: Pick<typeof users.$inferInsert,
  'email' | 'fullName' | 'phone' | 'passwordHash' | 'emailVerifiedAt'>) {
  const [user] = await tx.insert(users).values(account)
    .onConflictDoNothing({ target: users.email }).returning({ id: users.id });
  return user;
}

export async function updatePassword(tx: Transaction, userId: string, passwordHash: string, now: Date) {
  await tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, userId));
}
