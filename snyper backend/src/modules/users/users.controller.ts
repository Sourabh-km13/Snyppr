import type { Database } from '../../db/client.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import { readCredits } from '../credits/credit.service.ts';

export function createUsersController(db: Database) {
  const me: AuthenticatedHandler = async (_req, res) => {
    const { userId: id, email, fullName, phone, role, plan, adminAccess, developmentAdmin } = res.locals.auth;
    const account = { id, email, fullName, phone, role, plan };
    res.json(adminAccess ? { ...account, adminAccess, developmentAdmin } : account);
  };
  const credits: AuthenticatedHandler = async (_req, res) => {
    res.json(await readCredits(db, res.locals.auth.userId));
  };
  return { me, credits };
}
