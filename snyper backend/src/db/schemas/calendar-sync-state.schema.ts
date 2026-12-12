import { integer, jsonb, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export type Coverage = { seriesKey: string; from: string; to: string; partial: boolean };

export const calendarSyncState = pgTable('calendar_sync_state', {
  stream: varchar('stream', { length: 40 }).primaryKey(),
  lastAttempt: timestamp('last_attempt', { withTimezone: true }),
  lastSuccess: timestamp('last_success', { withTimezone: true }),
  coverage: jsonb('coverage').$type<Coverage[]>().notNull().default([]),
  nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull().defaultNow(),
  leaseToken: uuid('lease_token'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  failure: varchar('failure', { length: 40 }),
  failures: integer('failures').notNull().default(0),
});
