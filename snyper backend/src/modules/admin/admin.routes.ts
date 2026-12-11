import express, { Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireRole, requireSession } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { createAdminController } from './admin.controller.ts';

export function createAdminRouter(db: Database, sessions: SessionService) {
  const router = Router();
  const controller = createAdminController(db);
  router.use(noStore, requireSession(sessions), requireRole('ADMIN'));
  router.get('/dashboard', controller.dashboard);
  router.get('/users', controller.users);
  router.get('/subscriptions', controller.subscriptions);
  router.get('/activity', controller.activity);
  router.post('/subscriptions/:id/revoke', express.json({ limit: '16kb' }), controller.revoke);
  return router;
}
