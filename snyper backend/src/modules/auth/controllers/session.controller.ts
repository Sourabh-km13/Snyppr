import { parseCookie } from 'cookie';
import type { RequestHandler } from 'express';
import type { AuthenticatedHandler } from '../auth.middleware.ts';
import { readSignin } from '../auth.validator.ts';
import type { SessionService } from '../services/session.service.ts';
import { authCookie, clientIp, writeSession } from '../utils/auth-http.util.ts';

export function createSessionController(sessions: SessionService, secureCookies: boolean) {
  const { name, options } = authCookie('refresh', secureCookies);
  const signIn: RequestHandler = async (req, res) => {
    const { email, password } = readSignin(req.body);
    const result = await sessions.signIn(email, password, clientIp(req));
    res.json(writeSession(res, result, secureCookies));
  };
  const refresh: RequestHandler = async (req, res) => {
    const cookies = parseCookie(req.headers.cookie ?? '');
    res.json(writeSession(res, await sessions.refresh(cookies[name]), secureCookies));
  };
  const logout: AuthenticatedHandler = async (_req, res) => {
    await sessions.logout(res.locals.auth);
    res.clearCookie(name, options);
    res.status(204).end();
  };
  const logoutAll: AuthenticatedHandler = async (_req, res) => {
    await sessions.logoutAll(res.locals.auth);
    res.clearCookie(name, options);
    res.status(204).end();
  };
  return { signIn, refresh, logout, logoutAll };
}
