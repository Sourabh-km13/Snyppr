import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { consultations as table } from '../../db/schemas/consultations.schema.ts';
import { refundCredits } from '../credits/credit.service.ts';
import type { createConsultationEmail } from './consultation.email.ts';
import { consultationNow, outcomeDeadline, pendingAutomaticEmails, requestDeadline } from './consultation.repository.ts';

export async function reconcileConsultationDeadlines(tx: Transaction, userId?: string) {
  const expired = and(eq(table.status, 'REQUESTED'), lte(requestDeadline, consultationNow));
  const ended = and(eq(table.status, 'SCHEDULED'), lte(table.endAt, consultationNow));
  const unverified = and(inArray(table.status, ['SCHEDULED', 'AWAITING_OUTCOME']), lte(outcomeDeadline, consultationNow));
  const due = tx.select({ id: table.id }).from(table)
    .where(and(userId ? eq(table.userId, userId) : undefined, or(expired, ended, unverified)))
    .orderBy(asc(table.id));
  // Creation waits for any competing transition on its own requests. The worker can pick up other rows.
  const candidates = userId ? due.for('update') : due.limit(100).for('update', { skipLocked: true });
  const changed = await tx.update(table).set({
    status: sql`CASE WHEN ${expired} THEN 'EXPIRED' WHEN ${unverified} THEN 'UNVERIFIED' ELSE 'AWAITING_OUTCOME' END`,
    expiredAt: sql`CASE WHEN ${expired} THEN ${requestDeadline} END`,
    unverifiedAt: sql`CASE WHEN ${unverified} THEN ${outcomeDeadline} END`,
    updatedAt: consultationNow,
  }).where(inArray(table.id, candidates)).returning({ consultationId: table.id, userId: table.userId, event: table.status });
  const notifications = changed.flatMap(({ consultationId, event }) =>
    event === 'EXPIRED' || event === 'UNVERIFIED' ? [{ consultationId, event }] : []);
  if (notifications.length) await tx.insert(consultationEmails).values(notifications);
  for (const row of changed) {
    if (row.event === 'EXPIRED') await refundCredits(tx, row.userId, `consultation:${row.consultationId}`);
  }
}

export async function maintainConsultations(db: Database, deliver: ReturnType<typeof createConsultationEmail>) {
  await db.transaction(tx => reconcileConsultationDeadlines(tx));
  const notifications = await pendingAutomaticEmails(db);
  for (const record of notifications) await deliver(record);
}
