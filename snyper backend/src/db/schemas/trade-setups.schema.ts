import { sql } from 'drizzle-orm';
import { bigint, check, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export type SetupState = 'WAITING' | 'ACTIVE' | 'TP2' | 'STOP' | 'TP1_STOP' | 'EXPIRED' | 'CANCELLED' | 'MANUALLY_CLOSED';
export type SetupEvent = {
  kind: 'ENTRY' | 'TP1' | 'TP2' | 'STOP' | 'EXPIRED' | 'CANCELLED' | 'MANUALLY_CLOSED';
  time: string;
  price?: string;
  tradeId?: number;
  actor?: string;
  reason?: string;
};

const price = (name: string) => numeric(name, { precision: 22, scale: 8 }).notNull();
export const tradeSetups = pgTable('trade_setups', {
  id: uuid().primaryKey(),
  publisherId: uuid('publisher_id').notNull().references(() => users.id),
  symbol: text().notNull(),
  direction: text().$type<'LONG' | 'SHORT'>().notNull(),
  entryLow: price('entry_low'),
  entryHigh: price('entry_high'),
  targetOne: price('target_one'),
  targetTwo: price('target_two'),
  stop: price('stop'),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
  deadline: timestamp({ withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  state: text().$type<SetupState>().notNull().default('WAITING'),
  lastTradeId: bigint('last_trade_id', { mode: 'number' }),
  events: jsonb().$type<SetupEvent[]>().notNull().default([]),
  explanation: jsonb().$type<{ thesis: string; evidence: string; entry: string; invalidation: string }>(),
  analysisAttempts: bigint('analysis_attempts', { mode: 'number' }).notNull().default(0),
  nextAnalysisAt: timestamp('next_analysis_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex('trade_setups_one_open_symbol').on(table.symbol).where(sql`${table.state} IN ('WAITING', 'ACTIVE')`),
  check('trade_setups_valid_direction', sql`${table.direction} IN ('LONG', 'SHORT')`),
  check('trade_setups_valid_state', sql`${table.state} IN ('WAITING', 'ACTIVE', 'TP2', 'STOP', 'TP1_STOP', 'EXPIRED', 'CANCELLED', 'MANUALLY_CLOSED')`),
]);
