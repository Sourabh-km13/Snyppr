import { sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { consultationNotificationReads as reads } from '../../db/schemas/consultation-notification-reads.schema.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import type { consultationNotificationEvents } from './consultation.constants.ts';
import type { readPage } from '../admin/admin.validator.ts';

type Event = typeof consultationNotificationEvents[number];
type Item = {
  consultationId: string; event: Event; createdAt: string; startAt: string | null; reason: string | null; read: boolean;
};

function ownedEvents(userId: string) {
  return sql`
    SELECT ${consultations.id} AS consultation_id, activity.event, activity.occurred_at,
      CASE WHEN activity.event = 'SCHEDULED' THEN ${consultations.startAt} END AS start_at, activity.reason
    FROM ${consultations}
    CROSS JOIN LATERAL (VALUES
      ('SCHEDULED', ${consultations.scheduledAt}, NULL::text),
      ('REJECTED', ${consultations.rejectedAt}, ${consultations.rejectionReason}),
      ('CANCELLED', ${consultations.cancelledAt}, ${consultations.cancellationReason}),
      ('EXPIRED', ${consultations.expiredAt}, NULL::text),
      ('COMPLETED', ${consultations.completedAt}, NULL::text),
      ('DID_NOT_TAKE_PLACE', ${consultations.didNotTakePlaceAt}, ${consultations.didNotTakePlaceReason}),
      ('UNVERIFIED', ${consultations.unverifiedAt}, NULL::text)
    ) AS activity(event, occurred_at, reason)
    WHERE ${consultations.userId} = ${userId} AND activity.occurred_at IS NOT NULL`;
}

export async function listConsultationNotifications(db: Database, userId: string, page: ReturnType<typeof readPage>, unread: boolean) {
  const { rows: [feed] } = await db.execute<{ items: Item[]; unreadCount: number }>(sql`
    WITH feed AS (
      SELECT activity.*, ${reads.readAt} IS NOT NULL AS read
      FROM (${ownedEvents(userId)}) AS activity
      LEFT JOIN ${reads} ON ${reads.consultationId} = activity.consultation_id AND ${reads.event} = activity.event
    )
    SELECT (SELECT count(*)::int FROM feed WHERE NOT read) AS "unreadCount",
      (SELECT coalesce(json_agg(ordered), '[]'::json) FROM (
        SELECT consultation_id AS "consultationId", event, occurred_at AS "createdAt", start_at AS "startAt", reason, read
        FROM feed WHERE NOT ${unread} OR NOT read
        ORDER BY occurred_at DESC, consultation_id DESC, event
        LIMIT ${page.limit + 1} OFFSET ${page.offset}
      ) AS ordered) AS items`);
  return { items: feed!.items.slice(0, page.limit), unreadCount: feed!.unreadCount, hasMore: feed!.items.length > page.limit };
}

export async function markConsultationNotificationRead(db: Database, userId: string, consultationId: string, event: Event) {
  const { rows: [result] } = await db.execute<{ found: boolean }>(sql`
    WITH owned AS (
      SELECT consultation_id, event FROM (${ownedEvents(userId)}) AS activity
      WHERE consultation_id = ${consultationId} AND event = ${event}
    ), marked AS (
      INSERT INTO ${reads} (consultation_id, event) SELECT consultation_id, event FROM owned ON CONFLICT DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM owned) AS found`);
  return result!.found;
}

export async function markAllConsultationNotificationsRead(db: Database, userId: string) {
  await db.execute(sql`
    INSERT INTO ${reads} (consultation_id, event)
    SELECT consultation_id, event FROM (${ownedEvents(userId)}) AS activity
    ORDER BY consultation_id, event ON CONFLICT DO NOTHING`);
}
