import { setTimeout as delay } from 'node:timers/promises';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { readEmail } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import type { SessionService } from '../services/session.service.ts';
import { accessLifetimeSeconds } from './access-token.util.ts';

export function clientIp(req: Request) {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function authCookie(purpose: 'signup' | 'refresh', secure: boolean) {
  const name = `${secure ? '__Host-' : ''}snyper_${purpose}`;
  const options: CookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  return { name, options };
}

export function writeSession(res: Response, tokens: Awaited<ReturnType<SessionService['refresh']>>, secure: boolean) {
  const { name, options } = authCookie('refresh', secure);
  res.cookie(name, tokens.refreshToken, { ...options, maxAge: tokens.refreshMaxAge });
  return { accessToken: tokens.accessToken, expiresIn: accessLifetimeSeconds };
}

export function requestCode(auth: AuthService, purpose: OtpPurpose): RequestHandler {
  return async (req, res) => {
    const email = readEmail(req.body);
    const started = performance.now();
    await auth.requestCode(purpose, email, clientIp(req));
    // Pad normal responses so inexpensive database branches are harder to distinguish.
    await delay(Math.max(0, 200 - (performance.now() - started)));
    res.status(202).json({ message: 'If the address is eligible, a verification code will be sent.' });
  };
}
