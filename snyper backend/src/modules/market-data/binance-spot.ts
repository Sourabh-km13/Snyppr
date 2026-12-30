import { AuthError } from '../auth/auth.errors.ts';

const origin = 'https://data-api.binance.vision';
let blockedUntil = 0;

export async function fetchBinance(path: 'exchangeInfo' | 'klines' | 'aggTrades', params: Record<string, string>, signal?: AbortSignal) {
  if (Date.now() < blockedUntil) throw new AuthError(503, 'MARKET_UNAVAILABLE', 'Binance Spot is rate limited. Try again shortly.');
  const url = new URL('/api/v3/' + path, origin);
  url.search = new URLSearchParams(params).toString();
  const timeout = AbortSignal.timeout(4500);
  const response = await fetch(url, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
  if (response.status === 429 || response.status === 418) {
    const retrySeconds = Number(response.headers.get('Retry-After'));
    const wait = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : 60_000;
    blockedUntil = Math.max(blockedUntil, Date.now() + wait);
  }
  if (!response.ok) throw new AuthError(503, 'MARKET_UNAVAILABLE', 'Binance Spot is unavailable. Try again shortly.');
  return response.json() as Promise<unknown>;
}

export type MarketFetcher = typeof fetchBinance;
