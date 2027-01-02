import { z } from 'zod';
import { fetchBinanceSpot as fetchBinance, type MarketFetcher } from '../market-data/binance-public.ts';
import type { ChatMessage, ReplyLanguage } from './copilot-conversation.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import { formatPriceMove } from './copilot-format.ts';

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
const intervals = { '1m': minute, '3m': 3 * minute, '5m': 5 * minute, '15m': 15 * minute, '30m': 30 * minute, '1h': 60 * minute, '2h': 120 * minute,
  '4h': 240 * minute, '6h': 360 * minute, '8h': 480 * minute, '12h': 720 * minute, '1d': day, '3d': 3 * day, '1w': 7 * day } as const;
type Interval = keyof typeof intervals;
type Asset = keyof typeof assets;
export type MarketRequest = { asset: Asset; interval: Interval };
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number).pipe(z.number().finite().nonnegative());
const candle = z.tuple([z.number().int().nonnegative(), decimal, decimal, decimal, decimal, decimal, z.number().int().nonnegative()]).rest(z.unknown());
const trade = z.object({ p: decimal, T: z.number().int().positive() });
const freshQuoteMs = 60_000;

export const asksForSpotPrice = /\b(?:(?:current|latest|live|spot|market)\s+(?:market\s+|spot\s+)?(?:prices?|quotes?)|price\s+(?:right\s+now|now|today)|how much is)\b/iu;
export const asksForMarketAnalysis = /\b(?:analysis|analy[sz]e|volume|candles?|market\s+data|price\s+history|observed range)\b/iu;

const atr = /\b(?:ATR|average true range)\b/i;
const rsi = /\b(?:RSI|relative strength index)\b/i;

export function asksToCompareIndicators(text: string) {
  return atr.test(text) && rsi.test(text) && /\b(?:difference|compare|versus|vs|farak|antar)\b/i.test(text)
    && /^\s*(?:(?:please|bhai)\s+)?(?:what|how|explain|compare|ATR|RSI|average true range|relative strength index)\b/iu.test(text)
    && !/\b(?:current|latest|live|today|chart|calculate|settings|strategy|entry|target|signal)\b|\?\s*\p{L}/iu.test(text) && !mentionsMarketIdentity(text);
}

export function indicatorComparison(language: ReplyLanguage, level?: 'beginner' | 'intermediate' | 'advanced') {
  if (language === 'hi') return '**ATR** हाल में भाव की चाल का आकार बताता है। **RSI** हाल की बढ़त और गिरावट की ताकत की तुलना करता है। तेज़ ट्रेंड में RSI लंबे समय तक ऊँचा या नीचा रह सकता है। अगर तय जोखिम समान है, तो एग्ज़िट की दूरी बढ़ने पर मात्रा घटती है।';
  if (language === 'hinglish') return '**ATR** batata hai recent price swings kitne bade the. **RSI** recent gains aur losses ki strength compare karta hai. Trend strong ho toh RSI kaafi der extreme reh sakta hai. Planned risk same ho, toh exit distance badhne par quantity kam hoti hai.';
  if (level === 'advanced') return '**ATR** measures the size of recent ranges in price units, including gaps from the previous close. **RSI** compares smoothed gains and losses on a 0–100 scale, and can stay extreme in a trend. Test how volatility and momentum affect the same exit rule separately. At fixed planned risk, a wider exit distance means less quantity, before fees and slippage.';
  if (level === 'intermediate') return '**ATR** estimates the size of recent price moves. **RSI** shows whether recent gains or losses have been stronger, which can persist through a trend. If you model a wider exit distance while keeping the same planned loss, your position quantity falls. Neither reading sets a profit target.';
  return '**ATR** answers “How big have recent price swings been?” **RSI** answers “Have recent upward or downward moves been stronger?” A high RSI can last while price keeps trending. If the planned loss stays the same, a wider exit distance means buying fewer units in the example.';
}

export function spreadSlippageLesson(text: string, language: ReplyLanguage, advanced = false) {
  if (!/\bspread\b/i.test(text) || !/\b(?:slippage|worse (?:fill|price))\b/i.test(text)
    || !/\b(?:why|how|kyun?|kaise)\b|क्यों|कैसे/iu.test(text)
    || !/\b(?:narrow|tight|small|kam|chhota|chota)\b|कम|छोटा/iu.test(text)
    || /\b(?:current|live|today|abhi|my (?:order|position)|calculate|recommend|signal|setup)\b/iu.test(text)) return null;
  if (language === 'hi') return 'स्प्रेड सबसे अच्छी बोली और पूछी गई कीमत के बीच की दूरी है। अगर सबसे अच्छी कीमत पर कम मात्रा है, तो बड़ा ऑर्डर कई कीमतों पर भर सकता है। उसका औसत भाव उस भाव से अलग हो सकता है जिसकी आपने उम्मीद की थी। ऑर्डर पहुँचने से पहले उपलब्ध मात्रा भी बदल सकती है।';
  if (language === 'hinglish') return 'Tight spread ka matlab best buy aur sell price paas hain. Agar best price par quantity kam hai, toh order ka bacha hissa agle price levels par fill ho sakta hai. Isse average fill expected price se door ho jaata hai. Order pahunchne tak book ki quantity bhi badal sakti hai.';
  return advanced ? 'A tight quoted spread tells you the distance between the best bid and ask. It says nothing about the size resting at either price. If a marketable buy consumes the best ask, the rest can fill at higher asks, moving the volume-weighted fill away from the expected price. Quotes can also change before the order arrives.'
    : 'The best buy and sell prices can be close even when very little is available at either price. A larger buy can use up the cheapest offer and fill the rest at higher prices. Your average fill then comes in above the price you expected, and the available offers can change while the order is on its way.';
}

export function relevantCryptoHeadline(headline: string, asset: Asset) {
  if (assets[asset].test(headline)) return true;
  if (Object.values(assets).some(pattern => pattern.test(headline))) return false;
  return /\b(?:crypto(?:assets?|currenc(?:y|ies))?|digital assets?|stablecoins?|blockchain)\b/i.test(headline);
}

export function mentionsMarketIdentity(text: string) {
  return Object.values(assets).some(pattern => pattern.test(text))
    || /\b[a-z0-9]{2,12}\s*[/:-]\s*(?:usdt|usdc|usd|inr|eur|gbp|btc|eth)\b|\b[a-z0-9]{2,12}usdt\b/i.test(text);
}

export function requestedMarket(history: ChatMessage[]): MarketRequest | null {
  const requests = history.filter(message => message.role === 'user').slice(-5).reverse();
  let interval: Interval | undefined;
  for (const [index, { content }] of requests.entries()) {
    if (/\b(?:perp(?:s|etuals?)?|futures|options)\b/i.test(content) && !/\bspot\b/i.test(content)) return null;
    const named = Object.entries(assets).filter(([, pattern]) => pattern.test(content));
    const withoutResearchWindow = content.replace(/\b(?:last|past|previous|next|upcoming|pichhl?[ea]|agl[ea])\s+\d+\s*[- ]?\s*(?:h(?:ours?|rs?)?|d(?:ays?)?|w(?:eeks?)?)\b/gi, ' ');
    const timeframe = /\b(\d+)\s*(m(?:in(?:ute)?s?)?|h(?:ours?)?|d(?:ays?)?|w(?:eeks?)?)\b/i.exec(withoutResearchWindow);
    if (timeframe?.[2] === 'M') return null;
    const alias = /\bdaily\b/i.test(content) ? '1d' : /\bweekly\b/i.test(content) ? '1w' : undefined;
    const compact = timeframe ? `${timeframe[1]}${timeframe[2]![0]!.toLowerCase()}` : alias;
    if (compact && !Object.hasOwn(intervals, compact)) return null;
    if (!interval && compact) interval = compact as Interval;
    const explicitPair = /\b([A-Z0-9]{2,12})\s*[/:-]\s*(USD|USDC|USDT|EUR|GBP|INR|BTC|ETH)\b/i.exec(content);
    if (explicitPair && (explicitPair[2]!.toUpperCase() !== 'USDT' || !Object.hasOwn(assets, explicitPair[1]!.toUpperCase()))) return null;
    if (named.length > 1) return null;
    if (named.length === 1) return { asset: named[0]![0] as Asset, interval: interval ?? '4h' };
    if (/\b[a-z0-9]{2,12}usdt\b/i.test(content)) return null;
    if (index === 0 && !compact && !/\b(?:same|it|its|that|again|hindi|hinglish|english|bearish|bullish|phir|fir|kaha+n?|where|milega|milta|woh|wo|uska|iska|usme|isme|upar|then|setup|chart)\b|उसी|इसके|इसका|कहाँ|फिर|ऊपर/iu.test(content)) return null;
  }
  return null;
}

export function comparisonTimeframes(text: string, primary: MarketRequest): MarketRequest[] {
  const matches = text.matchAll(/\b(\d+)\s*(m(?:in(?:ute)?s?)?|h(?:ours?)?|d(?:ays?)?|w(?:eeks?)?)\b/gi);
  const named = [...matches].filter(match => match[2] !== 'M').map(match => `${match[1]}${match[2]![0]!.toLowerCase()}`);
  if (/\bdaily\b/i.test(text)) named.push('1d');
  if (/\bweekly\b/i.test(text)) named.push('1w');
  return [...new Set(named)].filter((value): value is Interval => value !== primary.interval && Object.hasOwn(intervals, value))
    .slice(0, 2).map(interval => ({ asset: primary.asset, interval }));
}

export type MarketSnapshot = {
  pair: string; interval: Interval; asOf: string; close: number; changePct: number; high: number; low: number;
  baseVolume: number; volumeVsAverage: number | null; rangeCandles?: number; closeVsOpen?: number;
  closes?: { at: string; price: number }[];
  structure?: 'rising' | 'falling' | 'mixed'; averageTrueRange?: number; simpleRsi?: number; sma20?: number;
};

export type SpotQuote = { price: number; asOf: string };

function spotQuote(value: unknown, now: number): SpotQuote | null {
  const parsed = trade.safeParse(value);
  if (!parsed.success || parsed.data.p <= 0) return null;
  const age = now - parsed.data.T;
  return age >= -5_000 && age <= freshQuoteMs ? { price: parsed.data.p, asOf: new Date(parsed.data.T).toISOString() } : null;
}

export async function latestSpotQuote(request: MarketRequest, signal: AbortSignal, fetch: MarketFetcher = fetchBinance,
  now = Date.now): Promise<SpotQuote | null> {
  const data = await fetch('aggTrades', { symbol: `${request.asset}USDT`, limit: '1' }, signal);
  return spotQuote(Array.isArray(data) ? data[0] : undefined, now());
}

export function createSpotQuoteReader(readLatestTrade: (symbol: string) => unknown,
  fetch: MarketFetcher = fetchBinance, now = Date.now): typeof latestSpotQuote {
  return async (request, signal) => {
    signal.throwIfAborted();
    return spotQuote(readLatestTrade(`${request.asset}USDT`), now()) ?? latestSpotQuote(request, signal, fetch, now);
  };
}

function closedCandleStructure(rows: z.infer<typeof candle>[]): Pick<MarketSnapshot, 'structure' | 'averageTrueRange' | 'simpleRsi' | 'sma20'> {
  if (rows.length < 15) return {};
  const extrema = (bars: typeof rows) => ({ high: Math.max(...bars.map(row => row[2])), low: Math.min(...bars.map(row => row[3])) });
  const previous = extrema(rows.slice(-14, -7));
  const recent = extrema(rows.slice(-7));
  const structure = recent.high > previous.high && recent.low > previous.low ? 'rising'
    : recent.high < previous.high && recent.low < previous.low ? 'falling' : 'mixed';
  const lookback = rows.slice(-15);
  const trueRanges = lookback.slice(1).map((bar, index) => {
    const previousClose = lookback[index]![4];
    return Math.max(bar[2] - bar[3], Math.abs(bar[2] - previousClose), Math.abs(bar[3] - previousClose));
  });
  const averageTrueRange = trueRanges.reduce((sum, value) => sum + value, 0) / trueRanges.length;
  const moves = lookback.slice(1).map((bar, index) => bar[4] - lookback[index]![4]);
  const gains = moves.reduce((sum, move) => sum + Math.max(move, 0), 0);
  const losses = moves.reduce((sum, move) => sum + Math.max(-move, 0), 0);
  const total = gains + losses;
  const simpleRsi = total === 0 ? 50 : 100 * (gains / total);
  const sma20 = rows.length === 20 ? rows.reduce((sum, row) => sum + row[4] / rows.length, 0) : undefined;
  return { structure, averageTrueRange: Number.isFinite(averageTrueRange) ? averageTrueRange : undefined,
    simpleRsi: Number.isFinite(simpleRsi) ? simpleRsi : undefined, sma20: sma20 !== undefined && Number.isFinite(sma20) ? sma20 : undefined };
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
    high: Math.max(...rows.map(row => row[2])), low: Math.min(...rows.map(row => row[3])), baseVolume: last[5], volumeVsAverage,
    closes: rows.map(row => ({ at: new Date(row[6]).toISOString(), price: row[4] })),
    ...closedCandleStructure(rows) };
}

export function marketHistoryBlock(data: MarketSnapshot, language: ReplyLanguage): ReplyBlock | null {
  if (!data.closes || data.closes.length < 3 || data.closes.some(point => !(point.price > 0 && point.price <= 1e12))) return null;
  return { kind: 'price_history', title: language === 'hi' ? 'भाव का इतिहास' : language === 'hinglish' ? 'Price ka recent move' : 'Price history',
    source: 'Spot market', timeframe: data.interval, currency: 'USDT', language: language === 'other' ? 'en' : language, points: data.closes };
}

export function createSnapshotReader(read = marketSnapshot, now = Date.now): typeof marketSnapshot {
  const cached = new Map<string, { snapshot: MarketSnapshot; expires: number }>();
  return async (request, signal, fetch, clock) => {
    signal.throwIfAborted();
    if (fetch || clock) return read(request, signal, fetch, clock);
    const key = `${request.asset}:${request.interval}`;
    const time = now();
    const prior = cached.get(key);
    if (prior && prior.expires > time) return prior.snapshot;
    const snapshot = await read(request, signal);
    signal.throwIfAborted();
    if (snapshot) {
      const expires = Math.min(now() + 8_000, Date.parse(snapshot.asOf) + 1 + intervals[request.interval]);
      cached.set(key, { snapshot, expires });
    } else {
      cached.delete(key);
    }
    return snapshot;
  };
}

const marketLabels = {
  en: ['Market snapshot', 'Price at close', 'Move since last close', 'Price range', 'Trading volume', 'Volume vs. usual', 'Market data', 'Prices reflect completed trading periods.'],
  hi: ['बंद कैंडल', 'बंद भाव', 'पिछले बंद भाव से बदलाव', 'देखी गई कीमत सीमा', 'कैंडल वॉल्यूम', 'हालिया औसत से वॉल्यूम', 'बाज़ार डेटा', 'आखिरी पूरी हुई Spot कैंडल तक के आँकड़े।'],
  hinglish: ['Closed candle', 'Close price', 'Pichhle close se badlav', 'Observed price range', 'Candle volume', 'Recent average se volume', 'Market data', 'Aakhri completed Spot candle tak ka data.'],
} as const;

export function marketReplyBlocks(data: MarketSnapshot, language: ReplyLanguage, quote?: SpotQuote | null, showIndicators = false): ReplyBlock[] {
  const [period, close, change, range, volume, relative, sourceTitle, detail] = marketLabels[language === 'other' ? 'en' : language];
  const locale = language === 'hi' || language === 'hinglish' ? 'en-IN' : 'en-US';
  const amount = new Intl.NumberFormat(locale, { maximumSignificantDigits: 21 });
  const base = data.pair.slice(0, -4);
  const rangeLabel = !data.rangeCandles ? range : language === 'hi' ? `${data.rangeCandles} बंद कैंडलों की सीमा`
    : language === 'hinglish' ? `${data.rangeCandles} closed candles ka range` : `Range over ${data.rangeCandles} closed candles`;
  const tradeAt = quote ? new Intl.DateTimeFormat(locale, { timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(quote.asOf)) : undefined;
  const quoteLabel = language === 'hi' ? 'आखिरी पुष्टि की गई Spot ट्रेड' : 'Latest verified spot trade';
  return [{ kind: 'metrics', purpose: 'market', title: `${base}/USDT · ${data.interval} ${period}`, metrics: [
    ...(quote ? [{ label: `${quoteLabel} · ${tradeAt} UTC`, value: `${amount.format(quote.price)} USDT` }] : []),
    { label: close, value: `${amount.format(data.close)} USDT` }, { label: change, value: formatPriceMove(data.changePct / 100, locale),
      movement: data.changePct > 0 ? 'up' : data.changePct < 0 ? 'down' : undefined },
    ...(data.closeVsOpen === undefined || showIndicators ? [] : [{ label: language === 'hi' ? 'कैंडल के खुले भाव से बदलाव' : 'Move since open', value: formatPriceMove(data.closeVsOpen / 100, locale) }]),
    { label: rangeLabel, value: `${amount.format(data.low)}–${amount.format(data.high)} USDT` },
    ...(showIndicators ? [] : [{ label: volume, value: `${amount.format(data.baseVolume)} ${base}` }]),
    ...(data.volumeVsAverage === null ? [] : [{ label: relative, value: `${amount.format(data.volumeVsAverage)}×` }]),
    ...(data.averageTrueRange === undefined ? [] : [{
      label: language === 'hi' ? 'औसत ट्रू रेंज (14 बंद कैंडल)' : 'Average price range (14 candles)',
      value: `${amount.format(data.averageTrueRange)} USDT`,
    }]),
    ...(showIndicators && data.simpleRsi !== undefined ? [{ label: language === 'hi' ? 'सरल RSI (14)' : 'Simple RSI (14)',
      value: amount.format(data.simpleRsi) }] : []),
    ...(showIndicators && data.sma20 !== undefined ? [{ label: 'SMA (20)', value: `${amount.format(data.sma20)} USDT` }] : []),
  ] }, { kind: 'source', title: sourceTitle, source: 'Spot market', asOf: data.asOf, detail }];
}

export function timeframeComparison(snapshots: MarketSnapshot[], language: ReplyLanguage): ReplyBlock | null {
  if (snapshots.length < 2) return null;
  const locale = language === 'hi' ? 'hi-IN' : language === 'hinglish' ? 'en-IN' : 'en-US';
  const at = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' });
  const hi = language === 'hi';
  return { kind: 'comparison', title: hi ? 'समयावधि के अनुसार भाव' : 'Price moves by timeframe',
    columns: hi ? ['समयावधि', 'बंद भाव में बदलाव', 'कैंडल का बंद समय (UTC)'] : ['Timeframe', 'Price change', 'Close time (UTC)'],
    rows: snapshots.map(snapshot => [snapshot.interval, formatPriceMove(snapshot.changePct / 100, locale), at.format(new Date(snapshot.asOf))]) };
}

export function explainTimeframes(snapshots: MarketSnapshot[], language: ReplyLanguage) {
  if (snapshots.length < 2) return '';
  const dirs = new Set(snapshots.map(item => Math.sign(item.changePct)));
  if (language === 'hi') return dirs.size > 1 ? 'इन समयावधियों का बदलाव एक जैसा नहीं था। हर बदलाव उसी अवधि के पिछले बंद भाव से मापा गया है।'
    : 'इन समयावधियों के आखिरी बंद भाव एक ही दिशा में रहे। हर बदलाव उसी अवधि के पिछले बंद भाव से मापा गया है।';
  if (language === 'hinglish') return dirs.size > 1 ? 'Alag timeframes mein price move ek jaisa nahi tha. Har move usi timeframe ke pichhle close se compare kiya hai.'
    : 'In timeframes mein last close ki direction same thi. Har move usi timeframe ke pichhle close se compare kiya hai.';
  const [first] = snapshots;
  const takeaway = dirs.size > 1 ? 'The timeframes tell different stories.'
    : first!.changePct === 0 ? 'The price was flat at the latest close on each timeframe.' : `The price closed ${first!.changePct > 0 ? 'higher' : 'lower'} on each timeframe.`;
  return `${takeaway} Each row compares the latest close with the previous close on that same timeframe.`;
}

export function spotQuoteBlocks(request: MarketRequest, quote: SpotQuote, language: ReplyLanguage): ReplyBlock[] {
  const amount = new Intl.NumberFormat(language === 'hi' || language === 'hinglish' ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 });
  return [{ kind: 'metrics', purpose: 'market', title: `${request.asset}/USDT · Spot`, metrics: [
    { label: language === 'hi' ? 'आखिरी पुष्टि की गई Spot ट्रेड' : 'Latest verified spot trade', value: `${amount.format(quote.price)} USDT` },
  ] }, { kind: 'source', title: language === 'hi' ? 'बाज़ार डेटा' : 'Market data', source: 'Spot market', asOf: quote.asOf }];
}

export function qualitativeMarket(data: MarketSnapshot) {
  return { pair: data.pair, timeframe: data.interval, closeChange: data.changePct > 0 ? 'higher' : data.changePct < 0 ? 'lower' : 'unchanged',
    volume: data.volumeVsAverage === null ? 'comparison unavailable' : data.volumeVsAverage >= 1.2 ? 'above recent average'
      : data.volumeVsAverage <= 0.8 ? 'below recent average' : 'near recent average',
    structure: data.structure, momentum: data.simpleRsi === undefined ? undefined : data.simpleRsi > 55 ? 'gains outweighed losses over 14 closes'
      : data.simpleRsi < 45 ? 'losses outweighed gains over 14 closes' : 'gains and losses were relatively balanced over 14 closes',
    priceVsSma20: data.sma20 === undefined ? undefined : data.close > data.sma20 ? 'above' : data.close < data.sma20 ? 'below' : 'at',
    rangeMeaning: 'The displayed range spans recent completed candles, not the last candle alone.' };
}

export function explainMarket(data: MarketSnapshot, language: ReplyLanguage) {
  const result = qualitativeMarket(data);
  if (language === 'hi') {
    const movement = { higher: 'ऊपर', lower: 'नीचे', unchanged: 'उसी स्तर पर' }[result.closeChange];
    const volume = { 'above recent average': 'वॉल्यूम हालिया औसत से ज़्यादा था।', 'below recent average': 'वॉल्यूम हालिया औसत से कम था।',
      'near recent average': 'वॉल्यूम हालिया औसत के करीब था।', 'comparison unavailable': 'वॉल्यूम की हालिया औसत से तुलना नहीं हो सकी।' }[result.volume];
    const structure = result.structure ? { rising: 'पिछली सात कैंडलों के मुकाबले हाल की सात कैंडलों का ऊपरी और निचला भाव दोनों ऊपर रहे।',
      falling: 'पिछली सात कैंडलों के मुकाबले हाल की सात कैंडलों का ऊपरी और निचला भाव दोनों नीचे रहे।',
      mixed: 'सात कैंडलों के दोनों समूहों की रेंज में साफ़ दिशा नहीं दिखी।' }[result.structure] : '';
    return [`आखिरी पूरी हुई कैंडल पिछले बंद भाव के मुकाबले ${movement} बंद हुई।`, volume, structure].filter(Boolean).join(' ');
  }
  if (language === 'hinglish') {
    const movement = { higher: 'upar', lower: 'neeche', unchanged: 'same level par' }[result.closeChange];
    const volume = { 'above recent average': 'Volume recent average se zyada tha.', 'below recent average': 'Volume recent average se kam tha.',
      'near recent average': 'Volume recent average ke paas tha.', 'comparison unavailable': 'Recent average se volume compare nahi ho saka.' }[result.volume];
    const structure = result.structure ? { rising: 'Recent 7 candles ka high aur low dono pichhli 7 candles se upar the.',
      falling: 'Recent 7 candles ka high aur low dono pichhli 7 candles se neeche the.',
      mixed: 'Dono 7-candle ranges compare karo toh clear direction nahi dikhi.' }[result.structure] : '';
    return [`Latest closed candle pichhle close ke comparison mein ${movement} band hui.`, volume, structure].filter(Boolean).join(' ');
  }
  const volume = result.volume === 'comparison unavailable' ? 'A comparison with recent average volume is unavailable.' : `Volume was ${result.volume}.`;
  const closing = result.closeChange === 'unchanged' ? 'matched the prior close' : `was ${result.closeChange} than the prior close`;
  const structure = result.structure ? { rising: 'The latest seven candles made a higher high and a higher low than the preceding seven.',
    falling: 'The latest seven candles made a lower high and a lower low than the preceding seven.',
    mixed: 'The two seven-candle ranges show no clear shift in one direction.' }[result.structure] : '';
  return [`The latest completed candle ${closing}.`, volume, structure].filter(Boolean).join(' ');
}
