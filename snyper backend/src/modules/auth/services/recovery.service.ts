import type { Database } from '../../../db/client.ts';
import { recordActivity } from '../../activity/activity.repository.ts';
import { invalidRecoveryGrant } from '../auth.errors.ts';
import { lockRecoveryAccount, updatePassword } from '../repositories/credential.repository.ts';
import { consumeRecoveryGrant, storeRecoveryGrant } from '../repositories/otp.repository.ts';
import { revokeUserSessions } from '../repositories/session.repository.ts';
import { createOpaqueToken, hashPassword, isOpaqueToken, opaqueTokenHash } from '../utils/credential.util.ts';
import type { createOtpService } from './otp.service.ts';

export const recoveryGrantLifetimeMs = 10 * 60_000;

export function createRecoveryService(db: Database, otp: ReturnType<typeof createOtpService>, clock: () => Date) {
  function verifyRecoveryCode(email: string, code: string, ip: string, showDetails = false, userId?: string) {
    return otp.useCode('PASSWORD_RESET', email, code, ip, async (tx, challenge, now) => {
      if (!challenge.userId || (userId !== undefined && challenge.userId !== userId)) return null;
      const user = await lockRecoveryAccount(tx, challenge.userId, challenge.email);
      if (!user || user.role === 'ADMIN') return null;

      const token = createOpaqueToken();
      await storeRecoveryGrant(tx, challenge.id, opaqueTokenHash(token), new Date(now.getTime() + recoveryGrantLifetimeMs));
      return token;
    }, showDetails);
  }

  async function completeRecovery(token: string | undefined, email: string, password: string, userId?: string) {
    if (!isOpaqueToken(token)) throw invalidRecoveryGrant();
    const completed = await db.transaction(async (tx) => {
      const now = clock();
      const grant = await consumeRecoveryGrant(tx, opaqueTokenHash(token), email, now);
      if (!grant?.userId || (userId !== undefined && grant.userId !== userId)) throw invalidRecoveryGrant();
      const user = await lockRecoveryAccount(tx, grant.userId, grant.email);
      if (!user || user.role === 'ADMIN') return false;

      const passwordHash = await hashPassword(password);
      await updatePassword(tx, user.id, passwordHash, now);
      await revokeUserSessions(tx, user.id, now);
      await recordActivity(tx, { kind: 'PASSWORD_RESET', actorUserId: user.id, subjectUserId: user.id, occurredAt: now });
      return true;
    });
    if (!completed) throw invalidRecoveryGrant();
  }

  return { verifyRecoveryCode, completeRecovery };
}
