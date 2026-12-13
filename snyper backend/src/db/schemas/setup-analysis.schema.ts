import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupAnalysisJobs = pgTable('setup_analysis_jobs', {
  setupId: uuid('setup_id').primaryKey().references(() => tradeSetups.id),
  state: text().$type<'PENDING' | 'READY' | 'EXHAUSTED'>().notNull().default('PENDING'),
  context: jsonb(),
  contextHash: text('context_hash'),
  promptVersion: text('prompt_version').notNull(),
  attemptCount: integer('attempt_count').notNull().default(0),
  leaseId: uuid('lease_id'),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, table => [index('setup_analysis_due_idx').on(table.state, table.nextAttemptAt)]);

export const setupAnalysisAttempts = pgTable('setup_analysis_attempts', {
  id: uuid().primaryKey().defaultRandom(),
  setupId: uuid('setup_id').notNull().references(() => tradeSetups.id),
  runId: uuid('run_id').notNull(),
  model: text(),
  outcome: text().notNull(),
  latencyMs: integer('latency_ms'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [index('setup_analysis_attempts_setup_idx').on(table.setupId, table.createdAt)]);
