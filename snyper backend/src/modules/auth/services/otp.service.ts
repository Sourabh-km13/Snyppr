import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Database, Transaction } from '../../../db/client.ts';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { AuthError, invalidCode, invalidSession } from '../auth.errors.ts';
import { findAccountByEmail } from '../repositories/credential.repository.ts';
import { endChallenge, endPreviousChallenge, insertChallenge, invalidateUndeliveredChallenge, lockCurrentChallenge, updateChallengeAttempts } from '../repositories/otp.repository.ts';
import type { OtpChallenge } from '../repositories/otp.repository.ts';
import { recordRateEvent } from '../repositories/rate-limit.repository.ts';
import { generateCode, matchesCode, otpHash } from '../utils/credential.util.ts';
import type { OtpMailer } from '../utils/otp-email.util.ts';
import { checkOtpLimit, lockOtpScope } from './rate-limit.service.ts';

const otpLifetimeMs = 5 * 60 * 1_000;
const maxAttempts = 5;

export type OtpRequestFeedback = 'generic' | 'account-existence' | 'detailed';

function otpAccountError(purpose: OtpPurpose, user: Awaited<ReturnType<typeof findAccountByEmail>>) {
  if (purpose === 'SIGNUP') {
    return user && new AuthError(409, 'ACCOUNT_ALREADY_EXISTS', 'An account already exists for this email. Sign in or use Forgot password.');
  }
  if (!user) return new AuthError(404, 'ACCOUNT_NOT_FOUND', 'No account exists for this email. Check the address or create an account.');
  if (user.status !== 'ACTIVE' || user.role === 'ADMIN') {
    return new AuthError(403, 'PASSWORD_RESET_UNAVAILABLE', 'Email password reset is unavailable for this account. Contact support.');
  }
}

export function createOtpService(db: Database, secret: Buffer, mailer: OtpMailer, logger: Logger, clock: () => Date) {
  async function deliverCode(delivery: Parameters<OtpMailer['send']>[0]) {
    try {
      await mailer.send(delivery);
      return true;
    } catch {
      logger.warn({ challengeId: delivery.id }, 'Verification email delivery failed');
      try {
        await invalidateUndeliveredChallenge(db, delivery.id, clock());
      } catch {
        logger.error({ challengeId: delivery.id }, 'Could not invalidate an undelivered verification challenge');
      }
      return false;
    }
  }

  async function requestCode(purpose: OtpPurpose, email: string, ip: string, feedback: OtpRequestFeedback = 'generic', userId?: string) {
    const outcome = await db.transaction(async (tx) => {
      const scope = await lockOtpScope(tx, secret, purpose, email, ip);
      const now = clock();
      await checkOtpLimit(tx, scope, 'SEND', now);
      await recordRateEvent(tx, scope, 'SEND', now);

      const user = await findAccountByEmail(tx, email);
      if (userId !== undefined && user?.id !== userId) throw invalidSession();
      const accountError = otpAccountError(purpose, user);
      if (accountError) return accountError;

      const previous = await endPreviousChallenge(tx, purpose, email, now);
      let code = generateCode();
      while (previous && matchesCode(previous.codeHash, otpHash(secret, purpose, email, previous.id, code))) {
        code = generateCode();
      }
      const id = randomUUID();
      await insertChallenge(tx, {
        id, purpose, email, userId: user?.id ?? null, codeHash: otpHash(secret, purpose, email, id, code),
        createdAt: now, expiresAt: new Date(now.getTime() + otpLifetimeMs),
      });
      return { id, purpose, email, code };
    });

    if (outcome instanceof AuthError) {
      const reportsAccountExistence = outcome.code === 'ACCOUNT_ALREADY_EXISTS' || outcome.code === 'ACCOUNT_NOT_FOUND';
      if (feedback === 'detailed' || (feedback === 'account-existence' && reportsAccountExistence)) {
        throw outcome;
      }
      return 'accepted';
    }
    const delivery = deliverCode(outcome);
    // Public requests acknowledge receipt without waiting for the provider.
    if (feedback !== 'detailed') {
      void delivery;
      return 'accepted';
    }
    if (!(await delivery)) throw new AuthError(503, 'OTP_DELIVERY_FAILED', 'The code could not be sent. Try requesting a new code in a minute.');
    return 'sent';
  }

  async function useCode<T>(
    purpose: OtpPurpose,
    email: string,
    code: string,
    ip: string,
    onVerified: (tx: Transaction, challenge: OtpChallenge, now: Date) => Promise<T | null>,
    showDetails = false,
  ): Promise<T> {
    const result = await db.transaction(async (tx) => {
      const scope = await lockOtpScope(tx, secret, purpose, email, ip);
      const now = clock();
      await checkOtpLimit(tx, scope, 'FAILURE', now);
      // Lock the selected row because asynchronous delivery failure can also invalidate it.
      const challenge = await lockCurrentChallenge(tx, purpose, email);
      const active = challenge && !challenge.recoveryTokenHash && challenge.expiresAt > now && challenge.attempts < maxAttempts;
      const matches = challenge && !challenge.recoveryTokenHash && (active || showDetails) &&
        matchesCode(challenge.codeHash, otpHash(secret, purpose, email, challenge.id, code));
      if (active && matches) {
        await endChallenge(tx, challenge.id, now);
        return onVerified(tx, challenge, now);
      }

      if (active) {
        const attempts = challenge.attempts + 1;
        await updateChallengeAttempts(tx, challenge.id, attempts, attempts === maxAttempts ? now : null);
      }
      await recordRateEvent(tx, scope, 'FAILURE', now);
      if (showDetails) {
        const accountError = otpAccountError(purpose, await findAccountByEmail(tx, email));
        if (accountError) return accountError;
        if (matches && challenge.expiresAt <= now) {
          return new AuthError(400, 'OTP_EXPIRED', 'This code has expired. Request a new code.');
        }
      }
      return null;
    });

    if (result instanceof AuthError) throw result;
    if (result === null) {
      if (showDetails) throw new AuthError(400, 'OTP_INVALID', 'This code is invalid. Enter the latest code or request a new one.');
      throw invalidCode();
    }
    return result;
  }

  return { requestCode, useCode };
}
