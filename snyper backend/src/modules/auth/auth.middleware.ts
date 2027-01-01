import type { Request, RequestHandler } from 'express';
import { forbidden, invalidSession } from './auth.errors.ts';
import type { SessionService } from './services/session.service.ts';

export type AuthLocals = { auth: Awaited<ReturnType<SessionService['authenticate']>> };
export type AuthenticatedHandler = RequestHandler<Request['params'], unknown, unknown, unknown, AuthLocals>;

export function requireSession(sessions: SessionService): AuthenticatedHandler {
  return async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
    const trackActivity = req.method === 'GET' && ['/dashboard', '/users', '/subscriptions', '/activity'].includes(req.path);
    res.locals.auth = await sessions.authenticate(token, trackActivity);
    next();
  };
}

export function requireRole(role: 'USER' | 'ADMIN'): AuthenticatedHandler {
  return (_req, res, next) => {
    if (!res.locals.auth) throw invalidSession();
    if (res.locals.auth.role !== role) throw forbidden();
    next();
  };
}

export const requireAdmin: AuthenticatedHandler = (_req, res, next) => {
  if (!res.locals.auth) throw invalidSession();
  if (res.locals.auth.role !== 'ADMIN' || !res.locals.auth.adminAccess) throw forbidden();
  next();
};
