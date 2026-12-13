import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tradeSetups } from './trade-setups.schema.ts';
import { users } from './users.schema.ts';

export const setupActions = pgTable('setup_actions', {
  id: uuid().primaryKey(),
  setupId: uuid('setup_id').notNull().references(() => tradeSetups.id),
  actorId: uuid('actor_id').notNull().references(() => users.id),
  action: text().notNull(),
  requestHash: text('request_hash').notNull(),
  previousVersion: integer('previous_version').notNull(),
  result: jsonb().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [index('setup_actions_setup_idx').on(table.setupId, table.createdAt)]);
