import { lt } from 'drizzle-orm';
import type { Database } from '../../../db/client.ts';
import { adminChallenges, adminEnrollments } from '../../../db/schemas/admin-auth.schema.ts';
import { deleteOldChallenges } from '../repositories/otp.repository.ts';
import { deleteOldRateEvents } from '../repositories/rate-limit.repository.ts';
import { deleteExpiredSessions } from '../repositories/session.repository.ts';
import { deleteOldSignupGrants } from '../repositories/signup-grant.repository.ts';
import { otpWindowMs } from './rate-limit.service.ts';

const retentionMs = 24 * 60 * 60 * 1_000;

export async function purgeTemporaryCredentials(db: Database, now: Date) {
  const cutoff = new Date(now.getTime() - retentionMs);
  await db.transaction(async (tx) => {
    await deleteOldChallenges(tx, cutoff);
    await deleteOldSignupGrants(tx, cutoff);
    await deleteOldRateEvents(tx, new Date(now.getTime() - otpWindowMs));
    await deleteExpiredSessions(tx, now);
    await tx.delete(adminChallenges).where(lt(adminChallenges.expiresAt, now));
    await tx.delete(adminEnrollments).where(lt(adminEnrollments.expiresAt, now));
  });
}

