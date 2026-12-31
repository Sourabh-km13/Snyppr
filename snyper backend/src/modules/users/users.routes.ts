import { Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireSession } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { createUsersController } from './users.controller.ts';

export function createUsersRouter(db: Database, sessions: SessionService) {
  const router = Router();
  const controller = createUsersController(db);
  router.use(noStore);
  router.get('/me', requireSession(sessions), controller.me);
  router.get('/credits', requireSession(sessions), controller.credits);
  return router;
}
