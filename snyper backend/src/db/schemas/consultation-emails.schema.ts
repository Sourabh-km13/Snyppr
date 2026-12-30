import { sql } from 'drizzle-orm';
import { check, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { consultations } from './consultations.schema.ts';

import { consultationNotificationEvents } from '../../modules/consultations/consultation.constants.ts';

export const consultationEmails = pgTable('consultation_emails', {
  consultationId: uuid('consultation_id').notNull().references(() => consultations.id),
  event: text({ enum: consultationNotificationEvents }).notNull(),
  attempts: integer().notNull().default(0),
  attemptedAt: timestamp('attempted_at', { withTimezone: true }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  failedAt: timestamp('failed_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.consultationId, table.event] }),
  check('consultation_emails_event_valid', sql`${table.event} IN ('SCHEDULED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED')`),
  check('consultation_emails_attempts_valid', sql`${table.attempts} >= 0`),
]);
