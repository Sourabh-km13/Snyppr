import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';

export const globalCreditEventKind = pgEnum('credit_event_kind', ['included', 'grant', 'reserve', 'settle', 'release', 'debit', 'refund']);

// Global credit ledger shared by Find Setup checks (3 credits), Co-pilot replies (1 credit), and consultations (100 credits).
// References on debit/refund events are retained independently of deletable chat content.
export const creditEvents = pgTable('credit_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id'),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  kind: globalCreditEventKind('kind').notNull(),
  eventKey: text('event_key').notNull(),
  amount: integer('amount').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  unique('credit_owner_event_key').on(table.userId, table.eventKey),
  index('credit_owner_created_idx').on(table.userId, table.createdAt),
  index('credit_owner_source_idx').on(table.userId, table.sourceId),
  check('credit_amount_valid', sql`
    CASE
      WHEN ${table.kind} IN ('included', 'grant') THEN ${table.amount} > 0 AND ${table.sourceId} IS NULL
      WHEN ${table.kind} IN ('debit', 'refund') THEN ${table.amount} > 0 AND ${table.sourceId} IS NOT NULL
      ELSE ${table.amount} = 1 AND ${table.sourceId} IS NOT NULL
    END`),
]);
