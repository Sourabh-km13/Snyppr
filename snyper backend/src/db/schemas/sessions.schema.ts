import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  refreshHash: text('refresh_hash').notNull().unique('sessions_refresh_hash_unique'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  adminVerifiedAt: timestamp('admin_verified_at', { withTimezone: true }),
  adminActivityAt: timestamp('admin_activity_at', { withTimezone: true }),
}, (table) => [
  index('sessions_active_by_user_idx').on(table.userId).where(sql`${table.revokedAt} IS NULL`),
  index('sessions_expires_idx').on(table.expiresAt),
  check('sessions_refresh_hash_format', sql`${table.refreshHash} ~ '^[a-f0-9]{64}$'`),
  check('sessions_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
  check('sessions_admin_assurance_pair', sql`(${table.adminVerifiedAt} IS NULL) = (${table.adminActivityAt} IS NULL)`),
]);
