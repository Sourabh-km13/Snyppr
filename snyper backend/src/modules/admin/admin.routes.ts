import express, { Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireAdmin, requireSession } from '../auth/auth.middleware.ts';
import { requireOrigin } from '../auth/csrf.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { createAdminController } from './admin.controller.ts';

export function createAdminRouter(db: Database, sessions: SessionService, allowedOrigins: readonly string[] = []) {
  const router = Router();
  const controller = createAdminController(db, sessions);
  router.use(noStore, requireSession(sessions), requireAdmin);
  router.get('/dashboard', controller.dashboard);
  router.get('/users', controller.users);
  router.get('/subscriptions', controller.subscriptions);
  router.get('/activity', controller.activity);
  router.get('/sessions', controller.listSessions);
  const csrf = requireOrigin(allowedOrigins);
  router.post('/sessions/revoke-others', csrf, controller.revokeOtherSessions);
  router.post('/sessions/:id/revoke', csrf, controller.revokeSession);
  router.post('/subscriptions/:id/revoke', express.json({ limit: '16kb' }), controller.revoke);
  return router;
}
