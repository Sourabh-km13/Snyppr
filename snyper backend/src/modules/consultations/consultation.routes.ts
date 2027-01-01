import { json, Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { limitUserRequests } from '../../shared/http/user-rate-limit.middleware.ts';
import { requireAdmin, requireSession } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import type { EmailTransport } from '../email/email.transport.ts';
import { requireFeature } from '../entitlements/entitlement.middleware.ts';
import { consultationFeature } from './consultation.constants.ts';
import { createConsultationController } from './consultation.controller.ts';
import { createConsultationEmail, type ConsultationEmailOptions } from './consultation.email.ts';
import { createConsultationNotificationController } from './consultation-notification.controller.ts';
import { maintainConsultations } from './consultation-lifecycle.ts';
import { createConsultationService } from './consultation.service.ts';

export function createConsultationRouters(db: Database, sessions: SessionService, transport: EmailTransport, email: ConsultationEmailOptions, reportFailure: () => void) {
  const deliver = createConsultationEmail(db, transport, email, reportFailure);
  const controller = createConsultationController(db, createConsultationService(db, deliver, reportFailure), sessions);
  const notifications = createConsultationNotificationController(db);
  const limit = (count: number) => limitUserRequests(count, 'CONSULTATION_RATE_LIMIT', 'Too many consultation requests. Try again shortly.');
  const body = json({ limit: '8kb' });
  const user = Router();
  user.use(noStore, requireSession(sessions), limit(120));
  user.get('/', controller.userList);
  user.get('/notifications', notifications.list);
  user.post('/notifications/read-all', notifications.markAllRead);
  user.post('/notifications/:id/:event/read', notifications.markRead);
  user.get('/:id', controller.userDetail);
  user.post('/', limit(10), requireFeature(db, consultationFeature, { allowAdminOverride: false }), body, controller.create);

  const admin = Router();
  const write = limit(30);
  admin.use(noStore, requireSession(sessions), requireAdmin, limit(120));
  admin.get('/', controller.adminList);
  admin.get('/summary', controller.summary);
  admin.get('/calendar', controller.calendar);
  admin.get('/:id', controller.adminDetail);
  admin.patch('/:id/schedule', write, body, controller.schedule);
  admin.patch('/:id/reject', write, body, controller.decide('reject'));
  admin.patch('/:id/complete', write, body, controller.complete);
  admin.patch('/:id/did-not-take-place', write, body, controller.decide('did-not-take-place'));
  admin.patch('/:id/cancel', write, body, controller.decide('cancel'));
  admin.post('/:id/retry-email', write, body, controller.retry);
  return { user, admin, maintain: () => maintainConsultations(db, deliver) };
}
