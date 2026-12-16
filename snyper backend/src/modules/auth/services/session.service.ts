import type { Database, Transaction } from '../../../db/client.ts';
import { and, eq } from 'drizzle-orm';
import { users } from '../../../db/schemas/users.schema.ts';
import { recordActivity } from '../../activity/activity.repository.ts';
import { invalidCredentials, invalidSession } from '../auth.errors.ts';
import { findPasswordCredential, lockAccount, lockVerifiedAccount } from '../repositories/credential.repository.ts';
import { recordRateEvent } from '../repositories/rate-limit.repository.ts';
import { findLiveSession, insertSession, revokeSession, revokeUserSessions, rotateSession, touchAdminActivity } from '../repositories/session.repository.ts';
import { createAccessTokens } from '../utils/access-token.util.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { checkPassword, createOpaqueToken, hashPassword, isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';
import { checkSigninLimit, lockAdminSigninScope, lockSigninScope } from './rate-limit.service.ts';
import { adminAbsoluteMs, adminIdleMs, readAdminAssertion, requireProductionAdmin, startAdminChallenge, verifyAdminChallenge, type AdminPolicy } from './admin-mfa.service.ts';

const refreshLifetimeMs = 30 * 24 * 60 * 60 * 1_000;

type SessionDependencies = {
  db: Database;
  accessSecret: Uint8Array;
  rateSecret: Buffer;
  issuer: string;
  adminPolicy?: AdminPolicy;
  clock?: () => Date;
};

async function verifyPassword(user: Awaited<ReturnType<typeof findPasswordCredential>>, password: string) {
  if (!user) {
    await hashPassword(password);
    return null;
  }
  const valid = await checkPassword(user.passwordHash, password);
  return valid && user.status === 'ACTIVE' ? { id: user.id, passwordHash: user.passwordHash } : null;
}

export function createSessionService({ db, accessSecret, rateSecret, issuer, adminPolicy, clock = () => new Date() }: SessionDependencies) {
  const accessTokens = createAccessTokens(accessSecret, issuer);

  function adminAccess(userId: string, session: NonNullable<Awaited<ReturnType<typeof findLiveSession>>>, now: Date) {
    if (session.role !== 'ADMIN') {
      if (session.adminVerifiedAt) throw invalidSession();
      return false;
    }
    if (adminPolicy && 'development' in adminPolicy) return true;
    if (!adminPolicy || adminPolicy.userId !== userId || !session.adminVerifiedAt || !session.adminActivityAt
      || +now - +session.adminActivityAt >= adminIdleMs || +now - +session.adminVerifiedAt >= adminAbsoluteMs) {
      throw invalidSession();
    }
    return true;
  }

  function createSession(tx: Transaction, userId: string, refreshToken: string, now: Date, verified = false) {
    return insertSession(tx, {
      userId, refreshHash: opaqueTokenHash(refreshToken), createdAt: now,
      expiresAt: new Date(+now + (verified ? adminAbsoluteMs : refreshLifetimeMs)),
      adminVerifiedAt: verified ? now : null, adminActivityAt: verified ? now : null,
    });
  }

  async function issueTokens(session: SessionIdentity & { expiresAt: Date }, refreshToken: string) {
    const now = clock();
    const accessToken = await accessTokens.issue(session, now);
    return { accessToken, refreshToken, refreshMaxAge: Math.max(0, session.expiresAt.getTime() - clock().getTime()) };
  }

  async function startSignupSession(tx: Transaction, userId: string, now: Date) {
    const refreshToken = createOpaqueToken();
    const session = await createSession(tx, userId, refreshToken, now);
    if (!session) throw new Error('Could not create a session for the new account.');
    return issueTokens(session, refreshToken);
  }

  async function signIn(email: string, password: string, ip: string, enrollmentCode?: string) {
    const refreshToken = createOpaqueToken();
    const result = await db.transaction(async (tx) => {
      const user = await findPasswordCredential(tx, email);
      const productionAdmin = !!adminPolicy && 'userId' in adminPolicy && user?.id === adminPolicy.userId;
      const scope = productionAdmin ? await lockAdminSigninScope(tx, rateSecret, adminPolicy.userId, ip)
        : await lockSigninScope(tx, rateSecret, email, ip);
      await checkSigninLimit(tx, scope, clock());
      const verified = await verifyPassword(user, password);
      if (!verified) {
        await recordRateEvent(tx, scope, 'FAILURE', clock());
        return null;
      }

      // A password reset may have committed during Argon2 verification.
      const account = await lockVerifiedAccount(tx, verified.id, verified.passwordHash);
      if (!account) {
        await recordRateEvent(tx, scope, 'FAILURE', clock());
        return null;
      }

      const now = clock();
      if (account.role === 'ADMIN') {
        if (!adminPolicy) return null;
        if ('userId' in adminPolicy) {
          const challenge = productionAdmin ? await startAdminChallenge(tx, account, adminPolicy, now, enrollmentCode) : null;
          if (!challenge) await recordRateEvent(tx, scope, 'FAILURE', now);
          return challenge ? { challenge } : null;
        }
      }
      const session = await createSession(tx, account.id, refreshToken, now);
      return { session };
    });
    if (!result) throw invalidCredentials();
    if (result.session) return issueTokens(result.session, refreshToken);
    if (result.challenge) return { adminChallenge: result.challenge };
    throw invalidCredentials();
  }

  async function completeAdminSignIn(input: unknown, ip: string) {
    const policy = requireProductionAdmin(adminPolicy);
    const proof = readAdminAssertion(input);
    const refreshToken = createOpaqueToken();
    const session = await db.transaction(async tx => {
      const scope = await lockAdminSigninScope(tx, rateSecret, policy.userId, ip);
      const now = clock();
      await checkSigninLimit(tx, scope, now);
      const [account] = await tx.select({ id: users.id }).from(users).where(and(
        eq(users.id, policy.userId), eq(users.roleCode, 'ADMIN'), eq(users.status, 'ACTIVE'),
      )).for('update');
      if (account && await verifyAdminChallenge(tx, policy, now, proof)) {
        await recordActivity(tx, { kind: 'ADMIN_SIGNED_IN', actorUserId: account.id, subjectUserId: account.id, occurredAt: now });
        return createSession(tx, account.id, refreshToken, now, true);
      }
      await recordRateEvent(tx, scope, 'FAILURE', now);
      return null;
    });
    if (!session) throw invalidCredentials();
    return issueTokens(session, refreshToken);
  }

  async function refresh(token: string | undefined) {
    if (!isOpaqueToken(token)) throw invalidSession();
    const now = clock();
    const refreshToken = createOpaqueToken();
    const session = await db.transaction(async tx => {
      const rotated = await rotateSession(tx, opaqueTokenHash(token), opaqueTokenHash(refreshToken), now);
      if (!rotated) throw invalidSession();
      const live = await findLiveSession(tx, rotated, now);
      if (!live) throw invalidSession();
      adminAccess(rotated.userId, live, now);
      return rotated;
    });
    return issueTokens(session, refreshToken);
  }

  async function authenticate(token: string | undefined, deliberateAction = false) {
    if (!token || token.length > 2_048) throw invalidSession();
    const now = clock();
    const identity = await accessTokens.verify(token, now);
    const session = await findLiveSession(db, identity, now);
    if (!session) throw invalidSession();
    const privileged = adminAccess(identity.userId, session, now);
    if (deliberateAction && privileged && session.adminActivityAt && +now - +session.adminActivityAt >= 60_000) {
      await touchAdminActivity(db, identity, session.adminActivityAt, now);
    }
    return { ...identity, role: session.role, adminAccess: privileged, developmentAdmin: privileged && !!adminPolicy && 'development' in adminPolicy };
  }

  async function logout(identity: SessionIdentity) {
    const now = clock();
    await revokeSession(db, identity, now);
  }

  async function logoutAll(identity: SessionIdentity) {
    await db.transaction(async (tx) => {
      // Serialize against sign-in and password reset for this user.
      await lockAccount(tx, identity.userId, 'update');
      const now = clock();
      if (!await findLiveSession(tx, identity, now)) throw invalidSession();
      await revokeUserSessions(tx, identity.userId, now);
    });
  }

  return { startSignupSession, signIn, completeAdminSignIn, refresh, authenticate, logout, logoutAll };
}

export type SessionService = ReturnType<typeof createSessionService>;
