/** Chart-domain values are independent of any rendering library. Candle time is epoch seconds. */
export const spotMarkets = [
  { symbol: 'BTCUSDT', coin: 'BTC', name: 'Bitcoin', precision: 2, color: '#d67d20' },
  { symbol: 'ETHUSDT', coin: 'ETH', name: 'Ethereum', precision: 2, color: '#6978dc' },
  { symbol: 'SOLUSDT', coin: 'SOL', name: 'Solana', precision: 2, color: '#168677' },
  { symbol: 'BNBUSDT', coin: 'BNB', name: 'BNB', precision: 2, color: '#ac7921' },
  { symbol: 'XRPUSDT', coin: 'XRP', name: 'XRP', precision: 4, color: '#5a6374' },
  { symbol: 'ADAUSDT', coin: 'ADA', name: 'Cardano', precision: 4, color: '#3a78cb' },
  { symbol: 'AVAXUSDT', coin: 'AVAX', name: 'Avalanche', precision: 2, color: '#c55160' },
  { symbol: 'DOGEUSDT', coin: 'DOGE', name: 'Dogecoin', precision: 5, color: '#98844a' },
] as const;

export const markets = [
  ...spotMarkets,
  { symbol: 'XAUUSDT', coin: 'XAU', name: 'Gold', precision: 2, color: '#a37a25', segment: 'FUTURES', volumePrecision: 3, mark: 'Au' },
  { symbol: 'XAGUSDT', coin: 'XAG', name: 'Silver', precision: 2, color: '#657084', segment: 'FUTURES', volumePrecision: 3, mark: 'Ag' },
] as const;

export const intervals = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'] as const;
export type Market = typeof markets[number];
export type Interval = typeof intervals[number];
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

export function formatPrice(value: number | string, market: { precision: number }) {
  const price = Number(value);
  return Number.isFinite(price) ? new Intl.NumberFormat(undefined, { minimumFractionDigits: market.precision, maximumFractionDigits: market.precision }).format(price) : '—';
}

export function findMarket(value: unknown): Market | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = value.toUpperCase().split(':');
  if (parts.length > 3 || (parts.length > 1 && parts[0] !== 'BINANCE')) return undefined;
  const symbol = parts.at(-1)?.replace('/', '');
  return markets.find(market => market.symbol === symbol && (parts.length < 3 || parts[1] === marketSegment(market)));
}

export function marketSegment(market: Market) { return 'segment' in market ? market.segment : 'SPOT'; }
export function marketVenue(market: Market) { return marketSegment(market) === 'FUTURES' ? 'Binance USDⓈ-M perpetual' : 'Binance Spot'; }
export function sdkSymbol(market: Market) { return `BINANCE:${marketSegment(market)}:${market.symbol}`; }

/** Preserve uppercase M for a calendar month; SDK daily/weekly aliases differ from Binance. */
export function sdkInterval(interval: Interval) {
  return interval.endsWith('d') || interval.endsWith('w') ? interval.toUpperCase() : interval;
}

export function resolveInterval(value: unknown): Interval | undefined {
  if (typeof value === 'object' && value !== null) {
    const object = value as Record<string, unknown>;
    const direct = object.interval ?? object.resolution ?? object.value ?? object.type;
    if (direct !== undefined) {
      const resolved = resolveInterval(direct);
      if (resolved) return resolved;
    }
    if (typeof object.scale === 'string' && Number.isFinite(Number(object.units))) {
      const units = Math.trunc(Number(object.units));
      if ((object.scale === 'months' || object.scale === 'M') && units === 1) return '1M';
      const suffix = { minutes: 'm', m: 'm', hours: 'h', h: 'h', days: 'd', d: 'd', weeks: 'w', w: 'w' }[object.scale];
      if (suffix && units > 0) return resolveInterval(`${units}${suffix}`);
    }
    return undefined;
  }
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed === '1M') return '1M';
  if (/^\d+$/.test(trimmed)) {
    const mins = Number(trimmed);
    const name = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
    return intervals.find(item => item === name);
  }
  return intervals.find(item => item === trimmed.toLowerCase());
}

export function epochMilliseconds(value: unknown): number | undefined {
  const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(time) || time <= 0) return undefined;
  return Math.trunc(time < 100_000_000_000 ? time * 1000 : time);
}

export function isCandle(value: Candle): boolean {
  return Object.values(value).every(Number.isFinite) && Number.isInteger(value.time) && value.time > 0
    && value.low > 0 && value.open >= value.low && value.close >= value.low
    && value.high >= value.open && value.high >= value.close && value.volume >= 0;
}

/** Later observations win when a forming candle is observed more than once. */
export function mergeCandles(...groups: readonly Candle[][]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const group of groups) for (const candle of group) if (isCandle(candle)) byTime.set(candle.time, candle);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Ignore an unfinished archive bucket: its final close may have occurred after the setup closed. */
export function parseKlineRows(rows: unknown, archiveEnd?: number): Candle[] {
  if (!Array.isArray(rows)) throw new Error('Invalid Binance candle history.');
  const bars: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7 || !Number.isFinite(Number(row[6]))) throw new Error('Invalid Binance candle row.');
    if (archiveEnd !== undefined && Number(row[6]) > archiveEnd) continue;
    const candle = { time: Math.trunc(Number(row[0]) / 1000), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) };
    if (!isCandle(candle)) throw new Error('Invalid Binance candle values.');
    bars.push(candle);
  }
  return mergeCandles(bars);
}

export function sdkBar(candle: Candle) { return { ...candle, time: candle.time * 1000 }; }

export function nextCandleTime(time: number, interval: Interval): number {
  if (interval === '1M') {
    const date = new Date(time * 1000);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 1000;
  }
  const factor = { m: 60, h: 3600, d: 86400, w: 604800 }[interval.at(-1)!];
  return time + Number(interval.slice(0, -1)) * (factor ?? 0);
}
