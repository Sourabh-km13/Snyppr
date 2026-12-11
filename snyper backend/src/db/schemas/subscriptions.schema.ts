import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { plans } from './plans.schema.ts';
import { users } from './users.schema.ts';

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  planCode: text('plan_code').notNull().references(() => plans.code),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  scheduledEndsAt: timestamp('scheduled_ends_at', { withTimezone: true }),
  terminationReason: text('termination_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('subscriptions_user_start_idx').on(table.userId, table.startsAt),
  check('subscriptions_valid_range', sql`${table.endsAt} IS NULL OR ${table.endsAt} >= ${table.startsAt}`),
  check('subscriptions_plan_validity', sql`
    (${table.planCode} = 'FREE' AND ${table.scheduledEndsAt} IS NULL)
    OR (
      ${table.planCode} <> 'FREE'
      AND ${table.endsAt} IS NOT NULL
      AND ${table.scheduledEndsAt} IS NOT NULL
      AND ${table.scheduledEndsAt} > ${table.startsAt}
      AND ${table.endsAt} <= ${table.scheduledEndsAt}
      AND (${table.endsAt} = ${table.scheduledEndsAt} OR coalesce(btrim(${table.terminationReason}), '') <> '')
    )
  `),
]);
