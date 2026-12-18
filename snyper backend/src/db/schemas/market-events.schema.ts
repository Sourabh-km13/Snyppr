import { sql } from 'drizzle-orm';
import { check, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

// Third-party consensus calendar rows. Kept apart from economic_events, which holds official publisher data only.
export const marketEvents = pgTable('market_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  occurrenceKey: varchar('occurrence_key', { length: 256 }).notNull().unique(),
  title: varchar('title', { length: 160 }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull(),
  impact: varchar('impact', { length: 8, enum: ['low', 'medium', 'high', 'holiday'] }).notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  forecast: varchar('forecast', { length: 40 }),
  previous: varchar('previous', { length: 40 }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('market_events_timed').on(t.scheduledAt, t.id),
  check('market_event_impact', sql`${t.impact} IN ('low','medium','high','holiday')`),
]);
