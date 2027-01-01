import type { Database } from '../../db/client.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { sessionFeatureAccess } from './entitlement.repository.ts';

export function requireFeature(db: Database, featureKey: string, { allowAdminOverride = true } = {}): AuthenticatedHandler {
  return async (_req, res, next) => {
    const auth = res.locals.auth;
    if (!auth) throw invalidSession();
    if (!await sessionFeatureAccess(db, auth.plan, featureKey, auth.adminAccess && allowAdminOverride)) {
      throw new AuthError(403, 'FEATURE_FORBIDDEN', 'You do not have access to this feature.');
    }
    next();
  };
}
