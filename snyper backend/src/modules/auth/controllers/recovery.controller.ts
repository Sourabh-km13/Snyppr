import { parseCookie } from 'cookie';
import type { RequestHandler } from 'express';
import { readOtp, readRecoveryPassword } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import { recoveryGrantLifetimeMs } from '../services/recovery.service.ts';
import { authCookie, clientIp, requestCode } from '../utils/auth-http.util.ts';
import type { ShowOtpDetails } from '../utils/auth-http.util.ts';

export function createRecoveryController(auth: AuthService, secureCookies: boolean, showOtpDetails: ShowOtpDetails) {
  const { name, options } = authCookie('recovery', secureCookies);
  const verifyRecovery: RequestHandler = async (req, res) => {
    const { email, code } = readOtp(req.body);
    const token = await auth.verifyRecoveryCode(email, code, clientIp(req), showOtpDetails(req));
    res.cookie(name, token, { ...options, maxAge: recoveryGrantLifetimeMs });
    res.status(204).end();
  };
  const completeRecovery: RequestHandler = async (req, res) => {
    const cookies = parseCookie(req.headers.cookie ?? '');
    const { email, password } = readRecoveryPassword(req.body);
    await auth.completeRecovery(cookies[name], email, password);
    res.clearCookie(name, options);
    res.status(204).end();
  };
  return { requestRecovery: requestCode(auth, 'PASSWORD_RESET', showOtpDetails), verifyRecovery, completeRecovery };
}
