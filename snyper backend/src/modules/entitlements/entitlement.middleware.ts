import type { Database } from '../../db/client.ts';
import { forbidden, invalidSession } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { findFeatureAccess } from './entitlement.repository.ts';

export function requireFeature(db: Database, featureKey: string, { allowAdminOverride = true } = {}): AuthenticatedHandler {
  return async (_req, res, next) => {
    const auth = res.locals.auth;
    if (!auth) throw invalidSession();
    if (!await findFeatureAccess(db, auth.userId, featureKey, allowAdminOverride)) throw forbidden();
    next();
  };
}
