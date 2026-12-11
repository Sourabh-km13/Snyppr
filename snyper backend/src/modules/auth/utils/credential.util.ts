import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';

const passwordOptions = { memoryCost: 19 * 1024, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, passwordOptions);
}

export function checkPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

export function generateCode(): string {
  return randomInt(1_000_000).toString().padStart(6, '0');
}

export function otpHash(secret: Buffer, purpose: OtpPurpose, email: string, id: string, code: string): string {
  return createHmac('sha256', secret).update(JSON.stringify(['otp', purpose, email, id, code])).digest('hex');
}

export function matchesCode(hash: string, candidate: string): boolean {
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

export function scopeHash(secret: Buffer, scope: string, identifier: string): string {
  return createHmac('sha256', secret).update(JSON.stringify(['rate', scope, identifier])).digest('hex');
}

export function createOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function opaqueTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isOpaqueToken(token: string | undefined): token is string {
  return token !== undefined && /^[A-Za-z0-9_-]{43}$/.test(token);
}
