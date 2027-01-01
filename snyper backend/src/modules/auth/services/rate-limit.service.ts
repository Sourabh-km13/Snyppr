import type { Transaction } from '../../../db/client.ts';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { AuthError } from '../auth.errors.ts';
import { listRateEvents, lockRateScope } from '../repositories/rate-limit.repository.ts';
import type { RateKind, RateScope } from '../repositories/rate-limit.repository.ts';
import { scopeHash } from '../utils/credential.util.ts';

export const otpWindowMs = 60 * 60 * 1_000;

export function lockOtpScope(tx: Transaction, secret: Buffer, purpose: OtpPurpose, email: string, ip: string) {
  return lockRateScope(tx, { emailKey: scopeHash(secret, purpose, email), ipKey: scopeHash(secret, 'ip', ip) });
}

export function lockSigninScope(tx: Transaction, secret: Buffer, email: string, ip: string) {
  return lockRateScope(tx, {
    emailKey: scopeHash(secret, 'signin-email', email),
    legacyEmailKey: scopeHash(secret, 'signin-email-ip', JSON.stringify([email, ip])),
    ipKey: scopeHash(secret, 'signin-ip', ip),
  });
}

export function lockAdminSigninScope(tx: Transaction, secret: Buffer, userId: string, ip: string) {
  return lockRateScope(tx, {
    emailKey: scopeHash(secret, 'admin-signin-account', userId),
    ipKey: scopeHash(secret, 'admin-signin-ip', ip),
  });
}

async function checkLimit(tx: Transaction, scope: RateScope, kind: RateKind, now: Date, options: {
  emailCap: number; ipCap: number; cooldownMs?: number; errorCode: string;
}) {
  const since = new Date(now.getTime() - otpWindowMs);
  const rows = await listRateEvents(tx, scope, kind, since);

  const emailEvents = rows.filter((row) => row.scopeKey === scope.emailKey || row.scopeKey === scope.legacyEmailKey);
  const ipEvents = rows.filter((row) => row.scopeKey === scope.ipKey);
  const nextEmail = emailEvents.at(-options.emailCap);
  const nextIp = ipEvents.at(-options.ipCap);
  const lastEvent = emailEvents.at(-1)?.occurredAt.getTime();
  const retryAt = Math.max(
    nextEmail ? nextEmail.occurredAt.getTime() + otpWindowMs : 0,
    nextIp ? nextIp.occurredAt.getTime() + otpWindowMs : 0,
    options.cooldownMs && lastEvent !== undefined ? lastEvent + options.cooldownMs : 0,
  );
  if (retryAt > now.getTime()) {
    throw new AuthError(429, options.errorCode, 'Too many requests. Try again later.', Math.ceil((retryAt - now.getTime()) / 1_000));
  }
}

export function checkOtpLimit(tx: Transaction, scope: RateScope, kind: RateKind, now: Date) {
  const limits = kind === 'SEND' ? { emailCap: 5, ipCap: 30, cooldownMs: 60_000 } : { emailCap: 10, ipCap: 100 };
  return checkLimit(tx, scope, kind, now, { ...limits, errorCode: 'OTP_RATE_LIMIT' });
}

export function checkSigninLimit(tx: Transaction, scope: RateScope, now: Date) {
  return checkLimit(tx, scope, 'FAILURE', now, { emailCap: 10, ipCap: 100, errorCode: 'SIGNIN_RATE_LIMIT' });
}

