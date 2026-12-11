import { check, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.schema.ts';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupChecks = pgTable('setup_checks', {
  userId: uuid('user_id').notNull().references(() => users.id),
  requestId: uuid('request_id').notNull(),
  symbol: text().notNull(),
  setupId: uuid('setup_id').references(() => tradeSetups.id),
  debit: integer().notNull(),
  balance: integer().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.requestId] }),
  check('setup_checks_valid_charge', sql`${table.debit} IN (0,3) AND ${table.balance} BETWEEN 0 AND 20`),
]);
