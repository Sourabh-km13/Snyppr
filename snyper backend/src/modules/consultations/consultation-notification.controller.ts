import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { consultationNotificationEvents } from '../../db/schemas/consultation-notification-reads.schema.ts';
import { readPage } from '../admin/admin.validator.ts';
import { AuthError } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { listConsultationNotifications, markAllConsultationNotificationsRead, markConsultationNotificationRead } from './consultation-notification.repository.ts';
import { parse, readConsultationId } from './consultation.validator.ts';

const querySchema = z.strictObject({ page: z.string().optional(), limit: z.string().optional(), unread: z.literal('true').optional() });

export function createConsultationNotificationController(db: Database) {
  const list: AuthenticatedHandler = async (req, res) => {
    const { unread, ...page } = parse(querySchema, req.query);
    res.json(await listConsultationNotifications(db, res.locals.auth.userId, readPage(page), unread === 'true'));
  };
  const markRead: AuthenticatedHandler = async (req, res) => {
    const id = readConsultationId(req.params.id);
    const event = parse(z.enum(consultationNotificationEvents), req.params.event);
    if (!await markConsultationNotificationRead(db, res.locals.auth.userId, id, event)) {
      throw new AuthError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    res.status(204).end();
  };
  const markAllRead: AuthenticatedHandler = async (_req, res) => {
    await markAllConsultationNotificationsRead(db, res.locals.auth.userId);
    res.status(204).end();
  };
  return { list, markRead, markAllRead };
}
