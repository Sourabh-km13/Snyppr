import type { Database, Transaction } from '../../../db/client.ts';
import { invalidCredentials, invalidSession } from '../auth.errors.ts';
import { findPasswordCredential, lockAccount, lockVerifiedAccount } from '../repositories/credential.repository.ts';
import { recordRateEvent } from '../repositories/rate-limit.repository.ts';
import { findLiveSession, insertSession, revokeSession, revokeUserSessions, rotateSession } from '../repositories/session.repository.ts';
import { createAccessTokens } from '../utils/access-token.util.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { checkPassword, createOpaqueToken, hashPassword, isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';
import { checkSigninLimit, lockSigninScope } from './rate-limit.service.ts';

const refreshLifetimeMs = 30 * 24 * 60 * 60 * 1_000;

type SessionDependencies = {
  db: Database;
  accessSecret: Uint8Array;
  rateSecret: Buffer;
  issuer: string;
  clock?: () => Date;
};

async function verifyPassword(tx: Transaction, email: string, password: string) {
  const user = await findPasswordCredential(tx, email);
  if (!user) {
    await hashPassword(password);
    return null;
  }
  const valid = await checkPassword(user.passwordHash, password);
  return valid && user.status === 'ACTIVE' ? { id: user.id, passwordHash: user.passwordHash } : null;
}

export function createSessionService({ db, accessSecret, rateSecret, issuer, clock = () => new Date() }: SessionDependencies) {
  const accessTokens = createAccessTokens(accessSecret, issuer);

  async function issueTokens(session: SessionIdentity & { expiresAt: Date }, refreshToken: string) {
    const now = clock();
    const accessToken = await accessTokens.issue(session, now);
    return { accessToken, refreshToken, refreshMaxAge: Math.max(0, session.expiresAt.getTime() - clock().getTime()) };
  }

  async function signIn(email: string, password: string, ip: string) {
    const refreshToken = createOpaqueToken();
    const session = await db.transaction(async (tx) => {
      const scope = await lockSigninScope(tx, rateSecret, email, ip);
      await checkSigninLimit(tx, scope, clock());
      const verified = await verifyPassword(tx, email, password);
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
      return insertSession(tx, {
        userId: account.id, refreshHash: opaqueTokenHash(refreshToken), createdAt: now,
        expiresAt: new Date(now.getTime() + refreshLifetimeMs),
      });
    });
    if (!session) throw invalidCredentials();
    return issueTokens(session, refreshToken);
  }

  async function refresh(token: string | undefined) {
    if (!isOpaqueToken(token)) throw invalidSession();
    const now = clock();
    const refreshToken = createOpaqueToken();
    const session = await rotateSession(db, opaqueTokenHash(token), opaqueTokenHash(refreshToken), now);

    if (!session) throw invalidSession();
    return issueTokens(session, refreshToken);
  }

  async function authenticate(token: string | undefined) {
    if (!token || token.length > 2_048) throw invalidSession();
    const now = clock();
    const identity = await accessTokens.verify(token, now);
    const session = await findLiveSession(db, identity, now);
    if (!session) throw invalidSession();
    return { ...identity, role: session.role };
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

  return { signIn, refresh, authenticate, logout, logoutAll };
}

export type SessionService = ReturnType<typeof createSessionService>;
