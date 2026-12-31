import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { roles } from './roles.schema.ts';

export const accountStatus = pgEnum('account_status', ['ACTIVE', 'SUSPENDED']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique('users_email_unique'),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull().unique('users_phone_unique'),
  passwordHash: text('password_hash').notNull(),
  roleCode: text('role_code').notNull().default('USER').references(() => roles.code),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }).notNull(),
  status: accountStatus('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('users_single_admin_idx').on(table.roleCode).where(sql`${table.roleCode} = 'ADMIN'`),
  check('users_email_canonical', sql`${table.email} <> '' AND ${table.email} = lower(btrim(${table.email}))`),
  check('users_full_name_present', sql`btrim(${table.fullName}) <> ''`),
  check('users_indian_phone', sql`${table.phone} ~ '^[+]91[0-9]{10}$'`),
]);
