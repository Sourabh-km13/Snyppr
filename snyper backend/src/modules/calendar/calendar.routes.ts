import { Router } from 'express';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireSession } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { requireFeature } from '../entitlements/entitlement.middleware.ts';
import { createCalendarController, createMarketEventsController } from './calendar.controller.ts';
import type { Source } from './catalogue.ts';

export function createCalendarRouter(db: Database, sessions: SessionService, sources: Source[], marketEvents = false) {
  const router = Router();
  const read = createCalendarController(db, sources);
  router.use(noStore, requireSession(sessions), requireFeature(db, 'economic_calendar'));
  router.get('/events', read);
  router.get('/events/:id', read);
  if (marketEvents) router.get('/market-events', createMarketEventsController(db, sources));
  return router;
}
