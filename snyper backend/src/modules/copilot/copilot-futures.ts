import { z } from 'zod';
import type { ReplyLanguage } from './copilot-conversation.ts';
import type { MarketRequest } from './copilot-market.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const origin = 'https://fapi.binance.com';
const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/).transform(Number).pipe(z.number().finite());
const markSchema = z.object({ symbol: z.string(), time: z.number().int(), markPrice: decimal.pipe(z.number().positive()),
  indexPrice: decimal.pipe(z.number().positive()), lastFundingRate: decimal.pipe(z.number().min(-1).max(1)) });
const interestSchema = z.object({ symbol: z.string(), time: z.number().int(), openInterest: decimal.pipe(z.number().nonnegative()) });
const marketRequest = /\b(?:futures?|perps?|perpetuals?)\b/iu;
const countRequest = /\b(?:funding|open interest|mark price|index price|futures (?:ka )?price|perps? (?:ka )?price|futures quote)\b/iu;
export const asksForFuturesMarket = (text: string) => marketRequest.test(text) && countRequest.test(text)
  && !/\b(?:what (?:is|does)|define|meaning|matlab|samjha|kaise kaam|options?|inverse|coin[- ]m|bybit|okx|kraken|coinbase|kucoin|bitget)\b/i.test(text);
export const asksForInterest = (text: string) => /\bopen interest\b/iu.test(text);

export type FuturesObservation = { mark?: z.infer<typeof markSchema>; interest?: z.infer<typeof interestSchema> };

export function createFuturesReader(fetcher: typeof fetch = fetch, now = Date.now) {
  const cache = new Map<string, { data: unknown; until: number }>();
  let blockedUntil = 0;

  async function read<T extends z.ZodType>(path: string, schema: T, symbol: string, signal: AbortSignal): Promise<z.output<T> | undefined> {
    signal.throwIfAborted();
    const key = `${path}:${symbol}`;
    const prior = cache.get(key);
    const time = now();
    if (prior && prior.until > time) return schema.parse(prior.data);
    if (blockedUntil > time) return undefined;
    try {
      const url = new URL(path, origin);
      url.searchParams.set('symbol', symbol);
      const response = await fetcher(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(4_500)]) });
      if (response.status === 429 || response.status === 418) {
        const retrySeconds = Number(response.headers.get('Retry-After'));
        blockedUntil = Math.max(blockedUntil, now() + (Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : 60_000));
      }
      if (!response.ok) return undefined;
      const raw: unknown = await response.json();
      const parsed = schema.safeParse(raw);
      if (!parsed.success) return undefined;
      const data = parsed.data as { symbol: string; time: number };
      const age = now() - data.time;
      if (data.symbol !== symbol || age < -5_000 || age > 60_000) return undefined;
      cache.set(key, { data: raw, until: Math.min(now() + 8_000, data.time + 60_000) });
      return parsed.data;
    } catch (error) {
      if (signal.aborted) throw error;
      return undefined;
    }
  }

  return async (request: MarketRequest, includeInterest: boolean, signal: AbortSignal): Promise<FuturesObservation | null> => {
    const symbol = request.asset + 'USDT';
    const [mark, interest] = await Promise.all([
      read('/fapi/v1/premiumIndex', markSchema, symbol, signal),
      includeInterest ? read('/fapi/v1/openInterest', interestSchema, symbol, signal) : undefined,
    ]);
    return mark || interest ? { mark, interest } : null;
  };
}

export function futuresBlock(pair: MarketRequest, data: FuturesObservation, language: ReplyLanguage, explainTerms = true): ReplyBlock {
  const hi = language === 'hi';
  const roman = language === 'hinglish';
  const number = new Intl.NumberFormat(hi || roman ? 'en-IN' : 'en-US', { maximumSignificantDigits: 21 });
  const time = new Intl.DateTimeFormat(number.resolvedOptions().locale, { timeStyle: 'medium', timeZone: 'UTC' });
  const rate = new Intl.NumberFormat(number.resolvedOptions().locale, { style: 'percent', maximumFractionDigits: 5, signDisplay: 'exceptZero' });
  const explanation = explainTerms ? [data.mark && (hi ? 'मार्क प्राइस खुली पोज़िशन की वैल्यू का संदर्भ है। फ़ंडिंग लॉन्ग और शॉर्ट ट्रेडरों के बीच की पेमेंट है।'
    : roman ? 'Mark price khuli position ki value ka reference hai. Funding long aur short traders ke beech ki payment hai.'
      : 'Mark price is the exchange’s reference for valuing open positions. Funding is a payment between long and short traders.'),
  data.interest && (hi ? 'ओपन इंटरेस्ट बताता है कि कितने कॉन्ट्रैक्ट अभी खुले हैं।' : roman ? 'Open interest batata hai kitni quantity ke contracts abhi open hain.'
    : 'Open interest is the amount still held in open contracts.')].filter(Boolean).join(' ') : undefined;
  return { kind: 'metrics', purpose: 'market', title: `${pair.asset}/USDT · Futures`, metrics: [
    ...(data.mark ? [
      { label: hi ? 'मार्क प्राइस' : 'Mark price', value: `${number.format(data.mark.markPrice)} USDT` },
      { label: hi ? 'इंडेक्स प्राइस' : 'Index price', value: `${number.format(data.mark.indexPrice)} USDT` },
      { label: hi ? 'आखिरी रिपोर्टेड फ़ंडिंग दर' : 'Last reported funding rate', value: rate.format(data.mark.lastFundingRate) },
      { label: hi ? 'मार्क डेटा का समय' : 'Mark data as of', value: `${time.format(data.mark.time)} UTC` },
    ] : []),
    ...(data.interest ? [
      { label: hi ? 'ओपन इंटरेस्ट' : 'Open interest', value: `${number.format(data.interest.openInterest)} ${pair.asset}` },
      { label: hi ? 'ओपन इंटरेस्ट का समय' : 'Open interest as of', value: `${time.format(data.interest.time)} UTC` },
    ] : []),
  ], ...(explanation ? { description: explanation } : {}) };
}
