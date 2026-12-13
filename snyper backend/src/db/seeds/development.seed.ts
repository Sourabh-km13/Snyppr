import { asc, eq, sql } from 'drizzle-orm';
import { checkPassword, hashPassword } from '../../modules/auth/utils/credential.util.ts';
import type { Database } from '../client.ts';
import { subscriptions } from '../schemas/subscriptions.schema.ts';
import { users } from '../schemas/users.schema.ts';
import { isEmail } from '../../modules/email/email.validator.ts';

// Shared credentials for the local development fixture only.
export const developmentAdmin = { email: 'admin@snyper.test', password: 'SnyperDev-Admin-2026!' };

const demoPassword = 'SnyperDev-User-2026!';
const dayMs = 24 * 60 * 60 * 1_000;
const demoUsers = [
  { handle: 'free', fullName: 'Aarav Mehta', status: 'ACTIVE', plan: 'FREE', joinedDaysAgo: 21 },
  { handle: 'standard', fullName: 'Diya Kapoor', status: 'ACTIVE', plan: 'STANDARD', joinedDaysAgo: 16 },
  { handle: 'premium', fullName: 'Kabir Shah', status: 'ACTIVE', plan: 'PREMIUM', joinedDaysAgo: 12 },
  { handle: 'expired', fullName: 'Meera Nair', status: 'ACTIVE', plan: 'STANDARD', joinedDaysAgo: 45 },
  { handle: 'suspended', fullName: 'Rohan Rao', status: 'SUSPENDED', plan: 'FREE', joinedDaysAgo: 8 },
  { handle: 'new', fullName: 'Ishita Sen', status: 'ACTIVE', plan: 'FREE', joinedDaysAgo: 1 },
] as const;

export async function seedDevelopmentAdmin(db: Database) {
  const passwordHash = await hashPassword(developmentAdmin.password);
  await db.transaction(async (tx) => {
    const now = new Date();
    const [created] = await tx.insert(users).values({
      email: developmentAdmin.email, passwordHash, fullName: 'Snyper Development Admin',
      phone: '+919000000000', emailVerifiedAt: now, roleCode: 'ADMIN',
    }).onConflictDoNothing({ target: users.email }).returning({ id: users.id });

    if (created) {
      await tx.insert(subscriptions).values({ userId: created.id, planCode: 'FREE', startsAt: now });
      return;
    }

    const [existing] = await tx.select({ role: users.roleCode, status: users.status, hash: users.passwordHash })
      .from(users).where(eq(users.email, developmentAdmin.email));
    if (existing?.role !== 'ADMIN' || existing.status !== 'ACTIVE' || !await checkPassword(existing.hash, developmentAdmin.password)) {
      throw new Error('The development admin email is in use by a different account.');
    }
  });
}

export async function seedDevelopmentUsers(db: Database) {
  const now = Date.now();
  const fixtures = await Promise.all(demoUsers.map(async (demo, index) => ({
    ...demo,
    email: `demo.${demo.handle}@snyper.test`,
    phone: `+91900000000${index + 1}`,
    passwordHash: await hashPassword(demoPassword),
    joinedAt: new Date(now - demo.joinedDaysAgo * dayMs),
  })));

  await db.transaction(async (tx) => {
    for (const demo of fixtures) {
      const [created] = await tx.insert(users).values({
        email: demo.email, fullName: demo.fullName, phone: demo.phone, passwordHash: demo.passwordHash,
        status: demo.status, emailVerifiedAt: demo.joinedAt, createdAt: demo.joinedAt, updatedAt: demo.joinedAt,
      }).onConflictDoNothing({ target: users.email }).returning({ id: users.id });
      if (!created) continue;

      const paidStartsAt = demo.plan === 'FREE' ? null : new Date(demo.joinedAt.getTime() + 2 * dayMs);
      await tx.insert(subscriptions).values({ userId: created.id, planCode: 'FREE', startsAt: demo.joinedAt,
        endsAt: paidStartsAt, createdAt: demo.joinedAt });
      if (paidStartsAt) {
        const endsAt = new Date(paidStartsAt.getTime() + 30 * dayMs);
        await tx.insert(subscriptions).values({ userId: created.id, planCode: demo.plan,
          startsAt: paidStartsAt, endsAt, scheduledEndsAt: endsAt, createdAt: paidStartsAt });
      }
    }
  });
}

export function developmentPaidEmails(value: string | undefined) {
  const emails = [...new Set((value ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))].sort();
  if (emails.length > 25 || emails.some(email => !isEmail(email))) throw new Error('Use up to 25 valid developer emails.');
  return emails;
}

export async function seedDevelopmentPaidAccess(db: Database, emails: string[]) {
  if (!emails.length) return;
  await db.transaction(async tx => {
    for (const email of emails) {
      const [account] = await tx.select({ id: users.id, status: users.status, role: users.roleCode }).from(users)
        .where(eq(users.email, email)).for('update');
      if (account?.status !== 'ACTIVE' || account.role !== 'USER') {
        throw new Error('Every configured developer email must already have an active customer account in this local database.');
      }
      const { rows: [clock] } = await tx.execute<{ now_ms: string }>(sql`
        select floor(extract(epoch from statement_timestamp()) * 1000)::bigint as now_ms`
      );
      const now = new Date(Number(clock!.now_ms));
      const terms = await tx.select().from(subscriptions).where(eq(subscriptions.userId, account.id)).orderBy(asc(subscriptions.startsAt));
      const current = terms.find(term => term.startsAt <= now && (!term.endsAt || term.endsAt > now));
      if (current && current.planCode !== 'FREE') continue;
      const future = terms.find(term => term.startsAt > now);
      const endsAt = new Date(Math.min(+now + 30 * dayMs, future ? +future.startsAt : Infinity));
      // Temporary local entitlement until the gateway supplies verified, idempotent subscription grants.
      // Reuse the production entitlement lookup so the UI and Telegram exercise the same policy.
      if (current) await tx.update(subscriptions).set({ endsAt: now }).where(eq(subscriptions.id, current.id));
      await tx.insert(subscriptions).values({
        userId: account.id, planCode: 'PREMIUM', startsAt: now, endsAt, scheduledEndsAt: endsAt,
      });
    }
  });
}
