import { bigint, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupTelegramLinks = pgTable('setup_telegram_links', {
  userId: uuid('user_id').primaryKey().references(() => users.id),
  chatId: bigint('chat_id', { mode: 'number' }).unique(),
  linkHash: text('link_hash').unique(),
  linkExpiresAt: timestamp('link_expires_at', { withTimezone: true }),
});

export const setupTelegramAlerts = pgTable('setup_telegram_alerts', {
  setupId: uuid('setup_id').notNull().references(() => tradeSetups.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  state: text().$type<'PENDING' | 'SENDING' | 'SENT' | 'SUPPRESSED' | 'FAILED' | 'UNCERTAIN'>().default('PENDING').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.setupId, table.userId] })]);
