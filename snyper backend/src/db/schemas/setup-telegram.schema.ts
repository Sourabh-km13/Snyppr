import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupTelegramLinks = pgTable('setup_telegram_links', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  chatId: bigint('chat_id', { mode: 'number' }).unique(),
  linkHash: text('link_hash').unique(),
  linkExpiresAt: timestamp('link_expires_at', { withTimezone: true }),
  telegramUserId: bigint('telegram_user_id', { mode: 'number' }).unique(),
  botId: bigint('bot_id', { mode: 'number' }),
  generation: uuid(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  lifecycleAt: timestamp('lifecycle_at', { withTimezone: true }),
  reachable: boolean().default(false).notNull(),
  enabled: boolean().default(false).notNull(),
  consentVersion: integer('consent_version').default(0).notNull(),
  consentChangedAt: timestamp('consent_changed_at', { withTimezone: true }),
}, table => [
  check('setup_telegram_link_verification', sql`(
    (${table.generation} is null and ${table.botId} is null and ${table.telegramUserId} is null and ${table.verifiedAt} is null)
    or (${table.generation} is not null and ${table.botId} > 0 and ${table.botId} is not null
      and ${table.chatId} > 0 and ${table.chatId} is not null and ${table.telegramUserId} is not null
      and ${table.telegramUserId} = ${table.chatId} and ${table.verifiedAt} is not null)
  ) and (not ${table.reachable} or ${table.generation} is not null)
    and (not ${table.enabled} or ${table.reachable}) and ${table.consentVersion} >= 0`),
]);

export const setupTelegramAlerts = pgTable('setup_telegram_alerts', {
  setupId: uuid('setup_id').notNull().references(() => tradeSetups.id),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  recipientChatId: bigint('recipient_chat_id', { mode: 'number' }),
  state: text().$type<'PENDING' | 'SENDING' | 'SENT' | 'SUPPRESSED' | 'FAILED' | 'UNCERTAIN' | 'EXPIRED'>().default('PENDING').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  generation: uuid(),
  botId: bigint('bot_id', { mode: 'number' }),
  consentVersion: integer('consent_version'),
  dueAt: timestamp('due_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  attemptCount: integer('attempt_count').default(0).notNull(),
  leaseId: uuid('lease_id'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.setupId, table.userId] }),
  index('setup_telegram_pending_idx').on(table.botId, table.dueAt, table.setupId, table.userId).where(sql`${table.state} = 'PENDING'`),
  index('setup_telegram_expiry_idx').on(table.expiresAt).where(sql`${table.state} = 'PENDING'`),
  index('setup_telegram_sending_idx').on(table.leaseUntil).where(sql`${table.state} = 'SENDING'`),
  index('setup_telegram_alert_user_idx').on(table.userId),
  index('setup_telegram_alert_retention_idx').on(table.updatedAt).where(sql`${table.state} not in ('PENDING', 'SENDING')`),
  check('setup_telegram_alert_state', sql`${table.state} in ('PENDING', 'SENDING', 'SENT', 'SUPPRESSED', 'FAILED', 'UNCERTAIN', 'EXPIRED')`),
  check('setup_telegram_alert_claim', sql`
    ${table.attemptCount} between 0 and 1
    and (${table.state} = 'SENDING') = (${table.leaseId} is not null and ${table.leaseUntil} is not null)
    and (${table.leaseId} is null) = (${table.leaseUntil} is null)
    and (${table.state} <> 'SENDING' or ${table.attemptCount} = 1)
    and (${table.state} <> 'PENDING' or ${table.attemptCount} = 0)
    and (${table.state} not in ('PENDING', 'SENDING') or
      (${table.generation} is not null and ${table.consentVersion} is not null and ${table.botId} is not null
      and ${table.recipientChatId} is not null and ${table.dueAt} is not null and ${table.expiresAt} is not null))
  `),
]);
