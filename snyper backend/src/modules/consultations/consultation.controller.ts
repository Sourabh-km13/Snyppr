import type { SessionService } from '../auth/services/session.service.ts';
import type { Database } from '../../db/client.ts';
import { AuthError } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { consultationDurations, consultationFeature, consultationTimeZone } from './consultation.constants.ts';
import { consultationCounts, listAdminConsultations, listCalendarMeetings, listOwnedConsultations, readAdminConsultation, readOwnedConsultation } from './consultation.repository.ts';
import type { createConsultationService } from './consultation.service.ts';
import { emptyBody, parse, readCalendarRange, readConsultationId, readConsultationList, reasonBody, requestBody, scheduleBody } from './consultation.validator.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';

export function createConsultationController(db: Database, service: ReturnType<typeof createConsultationService>, sessions: SessionService) {
  const userList: AuthenticatedHandler = async (req, res) => {
    const { userId } = res.locals.auth;
    const [history, access] = await Promise.all([
      listOwnedConsultations(db, userId, readConsultationList(req.query, false)),
      findFeatureAccess(db, userId, consultationFeature, false),
    ]);
    res.json({ ...history, eligible: Boolean(access), timeZone: consultationTimeZone });
  };
  const create: AuthenticatedHandler = async (req, res) => {
    const { userNote } = parse(requestBody, req.body ?? {});
    res.status(201).json({ consultation: await service.create(res.locals.auth.userId, userNote, sessions.protectWrite(res.locals.auth)) });
  };
  const userDetail: AuthenticatedHandler = async (req, res) => {
    const consultation = await readOwnedConsultation(db, res.locals.auth.userId, readConsultationId(req.params.id));
    if (!consultation) throw new AuthError(404, 'CONSULTATION_NOT_FOUND', 'Consultation not found.');
    res.json({ consultation });
  };
  const adminList: AuthenticatedHandler = async (req, res) => {
    res.json(await listAdminConsultations(db, readConsultationList(req.query, true)));
  };
  const summary: AuthenticatedHandler = async (_req, res) => {
    res.json({ counts: await consultationCounts(db), durations: consultationDurations, timeZone: consultationTimeZone });
  };
  const calendar: AuthenticatedHandler = async (req, res) => {
    res.json({ meetings: await listCalendarMeetings(db, readCalendarRange(req.query)) });
  };
  const adminDetail: AuthenticatedHandler = async (req, res) => {
    const consultation = await readAdminConsultation(db, readConsultationId(req.params.id));
    if (!consultation) throw new AuthError(404, 'CONSULTATION_NOT_FOUND', 'Consultation not found.');
    res.json({ consultation });
  };
  const schedule: AuthenticatedHandler = async (req, res) => {
    const consultation = await service.process(readConsultationId(req.params.id), res.locals.auth.userId,
      { kind: 'schedule', input: parse(scheduleBody, req.body) }, sessions.protectWrite(res.locals.auth, true));
    res.json({ consultation });
  };
  const decide = (kind: 'reject' | 'cancel' | 'did-not-take-place'): AuthenticatedHandler => async (req, res) => {
    const { reason } = parse(reasonBody, req.body);
    const consultation = await service.process(readConsultationId(req.params.id), res.locals.auth.userId, { kind, reason }, sessions.protectWrite(res.locals.auth, true));
    res.json({ consultation });
  };
  const complete: AuthenticatedHandler = async (req, res) => {
    parse(emptyBody, req.body ?? {});
    const consultation = await service.process(readConsultationId(req.params.id), res.locals.auth.userId, { kind: 'complete' }, sessions.protectWrite(res.locals.auth, true));
    res.json({ consultation });
  };
  const retry: AuthenticatedHandler = async (req, res) => {
    parse(emptyBody, req.body ?? {});
    res.json({ consultation: await service.retryEmail(readConsultationId(req.params.id), sessions.protectWrite(res.locals.auth, true)) });
  };
  return { userList, create, userDetail, adminList, summary, calendar, adminDetail, schedule, decide, complete, retry };
}
