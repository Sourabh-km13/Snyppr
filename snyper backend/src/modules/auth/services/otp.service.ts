import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Database, Transaction } from '../../../db/client.ts';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { invalidCode } from '../auth.errors.ts';
import { findAccountByEmail } from '../repositories/credential.repository.ts';
import { endChallenge, endPreviousChallenge, insertChallenge, invalidateUndeliveredChallenge, lockCurrentChallenge, updateChallengeAttempts } from '../repositories/otp.repository.ts';
import type { OtpChallenge } from '../repositories/otp.repository.ts';
import { recordRateEvent } from '../repositories/rate-limit.repository.ts';
import { generateCode, matchesCode, otpHash } from '../utils/credential.util.ts';
import type { OtpMailer } from '../utils/otp-email.util.ts';
import { checkOtpLimit, lockOtpScope } from './rate-limit.service.ts';

const otpLifetimeMs = 5 * 60 * 1_000;
const maxAttempts = 5;

export function createOtpService(db: Database, secret: Buffer, mailer: OtpMailer, logger: Logger, clock: () => Date) {
  async function requestCode(purpose: OtpPurpose, email: string, ip: string) {
    const delivery = await db.transaction(async (tx) => {
      const scope = await lockOtpScope(tx, secret, purpose, email, ip);
      const now = clock();
      await checkOtpLimit(tx, scope, 'SEND', now);
      await recordRateEvent(tx, scope, 'SEND', now);

      const user = await findAccountByEmail(tx, email);
      if (purpose === 'SIGNUP' ? user : user?.status !== 'ACTIVE' || user.role === 'ADMIN') return;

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

    if (delivery) {
      // The response does not wait for the provider, which would reveal whether delivery was attempted.
      void mailer.send(delivery).catch(async () => {
        logger.warn({ challengeId: delivery.id }, 'Verification email delivery failed');
        try {
          await invalidateUndeliveredChallenge(db, delivery.id, clock());
        } catch {
          logger.error({ challengeId: delivery.id }, 'Could not invalidate an undelivered verification challenge');
        }
      });
    }
  }

  async function useCode<T>(
    purpose: OtpPurpose,
    email: string,
    code: string,
    ip: string,
    onVerified: (tx: Transaction, challenge: OtpChallenge, now: Date) => Promise<T | null>,
  ): Promise<T> {
    const result = await db.transaction(async (tx) => {
      const scope = await lockOtpScope(tx, secret, purpose, email, ip);
      const now = clock();
      await checkOtpLimit(tx, scope, 'FAILURE', now);
      // Lock the selected row because asynchronous delivery failure can also invalidate it.
      const challenge = await lockCurrentChallenge(tx, purpose, email);
      const active = challenge && challenge.expiresAt > now && challenge.attempts < maxAttempts;
      if (active && matchesCode(challenge.codeHash, otpHash(secret, purpose, email, challenge.id, code))) {
        await endChallenge(tx, challenge.id, now);
        return onVerified(tx, challenge, now);
      }

      if (active) {
        const attempts = challenge.attempts + 1;
        await updateChallengeAttempts(tx, challenge.id, attempts, attempts === maxAttempts ? now : null);
      }
      await recordRateEvent(tx, scope, 'FAILURE', now);
      return null;
    });

    if (result === null) throw invalidCode();
    return result;
  }

  return { requestCode, useCode };
}
