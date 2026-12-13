import { and, eq } from 'drizzle-orm';
import { createDatabase } from '../../db/client.ts';
import { adminAuthenticators, adminChallenges, adminEnrollments } from '../../db/schemas/admin-auth.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { readDatabaseUrl } from '../../config.ts';
import { recordActivity } from '../activity/activity.repository.ts';
import { revokeUserSessions } from '../auth/repositories/session.repository.ts';
import { hashPassword, isOpaqueToken, opaqueTokenHash } from '../auth/utils/credential.util.ts';

async function provision() {
  const id = process.env.ADMIN_ACCOUNT_ID?.trim().toLowerCase();
  const token = process.env.ADMIN_ENROLLMENT_TOKEN?.trim();
  const password = process.env.ADMIN_ROTATION_PASSWORD;
  const replace = process.argv.includes('--replace-factors');
  if (!id || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id) || !isOpaqueToken(token)) {
    throw new Error('Set the designated account ID and a random 32-byte enrollment token.');
  }
  if ((replace && !password) || (password && (password.length < 16 || password.length > 128))) {
    throw new Error('Use a unique rotation password of 16 to 128 characters when replacing factors.');
  }
  const passwordHash = password ? await hashPassword(password) : undefined;
  // This command runs with a restricted operator connection supplied separately from runtime credentials.
  const { db, pool } = createDatabase(readDatabaseUrl(process.env.ADMIN_OPERATOR_DATABASE_URL));
  try {
    await db.transaction(async tx => {
      const [account] = await tx.select({ role: users.roleCode }).from(users)
        .where(and(eq(users.id, id), eq(users.status, 'ACTIVE'))).for('update');
      if (!account) throw new Error('The designated account is unavailable.');
      const now = new Date();
      await tx.update(users).set({ roleCode: 'ADMIN', passwordHash, updatedAt: now }).where(eq(users.id, id));
      await revokeUserSessions(tx, id, now);
      await tx.delete(adminChallenges).where(eq(adminChallenges.userId, id));
      if (replace) await tx.delete(adminAuthenticators).where(eq(adminAuthenticators.userId, id));
      const enrollment = { tokenHash: opaqueTokenHash(token), expiresAt: new Date(+now + 15 * 60_000) };
      await tx.insert(adminEnrollments).values({ userId: id, ...enrollment })
        .onConflictDoUpdate({ target: adminEnrollments.userId, set: enrollment });
      await recordActivity(tx, { kind: 'ADMIN_ENROLLMENT_AUTHORIZED', subjectUserId: id, occurredAt: now, details: { recovery: String(replace) } });
      if (passwordHash) await recordActivity(tx, { kind: 'PASSWORD_RESET', subjectUserId: id, occurredAt: now });
    });
    console.info('One-time administrator enrollment is ready for 15 minutes.');
  } finally {
    await pool.end();
  }
}

provision().catch(() => {
  console.error('Admin provisioning failed. Check the operator connection, designated account and enrollment inputs.');
  process.exitCode = 1;
});
