import { isEmail } from '../email/email.validator.ts';
import { AuthError } from './auth.errors.ts';

function invalid(message: string): never {
  throw new AuthError(400, 'INVALID_INPUT', message);
}

function fields<Key extends string>(body: unknown, keys: readonly Key[]): Record<Key, string> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)
    || Object.keys(body).length !== keys.length
    || keys.some((key) => !Object.hasOwn(body, key) || typeof (body as Record<string, unknown>)[key] !== 'string')) {
    invalid('The request body contains missing or unexpected fields.');
  }
  return body as Record<Key, string>;
}

function emailAddress(value: string): string {
  const email = value.trim().toLowerCase();
  if (!isEmail(email)) invalid('Enter a valid email address.');
  return email;
}

function verificationCode(code: string): string {
  if (!/^[0-9]{6}$/.test(code)) invalid('Enter a six-digit code.');
  return code;
}

function newPassword(password: string): string {
  const groups = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((group) => group.test(password));
  if (password.length < 8 || password.length > 256 || groups.length < 2) {
    invalid('Use 8 to 256 characters with at least two character groups: uppercase, lowercase, digits, or other characters.');
  }
  return password;
}

export function readEmail(body: unknown): string {
  return emailAddress(fields(body, ['email']).email);
}

export function readSignin(body: unknown) {
  const { email, password, enrollmentCode }: { email: string; password: string; enrollmentCode?: string } =
    body && typeof body === 'object' && Object.hasOwn(body, 'enrollmentCode')
      ? fields(body, ['email', 'password', 'enrollmentCode'])
      : fields(body, ['email', 'password']);
  if (!password || password.length > 256) invalid('Enter a password of up to 256 characters.');
  if (enrollmentCode !== undefined && !/^[A-Za-z0-9_-]{43}$/.test(enrollmentCode)) invalid('Enter a valid enrollment code.');
  return { email: emailAddress(email), password, enrollmentCode };
}

export function readOtp(body: unknown) {
  const input = fields(body, ['email', 'code']);
  return { email: emailAddress(input.email), code: verificationCode(input.code) };
}

export function readSignup(body: unknown) {
  const input = fields(body, ['fullName', 'phone', 'password']);
  const fullName = input.fullName.trim();
  if (!fullName || fullName.length > 120 || fullName.includes('\0')) invalid('Enter a valid full name.');
  if (!/^[0-9]{10}$/.test(input.phone)) invalid('Enter a 10-digit Indian mobile number.');
  return { fullName, phone: '+91' + input.phone, password: newPassword(input.password) };
}

export function readReset(body: unknown) {
  const input = fields(body, ['email', 'code', 'newPassword']);
  return {
    email: emailAddress(input.email),
    code: verificationCode(input.code),
    password: newPassword(input.newPassword),
  };
}
