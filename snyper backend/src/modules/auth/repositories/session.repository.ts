import { and, desc, eq, exists, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../../../db/client.ts';
import { users } from '../../../db/schemas/users.schema.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { sessions, type SessionRevocationReason } from '../../../db/schemas/sessions.schema.ts';
import { subscriptions } from '../../../db/schemas/subscriptions.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../../subscriptions/subscription.repository.ts';

const issuedSession = { sessionId: sessions.id, userId: sessions.userId, expiresAt: sessions.expiresAt };
const recoveryFields = { previousRefreshHash: null, refreshAttemptHash: null, refreshRetryUntil: null };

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

export async function readSession(db: Database | Transaction, identity: SessionIdentity, now: Date, checkLimit: boolean) {
  const other = alias(sessions, 'newer_session');
  const newerCount = checkLimit ? sql<number>`case when ${users.roleCode} = 'ADMIN' then 0 else (
    select count(*)::int from (
      select 1 from ${sessions} as "newer_session"
      where ${other.userId} = ${users.id} and ${other.revokedAt} is null and ${other.expiresAt} > ${now.toISOString()}::timestamptz
        and (${other.createdAt}, ${other.id}) > (${sessions.createdAt}, ${sessions.id})
      limit 2
    ) as newer
  ) end` : sql<number>`0`;
  const [row] = await db.select({
    ...issuedSession, email: users.email, fullName: users.fullName, phone: users.phone, role: users.roleCode,
    status: users.status, adminVerifiedAt: sessions.adminVerifiedAt, adminActivityAt: sessions.adminActivityAt,
    revokedAt: sessions.revokedAt, revocationReason: sessions.revocationReason, plan: effectivePlanCode,
    lastActiveAt: sessions.lastActiveAt, newerCount,
  }).from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(subscriptions, effectiveSubscriptionJoin).where(matchingSession(identity));
  return row;
}

export async function findRefreshSession(db: Database | Transaction, hash: string, includePrevious = false) {
  const [row] = await db.select({
    ...issuedSession, refreshHash: sessions.refreshHash, previousRefreshHash: sessions.previousRefreshHash,
    refreshAttemptHash: sessions.refreshAttemptHash, refreshRetryUntil: sessions.refreshRetryUntil,
  }).from(sessions).where(includePrevious
    ? or(eq(sessions.refreshHash, hash), eq(sessions.previousRefreshHash, hash))
    : eq(sessions.refreshHash, hash)).orderBy(sql`${sessions.refreshHash} = ${hash} desc`).limit(1);
  return row;
}

export async function revokeUserSessions(tx: Transaction, userId: string, now: Date, reason: SessionRevocationReason = 'SIGN_OUT') {
  await tx.update(sessions).set({ revokedAt: now, revocationReason: reason, ...recoveryFields })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function trimSessions(tx: Transaction, userId: string, keep: number, now: Date, reason: SessionRevocationReason) {
  const victims = tx.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, userId), liveSession(now)))
    .orderBy(desc(sessions.createdAt), desc(sessions.id)).offset(keep);
  await tx.update(sessions).set({ revokedAt: now, revocationReason: reason, ...recoveryFields })
    .where(sql`${sessions.id} in (${victims})`);
}

export async function usersWithMultipleSessions(db: Database, now: Date) {
  return db.select({ userId: sessions.userId }).from(sessions).where(liveSession(now))
    .groupBy(sessions.userId).having(sql`count(*) > 1`).orderBy(sessions.userId);
}

export async function listAdminSessions(db: Database, identity: SessionIdentity, now: Date, idleCutoff: Date | undefined, limit: number, offset: number) {
  const current = sql<boolean>`${sessions.id} = ${identity.sessionId}`;
  return db.select({
    id: sessions.id, browser: sessions.browser, os: sessions.os, region: sessions.region, country: sessions.country,
    createdAt: sessions.createdAt, current,
    lastActiveAt: sql`coalesce(${sessions.lastActiveAt}, ${sessions.lastRefreshedAt}, ${sessions.createdAt})`.mapWith(sessions.createdAt),
  }).from(sessions).where(and(eq(sessions.userId, identity.userId), liveSession(now),
    idleCutoff ? gt(sessions.adminActivityAt, idleCutoff) : undefined))
    .orderBy(desc(current), desc(sessions.createdAt), desc(sessions.id)).offset(offset).limit(limit);
}

export async function revokeAdminSessions(tx: Transaction, identity: SessionIdentity, now: Date, idleCutoff: Date | undefined, target?: string) {
  return tx.update(sessions).set({ revokedAt: now, revocationReason: 'ADMIN_REVOKED', ...recoveryFields })
    .where(and(eq(sessions.userId, identity.userId), ne(sessions.id, identity.sessionId), liveSession(now),
      idleCutoff ? gt(sessions.adminActivityAt, idleCutoff) : undefined,
      target ? eq(sessions.id, target) : undefined)).returning({ id: sessions.id });
}

export async function insertSession(tx: Transaction, session: typeof sessions.$inferInsert) {
  const [created] = await tx.insert(sessions).values(session).returning(issuedSession);
  return created;
}

export async function rotateSession(db: Database | Transaction, previousHash: string, refreshHash: string, now: Date,
  recovery: Pick<typeof sessions.$inferInsert, keyof typeof recoveryFields> = recoveryFields) {
  const [session] = await db.update(sessions).set({ refreshHash, lastRefreshedAt: now, ...recovery }).where(and(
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

export async function touchSessionActivity(db: Database | Transaction, identity: SessionIdentity, now: Date) {
  await db.update(sessions).set({ lastActiveAt: now }).where(and(matchingSession(identity), liveSession(now),
    or(isNull(sessions.lastActiveAt), lte(sessions.lastActiveAt, new Date(+now - 5 * 60_000)))));
}

export async function revokeSession(db: Database | Transaction, identity: SessionIdentity, now: Date, reason: SessionRevocationReason = 'SIGN_OUT') {
  await db.update(sessions).set({ revokedAt: now, revocationReason: reason, ...recoveryFields })
    .where(and(matchingSession(identity), liveSession(now)));
}

export async function deleteExpiredSessions(tx: Transaction, now: Date) {
  await tx.delete(sessions).where(lte(sessions.expiresAt, now));
  await tx.update(sessions).set(recoveryFields).where(lte(sessions.refreshRetryUntil, now));
}
