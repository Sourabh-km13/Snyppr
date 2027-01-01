import { and, eq } from 'drizzle-orm';
import { createDatabase } from '../../db/client.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { readDatabaseUrl } from '../../config.ts';
import { recordActivity } from '../activity/activity.repository.ts';
import { readEmail, readSignup } from '../auth/auth.validator.ts';
import { revokeUserSessions } from '../auth/repositories/session.repository.ts';
import { hashPassword } from '../auth/utils/credential.util.ts';
import { assignFreeSubscription } from '../subscriptions/subscription.repository.ts';

async function createAdmin() {
  if (process.env.ADMIN_IDENTITY_CONFIRMED !== 'true') {
    throw new Error('Confirm the designated identity out of band before creating an administrator.');
  }
  const email = readEmail({ email: process.env.ADMIN_EMAIL });
  const { fullName, phone, password } = readSignup({
    fullName: process.env.ADMIN_FULL_NAME, phone: process.env.ADMIN_PHONE, password: process.env.ADMIN_INITIAL_PASSWORD,
  });
  if (password.length < 16 || password.length > 128) {
    throw new Error('Use an initial administrator password of 16 to 128 characters.');
  }

  const passwordHash = await hashPassword(password);
  const { db, pool } = createDatabase(readDatabaseUrl(process.env.ADMIN_OPERATOR_DATABASE_URL));
  try {
    const id = await db.transaction(async tx => {
      const now = new Date();
      // The operator confirmed the identity outside the public signup flow.
      const [admin] = await tx.insert(users).values({
        email, fullName, phone, passwordHash, roleCode: 'ADMIN', emailVerifiedAt: now,
      }).returning({ id: users.id });
      if (!admin) throw new Error('The administrator was not created.');
      await assignFreeSubscription(tx, admin.id, now);
      return admin.id;
    });
    console.info(`Administrator created. ADMIN_ACCOUNT_ID=${id}`);
  } finally {
    await pool.end();
  }
}

async function provision() {
  const id = process.env.ADMIN_ACCOUNT_ID?.trim().toLowerCase();
  const password = process.env.ADMIN_ROTATION_PASSWORD;
  if (!id || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) {
    throw new Error('Set the designated account ID.');
  }
  if (password !== undefined && (password.length < 16 || password.length > 128)) {
    throw new Error('Use a unique rotation password of 16 to 128 characters.');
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
      await revokeUserSessions(tx, id, now, passwordHash ? 'PASSWORD_RESET' : 'ROLE_CHANGED');
      if (passwordHash) await recordActivity(tx, { kind: 'PASSWORD_RESET', subjectUserId: id, occurredAt: now });
    });
    console.info(`Administrator provisioned. ADMIN_ACCOUNT_ID=${id}`);
  } finally {
    await pool.end();
  }
}

const args = process.argv.slice(2);
const creating = args.length === 1 && args[0] === '--create';
try {
  if (creating) {
    await createAdmin();
  } else if (args.length === 0) {
    await provision();
  } else {
    console.error('Use --create or no argument.');
    process.exitCode = 1;
  }
} catch {
  console.error(creating
    ? 'Admin creation failed. Check the operator connection, confirmed identity, account inputs, and whether an administrator already exists.'
    : 'Admin provisioning failed. Check the operator connection, designated account and password rotation inputs.');
  process.exitCode = 1;
}
