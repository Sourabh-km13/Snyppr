import { and, eq, gt, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database } from '../../db/client.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import type { TransactionGuard } from '../auth/services/session.service.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { consultationCost, lockCreditAccount, refundCredits, spendCredits } from '../credits/credit.service.ts';
import { consultationFeature, consultationMonthlyLimit, consultationNotificationEvents } from './consultation.constants.ts';
import type { createConsultationEmail } from './consultation.email.ts';
import { consultationNow, hasMeetingConflict, outcomeDeadline, readAdminConsultation, readOwnedConsultation, requestDeadline } from './consultation.repository.ts';
import { reconcileConsultationDeadlines } from './consultation-lifecycle.ts';
import type { ScheduleInput } from './consultation.validator.ts';

type Operation = { kind: 'schedule'; input: ScheduleInput } | { kind: 'reject' | 'cancel' | 'did-not-take-place'; reason: string } | { kind: 'complete' };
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
  async function create(userId: string, userNote?: string, guard?: TransactionGuard) {
    try {
      return await db.transaction(async tx => {
        await lockCreditAccount(tx, userId);
        await guard?.(tx);
        if (guard && !await findFeatureAccess(tx, userId, consultationFeature, false)) {
          throw new AuthError(403, 'FEATURE_FORBIDDEN', 'You do not have access to this feature.');
        }
        await reconcileConsultationDeadlines(tx, userId);
        const monthStart = sql`date_trunc('month', statement_timestamp(), 'UTC')`;
        const [usage] = await tx.select({ count: sql<number>`count(*)::int` })
          .from(consultations)
          .where(and(
            eq(consultations.userId, userId),
            gte(consultations.createdAt, monthStart),
            inArray(consultations.status, ['REQUESTED', 'SCHEDULED', 'AWAITING_OUTCOME', 'COMPLETED', 'UNVERIFIED']),
          ));
        if ((usage?.count ?? 0) >= consultationMonthlyLimit) {
          throw new AuthError(409, 'CONSULTATION_MONTHLY_LIMIT', `You have reached the limit of ${consultationMonthlyLimit} consultations this month.`);
        }
        const [created] = await tx.insert(consultations).values({ userId, userNote: userNote || null, createdAt: consultationNow, updatedAt: consultationNow }).returning({ id: consultations.id });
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

  async function process(id: string, adminId: string, operation: Operation, authorize?: TransactionGuard) {
    const record = await db.transaction(async tx => {
      if (operation.kind === 'schedule') {
        // Serialize checks against the shared calendar so concurrent inserts cannot wait on each other.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('consultation-calendar'), 0)`);
      }
      const target = eq(consultations.id, id);
      const [owner] = await tx.select({ userId: consultations.userId }).from(consultations).where(target);
      if (!owner) throw notFound();
      const userIds = authorize ? [...new Set([adminId, owner.userId])].sort() : [owner.userId];
      for (const userId of userIds) await lockCreditAccount(tx, userId);
      await authorize?.(tx);
      const [current] = await tx.select({ status: consultations.status, userId: consultations.userId }).from(consultations).where(target).for('update');
      if (!current) throw notFound();
      const changes: ConsultationUpdate = { adminId, updatedAt: consultationNow };
      const requestOpen = and(eq(consultations.status, 'REQUESTED'), gt(requestDeadline, consultationNow));
      const meetingOpen = and(eq(consultations.status, 'SCHEDULED'), gt(consultations.endAt, consultationNow));
      const meetingReviewable = and(inArray(consultations.status, ['SCHEDULED', 'AWAITING_OUTCOME']),
        lte(consultations.endAt, consultationNow), gt(outcomeDeadline, consultationNow));
      let guard;
      if (operation.kind === 'schedule') {
        const { startAt, durationMinutes, meetingUrl } = operation.input;
        const [clock] = await tx.select({
          requestOpen: sql<boolean>`${requestOpen}`, future: sql<boolean>`${consultationNow} < ${startAt.toISOString()}::timestamptz`,
        }).from(consultations).where(target);
        if (!clock?.requestOpen) throw invalidTransition();
        if (!clock.future) throw startInPast();
        const endAt = new Date(+startAt + durationMinutes * 60_000);
        if (await hasMeetingConflict(tx, startAt, endAt)) throw conflict();
        Object.assign(changes, { status: 'SCHEDULED', startAt, durationMinutes, meetingUrl, endAt, scheduledAt: consultationNow });
        guard = and(requestOpen, lt(consultationNow, startAt.toISOString()));
      } else if (operation.kind === 'reject') {
        guard = requestOpen;
        Object.assign(changes, { status: 'REJECTED', rejectedAt: consultationNow, rejectionReason: operation.reason });
      } else if (operation.kind === 'cancel') {
        guard = meetingOpen;
        Object.assign(changes, { status: 'CANCELLED', cancelledAt: consultationNow, cancellationReason: operation.reason });
      } else {
        guard = meetingReviewable;
        if (operation.kind === 'complete') Object.assign(changes, { status: 'COMPLETED', completedAt: consultationNow });
        else Object.assign(changes, { status: 'DID_NOT_TAKE_PLACE', didNotTakePlaceAt: consultationNow, didNotTakePlaceReason: operation.reason });
      }

      const [updated] = await tx.update(consultations).set(changes).where(and(target, guard)).returning({ status: consultations.status });
      if (!updated) {
        if (current.status === 'SCHEDULED' && (operation.kind === 'complete' || operation.kind === 'did-not-take-place')) {
          const [stillOpen] = await tx.select({ id: consultations.id }).from(consultations).where(and(target, meetingOpen));
          if (stillOpen) throw new AuthError(409, 'MEETING_NOT_ENDED', 'Record the outcome after the meeting ends.');
        }
        throw invalidTransition();
      }
      const event = consultationNotificationEvents.find(candidate => candidate === updated.status);
      if (event) await tx.insert(consultationEmails).values({ consultationId: id, event });
      if (updated.status === 'REJECTED' || updated.status === 'CANCELLED' || updated.status === 'DID_NOT_TAKE_PLACE') {
        await refundCredits(tx, current.userId, `consultation:${id}`);
      }
      return (await readAdminConsultation(tx, id))!;
    }).catch(error => {
      if (violates(error, 'consultations_no_overlap')) throw conflict();
      throw error;
    });
    try {
      await deliver(record);
      return (await readAdminConsultation(db, id)) ?? record;
    } catch {
      reportFailure();
      return record;
    }
  }

  async function retryEmail(id: string, guard?: TransactionGuard) {
    const record = guard ? await db.transaction(async tx => {
      await guard(tx);
      return readAdminConsultation(tx, id);
    }) : await readAdminConsultation(db, id);
    if (!record) throw notFound();
    await deliver(record, true);
    return (await readAdminConsultation(db, id))!;
  }

  return { create, process, retryEmail };
}
