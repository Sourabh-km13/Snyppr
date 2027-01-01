import { setTimeout as delay } from 'node:timers/promises';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { readEmail } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import type { OtpRequestFeedback } from '../services/otp.service.ts';
import type { SessionService } from '../services/session.service.ts';
import { accessLifetimeSeconds } from './access-token.util.ts';

export function clientIp(req: Pick<Request, 'ip' | 'socket'>) {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function authCookie(purpose: 'signup' | 'recovery' | 'refresh', secure: boolean) {
  const name = `${secure ? '__Host-' : ''}snyper_${purpose}`;
  const options: CookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  return { name, options };
}

export function writeSession(res: Response, tokens: Awaited<ReturnType<SessionService['refresh']>>, secure: boolean) {
  const { name, options } = authCookie('refresh', secure);
  if (tokens.refreshToken) res.cookie(name, tokens.refreshToken, { ...options, maxAge: tokens.refreshMaxAge });
  return { accessToken: tokens.accessToken, expiresIn: accessLifetimeSeconds };
}

export function browserMetadata(header: string | undefined) {
  const agent = header?.slice(0, 512) ?? '';
  const browser = /Edg(?:A|iOS)?\//.test(agent) ? 'Edge' : /OPR\/|Opera/.test(agent) ? 'Opera'
    : /Firefox\/|FxiOS\//.test(agent) ? 'Firefox' : /Chrome\/|CriOS\//.test(agent) ? 'Chrome'
      : /Safari\//.test(agent) ? 'Safari' : undefined;
  const os = /iPhone|iPad|iPod/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows'
    : /CrOS/.test(agent) ? 'ChromeOS' : /Macintosh|Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : undefined;
  return { browser, os };
}

export type GetOtpFeedback = (req: Request) => OtpRequestFeedback;

export function requestCode(auth: AuthService, purpose: OtpPurpose, getOtpFeedback: GetOtpFeedback): RequestHandler {
  return async (req, res) => {
    const email = readEmail(req.body);
    const started = performance.now();
    const delivery = await auth.requestCode(purpose, email, clientIp(req), getOtpFeedback(req));
    if (delivery === 'sent') {
      res.status(200).json({
        delivery,
        message: purpose === 'SIGNUP' ? 'Verification code sent.' : 'Reset code sent.',
      });
      return;
    }
    // Pad normal responses so inexpensive database branches are harder to distinguish.
    await delay(Math.max(0, 200 - (performance.now() - started)));
    res.status(202).json({ message: 'If the address is eligible, a verification code will be sent.' });
  };
}
