import { fail, units } from './setup-terms.ts';
import { trackingFreshnessMs } from './setup-freshness.ts';

const binance = 'https://data-api.binance.vision';
const tickCache = new Map<string, { tickSize: string; expiresAt: number }>();
const tickPending = new Map<string, Promise<string>>();
let blockedUntil = 0;
export type BinanceTrade = { a: number; p: string; T: number };
export { trackingFreshnessMs };
export type MarketFetcher = typeof fetchBinance;

export function validTrade(value: unknown, nowMs = Date.now()): value is BinanceTrade {
  const trade = value as BinanceTrade | null;
  return !!trade && Number.isSafeInteger(trade.a) && trade.a >= 0 && Number.isSafeInteger(trade.T)
    && trade.T > 0 && trade.T <= nowMs + 5000 && typeof trade.p === 'string'
    && /^\d+(\.\d{1,8})?$/.test(trade.p) && units(trade.p) > 0n;
}

export function freshTrade(trade: unknown, nowMs: number): trade is BinanceTrade {
  return validTrade(trade, nowMs) && nowMs - trade.T <= trackingFreshnessMs;
}

export async function fetchBinance(path: 'exchangeInfo' | 'klines' | 'aggTrades', params: Record<string, string>, signal?: AbortSignal) {
  if (Date.now() < blockedUntil) throw fail(503, 'MARKET_UNAVAILABLE', 'Binance Spot is rate limited. Try again shortly.');
  const url = new URL('/api/v3/' + path, binance);
  url.search = new URLSearchParams(params).toString();
  const timeout = AbortSignal.timeout(4500);
  const response = await fetch(url, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
  if (response.status === 429 || response.status === 418) {
    const retrySeconds = Number(response.headers.get('Retry-After'));
    const wait = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : 60_000;
    blockedUntil = Math.max(blockedUntil, Date.now() + wait);
  }
  if (!response.ok) throw fail(503, 'MARKET_UNAVAILABLE', 'Binance Spot is unavailable. Try again shortly.');
  return response.json() as Promise<unknown>;
}

export async function readLatestMarketTrade(symbol: string, market: MarketFetcher = fetchBinance, now = Date.now) {
  const unavailable = () => fail(503, 'MARKET_UNAVAILABLE', 'Could not confirm a current Binance Spot price for this pair. Try again.');
  const data = await market('aggTrades', { symbol, limit: '1' }).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'MARKET_UNAVAILABLE') throw error;
    throw unavailable();
  });
  const trade = Array.isArray(data) ? data[0] : undefined;
  const observedAt = now();
  if (!freshTrade(trade, observedAt)) {
    throw unavailable();
  }
  return trade;
}

export async function readMarketTick(symbol: string): Promise<string> {
  const cached = tickCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) return cached.tickSize;
  const pending = tickPending.get(symbol);
  if (pending) return pending;
  const work = fetchBinance('exchangeInfo', { symbol }).then(raw => {
    const [instrument] = (raw as { symbols?: Array<{
      symbol: string; status: string; isSpotTradingAllowed: boolean; filters?: Array<{ filterType: string; tickSize?: string }>;
    }> } | null)?.symbols ?? [];
    const tick = instrument?.filters?.find(filter => filter.filterType === 'PRICE_FILTER')?.tickSize;
    if (instrument?.symbol !== symbol || instrument.status !== 'TRADING' || !instrument.isSpotTradingAllowed
      || !tick || !/^\d+(\.\d{1,8})?$/.test(tick) || units(tick) <= 0n) {
      throw fail(503, 'MARKET_UNAVAILABLE', 'Binance Spot did not provide valid price precision for this pair.');
    }
    tickCache.set(symbol, { tickSize: tick, expiresAt: Date.now() + 15 * 60_000 });
    return tick;
  }).catch(error => {
    if (error instanceof Error && 'code' in error && error.code === 'MARKET_UNAVAILABLE') throw error;
    throw fail(503, 'MARKET_UNAVAILABLE', 'Could not verify this pair’s price precision. Try again.');
  }).finally(() => tickPending.delete(symbol));
  tickPending.set(symbol, work);
  return work;
}
