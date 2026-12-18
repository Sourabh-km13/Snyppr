import { bigint, boolean, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export const telegramBotState = pgTable('telegram_bot_state', {
  botId: bigint('bot_id', { mode: 'number' }).primaryKey(),
  lastUpdateId: bigint('last_update_id', { mode: 'number' }),
  lastUpdateAt: timestamp('last_update_at', { withTimezone: true }),
  nextSendAt: timestamp('next_send_at', { withTimezone: true }),
  cooldownUntil: timestamp('cooldown_until', { withTimezone: true }),
  authorizationFailed: boolean('authorization_failed').default(false).notNull(),
});

export const telegramUpdates = pgTable('telegram_updates', {
  botId: bigint('bot_id', { mode: 'number' }).notNull(),
  updateId: bigint('update_id', { mode: 'number' }).notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.botId, table.updateId] }),
  index('telegram_updates_processed_idx').on(table.processedAt),
]);

export const telegramRateEvents = pgTable('telegram_rate_events', {
  id: uuid().primaryKey().defaultRandom(),
  subject: text().notNull(),
  at: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('telegram_rate_events_subject_idx').on(table.subject, table.at),
  index('telegram_rate_events_time_idx').on(table.at),
]);

export const telegramChatPacing = pgTable('telegram_chat_pacing', {
  botId: bigint('bot_id', { mode: 'number' }).notNull(),
  subject: text().notNull(),
  nextSendAt: timestamp('next_send_at', { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.botId, table.subject] }),
  index('telegram_chat_pacing_time_idx').on(table.nextSendAt),
]);

export const telegramConsentEvents = pgTable('telegram_consent_events', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  action: text().$type<'LINK' | 'ENABLE' | 'DISABLE' | 'UNLINK' | 'STOP' | 'BLOCK'>().notNull(),
  at: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('telegram_consent_events_time_idx').on(table.at),
  index('telegram_consent_events_owner_idx').on(table.userId),
]);
