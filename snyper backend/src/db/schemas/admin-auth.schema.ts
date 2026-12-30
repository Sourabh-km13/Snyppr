import { bigint, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

// Historical tables retained so future Drizzle migrations leave existing credential records intact.
export const adminAuthenticators = pgTable('admin_authenticators', {
  id: text().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  publicKey: text('public_key').notNull(),
  counter: bigint({ mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [index('admin_authenticators_user_idx').on(table.userId)]);

export const adminEnrollments = pgTable('admin_enrollments', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const adminChallenges = pgTable('admin_challenges', {
  id: uuid().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text().$type<'authenticate' | 'enroll'>().notNull(),
  challenge: text().notNull(),
  enrollmentHash: text('enrollment_hash'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, table => [
  index('admin_challenges_expiry_idx').on(table.expiresAt),
  index('admin_challenges_user_idx').on(table.userId),
]);
