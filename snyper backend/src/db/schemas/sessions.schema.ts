import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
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
  lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
  browser: text('browser'),
  os: text('os'),
  region: text('region'),
  country: text('country'),
  revocationReason: text('revocation_reason').$type<SessionRevocationReason>(),
  previousRefreshHash: text('previous_refresh_hash'),
  refreshAttemptHash: text('refresh_attempt_hash'),
  refreshRetryUntil: timestamp('refresh_retry_until', { withTimezone: true }),
}, (table) => [
  index('sessions_active_by_user_idx').on(table.userId, table.createdAt.desc(), table.id.desc()).where(sql`${table.revokedAt} IS NULL`),
  uniqueIndex('sessions_previous_refresh_hash_idx').on(table.previousRefreshHash).where(sql`${table.previousRefreshHash} IS NOT NULL`),
  index('sessions_expires_idx').on(table.expiresAt),
  check('sessions_refresh_hash_format', sql`${table.refreshHash} ~ '^[a-f0-9]{64}$'`),
  check('sessions_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
  check('sessions_admin_assurance_pair', sql`(${table.adminVerifiedAt} IS NULL) = (${table.adminActivityAt} IS NULL)`),
  check('sessions_refresh_recovery_fields', sql`num_nonnulls(${table.previousRefreshHash}, ${table.refreshAttemptHash}, ${table.refreshRetryUntil}) IN (0, 3)`),
  check('sessions_revocation_reason_valid', sql`${table.revocationReason} IS NULL OR (${table.revocationReason} IN ('SESSION_LIMIT', 'PLAN_DOWNGRADE', 'BROWSER_REPLACED', 'SIGN_OUT', 'ADMIN_REVOKED', 'PASSWORD_RESET', 'ACCOUNT_DISABLED', 'ROLE_CHANGED') AND ${table.revokedAt} IS NOT NULL)`),
]);

export type SessionRevocationReason = 'SESSION_LIMIT' | 'PLAN_DOWNGRADE' | 'BROWSER_REPLACED' | 'SIGN_OUT'
  | 'ADMIN_REVOKED' | 'PASSWORD_RESET' | 'ACCOUNT_DISABLED' | 'ROLE_CHANGED';
