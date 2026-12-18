import type { SetupTerms } from './setup-api';
import { nextCandleTime, type Candle, type Interval } from './market-domain.ts';

export type LevelFocus = 'entry' | 'targetOne' | 'targetTwo' | 'stop' | 'ema20' | 'ema50';

export function recentMarketContext(bars: Candle[] | undefined, interval: Interval, currentOpen?: number) {
  if (!bars || !currentOpen) return null;
  const recent = bars.slice(-16).filter(bar => bar.time < currentOpen).slice(-15);
  if (recent.length !== 15 || nextCandleTime(recent[14]!.time, interval) !== currentOpen) return null;
  let total = 0;
  for (let i = 1; i < recent.length; i++) {
    const previous = recent[i - 1]!;
    const bar = recent[i]!;
    if (nextCandleTime(previous.time, interval) !== bar.time) return null;
    total += Math.max(bar.high, previous.close) - Math.min(bar.low, previous.close);
  }
  const previous = recent.slice(1, 8);
  const latest = recent.slice(8);
  const high = (group: Candle[]) => Math.max(...group.map(bar => bar.high));
  const low = (group: Candle[]) => Math.min(...group.map(bar => bar.low));
  const highChange = high(latest) - high(previous);
  const lowChange = low(latest) - low(previous);
  const structure = highChange > 0 && lowChange > 0 ? 'Higher highs and lows'
    : highChange < 0 && lowChange < 0 ? 'Lower highs and lows'
      : highChange <= 0 && lowChange >= 0 ? 'Inside the prior range' : 'Expanding range';
  return { averageRange: total / 14, structure };
}

export function positionEstimate(entry: number, stop: number, budget: number, feePercent: number) {
  if (![entry, stop, budget, feePercent].every(Number.isFinite) || entry <= 0 || stop <= 0 ||
      entry === stop || budget <= 0 || feePercent < 0 || feePercent >= 100) return null;
  const feePerUnit = (entry + stop) * feePercent / 100;
  const quantity = budget / (Math.abs(entry - stop) + feePerUnit);
  const fees = quantity * feePerUnit;
  return Number.isFinite(quantity) && Number.isFinite(fees) ? { quantity, fees } : null;
}

export function rewardMultiple(entry: string, stop: string, target: string) {
  const basis = Number(entry);
  const risk = Math.abs(basis - Number(stop));
  if (![basis, Number(stop), Number(target)].every(value => Number.isFinite(value) && value > 0) || !risk) return null;
  return Math.abs(Number(target) - basis) / risk;
}

export function entryDistance(terms: SetupTerms, quote?: number) {
  if (!quote || !Number.isFinite(quote) || quote < 0) return null;
  const low = Number(terms.entryLow);
  const high = Number(terms.entryHigh);
  if (!(low > 0 && low <= high && Number.isFinite(high))) return null;
  if (quote < low) return (quote - low) / low;
  if (quote > high) return (quote - high) / high;
  return 0;
}

// Keep the zone readable at every zoom. Outside it, compress long distances
// relative to the setup's stop distance so the live marker stays on the rail.
export function entryGauge(terms: SetupTerms, quote?: number) {
  const distance = entryDistance(terms, quote);
  if (distance === null || quote === undefined) return null;
  const low = Number(terms.entryLow);
  const high = Number(terms.entryHigh);
  const stop = Number(terms.stop);
  const risk = Math.min(Math.abs(low - stop), Math.abs(high - stop));
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const half = low === high ? 0 : 10;
  const gap = Math.max(low - quote, quote - high, 0);
  const offset = gap / (gap + risk) * 36;
  const center = 50 - Math.sign(distance) * offset;
  const marker = distance === 0
    ? low === high ? center : center - half + (quote - low) / (high - low) * half * 2
    : center + Math.sign(distance) * (half + offset * 2);
  return { distance, marker, start: center - half, width: half * 2 };
}

export const setupLevelPalette = {
  'neo-dark': { entry: '#B17CFE', entryFill: '#B17CFE22', targetOne: '#38D39F', targetTwo: '#7CE3B5', stop: '#FF666E', study: '#BE95FF' },
  'neo-light': { entry: '#6936BC', entryFill: '#6936BC1C', targetOne: '#167965', targetTwo: '#356A46', stop: '#BC2539', study: '#6936BC' },
} as const;

export const waitZoneColors = {
  'neo-dark': { yellow: '#FBBF24', purple: '#B17CFE', green: '#38D39F', red: '#E38D7E' },
  'neo-light': { yellow: '#865C00', purple: '#6936BC', green: '#167965', red: '#AF473B' },
} as const;

export function setupLevelColor(colors: (typeof setupLevelPalette)[keyof typeof setupLevelPalette], mark: ReturnType<typeof setupLevels>[number]) {
  return mark.kind === 'target' ? colors[mark.key] : colors[mark.kind];
}

export function setupLevels(terms?: SetupTerms, focus?: LevelFocus, trend?: { ema20: number; ema50: number }) {
  if (!terms) return [];
  const low = Number(terms.entryLow), high = Number(terms.entryHigh);
  const valid = (price: number) => Number.isFinite(price) && price > 0;
  const entry = valid(low) && valid(high) && low <= high
    ? [
      { key: 'entryHigh', price: high, label: 'Entry zone', kind: 'entry', width: 2, style: 'solid' },
      ...(low < high ? [{ key: 'entryLow', price: low, label: '', kind: 'entry', width: 2, style: 'solid' }] as const : []),
    ] as const : [];
  const marks = ([
    ...entry,
    { key: 'targetOne', price: Number(terms.targetOne), label: 'TP1', kind: 'target', width: 3, style: 'dashed' },
    { key: 'targetTwo', price: Number(terms.targetTwo), label: 'TP2', kind: 'target', width: 2, style: 'dotted' },
    { key: 'stop', price: Number(terms.stop), label: 'SL', kind: 'stop', width: 3, style: 'solid' },
  ] as const).filter(mark => valid(mark.price));
  const levels = marks.map(mark => ({
    ...mark, width: (mark.kind === 'entry' ? focus === 'entry' : focus === mark.key) ? 4 as const : mark.width,
  }));
  if ((focus === 'ema20' || focus === 'ema50') && trend && valid(trend[focus])) {
    return [...levels, { key: focus, price: trend[focus], label: focus === 'ema20' ? '1h EMA 20 at analysis' : '1h EMA 50 at analysis',
      kind: 'study', width: 2, style: 'solid' } as const];
  }
  return levels;
}
