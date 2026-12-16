import { Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireSession } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { requireFeature } from '../entitlements/entitlement.middleware.ts';
import type { NewsFeed } from './news.catalogue.ts';
import { createNewsController } from './news.controller.ts';

export function createNewsRouter(db: Database, sessions: SessionService, feeds: NewsFeed[]) {
  const router = Router();
  router.use(noStore, requireSession(sessions), requireFeature(db, 'market_news'));
  router.get('/', createNewsController(db, feeds));
  return router;
}
