import { parseCookie } from 'cookie';
import type { RequestHandler } from 'express';
import { readOtp, readSignup } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import { signupGrantLifetimeMs } from '../services/signup.service.ts';
import { authCookie, clientIp, requestCode, writeSession } from '../utils/auth-http.util.ts';
import type { GetOtpFeedback } from '../utils/auth-http.util.ts';

export function createSignupController(auth: AuthService, secureCookies: boolean, getOtpFeedback: GetOtpFeedback) {
  const { name, options } = authCookie('signup', secureCookies);
  const refresh = authCookie('refresh', secureCookies);
  const verifyEmail: RequestHandler = async (req, res) => {
    const { email, code } = readOtp(req.body);
    const grant = await auth.verifyEmail(email, code, clientIp(req), getOtpFeedback(req) === 'detailed');
    res.cookie(name, grant, { ...options, maxAge: signupGrantLifetimeMs });
    res.status(204).end();
  };
  const completeSignup: RequestHandler = async (req, res) => {
    const cookies = parseCookie(req.headers.cookie ?? '');
    const { id, tokens } = await auth.completeSignup(cookies[name], readSignup(req.body), cookies[refresh.name]);
    res.clearCookie(name, options);
    res.status(201).json({ id, ...writeSession(res, tokens, secureCookies) });
  };
  return { requestSignup: requestCode(auth, 'SIGNUP', getOtpFeedback), verifyEmail, completeSignup };
}
