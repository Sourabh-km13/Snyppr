import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { consultationDurations, consultationStatuses } from '../../modules/consultations/consultation.constants.ts';
import { users } from './users.schema.ts';

const instant = (name: string) => timestamp(name, { withTimezone: true });

export const consultations = pgTable('consultations', {
  id: uuid().defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  adminId: uuid('admin_id').references(() => users.id),
  status: text({ enum: consultationStatuses }).notNull().default('REQUESTED'),
  userNote: text('user_note'),
  startAt: instant('start_at'),
  endAt: instant('end_at'),
  durationMinutes: integer('duration_minutes'),
  meetingUrl: text('meeting_url'),
  rejectionReason: text('rejection_reason'),
  cancellationReason: text('cancellation_reason'),
  createdAt: instant('created_at').notNull().defaultNow(),
  updatedAt: instant('updated_at').notNull().defaultNow(),
  scheduledAt: instant('scheduled_at'),
  completedAt: instant('completed_at'),
  rejectedAt: instant('rejected_at'),
  cancelledAt: instant('cancelled_at'),
}, table => [
  uniqueIndex('consultations_one_unresolved_user').on(table.userId).where(sql`${table.status} IN ('REQUESTED', 'SCHEDULED')`),
  index('consultations_user_created_idx').on(table.userId, table.createdAt.desc(), table.id.desc()),
  index('consultations_status_created_idx').on(table.status, table.createdAt.desc(), table.id.desc()),
  index('consultations_start_idx').on(table.startAt).where(sql`${table.startAt} IS NOT NULL`),
  check('consultations_status_valid', sql`${table.status} IN ('REQUESTED', 'SCHEDULED', 'REJECTED', 'COMPLETED', 'CANCELLED')`),
  check('consultations_operator_valid', sql`(${table.adminId} IS NULL) = (${table.status} = 'REQUESTED')`),
  check('consultations_meeting_valid', sql`
    CASE WHEN ${table.status} IN ('SCHEDULED', 'COMPLETED', 'CANCELLED') THEN
      ${table.startAt} IS NOT NULL AND ${table.endAt} IS NOT NULL AND ${table.durationMinutes} IS NOT NULL
      AND ${table.meetingUrl} IS NOT NULL AND ${table.scheduledAt} IS NOT NULL
      AND ${table.durationMinutes} IN (${sql.raw(consultationDurations.join(', '))})
      AND ${table.endAt} = ${table.startAt} + ${table.durationMinutes} * interval '1 minute'
      AND ${table.startAt} > ${table.scheduledAt}
      AND ${table.meetingUrl} ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'
    ELSE ${table.startAt} IS NULL AND ${table.endAt} IS NULL AND ${table.durationMinutes} IS NULL
      AND ${table.meetingUrl} IS NULL AND ${table.scheduledAt} IS NULL END`),
  check('consultations_lifecycle_valid', sql`
    (${table.completedAt} IS NOT NULL) = (${table.status} = 'COMPLETED')
    AND (${table.rejectedAt} IS NOT NULL) = (${table.status} = 'REJECTED')
    AND (${table.cancelledAt} IS NOT NULL) = (${table.status} = 'CANCELLED')
    AND (${table.rejectionReason} IS NOT NULL) = (${table.status} = 'REJECTED')
    AND (${table.cancellationReason} IS NOT NULL) = (${table.status} = 'CANCELLED')
    AND (${table.rejectionReason} IS NULL OR length(btrim(${table.rejectionReason})) BETWEEN 1 AND 500)
    AND (${table.cancellationReason} IS NULL OR length(btrim(${table.cancellationReason})) BETWEEN 1 AND 500)
    AND (${table.completedAt} IS NULL OR ${table.completedAt} >= ${table.endAt})
    AND (${table.cancelledAt} IS NULL OR ${table.cancelledAt} >= ${table.scheduledAt})
    AND ${table.updatedAt} >= ${table.createdAt}
    AND (${table.scheduledAt} IS NULL OR ${table.scheduledAt} BETWEEN ${table.createdAt} AND ${table.updatedAt})
    AND (${table.completedAt} IS NULL OR ${table.completedAt} BETWEEN ${table.createdAt} AND ${table.updatedAt})
    AND (${table.rejectedAt} IS NULL OR ${table.rejectedAt} BETWEEN ${table.createdAt} AND ${table.updatedAt})
    AND (${table.cancelledAt} IS NULL OR ${table.cancelledAt} BETWEEN ${table.createdAt} AND ${table.updatedAt})`),
]);
