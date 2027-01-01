import { errors, jwtVerify, SignJWT } from 'jose';
import { expiredAccessToken, invalidSession } from '../auth.errors.ts';

export const accessLifetimeSeconds = 15 * 60;
const algorithm = 'HS256';
const audience = 'snyper-api';
const tokenType = 'at+jwt';
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export type SessionIdentity = { userId: string; sessionId: string };

export function createAccessTokens(secret: Uint8Array, issuer: string) {
  function issue({ userId, sessionId }: SessionIdentity, now: Date) {
    const issuedAt = Math.floor(now.getTime() / 1_000);
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: algorithm, typ: tokenType })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + accessLifetimeSeconds)
      .sign(secret);
  }

  async function verify(token: string, now: Date): Promise<SessionIdentity> {
    try {
      const { payload } = await jwtVerify(token, secret, {
        algorithms: [algorithm], issuer, audience, typ: tokenType, currentDate: now,
        requiredClaims: ['sub', 'sid', 'exp'], maxTokenAge: accessLifetimeSeconds,
      });
      if (typeof payload.sub !== 'string' || !uuidPattern.test(payload.sub)
        || typeof payload.sid !== 'string' || !uuidPattern.test(payload.sid)) {
        throw invalidSession();
      }
      return { userId: payload.sub, sessionId: payload.sid };
    } catch (error) {
      if (error instanceof errors.JWTExpired && typeof error.payload.sub === 'string' && uuidPattern.test(error.payload.sub)
        && typeof error.payload.sid === 'string' && uuidPattern.test(error.payload.sid)) throw expiredAccessToken();
      if (error instanceof errors.JOSEError) throw invalidSession();
      throw error;
    }
  }

  return { issue, verify };
}
