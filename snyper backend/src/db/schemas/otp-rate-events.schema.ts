import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const otpRateEvents = pgTable('otp_rate_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  scopeKey: text('scope_key').notNull(),
  kind: text('kind', { enum: ['SEND', 'FAILURE'] }).notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
}, (table) => [
  index('otp_rate_events_scope_idx').on(table.scopeKey, table.kind, table.occurredAt),
  index('otp_rate_events_cleanup_idx').on(table.occurredAt),
]);
