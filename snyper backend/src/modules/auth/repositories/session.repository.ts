import { and, eq, exists, gt, isNull, lte } from 'drizzle-orm';
import type { Database, Transaction } from '../../../db/client.ts';
import { users } from '../../../db/schemas/users.schema.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { sessions } from '../../../db/schemas/sessions.schema.ts';

const issuedSession = { sessionId: sessions.id, userId: sessions.userId, expiresAt: sessions.expiresAt };

function liveSession(now: Date) {
  return and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now));
}

function matchingSession(identity: SessionIdentity) {
  return and(eq(sessions.userId, identity.userId), eq(sessions.id, identity.sessionId));
}

export async function findLiveSession(db: Database | Transaction, identity: SessionIdentity, now: Date) {
  const [session] = await db.select({
    email: users.email, role: users.roleCode, adminVerifiedAt: sessions.adminVerifiedAt, adminActivityAt: sessions.adminActivityAt,
  }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(matchingSession(identity), liveSession(now), eq(users.status, 'ACTIVE')));
  return session;
}

export async function revokeUserSessions(tx: Transaction, userId: string, now: Date) {
  await tx.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function insertSession(tx: Transaction, session: typeof sessions.$inferInsert) {
  const [created] = await tx.insert(sessions).values(session).returning(issuedSession);
  return created;
}

export async function rotateSession(db: Database | Transaction, previousHash: string, refreshHash: string, now: Date) {
  const [session] = await db.update(sessions).set({ refreshHash, lastRefreshedAt: now }).where(and(
    eq(sessions.refreshHash, previousHash), liveSession(now),
    exists(db.select({ id: users.id }).from(users).where(and(eq(users.id, sessions.userId), eq(users.status, 'ACTIVE')))),
  )).returning(issuedSession);
  return session;
}

export async function touchAdminActivity(db: Database | Transaction, identity: SessionIdentity, previous: Date, now: Date) {
  await db.update(sessions).set({ adminActivityAt: now }).where(and(
    matchingSession(identity), liveSession(now), eq(sessions.adminActivityAt, previous),
  ));
}

export async function revokeSession(db: Database, identity: SessionIdentity, now: Date) {
  await db.update(sessions).set({ revokedAt: now }).where(and(matchingSession(identity), liveSession(now)));
}

export async function deleteExpiredSessions(tx: Transaction, now: Date) {
  await tx.delete(sessions).where(lte(sessions.expiresAt, now));
}
