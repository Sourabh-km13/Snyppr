import { integer, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const newsFeedState = pgTable('news_feed_state', {
  feed: varchar('feed', { length: 32 }).primaryKey(),
  lastAttempt: timestamp('last_attempt', { withTimezone: true }),
  lastSuccess: timestamp('last_success', { withTimezone: true }),
  nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull().defaultNow(),
  leaseToken: uuid('lease_token'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  etag: varchar('etag', { length: 256 }),
  lastModified: varchar('last_modified', { length: 64 }),
  failure: varchar('failure', { length: 40 }),
  failures: integer('failures').notNull().default(0),
});
