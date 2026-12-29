import { sql } from 'drizzle-orm';
import { check, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { consultations } from './consultations.schema.ts';

import { consultationNotificationEvents } from '../../modules/consultations/consultation.constants.ts';

export const consultationNotificationReads = pgTable('consultation_notification_reads', {
  consultationId: uuid('consultation_id').notNull().references(() => consultations.id),
  event: text({ enum: consultationNotificationEvents }).notNull(),
  readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.consultationId, table.event] }),
  check('consultation_notification_reads_event_valid', sql`${table.event} IN ('SCHEDULED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED')`),
]);
