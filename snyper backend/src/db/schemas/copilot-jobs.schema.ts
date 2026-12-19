import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, pgEnum, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { copilotChats } from './copilot-chats.schema.ts';

export const copilotJobState = pgEnum('copilot_job_state', ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED']);

export const copilotJobs = pgTable('copilot_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  chatId: uuid('chat_id').notNull(),
  state: copilotJobState('state').notNull().default('QUEUED'),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  leaseEpoch: integer('lease_epoch').notNull().default(0),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, table => [
  foreignKey({ name: 'copilot_jobs_chat_owner_fk', columns: [table.userId, table.chatId],
    foreignColumns: [copilotChats.userId, copilotChats.id] }).onDelete('cascade'),
  uniqueIndex('copilot_jobs_active_chat_idx').on(table.chatId).where(sql`${table.state} IN ('QUEUED', 'RUNNING')`),
  index('copilot_jobs_queued_idx').on(table.availableAt, table.id).where(sql`${table.state} = 'QUEUED'`),
  index('copilot_jobs_expired_lease_idx').on(table.leaseExpiresAt).where(sql`${table.state} = 'RUNNING'`),
  check('copilot_jobs_lease_epoch_check', sql`${table.leaseEpoch} >= 0`),
  check('copilot_jobs_lifecycle_check', sql`
    (${table.state} = 'QUEUED' AND ${table.leaseExpiresAt} IS NULL AND ${table.completedAt} IS NULL)
    OR (${table.state} = 'RUNNING' AND ${table.leaseExpiresAt} IS NOT NULL AND ${table.completedAt} IS NULL)
    OR (${table.state} IN ('SUCCEEDED', 'FAILED') AND ${table.leaseExpiresAt} IS NULL AND ${table.completedAt} IS NOT NULL)`),
]);
