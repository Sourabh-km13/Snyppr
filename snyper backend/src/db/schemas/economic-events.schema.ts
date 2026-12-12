import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';

export type Observation = {
  actual: string;
  previous: string | null;
  revisedPrevious: string | null;
  preliminary: boolean;
  asOf: string;
};

export const economicEvents = pgTable('economic_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  source: varchar('source', { length: 24 }).notNull(),
  occurrenceKey: varchar('occurrence_key', { length: 256 }).notNull(),
  sequence: integer('sequence'),
  seriesKey: varchar('series_key', { length: 40 }).notNull(),
  referencePeriod: varchar('reference_period', { length: 32 }),
  sourceDate: date('source_date').notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  status: varchar('status', { length: 16, enum: ['scheduled', 'provisional', 'cancelled', 'postponed', 'unknown'] }).notNull(),
  observations: jsonb('observations').$type<Record<string, Observation>>().notNull().default({}),
  revision: integer('revision').notNull().default(1),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('economic_event_occurrence').on(t.source, t.occurrenceKey),
  index('economic_events_timed').on(t.scheduledAt, t.id),
  index('economic_events_dates').on(t.sourceDate, t.id),
  check('economic_event_version', sql`${t.revision} > 0 AND ${t.sequence} >= 0`),
  check('economic_event_status', sql`${t.status} IN ('scheduled','provisional','cancelled','postponed','unknown')`),
  check('economic_event_observations', sql`jsonb_typeof(${t.observations}) = 'object'`),
]);
