import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { subscriptions } from './subscriptions.schema.ts';
import { users } from './users.schema.ts';

export const activityKind = pgEnum('activity_kind', [
  'ACCOUNT_CREATED', 'PASSWORD_RESET', 'ADMIN_ROLE_CHANGED', 'PAID_PLAN_ASSIGNED', 'PAID_PLAN_REVOKED',
  'ADMIN_ENROLLMENT_AUTHORIZED', 'ADMIN_AUTHENTICATOR_ENROLLED', 'ADMIN_SIGNED_IN',
  'COPILOT_REPORT_OPENED',
  'ADMIN_SESSION_REVOKED', 'ADMIN_OTHER_SESSIONS_REVOKED',
]);

export const activityEvents = pgTable('activity_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: activityKind('kind').notNull(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  databaseActor: text('database_actor'),
  subjectUserId: uuid('subject_user_id').references(() => users.id, { onDelete: 'set null' }),
  subscriptionId: uuid('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  details: jsonb('details').$type<Record<string, string>>().notNull().default({}),
}, (table) => [
  index('activity_events_occurred_idx').on(table.occurredAt, table.id),
]);
