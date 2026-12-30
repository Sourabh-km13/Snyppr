import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export const otpPurpose = pgEnum('otp_purpose', ['SIGNUP', 'PASSWORD_RESET']);
export type OtpPurpose = (typeof otpPurpose.enumValues)[number];

export const otpChallenges = pgTable('otp_challenges', {
  id: uuid('id').primaryKey(),
  purpose: otpPurpose('purpose').notNull(),
  email: text('email').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  recoveryTokenHash: text('recovery_token_hash').unique('otp_challenges_recovery_token_hash_unique'),
  attempts: integer('attempts').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('otp_challenges_current_idx').on(table.purpose, table.email).where(sql`${table.endedAt} IS NULL`),
  index('otp_challenges_expires_idx').on(table.expiresAt),
  index('otp_challenges_ended_idx').on(table.endedAt),
  check('otp_challenges_user_binding', sql`(${table.purpose} = 'PASSWORD_RESET') = (${table.userId} IS NOT NULL)`),
  check('otp_challenges_attempts_range', sql`${table.attempts} BETWEEN 0 AND 5`),
  check('otp_challenges_hash_format', sql`${table.codeHash} ~ '^[a-f0-9]{64}$'`),
]);
