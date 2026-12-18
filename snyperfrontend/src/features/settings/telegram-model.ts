import { z } from 'zod';

export const telegramStatus = z.object({
  available: z.boolean(), eligible: z.boolean(), linked: z.boolean(),
  state: z.enum(['disconnected', 'pending', 'linked', 'blocked', 'reverify']),
  enabled: z.boolean(), effective: z.boolean(),
  reason: z.enum(['disabled', 'paused', 'unavailable', 'blocked', 'reverify']).nullable(),
  context: z.string().length(64).regex(/^[a-f0-9]+$/),
});

export const telegramChallenge = z.object({
  challengeId: z.uuid(),
  expiresAt: z.iso.datetime(),
  startUrl: z.url().refine(value => {
    const url = new URL(value);
    const start = url.searchParams.get('start') ?? '';
    return url.origin === 'https://t.me' && !url.username && !url.password && !url.hash
      && /^\/[A-Za-z][A-Za-z0-9_]{1,28}bot$/i.test(url.pathname)
      && url.searchParams.size === 1 && start.length === 46 && /^v1_[A-Za-z0-9_-]{43}$/.test(start);
  }),
});

export type TelegramChallenge = z.infer<typeof telegramChallenge>;

export function telegramCode(input: string) {
  return input.replace(/\D/g, '').slice(0, 8);
}

// Used only to scope browser requests and local state. The API validates the actual token.
export function telegramSession(token: string | null, userId: string | undefined) {
  if (!token || !userId) return;
  try {
    const [, payload] = token.split('.');
    if (!payload) return;
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; sid?: unknown };
    if (claims.sub === userId && typeof claims.sid === 'string') return claims.sid;
  } catch {
    return;
  }
}

export function isTelegramChartLink(params: URLSearchParams) {
  return params.get('source') === 'telegram' && /^[A-Z0-9]{2,15}USDT$/.test(params.get('pair') ?? '');
}
