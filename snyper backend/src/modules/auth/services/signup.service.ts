import type { Database } from '../../../db/client.ts';
import { assignFreeSubscription } from '../../subscriptions/subscription.repository.ts';
import { invalidGrant, phoneInUse } from '../auth.errors.ts';
import { createVerifiedUser, findAccountByEmail } from '../repositories/credential.repository.ts';
import { consumeSignupGrant, insertSignupGrant } from '../repositories/signup-grant.repository.ts';
import { createOpaqueToken, hashPassword, isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';
import type { createOtpService } from './otp.service.ts';
import type { SessionService } from './session.service.ts';

export const signupGrantLifetimeMs = 10 * 60 * 1_000;

export function createSignupService(db: Database, otp: ReturnType<typeof createOtpService>, clock: () => Date,
  startSignupSession: SessionService['startSignupSession'], replaceBrowserSession?: SessionService['replaceBrowserSession']) {
  function verifyEmail(email: string, code: string, ip: string, showDetails = false) {
    return otp.useCode('SIGNUP', email, code, ip, async (tx, challenge, now) => {
      if (await findAccountByEmail(tx, challenge.email)) return null;
      const grant = createOpaqueToken();
      await insertSignupGrant(tx, {
        tokenHash: opaqueTokenHash(grant), email: challenge.email, verifiedAt: now,
        expiresAt: new Date(now.getTime() + signupGrantLifetimeMs),
      });
      return grant;
    }, showDetails);
  }

  async function completeSignup(grant: string | undefined, input: { fullName: string; phone: string; password: string }, browserToken?: string) {
    if (!isOpaqueToken(grant)) throw invalidGrant();

    return db.transaction(async (tx) => {
      const now = clock();
      const verified = await consumeSignupGrant(tx, opaqueTokenHash(grant), now);
      if (!verified) throw invalidGrant();

      const passwordHash = await hashPassword(input.password);
      await replaceBrowserSession?.(tx, browserToken);
      const user = await createVerifiedUser(tx, {
        email: verified.email, fullName: input.fullName, phone: input.phone, passwordHash, emailVerifiedAt: verified.verifiedAt,
      });
      if (!user) throw invalidGrant();

      await assignFreeSubscription(tx, user.id, now);
      const tokens = await startSignupSession(tx, user.id, now);
      return { id: user.id, tokens };
    }).catch((error: unknown) => {
      // The transaction has rolled back, including consumption of the email grant.
      const cause = error instanceof Error ? error.cause : undefined;
      if (cause instanceof Error && 'constraint' in cause && cause.constraint === 'users_phone_unique') throw phoneInUse();
      throw error;
    });
  }

  return { verifyEmail, completeSignup };
}
