import { isEmail } from '../email/email.validator.ts';

export function readAuthConfig(env: NodeJS.ProcessEnv) {
  let origin: URL;
  try {
    origin = new URL(env.APP_ORIGIN ?? '');
  } catch {
    throw new Error('APP_ORIGIN must be the exact public origin');
  }
  const localHttp = env.NODE_ENV !== 'production' && origin.protocol === 'http:'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  if (origin.origin !== env.APP_ORIGIN || (origin.protocol !== 'https:' && !localHttp)) {
    throw new Error('APP_ORIGIN must be an exact HTTPS origin or local HTTP origin in development');
  }
  const allowedOrigins = [origin.origin];
  if (env.NODE_ENV === 'development' && localHttp && ['localhost', '127.0.0.1'].includes(origin.hostname)) {
    const alias = new URL(origin);
    alias.hostname = origin.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    allowedOrigins.push(alias.origin);
  }

  const secret = env.OTP_HMAC_SECRET ?? '';
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error('OTP_HMAC_SECRET must contain 64 hexadecimal characters');
  const accessSecret = env.ACCESS_TOKEN_SECRET ?? '';
  if (!/^[a-f0-9]{64}$/i.test(accessSecret)) throw new Error('ACCESS_TOKEN_SECRET must contain 64 hexadecimal characters');
  if (accessSecret.toLowerCase() === secret.toLowerCase()) throw new Error('ACCESS_TOKEN_SECRET must differ from OTP_HMAC_SECRET');

  const emailFrom = env.AUTH_EMAIL_FROM?.trim() ?? '';
  if (!isEmail(emailFrom)) throw new Error('AUTH_EMAIL_FROM must be a sender email address');
  const resendApiKey = env.RESEND_API_KEY?.trim();
  if (!resendApiKey) throw new Error('RESEND_API_KEY is required');

  return {
    origin: origin.origin,
    allowedOrigins,
    secureCookies: origin.protocol === 'https:',
    otpSecret: Buffer.from(secret, 'hex'),
    accessSecret: Buffer.from(accessSecret, 'hex'),
    emailFrom,
    resendApiKey,
  };
}
