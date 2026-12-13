import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { and, eq, gt } from 'drizzle-orm';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Transaction } from '../../../db/client.ts';
import { adminAuthenticators, adminChallenges, adminEnrollments } from '../../../db/schemas/admin-auth.schema.ts';
import { recordActivity } from '../../activity/activity.repository.ts';
import { AuthError, invalidCredentials } from '../auth.errors.ts';
import { isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';

export const adminAbsoluteMs = 8 * 60 * 60_000;
export const adminIdleMs = 30 * 60_000;
const challengeMs = 3 * 60_000;

export type AdminPolicy = { development: true } | { userId: string; origin: string; rpId: string };

export function readAdminPolicy(env: NodeJS.ProcessEnv, origin: string, development: boolean): AdminPolicy | undefined {
  if (development) return { development: true };
  if (env.NODE_ENV !== 'production' || !env.ADMIN_ACCOUNT_ID?.trim()) return undefined;
  const userId = env.ADMIN_ACCOUNT_ID.trim().toLowerCase();
  const url = new URL(origin);
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(userId) || url.protocol !== 'https:' || isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new Error('Production admin access requires a valid ADMIN_ACCOUNT_ID and an HTTPS domain');
  }
  return { userId, origin, rpId: url.hostname };
}

export async function startAdminChallenge(tx: Transaction, user: { id: string; email: string }, policy: Extract<AdminPolicy, { userId: string }>, now: Date, enrollmentCode?: string) {
  const authenticators = await tx.select({ id: adminAuthenticators.id }).from(adminAuthenticators).where(eq(adminAuthenticators.userId, user.id));
  const enrollmentHash = isOpaqueToken(enrollmentCode) ? opaqueTokenHash(enrollmentCode) : undefined;
  const [enrollment] = enrollmentHash ? await tx.select().from(adminEnrollments).where(and(
    eq(adminEnrollments.userId, user.id), eq(adminEnrollments.tokenHash, enrollmentHash), gt(adminEnrollments.expiresAt, now),
  )) : [];
  if (enrollmentCode && !enrollment) return null;
  if (!enrollment && !authenticators.length) return null;

  const kind = enrollment ? 'enroll' : 'authenticate';
  const options = enrollment ? await generateRegistrationOptions({
    rpName: 'Snypper AI', rpID: policy.rpId, userID: new TextEncoder().encode(user.id), userName: user.email,
    timeout: challengeMs, attestationType: 'none', excludeCredentials: authenticators,
    authenticatorSelection: { userVerification: 'required' },
  }) : await generateAuthenticationOptions({
    rpID: policy.rpId, allowCredentials: authenticators, timeout: challengeMs, userVerification: 'required',
  });
  const id = randomUUID();
  await tx.delete(adminChallenges).where(eq(adminChallenges.userId, user.id));
  await tx.insert(adminChallenges).values({
    id, userId: user.id, kind, challenge: options.challenge,
    enrollmentHash: enrollment?.tokenHash, expiresAt: new Date(now.getTime() + challengeMs),
  });
  return enrollment
    ? { kind: 'enroll' as const, id, options: options as Awaited<ReturnType<typeof generateRegistrationOptions>> }
    : { kind: 'authenticate' as const, id, options: options as Awaited<ReturnType<typeof generateAuthenticationOptions>> };
}

export function readAdminAssertion(input: unknown) {
  const body = input as { challengeId?: unknown; response?: unknown } | null;
  const response = body?.response as { id?: unknown; response?: unknown } | null;
  if (typeof body?.challengeId !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.challengeId)
    || typeof response?.id !== 'string' || !/^[\w-]{1,2048}$/.test(response.id) || !response.response || typeof response.response !== 'object') {
    throw new AuthError(400, 'INVALID_ADMIN_PROOF', 'Submit a valid security key response.');
  }
  return { challengeId: body.challengeId, response: body.response as AuthenticationResponseJSON | RegistrationResponseJSON };
}

export async function verifyAdminChallenge(
  tx: Transaction,
  policy: Extract<AdminPolicy, { userId: string }>,
  now: Date,
  proof: ReturnType<typeof readAdminAssertion>,
) {
  // Consume while holding the account lock, even if verification later fails.
  const [challenge] = await tx.delete(adminChallenges).where(and(
    eq(adminChallenges.id, proof.challengeId), eq(adminChallenges.userId, policy.userId), gt(adminChallenges.expiresAt, now),
  )).returning();
  if (!challenge) return false;
  const expected = {
    expectedChallenge: challenge.challenge, expectedOrigin: policy.origin, expectedRPID: policy.rpId, requireUserVerification: true,
  };
  if (challenge.kind === 'enroll') {
    if (!challenge.enrollmentHash) return false;
    const [enrollment] = await tx.select().from(adminEnrollments).where(and(
      eq(adminEnrollments.userId, policy.userId), eq(adminEnrollments.tokenHash, challenge.enrollmentHash), gt(adminEnrollments.expiresAt, now),
    )).for('update');
    if (!enrollment) return false;
    const result = await verifyRegistrationResponse({ ...expected, response: proof.response as RegistrationResponseJSON }).catch(() => null);
    if (!result?.verified || !result.registrationInfo) return false;
    const { id, publicKey, counter } = result.registrationInfo.credential;
    const [inserted] = await tx.insert(adminAuthenticators).values({
      id, userId: policy.userId, publicKey: Buffer.from(publicKey).toString('base64url'), counter,
    }).onConflictDoNothing().returning({ id: adminAuthenticators.id });
    if (!inserted) return false;
    await tx.delete(adminEnrollments).where(eq(adminEnrollments.userId, policy.userId));
    await recordActivity(tx, { kind: 'ADMIN_AUTHENTICATOR_ENROLLED', actorUserId: policy.userId, subjectUserId: policy.userId, occurredAt: now });
    return true;
  }

  const [authenticator] = await tx.select().from(adminAuthenticators).where(and(
    eq(adminAuthenticators.id, proof.response.id), eq(adminAuthenticators.userId, policy.userId),
  )).for('update');
  if (!authenticator) return false;
  const result = await verifyAuthenticationResponse({
    ...expected, response: proof.response as AuthenticationResponseJSON,
    credential: { id: authenticator.id, publicKey: new Uint8Array(Buffer.from(authenticator.publicKey, 'base64url')), counter: authenticator.counter },
  }).catch(() => null);
  if (!result?.verified) return false;
  await tx.update(adminAuthenticators).set({ counter: result.authenticationInfo.newCounter }).where(eq(adminAuthenticators.id, authenticator.id));
  return true;
}

export function requireProductionAdmin(policy: AdminPolicy | undefined) {
  if (!policy || 'development' in policy) throw invalidCredentials();
  return policy;
}
