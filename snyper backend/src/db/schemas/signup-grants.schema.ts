import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const signupGrants = pgTable('signup_grants', {
  tokenHash: text('token_hash').primaryKey(),
  email: text('email').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
}, (table) => [
  index('signup_grants_expires_idx').on(table.expiresAt),
  index('signup_grants_consumed_idx').on(table.consumedAt),
]);
