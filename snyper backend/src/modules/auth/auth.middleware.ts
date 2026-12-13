import type { Request, RequestHandler } from 'express';
import { forbidden, invalidSession } from './auth.errors.ts';
import type { SessionService } from './services/session.service.ts';

export type AuthLocals = { auth: Awaited<ReturnType<SessionService['authenticate']>> };
export type AuthenticatedHandler = RequestHandler<Request['params'], unknown, unknown, unknown, AuthLocals>;

export function requireSession(sessions: SessionService): AuthenticatedHandler {
  return async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
    res.locals.auth = await sessions.authenticate(token, !['GET', 'HEAD', 'OPTIONS'].includes(req.method));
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
