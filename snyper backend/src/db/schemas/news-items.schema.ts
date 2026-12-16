import { sql } from 'drizzle-orm';
import { check, index, pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';

export const newsItems = pgTable('news_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  feed: varchar('feed', { length: 32 }).notNull(),
  source: varchar('source', { length: 16 }).notNull(),
  guid: varchar('guid', { length: 512 }).notNull(),
  url: varchar('url', { length: 1024 }).notNull(),
  title: varchar('title', { length: 500 }).notNull(),
  category: varchar('category', { length: 16 }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('news_item_identity').on(table.source, table.guid),
  index('news_items_published').on(table.publishedAt, table.id),
  check('news_items_category_check', sql`${table.category} in ('policy', 'speech', 'press')`),
]);
