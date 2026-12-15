import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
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
  venue: text().notNull().default('BINANCE'),
  marketType: text('market_type').notNull().default('SPOT'),
  tickSize: price('tick_size').default('0.00000001'),
  entryLow: price('entry_low'),
  entryHigh: price('entry_high'),
  targetOne: price('target_one'),
  targetTwo: price('target_two'),
  stop: price('stop'),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  deadline: timestamp({ withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  state: text().$type<SetupState>().notNull().default('WAITING'),
  lastTradeId: bigint('last_trade_id', { mode: 'number' }),
  events: jsonb().$type<SetupEvent[]>().notNull().default([]),
  version: integer().notNull().default(1),
  trackingReadyAt: timestamp('tracking_ready_at', { withTimezone: true }),
  trackedThroughAt: timestamp('tracked_through_at', { withTimezone: true }),
  trackingIssue: text('tracking_issue').$type<'GAP' | 'UNAVAILABLE'>(),
  publicationHash: text('publication_hash'),
  adminAnalysis: text('admin_analysis'),
  analysisInterval: text('analysis_interval'),
  invalidationNote: text('invalidation_note'),
  explanation: jsonb().$type<{
    thesis: string; evidence: string; entry: string; invalidation: string; analysis?: string;
    hourly?: {
      closedAt: string;
      trend?: { ema20: number; ema50: number; interpretation: string };
      volume?: { relative: number; interpretation: string };
    };
  }>(),
  analysisAttempts: bigint('analysis_attempts', { mode: 'number' }).notNull().default(0),
  nextAnalysisAt: timestamp('next_analysis_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex('trade_setups_one_open_symbol').on(table.symbol).where(sql`${table.state} IN ('WAITING', 'ACTIVE')`),
  index('trade_setups_archive_idx').on(table.closedAt.desc(), table.id.desc()).where(sql`${table.closedAt} IS NOT NULL`),
  check('trade_setups_valid_direction', sql`${table.direction} IN ('LONG', 'SHORT')`),
  check('trade_setups_release_requires_analysis', sql`${table.releasedAt} IS NULL OR ${table.explanation} IS NOT NULL`),
  check('trade_setups_valid_state', sql`${table.state} IN ('WAITING', 'ACTIVE', 'TP2', 'STOP', 'TP1_STOP', 'EXPIRED', 'CANCELLED', 'MANUALLY_CLOSED')`),
]);
