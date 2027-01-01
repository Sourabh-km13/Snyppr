import { parseCookie } from 'cookie';
import type { RequestHandler } from 'express';
import type { AuthenticatedHandler } from '../auth.middleware.ts';
import { readSignin } from '../auth.validator.ts';
import type { SessionService } from '../services/session.service.ts';
import { authCookie, browserMetadata, clientIp, writeSession } from '../utils/auth-http.util.ts';

export function createSessionController(sessions: SessionService, secureCookies: boolean) {
  const { name, options } = authCookie('refresh', secureCookies);
  const signIn: RequestHandler = async (req, res) => {
    const { email, password } = readSignin(req.body);
    const cookie = parseCookie(req.headers.cookie ?? '')[name];
    const result = await sessions.signIn(email, password, clientIp(req), cookie, browserMetadata(req.get('User-Agent')));
    res.json(writeSession(res, result, secureCookies));
  };
  const refresh: RequestHandler = async (req, res) => {
    const cookies = parseCookie(req.headers.cookie ?? '');
    const result = await sessions.refresh(cookies[name], req.get('X-Snyper-Refresh-Attempt'), req.get('X-Snyper-Expected-Session'));
    res.json(writeSession(res, result, secureCookies));
  };
  const logout: AuthenticatedHandler = async (req, res) => {
    if (await sessions.logout(res.locals.auth, parseCookie(req.headers.cookie ?? '')[name])) res.clearCookie(name, options);
    res.status(204).end();
  };
  const logoutAll: AuthenticatedHandler = async (req, res) => {
    if (await sessions.logoutAll(res.locals.auth, parseCookie(req.headers.cookie ?? '')[name])) res.clearCookie(name, options);
    res.status(204).end();
  };
  return { signIn, refresh, logout, logoutAll };
}
