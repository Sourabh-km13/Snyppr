import { and, asc, eq, gte, inArray, lt, lte, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { marketEvents } from '../../db/schemas/market-events.schema.ts';
import { economicEvents } from '../../db/schemas/economic-events.schema.ts';
import type { Source } from './catalogue.ts';
import { startOfDay, type CalendarQuery } from './calendar.validator.ts';

// Opt-in third-party source. Forex Factory grants no redistribution rights (see docs/CALENDAR.md).
export const forexFactory = {
  stream: 'forexfactory',
  institution: 'Forex Factory', feed: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
  url: 'https://www.forexfactory.com/calendar', licence: 'https://www.forexfactory.com/notices',
  notice: 'Forecast and previous values: Forex Factory. Third-party estimates, not verified by Snyperr.',
} as const;

const impacts = { Low: 'low', Medium: 'medium', High: 'high', Holiday: 'holiday' } as const;
export type MarketRow = {
  occurrenceKey: string; title: string; currency: string; impact: (typeof impacts)[keyof typeof impacts];
  scheduledAt: Date; forecast: string | null; previous: string | null;
};

const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/;
const text = (value: unknown, max: number) => {
  if (typeof value !== 'string' || value.length > max || /[\p{Cc}]/u.test(value)) throw new Error('Invalid market event text');
  return value.trim();
};

// A malformed row rejects the whole snapshot so the last good week stays in place.
export function parseForexFactory(body: string): MarketRow[] {
  const data: unknown = JSON.parse(body);
  if (!Array.isArray(data) || !data.length || data.length > 500) throw new Error('Unexpected market calendar size');
  const rows = new Map<string, MarketRow>();
  for (const item of data) {
    if (!item || typeof item !== 'object') throw new Error('Invalid market event');
    const { title, country, date, impact, forecast, previous } = item as Record<string, unknown>;
    const name = text(title, 160);
    const currency = country === 'All' ? 'ALL' : country;
    if (!name || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw new Error('Invalid market event');
    if (typeof date !== 'string' || !stamp.test(date) || typeof impact !== 'string' || !Object.hasOwn(impacts, impact)) {
      throw new Error('Invalid market event');
    }
    const scheduledAt = new Date(date);
    if (Number.isNaN(scheduledAt.getTime())) throw new Error('Invalid market event time');
    const row: MarketRow = {
      occurrenceKey: [currency, name, scheduledAt.toISOString()].join('|'), title: name, currency,
      impact: impacts[impact as keyof typeof impacts], scheduledAt,
      forecast: text(forecast ?? '', 40) || null, previous: text(previous ?? '', 40) || null,
    };
    const old = rows.get(row.occurrenceKey);
    if (old && JSON.stringify(old) !== JSON.stringify(row)) throw new Error('Ambiguous market event');
    rows.set(row.occurrenceKey, row);
  }
  return [...rows.values()];
}

// The feed is a full week. Rows inside its time span that it no longer lists were removed or rescheduled.
export async function saveMarketEvents(tx: Transaction, rows: MarketRow[], now: Date) {
  const times = rows.map((row) => row.scheduledAt.getTime());
  const from = new Date(Math.min(...times));
  const to = new Date(Math.max(...times));
  await tx.insert(marketEvents).values(rows.map((row) => ({ ...row, lastSeenAt: now }))).onConflictDoUpdate({
    target: marketEvents.occurrenceKey,
    set: { impact: sql`excluded.impact`, forecast: sql`excluded.forecast`, previous: sql`excluded.previous`, lastSeenAt: now },
  });
  await tx.delete(marketEvents).where(and(gte(marketEvents.scheduledAt, from), lte(marketEvents.scheduledAt, to),
    notInArray(marketEvents.occurrenceKey, rows.map((row) => row.occurrenceKey))));
  return [];
}

export function trimMarketEvents(tx: Transaction, before: Date) {
  return tx.delete(marketEvents).where(lt(marketEvents.scheduledAt, before));
}

export function readMarketEvents(db: Database | Transaction, query: CalendarQuery) {
  return db.select().from(marketEvents).where(and(
    gte(marketEvents.scheduledAt, startOfDay(query.from, query.timeZone)), lt(marketEvents.scheduledAt, startOfDay(query.to, query.timeZone)),
  )).orderBy(asc(marketEvents.scheduledAt), asc(marketEvents.currency), asc(marketEvents.title), asc(marketEvents.id)).limit(501);
}

export function readHighImpactMarketEvents(db: Database, from: Date, to: Date) {
  return db.select().from(marketEvents).where(and(eq(marketEvents.impact, 'high'),
    gte(marketEvents.scheduledAt, from), lte(marketEvents.scheduledAt, to)));
}

export function readMarketOfficialEvents(db: Database | Transaction, query: Pick<CalendarQuery, 'from' | 'to' | 'timeZone'>, sources: Source[]) {
  if (!sources.length) return Promise.resolve([]);
  return db.select().from(economicEvents).where(and(inArray(economicEvents.source, sources),
    gte(economicEvents.scheduledAt, startOfDay(query.from, query.timeZone)),
    lt(economicEvents.scheduledAt, startOfDay(query.to, query.timeZone))));
}
