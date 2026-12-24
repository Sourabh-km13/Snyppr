import { z } from 'zod';
import { fetchBinance, type MarketFetcher } from '../market-data/binance-spot.ts';
import type { ChatMessage, ReplyLanguage } from './copilot-conversation.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const assets = {
  BTC: /\b(?:btc(?:usdt)?|bitcoin)\b|बिटकॉइन/iu,
  ETH: /\b(?:eth(?:usdt)?|ethereum|etherium|etherum|ether)\b|इथेरियम|एथेरियम/iu,
  SOL: /\b(?:sol(?:usdt)?|solana)\b/i,
  BNB: /\b(?:bnb(?:usdt)?)\b/i,
  XRP: /\b(?:xrp(?:usdt)?|ripple)\b/i,
  ADA: /\b(?:ada(?:usdt)?|cardano)\b/i,
  DOGE: /\b(?:doge(?:usdt)?|dogecoin)\b/i,
  AVAX: /\b(?:avax(?:usdt)?|avalanche)\b/i,
} as const;
const minute = 60_000;
const day = 1_440 * minute;
const intervals = { '5m': 5 * minute, '15m': 15 * minute, '30m': 30 * minute, '1h': 60 * minute, '2h': 120 * minute,
  '4h': 240 * minute, '6h': 360 * minute, '12h': 720 * minute, '1d': day, '3d': 3 * day, '1w': 7 * day } as const;
type Interval = keyof typeof intervals;
type Asset = keyof typeof assets;
export type MarketRequest = { asset: Asset; interval: Interval };
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number).pipe(z.number().finite().nonnegative());
const candle = z.tuple([z.number().int().nonnegative(), decimal, decimal, decimal, decimal, decimal, z.number().int().nonnegative()]).rest(z.unknown());
const trade = z.object({ p: decimal, T: z.number().int().positive() });
const freshQuoteMs = 60_000;

export const asksForSpotPrice = /\b(?:(?:current|latest|live|spot|market)\s+(?:market\s+|spot\s+)?(?:prices?|quotes?)|price\s+(?:right\s+now|now|today)|how much is)\b/iu;
export const asksForMarketAnalysis = /\b(?:analysis|analy[sz]e|volume|candles?|market\s+data|price\s+history|observed range)\b/iu;

export function relevantCryptoHeadline(headline: string, asset: Asset) {
  if (assets[asset].test(headline)) return true;
  if (Object.values(assets).some(pattern => pattern.test(headline))) return false;
  return /\b(?:crypto(?:assets?|currenc(?:y|ies))?|digital assets?|stablecoins?|blockchain)\b/i.test(headline);
}

export function requestedMarket(history: ChatMessage[]): MarketRequest | null {
  const requests = history.filter(message => message.role === 'user').slice(-5).reverse();
  let interval: Interval | undefined;
  for (const [index, { content }] of requests.entries()) {
    if (/\b(?:perp(?:s|etuals?)?|futures|options)\b/i.test(content) && !/\bspot\b/i.test(content)) return null;
    const named = Object.entries(assets).filter(([, pattern]) => pattern.test(content));
    const timeframe = /\b(\d+)\s*(m(?:in(?:ute)?s?)?|h(?:ours?)?|d(?:ays?)?|w(?:eeks?)?)\b/i.exec(content);
    const alias = /\bdaily\b/i.test(content) ? '1d' : /\bweekly\b/i.test(content) ? '1w' : undefined;
    const compact = timeframe ? `${timeframe[1]}${timeframe[2]![0]!.toLowerCase()}` : alias;
    if (compact && !Object.hasOwn(intervals, compact)) return null;
    if (!interval && compact) interval = compact as Interval;
    const explicitQuote = /\b[A-Z]{2,10}\s*[/:-]\s*(USD|USDC|USDT|EUR|GBP|INR|BTC|ETH)\b/i.exec(content)?.[1]?.toUpperCase();
    if (explicitQuote && explicitQuote !== 'USDT') return null;
    if (named.length > 1) return null;
    if (named.length === 1) return { asset: named[0]![0] as Asset, interval: interval ?? '4h' };
    if (/\b[a-z0-9]{2,12}usdt\b/i.test(content)) return null;
    if (index === 0 && !compact && !/\b(?:same|it|its|that|again|hindi|hinglish|english|bearish|bullish)\b|उसी|इसके|इसका/iu.test(content)) return null;
  }
  return null;
}

export type MarketSnapshot = {
  pair: string; interval: Interval; asOf: string; close: number; changePct: number; high: number; low: number;
  baseVolume: number; volumeVsAverage: number | null; rangeCandles?: number; closeVsOpen?: number;
};

export type SpotQuote = { price: number; asOf: string };

export async function latestSpotQuote(request: MarketRequest, signal: AbortSignal, fetch: MarketFetcher = fetchBinance,
  now = Date.now): Promise<SpotQuote | null> {
  const data = await fetch('aggTrades', { symbol: `${request.asset}USDT`, limit: '1' }, signal);
  const parsed = trade.safeParse(Array.isArray(data) ? data[0] : undefined);
  if (!parsed.success || parsed.data.p <= 0) return null;
  const age = now() - parsed.data.T;
  return age >= -5_000 && age <= freshQuoteMs ? { price: parsed.data.p, asOf: new Date(parsed.data.T).toISOString() } : null;
}

export async function marketSnapshot(request: MarketRequest, signal: AbortSignal, fetch: MarketFetcher = fetchBinance,
  now = Date.now): Promise<MarketSnapshot | null> {
  const pair = `${request.asset}USDT`;
  const frame = intervals[request.interval];
  const at = now();
  const raw = await fetch('klines', { symbol: pair, interval: request.interval, limit: '22' }, signal);
  if (!Array.isArray(raw)) return null;
  const rows = raw.flatMap(row => {
    const parsed = candle.safeParse(row);
    if (!parsed.success) return [];
    const [openAt, open, high, low, close, , closeAt] = parsed.data;
    if (closeAt - openAt !== frame - 1 || closeAt >= at || low <= 0 || low > Math.min(open, close) || high < Math.max(open, close)) return [];
    return [parsed.data];
  }).sort((a, b) => a[0] - b[0]).slice(-20);
  const last = rows.at(-1);
  const previous = rows.at(-2);
  if (!last || !previous || at - last[6] > frame + 120_000 || rows.some((row, index) => index > 0 && row[0] - rows[index - 1]![0] !== frame)) return null;
  const baseline = rows.slice(0, -1).reduce((total, row) => total + row[5], 0) / (rows.length - 1);
  const changePct = (last[4] / previous[4] - 1) * 100;
  const volumeVsAverage = baseline > 0 ? last[5] / baseline : null;
  if (!Number.isFinite(changePct) || (volumeVsAverage !== null && !Number.isFinite(volumeVsAverage))) return null;
  return { pair, interval: request.interval, asOf: new Date(last[6]).toISOString(), close: last[4], changePct, rangeCandles: rows.length, closeVsOpen: (last[4] / last[1] - 1) * 100,
    high: Math.max(...rows.map(row => row[2])), low: Math.min(...rows.map(row => row[3])), baseVolume: last[5], volumeVsAverage };
}

const marketLabels = {
  en: ['Closed candle', 'Close', 'Change vs. prior close', 'Observed range', 'Candle volume', 'Volume vs. recent average', 'Market data', 'Spot observations through the last completed candle.'],
  hi: ['बंद कैंडल', 'बंद भाव', 'पिछले बंद भाव से बदलाव', 'देखी गई कीमत सीमा', 'कैंडल वॉल्यूम', 'हालिया औसत से वॉल्यूम', 'बाज़ार डेटा', 'आखिरी पूरी हुई Spot कैंडल तक के आँकड़े।'],
  hinglish: ['Closed candle', 'Close price', 'Pichhle close se badlav', 'Observed price range', 'Candle volume', 'Recent average se volume', 'Market data', 'Aakhri completed Spot candle tak ka data.'],
} as const;

export function marketReplyBlocks(data: MarketSnapshot, language: ReplyLanguage, quote?: SpotQuote | null): ReplyBlock[] {
  const [period, close, change, range, volume, relative, sourceTitle, detail] = marketLabels[language === 'other' ? 'en' : language];
  const locale = language === 'hi' || language === 'hinglish' ? 'en-IN' : 'en-US';
  const amount = new Intl.NumberFormat(locale, { maximumSignificantDigits: 9 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' });
  const base = data.pair.slice(0, -4);
  const rangeLabel = !data.rangeCandles ? range : language === 'hi' ? `${data.rangeCandles} बंद कैंडलों की सीमा`
    : language === 'hinglish' ? `${data.rangeCandles} closed candles ka range` : `Range over ${data.rangeCandles} closed candles`;
  const tradeAt = quote ? new Intl.DateTimeFormat(locale, { timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(quote.asOf)) : undefined;
  const quoteLabel = language === 'hi' ? 'आखिरी पुष्टि की गई Spot ट्रेड' : 'Latest verified spot trade';
  return [{ kind: 'metrics', purpose: 'market', title: `${base}/USDT · ${data.interval} ${period}`, metrics: [
    ...(quote ? [{ label: `${quoteLabel} · ${tradeAt} UTC`, value: `${amount.format(quote.price)} USDT` }] : []),
    { label: close, value: `${amount.format(data.close)} USDT` }, { label: change, value: percent.format(data.changePct / 100) },
    ...(data.closeVsOpen === undefined ? [] : [{ label: language === 'hi' ? 'कैंडल के खुले भाव से बदलाव' : 'Change vs. candle open', value: percent.format(data.closeVsOpen / 100) }]),
    { label: rangeLabel, value: `${amount.format(data.low)}–${amount.format(data.high)} USDT` },
    { label: volume, value: `${amount.format(data.baseVolume)} ${base}` },
    ...(data.volumeVsAverage === null ? [] : [{ label: relative, value: `${data.volumeVsAverage.toFixed(2)}×` }]),
  ] }, { kind: 'source', title: sourceTitle, source: 'Binance Spot', asOf: data.asOf, detail }];
}

export function spotQuoteBlocks(request: MarketRequest, quote: SpotQuote, language: ReplyLanguage): ReplyBlock[] {
  const amount = new Intl.NumberFormat(language === 'hi' || language === 'hinglish' ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 });
  return [{ kind: 'metrics', purpose: 'market', title: `${request.asset}/USDT · Binance Spot`, metrics: [
    { label: language === 'hi' ? 'आखिरी पुष्टि की गई Spot ट्रेड' : 'Latest verified spot trade', value: `${amount.format(quote.price)} USDT` },
  ] }, { kind: 'source', title: language === 'hi' ? 'बाज़ार डेटा' : 'Market data', source: 'Binance Spot', asOf: quote.asOf }];
}

export function qualitativeMarket(data: MarketSnapshot) {
  return { pair: data.pair, timeframe: data.interval, closeChange: data.changePct > 0 ? 'higher' : data.changePct < 0 ? 'lower' : 'unchanged',
    volume: data.volumeVsAverage === null ? 'comparison unavailable' : data.volumeVsAverage >= 1.2 ? 'above recent average'
      : data.volumeVsAverage <= 0.8 ? 'below recent average' : 'near recent average',
    rangeMeaning: 'The displayed range spans recent completed candles, not the last candle alone.' };
}

export function explainMarket(data: MarketSnapshot, language: ReplyLanguage) {
  const result = qualitativeMarket(data);
  if (language === 'hi') {
    const movement = { higher: 'ऊपर', lower: 'नीचे', unchanged: 'उसी स्तर पर' }[result.closeChange];
    const volume = { 'above recent average': 'हालिया औसत से ज़्यादा', 'below recent average': 'हालिया औसत से कम',
      'near recent average': 'हालिया औसत के करीब', 'comparison unavailable': 'उपलब्ध है, लेकिन औसत से तुलना उपलब्ध नहीं है' }[result.volume];
    return `आखिरी पूरी हुई कैंडल पिछले बंद भाव से ${movement} बंद हुई। उसका वॉल्यूम ${volume}। कार्ड में दी गई कीमत सीमा हाल की कई कैंडलों की है।\n\nअगर अगली कैंडलें उस सीमा से बाहर बंद होती हैं, तो देखें कि क्या कीमत वहाँ बनी रहती है। सीमा के भीतर वापसी उस दिशा की पुष्टि को कमज़ोर करेगी।`;
  }
  if (language === 'hinglish') {
    return `Aakhri completed candle ka close pichhle close se ${result.closeChange} tha. Volume ${result.volume} tha. Card ka price range kai recent candles ka hai.\n\nAgar agle closes range ke bahar tikte hain, toh move ko zyada weight mil sakta hai. Range ke andar wapas aana dikhayega ki move abhi confirm nahi hua.`;
  }
  const volume = result.volume === 'comparison unavailable' ? 'A comparison with recent average volume is unavailable.' : `Volume was ${result.volume}.`;
  const closing = result.closeChange === 'unchanged' ? 'matched the prior close' : `was ${result.closeChange} than the prior close`;
  return `The latest completed candle ${closing}. ${volume} Volume shows how much changed hands. The high and low in the card cover several completed candles.\n\nA close above the recent range that holds would support the upside scenario. A close below it that holds would support the downside scenario. A quick move back inside would weaken either case. This snapshot alone leaves direction uncertain.`;
}
