import { isIP } from 'node:net';

export const adminAbsoluteMs = 8 * 60 * 60_000;
export const adminIdleMs = 30 * 60_000;

export type AdminPolicy = { development: true } | { userId: string };

export function readAdminPolicy(env: NodeJS.ProcessEnv, origin: string, development: boolean): AdminPolicy | undefined {
  if (development) return { development: true };
  if (env.NODE_ENV !== 'production' || !env.ADMIN_ACCOUNT_ID?.trim()) return undefined;
  const userId = env.ADMIN_ACCOUNT_ID.trim().toLowerCase();
  const url = new URL(origin);
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(userId) || url.protocol !== 'https:' || isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new Error('Production admin access requires a valid ADMIN_ACCOUNT_ID and an HTTPS domain');
  }
  return { userId };
}
