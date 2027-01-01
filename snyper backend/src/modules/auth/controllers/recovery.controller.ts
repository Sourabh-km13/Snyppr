import { parseCookie } from 'cookie';
import type { Request, RequestHandler, Response } from 'express';
import type { AuthenticatedHandler } from '../auth.middleware.ts';
import { readOtp, readRecoveryPassword, readResetCode, readResetPassword } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import { recoveryGrantLifetimeMs } from '../services/recovery.service.ts';
import { authCookie, clientIp, requestCode } from '../utils/auth-http.util.ts';
import type { GetOtpFeedback } from '../utils/auth-http.util.ts';
import type { SessionIdentity } from '../utils/access-token.util.ts';
import { changedSession } from '../auth.errors.ts';

export function createRecoveryController(auth: AuthService, secureCookies: boolean, getOtpFeedback: GetOtpFeedback) {
  const { name, options } = authCookie('recovery', secureCookies);
  const refresh = authCookie('refresh', secureCookies);

  async function verify(ip: string, res: Response, email: string, code: string, detailed: boolean, userId?: string) {
    const token = await auth.verifyRecoveryCode(email, code, ip, detailed, userId);
    res.cookie(name, token, { ...options, maxAge: recoveryGrantLifetimeMs });
  }

  async function complete(req: Pick<Request, 'headers'>, res: Response, email: string, password: string, identity?: SessionIdentity) {
    const cookies = parseCookie(req.headers.cookie ?? '');
    const result = await auth.completeRecovery(cookies[name], email, password, identity?.userId, identity, cookies[refresh.name]);
    res.clearCookie(name, options);
    return result;
  }

  const verifyRecovery: RequestHandler = async (req, res) => {
    const { email, code } = readOtp(req.body);
    await verify(clientIp(req), res, email, code, getOtpFeedback(req) === 'detailed');
    res.status(204).end();
  };
  const completeRecovery: RequestHandler = async (req, res) => {
    const { email, password } = readRecoveryPassword(req.body);
    await complete(req, res, email, password);
    res.status(204).end();
  };

  const requestReset: AuthenticatedHandler = async (req, res) => {
    const { email, userId } = res.locals.auth;
    await auth.requestCode('PASSWORD_RESET', email, clientIp(req), 'detailed', userId);
    res.clearCookie(name, options);
    res.status(204).end();
  };
  const verifyReset: AuthenticatedHandler = async (req, res) => {
    const { email, userId } = res.locals.auth;
    await verify(clientIp(req), res, email, readResetCode(req.body), true, userId);
    res.status(204).end();
  };
  const completeReset: AuthenticatedHandler = async (req, res) => {
    const { email, sessionId } = res.locals.auth;
    const expected = req.get('X-Snyper-Expected-Session');
    if (expected && expected !== sessionId) throw changedSession();
    const { clearRefresh } = await complete(req, res, email, readResetPassword(req.body), res.locals.auth);
    if (clearRefresh) res.clearCookie(refresh.name, refresh.options);
    res.status(204).end();
  };
  return {
    requestRecovery: requestCode(auth, 'PASSWORD_RESET', getOtpFeedback), verifyRecovery, completeRecovery,
    requestReset, verifyReset, completeReset,
  };
}
