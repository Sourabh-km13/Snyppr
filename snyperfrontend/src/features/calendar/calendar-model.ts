import { z } from 'zod';
import { calendarEventIdPattern } from './calendar-link.ts';

export const daySchema = z.iso.date();
export const eventId = z.string().regex(calendarEventIdPattern);
const instant = z.iso.datetime();
const https = z.url({ protocol: /^https$/ });
const rangeSchema = z.object({ from: daySchema, to: daySchema });
export const importanceSchema = z.enum(['low', 'medium', 'high']);
export const statusSchema = z.enum(['scheduled', 'provisional', 'released', 'unknown', 'postponed', 'cancelled']);
const figureSchema = z.object({
  key: z.string(), label: z.string(), unit: z.string(), sourceUrl: https,
  actual: z.string().nullable(), previous: z.string().nullable(), revisedPrevious: z.string().nullable(),
  preliminary: z.boolean().nullable(), asOf: instant.nullable(), vintage: z.literal('latest_available'),
});
export const eventSchema = z.object({
  id: eventId, revision: z.number().int().positive(), seriesKey: z.string(), source: z.string(), title: z.string(),
  region: z.string(), institution: z.string(), category: z.string(), currency: z.string(),
  importance: importanceSchema, explanation: z.string(), sourceUrl: https, referencePeriod: z.string().nullable(),
  sourceDate: daySchema, displayDate: daySchema, scheduledAt: instant.nullable(), precision: z.enum(['timed', 'date_only']),
  status: statusSchema, reviewedOn: daySchema.nullable(), figures: z.array(figureSchema),
  forecast: z.null(), releasedAt: z.null(), exportEligible: z.literal(false),
}).refine(e => (e.precision === 'timed') === Boolean(e.scheduledAt));

const healthSchema = z.object({
  stream: z.string(), freshness: z.enum(['fresh', 'stale', 'unavailable']),
  checkedAt: instant.nullable(), degraded: z.boolean(),
});
const sourceSchema = healthSchema.extend({
  institution: z.string(), url: https, licence: https, notice: z.string(),
  coverage: z.array(z.object({ seriesKey: z.string(), from: daySchema.nullable(), to: daySchema.nullable(),
    quality: z.enum(['covered', 'partial', 'uncovered']) })),
});
const metaSchema = z.object({
  serverNow: instant, timeZone: z.string(), supported: rangeSchema, range: rangeSchema.optional(),
  sources: z.array(sourceSchema), figureStreams: z.array(healthSchema),
});
export const listSchema = z.object({ events: z.array(eventSchema), meta: metaSchema });
export const detailSchema = z.object({ event: eventSchema, meta: metaSchema });
export const marketEventSchema = z.object({
  id: z.uuid(), title: z.string(), currency: z.string(), impact: z.enum(['low', 'medium', 'high', 'holiday']),
  scheduledAt: instant, displayDate: daySchema, forecast: z.string().nullable(), previous: z.string().nullable(),
  sourceLink: z.object({ kind: z.enum(['publisher', 'calendar']), label: z.string(), url: https }).optional(),
  enrichment: z.object({
    source: z.object({ institution: z.string(), url: https, notice: z.string() }).nullable(),
    status: z.enum(['unmapped', 'source_only', 'pending', 'unavailable', 'released']),
    actual: z.string().nullable(), officialPrevious: z.string().nullable(), revisedPrevious: z.string().nullable(),
    surprise: z.string().nullable(), referencePeriod: z.string().nullable(), asOf: instant.nullable(),
    preliminary: z.boolean().nullable(), figureUrl: https.nullable(), calculated: z.boolean(),
    trackingWindow: z.object({ from: instant, to: instant }).nullable().optional(),
  }).optional(),
});
export const marketListSchema = z.object({
  events: z.array(marketEventSchema),
  meta: z.object({
    serverNow: instant, timeZone: z.string(), supported: rangeSchema, range: rangeSchema,
    source: z.object({
      institution: z.string(), url: https, licence: https, notice: z.string(), checkedAt: instant,
      degraded: z.boolean(), freshness: z.enum(['fresh', 'stale']),
    }),
  }),
});
export type MarketEvent = z.infer<typeof marketEventSchema>;
export function isMarketRelease(event: MarketEvent): event is MarketEvent & { impact: 'low' | 'medium' | 'high' } {
  return event.impact !== 'holiday';
}
export type MarketList = z.infer<typeof marketListSchema>;
export function isTrackingMarketRelease(event: MarketEvent, now: number) {
  const window = event.enrichment?.trackingWindow;
  return !!window && Date.parse(window.from) <= now && now < Date.parse(window.to);
}
export type CalendarEvent = z.infer<typeof eventSchema>;
export type CalendarMeta = z.infer<typeof metaSchema>;
export type CalendarList = z.infer<typeof listSchema>;
export type CalendarRange = z.infer<typeof rangeSchema>;

export const dayMs = 86_400_000;
const isoDay = (instant: number) => new Date(instant).toISOString().slice(0, 10);
export const plusDays = (day: string, count: number) => isoDay(Date.parse(day) + count * dayMs);
export const clampDay = (day: string, range: CalendarRange) =>
  day < range.from ? range.from : day >= range.to ? plusDays(range.to, -1) : day;
export const daysIn = ({ from, to }: CalendarRange) =>
  Array.from({ length: Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / dayMs)) }, (_, i) => plusDays(from, i));
export const weekStart = (day: string) => plusDays(day, -((new Date(day).getUTCDay() + 6) % 7));
export function scheduleWeek(day: string): CalendarRange {
  const from = plusDays(day, -new Date(day).getUTCDay());
  return { from, to: plusDays(from, 7) };
}
export function monthRange(day: string): CalendarRange {
  const first = day.slice(0, 7) + '-01';
  const after = shiftMonth(first, 1);
  return { from: weekStart(first), to: plusDays(weekStart(plusDays(after, -1)), 7) };
}

export function shiftMonth(day: string, count: number) {
  const date = new Date(day.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + count);
  const month = isoDay(date.getTime()).slice(0, 7);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return month + '-' + String(Math.min(Number(day.slice(-2)), date.getUTCDate())).padStart(2, '0');
}

export function localDay(instant: number, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}
export function formatDay(day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(day));
}
export function formatTime(instant: string | number, timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(typeof instant === 'string' ? Date.parse(instant) : instant);
}

export function validZone(zone: string) {
  if (!/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone) || zone.length > 80) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}
export function deviceZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return validZone(zone) ? zone : 'UTC';
}

export const categories: Record<string, string> = {
  inflation: 'Inflation', employment: 'Labour', growth: 'Growth', consumption: 'Consumption',
  trade: 'Trade', policy: 'Policy', energy: 'Energy',
};
export const statuses: Record<CalendarEvent['status'], string> = {
  scheduled: 'Scheduled', provisional: 'Provisional', released: 'Released',
  unknown: 'Unconfirmed', postponed: 'Postponed', cancelled: 'Cancelled',
};

const impactFilterSchema = z.union([z.literal('all'), importanceSchema]);
export const preferencesSchema = z.object({
  zone: z.string().refine(validZone).nullable(), view: z.enum(['month', 'week', 'agenda', 'forecasts']),
  mode: z.enum(['simple', 'detailed']), impact: impactFilterSchema.optional(), minimum: importanceSchema.optional(),
  currencies: z.array(z.string()),
  categories: z.array(z.string()), statuses: z.array(statusSchema),
}).transform(({ impact, minimum, ...preferences }) => ({
  ...preferences,
  impact: impact ?? (minimum === 'medium' || minimum === 'high' ? minimum : 'all'),
}));
export type CalendarPreferences = z.infer<typeof preferencesSchema>;
export const defaultFilters = { impact: 'all', currencies: [], categories: [], statuses: [] } satisfies
  Pick<CalendarPreferences, 'impact' | 'currencies' | 'categories' | 'statuses'>;

export const isActive = (event: CalendarEvent) => event.status !== 'cancelled' && event.status !== 'postponed';
export function isUpcoming(event: CalendarEvent, today: string, now: number) {
  if (!isActive(event) || event.status === 'released') return false;
  return event.scheduledAt ? Date.parse(event.scheduledAt) > now : event.displayDate >= today;
}

const equityMarkets = new Map([
  ['GBP', 'UK equity indices'],
  ['EUR', 'Euro area equity indices'],
  ['CAD', 'Canadian equity indices'],
  ['JPY', 'Japanese equity indices'],
  ['CHF', 'Swiss equity indices'],
  ['AUD', 'Australian equity indices'],
  ['NZD', 'New Zealand equity indices'],
]);
export function markets(event: Pick<CalendarEvent, 'category' | 'currency'>) {
  if (event.category === 'energy') return ['Crude oil', event.currency];
  if (event.currency === 'USD') return ['USD', 'Gold', 'US equity indices', 'BTC'];
  const equityMarket = equityMarkets.get(event.currency);
  return equityMarket ? [event.currency, equityMarket] : [event.currency];
}
export function matches(event: CalendarEvent, filters: CalendarPreferences, search: string) {
  if (filters.impact !== 'all' && event.importance !== filters.impact) return false;
  if (filters.currencies.length && !filters.currencies.includes(event.currency)) return false;
  if (filters.categories.length && !filters.categories.includes(event.category)) return false;
  if (filters.statuses.length && !filters.statuses.includes(event.status)) return false;
  const aliases: Record<string, string> = { jobs: 'NFP jobs', pce: 'PCE inflation', petroleum: 'EIA oil', fomc: 'Fed rates', hicp: 'CPI HICP', hicpFlash: 'CPI HICP' };
  const text = [event.title, event.institution, event.seriesKey, aliases[event.seriesKey], ...markets(event)].join(' ').toLowerCase();
  return search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}

export function matchesMarket(event: MarketEvent, filters: CalendarPreferences, search: string) {
  if (filters.impact !== 'all' && event.impact !== filters.impact) return false;
  if (filters.currencies.length && !filters.currencies.includes(event.currency)) return false;
  const text = (event.title + ' ' + event.currency).toLowerCase();
  return search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}

export function forecastJumpDay(events: readonly Pick<MarketEvent, 'displayDate'>[], today: string) {
  return events.map(event => event.displayDate).filter(day => day >= today).sort()[0];
}

export function referenceLabel(period: string) {
  if (/^\d{4}-Q[1-4]$/.test(period)) return period.slice(5) + ' ' + period.slice(0, 4);
  if (/^\d{4}-\d{2}$/.test(period)) return formatDay(period + '-01', { month: 'long', year: 'numeric' });
  return daySchema.safeParse(period).success ? formatDay(period, { dateStyle: 'medium' }) : period;
}

export function statusText(event: CalendarEvent, now: number, zone: string) {
  if (event.status === 'unknown' || event.status === 'scheduled' || event.status === 'provisional') {
    if (event.scheduledAt && Date.parse(event.scheduledAt) <= now) return 'Scheduled time passed';
    if (!event.scheduledAt && event.displayDate < localDay(now, zone)) return 'Release date passed';
    if (event.status === 'scheduled' && !event.scheduledAt) return 'Date only';
  }
  return statuses[event.status];
}

export function coverageOf(meta: CalendarMeta, range: CalendarRange) {
  const intervals = meta.sources.flatMap(source => source.coverage);
  const overlaps = intervals.filter(item => item.from && item.to && item.from < range.to && item.to > range.from);
  if (!overlaps.length) return 'unavailable';
  if (meta.sources.some(source => source.degraded || source.freshness !== 'fresh' || !source.coverage.length)) return 'partial';
  // Rolling publishers can omit whole series. A listed count only describes the
  // selected feeds. Reserve warnings for lost health or missing publisher windows.
  const spansRange = meta.sources.every(source => source.coverage.some(item =>
    item.from && item.to && item.from <= range.from && item.to >= range.to));
  if (intervals.some(item => item.quality === 'covered' && (!item.from || !item.to || item.from > range.from || item.to < range.to))) return 'partial';
  if (!spansRange) return 'partial';
  return intervals.every(item => item.quality === 'covered' && item.from! <= range.from && item.to! >= range.to)
    ? 'covered' : 'limited';
}

export function canCountDown(event: CalendarEvent, meta: CalendarMeta, now: number) {
  const source = meta.sources.find(entry => entry.stream === event.source);
  return event.status === 'scheduled' && event.scheduledAt !== null && Date.parse(event.scheduledAt) > now
    && source?.freshness === 'fresh' && !source.degraded && source.checkedAt !== null
    && now - Date.parse(source.checkedAt) < 12 * 3_600_000;
}

export function calendarOutlook(data: CalendarList | undefined, range: CalendarRange, now: number, refreshFailed: boolean) {
  const events = data?.events.filter(event => isActive(event) && event.displayDate >= range.from && event.displayDate < range.to) ?? [];
  const coverage = data ? coverageOf(data.meta, range) : 'unavailable';
  const delayed = refreshFailed || Boolean(data?.meta.sources.some(source => source.degraded || source.freshness === 'stale'
    || (source.checkedAt !== null && now - Date.parse(source.checkedAt) >= 12 * 3_600_000)));
  const timed = data && !refreshFailed && coverage !== 'unavailable'
    ? events.filter((event): event is CalendarEvent & { scheduledAt: string } => event.scheduledAt !== null && canCountDown(event, data.meta, now))
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    : [];
  const next = timed.find(event => event.importance === 'high') ?? timed.find(event => event.importance === 'medium') ?? timed[0];
  return { events, coverage, delayed, next };
}

export function countdown(instant: string, now: number) {
  const remaining = Date.parse(instant) - now;
  if (remaining <= 0) return 'Scheduled time passed';
  if (remaining < 60_000) return 'In under a minute';
  const minutes = Math.floor(remaining / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  if (days) return 'In ' + days + 'd ' + hours + 'h';
  if (hours) return 'In ' + hours + 'h ' + minutes % 60 + 'm';
  return 'In ' + minutes + 'm';
}

export function firstUpcoming(events: CalendarEvent[], now: number) {
  return events.findIndex(event => event.scheduledAt !== null && Date.parse(event.scheduledAt) > now);
}

const plainNumber = /^-?\d+(\.\d+)?$/;
const places = (value: string) => value.split('.')[1]?.length ?? 0;

export function figureChange(actual: string | null, base: string | null, unit: string) {
  if (actual === null || base === null) return null;
  const a = actual.replace(/,/g, '').trim();
  const b = base.replace(/,/g, '').trim();
  if (!plainNumber.test(a) || !plainNumber.test(b)) return null;
  const digits = Math.max(places(a), places(b));
  const difference = Number(a) - Number(b);
  if (digits > 100 || !Number.isFinite(difference)) return null;
  const diff = Number(difference.toFixed(digits));
  if (diff === 0) return { direction: 'flat', text: 'Unchanged' } as const;
  const suffix = unit === '%' ? ' pp' : unit ? ' ' + unit : '';
  return { direction: diff > 0 ? 'up' : 'down', text: (diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(digits) + suffix } as const;
}
