import { check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.schema.ts';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupChecks = pgTable('setup_checks', {
  userId: uuid('user_id').notNull().references(() => users.id),
  requestId: uuid('request_id').notNull(),
  symbol: text().notNull(),
  setupId: uuid('setup_id').references(() => tradeSetups.id),
  waitId: uuid('wait_id'),
  debit: integer().notNull(),
  balance: integer().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.requestId] }),
  index('setup_checks_wait_unlock').on(table.userId, table.waitId).where(sql`${table.waitId} IS NOT NULL`),
  check('setup_checks_one_signal', sql`${table.setupId} IS NULL OR ${table.waitId} IS NULL`),
  check('setup_checks_valid_charge', sql`${table.debit} IN (0,3) AND ${table.balance} BETWEEN 0 AND 20`),
]);
