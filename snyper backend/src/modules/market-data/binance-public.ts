import { AuthError } from '../auth/auth.errors.ts';

export type MarketFetcher = (path: 'exchangeInfo' | 'klines' | 'aggTrades', params: Record<string, string>, signal?: AbortSignal) => Promise<unknown>;

function createMarketFetcher(base: string, venue: string): MarketFetcher {
  let blockedUntil = 0;
  return async (path, params, signal) => {
    if (Date.now() < blockedUntil) throw new AuthError(503, 'MARKET_UNAVAILABLE', `${venue} is rate limited. Try again shortly.`);
    const url = new URL(path, base);
    url.search = new URLSearchParams(params).toString();
    const timeout = AbortSignal.timeout(4500);
    const response = await fetch(url, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    if (response.status === 429 || response.status === 418) {
      const retrySeconds = Number(response.headers.get('Retry-After'));
      const wait = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : 60_000;
      blockedUntil = Math.max(blockedUntil, Date.now() + wait);
    }
    if (!response.ok) throw new AuthError(503, 'MARKET_UNAVAILABLE', `${venue} is unavailable. Try again shortly.`);
    return response.json() as Promise<unknown>;
  };
}

export const fetchBinanceSpot = createMarketFetcher('https://data-api.binance.vision/api/v3/', 'Binance Spot');
export const fetchBinanceFutures = createMarketFetcher('https://fapi.binance.com/fapi/v1/', 'Binance Futures');
