import { AuthError } from '../../modules/auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../../modules/auth/auth.middleware.ts';

export function limitUserRequests(limit: number, code: string, message: string): AuthenticatedHandler {
  const counts = new Map<string, number>();
  let minute = -1;
  return (_req, res, next) => {
    const now = Date.now();
    const current = Math.floor(now / 60_000);
    if (current !== minute) {
      counts.clear();
      minute = current;
    }
    const userId = res.locals.auth.userId;
    const count = counts.get(userId) ?? 0;
    if (count >= limit || (!count && counts.size >= 20_000)) {
      throw new AuthError(429, code, message, Math.ceil(((minute + 1) * 60_000 - now) / 1000));
    }
    counts.set(userId, count + 1);
    next();
  };
}
