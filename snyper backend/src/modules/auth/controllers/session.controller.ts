import { parseCookie } from 'cookie';
import type { RequestHandler, Response } from 'express';
import type { AuthenticatedHandler } from '../auth.middleware.ts';
import { readSignin } from '../auth.validator.ts';
import type { SessionService } from '../services/session.service.ts';
import { accessLifetimeSeconds } from '../utils/access-token.util.ts';
import { authCookie, clientIp } from '../utils/auth-http.util.ts';

export function createSessionController(sessions: SessionService, secureCookies: boolean) {
  const { name, options } = authCookie('refresh', secureCookies);
  function sendSession(res: Response, tokens: Awaited<ReturnType<SessionService['refresh']>>) {
    res.cookie(name, tokens.refreshToken, { ...options, maxAge: tokens.refreshMaxAge });
    res.json({ accessToken: tokens.accessToken, expiresIn: accessLifetimeSeconds });
  }
  const signIn: RequestHandler = async (req, res) => {
    const { email, password, enrollmentCode } = readSignin(req.body);
    const result = await sessions.signIn(email, password, clientIp(req), enrollmentCode);
    if ('adminChallenge' in result) {
      res.json(result);
      return;
    }
    sendSession(res, result);
  };
  const verifyAdmin: RequestHandler = async (req, res) => {
    sendSession(res, await sessions.completeAdminSignIn(req.body, clientIp(req)));
  };
  const refresh: RequestHandler = async (req, res) => {
    const cookies = parseCookie(req.headers.cookie ?? '');
    sendSession(res, await sessions.refresh(cookies[name]));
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
  return { signIn, verifyAdmin, refresh, logout, logoutAll };
}
