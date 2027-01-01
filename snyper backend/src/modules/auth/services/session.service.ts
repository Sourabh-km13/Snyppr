import { createHmac, hkdfSync } from 'node:crypto';
import type { Database, Transaction } from '../../../db/client.ts';
import { recordActivity } from '../../activity/activity.repository.ts';
import { accountSessionPolicy } from '../../subscriptions/subscription.repository.ts';
import { AuthError, changedSession, disabledAccount, expiredSession, forbidden, invalidCredentials, invalidRefreshToken, invalidSession, revokedSession, rotatedRefreshToken } from '../auth.errors.ts';
import { findPasswordCredential, lockAccount, lockVerifiedAccount } from '../repositories/credential.repository.ts';
import { recordRateEvent } from '../repositories/rate-limit.repository.ts';
import { findRefreshSession, insertSession, listAdminSessions, readSession, revokeAdminSessions, revokeSession, revokeUserSessions, rotateSession, touchAdminActivity, touchSessionActivity, trimSessions, usersWithMultipleSessions } from '../repositories/session.repository.ts';
import { createAccessTokens } from '../utils/access-token.util.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { checkPassword, createOpaqueToken, hashPassword, isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';
import { checkSigninLimit, lockAdminSigninScope, lockSigninScope } from './rate-limit.service.ts';
import { adminAbsoluteMs, adminIdleMs, type AdminPolicy } from './admin-session.config.ts';

const refreshLifetimeMs = 30 * 24 * 60 * 60 * 1_000;
const recoveryLifetimeMs = 30_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type SessionRow = NonNullable<Awaited<ReturnType<typeof readSession>>>;
export type TransactionGuard = (tx: Transaction) => Promise<void>;
type BrowserMetadata = { browser?: string; os?: string };

export function sessionLimit(role: string, plan: string) {
  if (role === 'ADMIN') return Infinity;
  return plan === 'FREE' ? 1 : 2;
}

type SessionDependencies = {
  db: Database;
  accessSecret: Uint8Array;
  rateSecret: Buffer;
  issuer: string;
  adminPolicy?: AdminPolicy;
  enforceSessionLimits?: boolean;
  recoverRefresh?: boolean;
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

export function createSessionService({ db, accessSecret, rateSecret, issuer, adminPolicy, enforceSessionLimits = true,
  recoverRefresh = true, clock = () => new Date() }: SessionDependencies) {
  const accessTokens = createAccessTokens(accessSecret, issuer);
  const refreshKey = Buffer.from(hkdfSync('sha256', accessSecret, '', 'snyper:refresh-attempt:v1', 32));

  function adminAccess(userId: string, session: SessionRow, now: Date) {
    if (session.role !== 'ADMIN') {
      if (session.adminVerifiedAt) throw invalidSession();
      return false;
    }
    if (adminPolicy && 'development' in adminPolicy) return true;
    if (!adminPolicy || adminPolicy.userId !== userId || !session.adminVerifiedAt || !session.adminActivityAt) {
      throw invalidSession();
    }
    if (+now - +session.adminActivityAt >= adminIdleMs || +now - +session.adminVerifiedAt >= adminAbsoluteMs) throw expiredSession();
    return true;
  }

  function createSession(tx: Transaction, userId: string, refreshToken: string, now: Date, hostedAdmin = false, metadata?: BrowserMetadata) {
    return insertSession(tx, {
      userId, refreshHash: opaqueTokenHash(refreshToken), createdAt: now,
      expiresAt: new Date(+now + (hostedAdmin ? adminAbsoluteMs : refreshLifetimeMs)),
      adminVerifiedAt: hostedAdmin ? now : null, adminActivityAt: hostedAdmin ? now : null,
      lastActiveAt: now, ...metadata,
    });
  }

  async function issueTokens(session: SessionIdentity & { expiresAt: Date }, refreshToken?: string) {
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

  function lookupBrowser(connection: Database | Transaction, token: string | undefined) {
    return isOpaqueToken(token) ? findRefreshSession(connection, opaqueTokenHash(token)) : undefined;
  }

  async function replaceBrowserSession(tx: Transaction, token: string | undefined) {
    const browser = await lookupBrowser(tx, token);
    if (!browser) return;
    await lockAccount(tx, browser.userId, 'update');
    await revokeSession(tx, browser, clock(), 'BROWSER_REPLACED');
  }

  async function reconcileAccount(tx: Transaction, userId: string, now: Date) {
    if (!enforceSessionLimits) return;
    const account = await accountSessionPolicy(tx, userId);
    if (!account || account.status !== 'ACTIVE') return;
    const limit = sessionLimit(account.role, account.plan);
    if (Number.isFinite(limit)) await trimSessions(tx, userId, limit, now, 'PLAN_DOWNGRADE');
  }

  async function reconcileSessions() {
    if (!enforceSessionLimits) return;
    for (const { userId } of await usersWithMultipleSessions(db, clock())) {
      await db.transaction(async tx => {
        await lockAccount(tx, userId, 'update');
        await reconcileAccount(tx, userId, clock());
      });
    }
  }

  async function signIn(email: string, password: string, ip: string, browserToken?: string, metadata?: BrowserMetadata) {
    const refreshToken = createOpaqueToken();
    const session = await db.transaction(async (tx) => {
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

      const browser = await lookupBrowser(tx, browserToken);
      if (browser && browser.userId !== verified.id) {
        for (const userId of [browser.userId, verified.id].sort()) await lockAccount(tx, userId, 'update');
      }
      // A password reset may have committed during Argon2 verification.
      const account = await lockVerifiedAccount(tx, verified.id, verified.passwordHash);
      if (!account) {
        await recordRateEvent(tx, scope, 'FAILURE', clock());
        return null;
      }

      const now = clock();
      const hostedAdmin = account.role === 'ADMIN' && productionAdmin;
      if (account.role === 'ADMIN' && !hostedAdmin && (!adminPolicy || !('development' in adminPolicy))) {
        await recordRateEvent(tx, scope, 'FAILURE', now);
        return null;
      }
      if (hostedAdmin) {
        await recordActivity(tx, { kind: 'ADMIN_SIGNED_IN', actorUserId: account.id, subjectUserId: account.id, occurredAt: now });
      }
      if (browser) await revokeSession(tx, browser, now, 'BROWSER_REPLACED');
      if (enforceSessionLimits && account.role !== 'ADMIN') {
        const policy = await accountSessionPolicy(tx, account.id);
        await trimSessions(tx, account.id, sessionLimit(account.role, policy?.plan ?? 'FREE') - 1, now, 'SESSION_LIMIT');
      }
      const created = await createSession(tx, account.id, refreshToken, now, hostedAdmin, account.role === 'ADMIN' ? metadata : undefined);
      if (!created) throw new Error('Session insert did not return a row.');
      return issueTokens(created, refreshToken);
    });
    if (!session) throw invalidCredentials();
    return session;
  }

  function assertSession(identity: SessionIdentity, row: SessionRow | undefined, now: Date) {
    if (!row) throw invalidSession();
    if (row.status !== 'ACTIVE') throw disabledAccount();
    if (row.revokedAt) throw revokedSession(row.revocationReason);
    if (+row.expiresAt <= +now) throw expiredSession();
    return adminAccess(identity.userId, row, now);
  }

  async function refresh(token: string | undefined, attempt?: string, expectedSession?: string) {
    if (!isOpaqueToken(token)) throw invalidRefreshToken();
    if ((attempt !== undefined && !uuid.test(attempt)) || (expectedSession !== undefined && !uuid.test(expectedSession))) {
      throw new AuthError(400, 'INVALID_INPUT', 'Invalid session refresh headers.');
    }
    const presentedHash = opaqueTokenHash(token);
    const nonce = recoverRefresh ? attempt : undefined;
    const attemptHash = nonce ? opaqueTokenHash(nonce) : undefined;
    const candidate = await findRefreshSession(db, presentedHash, Boolean(nonce));
    if (!candidate) throw invalidRefreshToken();
    if (expectedSession && expectedSession !== candidate.sessionId) throw changedSession();
    const result = await db.transaction(async tx => {
      await lockAccount(tx, candidate.userId, 'update');
      const now = clock();
      const row = await readSession(tx, candidate, now, enforceSessionLimits);
      assertSession(candidate, row, now);
      if (row && row.newerCount >= sessionLimit(row.role, row.plan)) {
        await reconcileAccount(tx, candidate.userId, now);
        return null;
      }
      const current = await findRefreshSession(tx, presentedHash, Boolean(nonce));
      if (!current || current.sessionId !== candidate.sessionId) throw invalidRefreshToken();
      const withinWindow = current.refreshRetryUntil && +current.refreshRetryUntil > +now;
      const sameAttempt = withinWindow && attemptHash === current.refreshAttemptHash;
      const successor = nonce ? createHmac('sha256', refreshKey)
        .update(JSON.stringify([current.sessionId, token, nonce])).digest('base64url') : createOpaqueToken();
      if (current.refreshHash !== presentedHash) {
        if (!withinWindow) throw invalidRefreshToken();
        if (!sameAttempt || opaqueTokenHash(successor) !== current.refreshHash) throw rotatedRefreshToken();
        return issueTokens(current, successor);
      }
      if (sameAttempt) return issueTokens(current);
      const rotated = await rotateSession(tx, presentedHash, opaqueTokenHash(successor), now, attemptHash ? {
        previousRefreshHash: presentedHash, refreshAttemptHash: attemptHash,
        refreshRetryUntil: new Date(Math.min(+current.expiresAt, +now + recoveryLifetimeMs)),
      } : undefined);
      if (!rotated) throw invalidRefreshToken();
      return issueTokens(rotated, successor);
    });
    if (!result) throw revokedSession('PLAN_DOWNGRADE');
    return result;
  }

  async function authenticate(token: string | undefined, trackActivity = false) {
    if (!token || token.length > 2_048) throw invalidSession();
    const now = clock();
    const identity = await accessTokens.verify(token, now);
    let session = await readSession(db, identity, now, enforceSessionLimits);
    let privileged = assertSession(identity, session, now);
    if (!session) throw invalidSession();
    if (session.newerCount >= sessionLimit(session.role, session.plan)) {
      await db.transaction(async tx => {
        await lockAccount(tx, identity.userId, 'update');
        await reconcileAccount(tx, identity.userId, clock());
      });
      session = await readSession(db, identity, clock(), enforceSessionLimits);
      privileged = assertSession(identity, session, clock());
      if (!session || session.newerCount >= sessionLimit(session.role, session.plan)) throw revokedSession('PLAN_DOWNGRADE');
    }
    if (trackActivity && privileged && (!session.lastActiveAt || +now - +session.lastActiveAt >= 5 * 60_000)) {
      await touchSessionActivity(db, identity, now);
    }
    return { ...identity, email: session.email, fullName: session.fullName, phone: session.phone, plan: session.plan,
      role: session.role, adminAccess: privileged, developmentAdmin: privileged && !!adminPolicy && 'development' in adminPolicy };
  }

  async function guard(tx: Transaction, identity: SessionIdentity, admin = false) {
    const now = clock();
    const row = await readSession(tx, identity, now, enforceSessionLimits);
    const privileged = assertSession(identity, row, now);
    if (!row) throw invalidSession();
    if (row.newerCount >= sessionLimit(row.role, row.plan)) throw revokedSession('PLAN_DOWNGRADE');
    if (admin && !privileged) throw forbidden();
    if (admin && row.adminActivityAt && +now - +row.adminActivityAt >= 60_000) {
      await touchAdminActivity(tx, identity, row.adminActivityAt, now);
    }
    if (admin && (!row.lastActiveAt || +now - +row.lastActiveAt >= 5 * 60_000)) {
      await touchSessionActivity(tx, identity, now);
    }
    return row;
  }

  function protectWrite(identity: SessionIdentity, admin = false): TransactionGuard {
    return async tx => {
      await lockAccount(tx, identity.userId, 'update');
      await guard(tx, identity, admin);
    };
  }

  async function logout(identity: SessionIdentity, browserToken?: string, all = false) {
    return db.transaction(async tx => {
      await lockAccount(tx, identity.userId, 'update');
      await guard(tx, identity);
      const browser = isOpaqueToken(browserToken) ? await findRefreshSession(tx, opaqueTokenHash(browserToken), true) : undefined;
      const clearCookie = browserToken === undefined || (all ? browser?.userId === identity.userId : browser?.sessionId === identity.sessionId);
      const now = clock();
      if (all) await revokeUserSessions(tx, identity.userId, now);
      else await revokeSession(tx, identity, now);
      return clearCookie;
    });
  }

  function adminIdleCutoff(now: Date) {
    return adminPolicy && 'userId' in adminPolicy ? new Date(+now - adminIdleMs) : undefined;
  }

  async function adminSessions(identity: SessionIdentity, limit: number, offset: number) {
    const now = clock();
    return listAdminSessions(db, identity, now, adminIdleCutoff(now), limit, offset);
  }

  async function revokeAdmin(identity: SessionIdentity, target?: string) {
    if (target && !uuid.test(target)) throw new AuthError(400, 'INVALID_INPUT', 'Enter a valid session ID.');
    if (target === identity.sessionId) throw new AuthError(409, 'CURRENT_SESSION', 'Use Sign out for your current session.');
    await db.transaction(async (tx) => {
      await lockAccount(tx, identity.userId, 'update');
      await guard(tx, identity, true);
      const now = clock();
      if (target && !await readSession(tx, { userId: identity.userId, sessionId: target }, now, false)) {
        throw new AuthError(404, 'SESSION_NOT_FOUND', 'Session not found.');
      }
      const revoked = await revokeAdminSessions(tx, identity, now, adminIdleCutoff(now), target);
      if (revoked.length) await recordActivity(tx, {
        kind: target ? 'ADMIN_SESSION_REVOKED' : 'ADMIN_OTHER_SESSIONS_REVOKED',
        actorUserId: identity.userId, subjectUserId: identity.userId, occurredAt: now, details: { count: String(revoked.length) },
      });
    });
  }

  return { startSignupSession, replaceBrowserSession, signIn, refresh, authenticate, logout,
    logoutAll: (identity: SessionIdentity, token?: string) => logout(identity, token, true),
    guard, protectWrite, reconcileAccount, reconcileSessions, adminSessions, revokeAdmin };
}

export type SessionService = ReturnType<typeof createSessionService>;
