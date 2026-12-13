import { recordActivity } from '../../activity/activity.repository.ts';
import { lockRecoveryAccount, updatePassword } from '../repositories/credential.repository.ts';
import { revokeUserSessions } from '../repositories/session.repository.ts';
import { hashPassword } from '../utils/credential.util.ts';
import type { createOtpService } from './otp.service.ts';

export function createRecoveryService(otp: ReturnType<typeof createOtpService>) {
  return async function resetPassword(email: string, code: string, password: string, ip: string) {
    await otp.useCode('PASSWORD_RESET', email, code, ip, async (tx, challenge, now) => {
      if (!challenge.userId) return null;
      const user = await lockRecoveryAccount(tx, challenge.userId, challenge.email);
      if (!user || user.role === 'ADMIN') return null;

      const passwordHash = await hashPassword(password);
      await updatePassword(tx, user.id, passwordHash, now);
      await revokeUserSessions(tx, user.id, now);
      await recordActivity(tx, { kind: 'PASSWORD_RESET', actorUserId: user.id, subjectUserId: user.id, occurredAt: now });
      return true;
    });
  };
}
