import { sql } from 'drizzle-orm';
import { foreignKey, index, integer, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { copilotChats } from './copilot-chats.schema.ts';
import { copilotJobs } from './copilot-jobs.schema.ts';
import { copilotMessages } from './copilot-messages.schema.ts';

export const copilotTurnState = pgEnum('copilot_turn_state', ['queued', 'working', 'replied', 'care', 'redirected', 'failed', 'stopped']);
export const copilotTurnPhase = pgEnum('copilot_turn_phase', ['waiting', 'reasoning', 'compacting', 'searching', 'using', 'working', 'retrying', 'reviewing']);

export const copilotTurns = pgTable('copilot_turns', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  chatId: uuid('chat_id').notNull(),
  jobId: uuid('job_id').unique().references(() => copilotJobs.id, { onDelete: 'cascade' }),
  requestKey: uuid('request_key').notNull(),
  messageId: uuid('message_id').notNull(),
  replyId: uuid('reply_id'),
  state: copilotTurnState('state').notNull().default('queued'),
  phase: copilotTurnPhase('phase').notNull().default('waiting'),
  eventVersion: integer('event_version').notNull().default(1),
  reason: text('reason'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  durationMs: integer('duration_ms'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  foreignKey({ name: 'copilot_turns_chat_owner_fk', columns: [table.userId, table.chatId],
    foreignColumns: [copilotChats.userId, copilotChats.id] }).onDelete('cascade'),
  foreignKey({ name: 'copilot_turns_message_fk', columns: [table.chatId, table.messageId],
    foreignColumns: [copilotMessages.chatId, copilotMessages.id] }).onDelete('cascade'),
  foreignKey({ name: 'copilot_turns_reply_fk', columns: [table.chatId, table.replyId],
    foreignColumns: [copilotMessages.chatId, copilotMessages.id] }).onDelete('cascade'),
  unique('copilot_turns_request_unique').on(table.userId, table.requestKey),
  uniqueIndex('copilot_turns_active_chat_idx').on(table.chatId).where(sql`${table.state} IN ('queued', 'working')`),
  index('copilot_turns_owner_created_idx').on(table.userId, table.createdAt),
]);
