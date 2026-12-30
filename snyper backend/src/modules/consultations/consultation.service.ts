import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database } from '../../db/client.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { consultationCost, lockCreditAccount, refundCredits, spendCredits } from '../credits/credit.service.ts';
import { consultationMonthlyLimit } from './consultation.constants.ts';
import type { createConsultationEmail } from './consultation.email.ts';
import { consultationNow, hasMeetingConflict, readAdminConsultation, readOwnedConsultation } from './consultation.repository.ts';
import type { ScheduleInput } from './consultation.validator.ts';

type Operation = { kind: 'schedule'; input: ScheduleInput } | { kind: 'reject' | 'cancel'; reason: string } | { kind: 'complete' };
type ConsultationUpdate = PgUpdateSetSource<typeof consultations>;
const notFound = () => new AuthError(404, 'CONSULTATION_NOT_FOUND', 'Consultation not found.');
const conflict = () => new AuthError(409, 'MEETING_CONFLICT', 'This time overlaps another meeting. Choose a different time.');
const startInPast = () => new AuthError(400, 'MEETING_IN_PAST', 'Choose a meeting start time in the future.');
const invalidTransition = () => new AuthError(409, 'INVALID_CONSULTATION_TRANSITION', 'This consultation has changed. Refresh and try again.');

function violates(error: unknown, constraint: string) {
  if (!(error instanceof Error)) return false;
  return ('constraint' in error && error.constraint === constraint) || (error.cause instanceof Error && 'constraint' in error.cause && error.cause.constraint === constraint);
}

export function createConsultationService(db: Database, deliver: ReturnType<typeof createConsultationEmail>, reportFailure: () => void) {
  async function create(userId: string, userNote?: string) {
    try {
      return await db.transaction(async tx => {
        await lockCreditAccount(tx, userId);
        const monthStart = sql`date_trunc('month', statement_timestamp(), 'UTC')`;
        const [usage] = await tx.select({ count: sql<number>`count(*)::int` })
          .from(consultations)
          .where(and(
            eq(consultations.userId, userId),
            gte(consultations.createdAt, monthStart),
            inArray(consultations.status, ['REQUESTED', 'SCHEDULED', 'COMPLETED']),
          ));
        if ((usage?.count ?? 0) >= consultationMonthlyLimit) {
          throw new AuthError(409, 'CONSULTATION_MONTHLY_LIMIT', `You have reached the limit of ${consultationMonthlyLimit} consultations this month.`);
        }
        const [created] = await tx.insert(consultations).values({ userId, userNote: userNote || null }).returning({ id: consultations.id });
        await spendCredits(tx, userId, consultationCost, `consultation:${created!.id}`, "You don't have enough credits.");
        return (await readOwnedConsultation(tx, userId, created!.id))!;
      });
    } catch (error) {
      if (violates(error, 'consultations_one_unresolved_user')) {
        throw new AuthError(409, 'ACTIVE_CONSULTATION', 'You already have an open consultation request.');
      }
      throw error;
    }
  }

  async function process(id: string, adminId: string, operation: Operation) {
    const record = await db.transaction(async tx => {
      if (operation.kind === 'schedule') {
        // Serialize checks against the shared calendar so concurrent inserts cannot wait on each other.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('consultation-calendar'), 0)`);
      }
      const before = operation.kind === 'schedule' || operation.kind === 'reject' ? 'REQUESTED' : 'SCHEDULED';
      const target = eq(consultations.id, id);
      const [owner] = await tx.select({ userId: consultations.userId }).from(consultations).where(target);
      if (!owner) throw notFound();
      await lockCreditAccount(tx, owner.userId);
      const [current] = await tx.select({ status: consultations.status, userId: consultations.userId }).from(consultations).where(target).for('update');
      if (!current) throw notFound();
      if (current.status !== before) throw invalidTransition();
      const changes: ConsultationUpdate = { adminId, updatedAt: consultationNow };
      let timeGuard;
      if (operation.kind === 'schedule') {
        const { startAt, durationMinutes, meetingUrl } = operation.input;
        if (+startAt <= Date.now()) throw startInPast();
        const endAt = new Date(+startAt + durationMinutes * 60_000);
        if (await hasMeetingConflict(tx, startAt, endAt)) throw conflict();
        Object.assign(changes, { status: 'SCHEDULED', startAt, durationMinutes, meetingUrl, endAt, scheduledAt: consultationNow });
        timeGuard = lt(consultationNow, startAt.toISOString());
      } else if (operation.kind === 'reject') {
        Object.assign(changes, { status: 'REJECTED', rejectedAt: consultationNow, rejectionReason: operation.reason });
      } else if (operation.kind === 'cancel') {
        Object.assign(changes, { status: 'CANCELLED', cancelledAt: consultationNow, cancellationReason: operation.reason });
      } else {
        Object.assign(changes, { status: 'COMPLETED', completedAt: consultationNow });
        timeGuard = lte(consultations.endAt, consultationNow);
      }

      const [updated] = await tx.update(consultations).set(changes).where(and(target, eq(consultations.status, before), timeGuard))
        .returning({ status: consultations.status });
      if (!updated) {
        if (operation.kind === 'complete') throw new AuthError(409, 'MEETING_NOT_ENDED', 'Confirm completion after the meeting ends.');
        if (operation.kind === 'schedule') throw startInPast();
        throw invalidTransition();
      }
      if (updated.status === 'SCHEDULED' || updated.status === 'REJECTED' || updated.status === 'CANCELLED') {
        await tx.insert(consultationEmails).values({ consultationId: id, event: updated.status });
      }
      if (updated.status === 'REJECTED' || updated.status === 'CANCELLED') {
        await refundCredits(tx, current.userId, `consultation:${id}`);
      }
      return (await readAdminConsultation(tx, id))!;
    }).catch(error => {
      if (violates(error, 'consultations_no_overlap')) throw conflict();
      throw error;
    });
    if (operation.kind === 'complete') return record;
    try {
      await deliver(record);
      return (await readAdminConsultation(db, id)) ?? record;
    } catch {
      reportFailure();
      return record;
    }
  }

  async function retryEmail(id: string) {
    const record = await readAdminConsultation(db, id);
    if (!record) throw notFound();
    await deliver(record, true);
    return (await readAdminConsultation(db, id))!;
  }

  return { create, process, retryEmail };
}
