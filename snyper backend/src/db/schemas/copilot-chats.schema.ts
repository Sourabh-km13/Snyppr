import { index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export const copilotChats = pgTable('copilot_chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull().default('New conversation'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  summary: text('summary'),
  summarizedThrough: integer('summarized_through').notNull().default(0),
  carriedContext: text('carried_context'),
  carriedFrom: uuid('carried_from'),
  carePendingUntil: timestamp('care_pending_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  unique('copilot_chats_owner_id_unique').on(table.userId, table.id),
  index('copilot_chats_owner_created_idx').on(table.userId, table.createdAt),
  index('copilot_chats_owner_updated_idx').on(table.userId, table.updatedAt, table.id),
  index('copilot_chats_carried_from_idx').on(table.carriedFrom),
]);
