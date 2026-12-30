import type { Database } from '../../db/client.ts';
import { invalidSession } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { readCredits } from '../credits/credit.service.ts';
import { findActiveAccount } from './users.repository.ts';

export function createUsersController(db: Database) {
  const me: AuthenticatedHandler = async (_req, res) => {
    const account = await findActiveAccount(db, res.locals.auth.userId);
    if (!account) throw invalidSession();
    const { adminAccess, developmentAdmin } = res.locals.auth;
    res.json(adminAccess ? { ...account, adminAccess, developmentAdmin } : account);
  };
  const credits: AuthenticatedHandler = async (_req, res) => {
    res.json(await readCredits(db, res.locals.auth.userId));
  };
  return { me, credits };
}
