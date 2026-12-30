import { randomUUID } from 'node:crypto';
import { and, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { calendarSyncState as state, type Coverage } from '../../db/schemas/calendar-sync-state.schema.ts';
import { economicEvents as events } from '../../db/schemas/economic-events.schema.ts';
import { startOfDay, type CalendarQuery } from './calendar.validator.ts';
import { catalogue, figurePublicationDelay, measures, onsFigureTitles, type Measure, type Release, type Source } from './catalogue.ts';
import { isoDay, localDay, plusDays, scheduleWindow } from './dates.ts';
import { type Figures, observation } from './figures.ts';
import { trimMarketEvents } from './forexfactory.ts';

export async function readSlice(db: Database, sources: Source[], query: CalendarQuery) {
  const { id, from, to, timeZone } = query;
  const start = startOfDay(from, timeZone);
  const end = startOfDay(to, timeZone);
  return db.transaction(async (tx) => {
    const streams = await tx.select().from(state);
    const rows = await tx.select().from(events).where(and(
      id ? eq(events.id, id) : undefined, inArray(events.source, sources),
      or(and(gte(events.scheduledAt, start), lt(events.scheduledAt, end)),
        and(isNull(events.scheduledAt), gte(events.sourceDate, from), lt(events.sourceDate, to))),
    )).limit(501);
    return { rows, streams };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export const calendarReleasePollMs = 5 * 60_000;

export async function claimStream(db: Database, stream: string, trackingRelease = false) {
  await db.insert(state).values({ stream }).onConflictDoNothing();
  const [lease] = await db.update(state).set({
    leaseToken: randomUUID(), leaseUntil: sql`now() + interval '90 seconds'`, lastAttempt: sql`now()`,
  }).where(and(eq(state.stream, stream), or(lte(state.nextDueAt, sql`now()`), trackingRelease
    ? and(isNull(state.failure), lte(state.lastAttempt, sql`now() - ${calendarReleasePollMs} * interval '1 millisecond'`)) : undefined),
    or(isNull(state.leaseUntil), lte(state.leaseUntil, sql`now()`)))).returning();
  return lease;
}

type Lease = typeof state.$inferSelect;

export async function finishStream(db: Database, lease: Lease, delayMs: number, failure: string | null,
  write?: (tx: Transaction) => Promise<Coverage[]>) {
  const owned = and(eq(state.stream, lease.stream), eq(state.leaseToken, lease.leaseToken!),
    gt(state.leaseUntil, sql`clock_timestamp()`));
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(state).where(owned).for('update');
    if (!locked) return false;
    const coverage = await write?.(tx);
    const result = await tx.update(state).set({
      leaseToken: null, leaseUntil: null, failure, failures: failure ? lease.failures + 1 : 0,
      nextDueAt: sql`clock_timestamp() + ${delayMs} * interval '1 millisecond'`,
      ...(failure ? {} : { lastSuccess: sql`clock_timestamp()`, coverage }),
    }).where(owned).returning({ stream: state.stream });
    if (!result.length) throw new Error('Expired calendar lease');
    return true;
  });
}

export function normalize(source: Source, input: Release[], now: Date) {
  const { from, to } = scheduleWindow(now);
  const keys = new Map<string, Release>();
  const periods = new Set<string>();
  for (const row of input) {
    if (row.sourceDate < from || row.sourceDate >= to) continue;
    if (catalogue[row.seriesKey].source !== source) throw new Error('Wrong publisher');
    const old = keys.get(row.occurrenceKey);
    if (old && JSON.stringify(old) === JSON.stringify(row)) continue;
    const period = row.seriesKey + '/' + row.referencePeriod;
    if (old || (row.referencePeriod && periods.has(period))) throw new Error('Ambiguous occurrence');
    keys.set(row.occurrenceKey, row);
    periods.add(period);
  }
  if (!keys.size || keys.size > 500) throw new Error('Unexpected calendar size');
  return [...keys.values()];
}

export async function saveSchedule(tx: Transaction, source: Source, rows: Release[], now: Date) {
  const legacy = source === 'fred' ? or(
    and(eq(events.source, 'bls-cpi'), eq(events.seriesKey, 'usCpi')),
    and(eq(events.source, 'bls-jobs'), eq(events.seriesKey, 'jobs')),
  ) : undefined;
  const previous = await tx.select().from(events).where(or(eq(events.source, source), legacy)).orderBy(events.id).for('update');
  const existing = new Map(previous.map((row) => [row.occurrenceKey, row]));
  if (existing.size !== previous.length) throw new Error('Duplicate stored occurrence identity');
  const today = isoDay(now);
  const seen = new Set<string>();
  const unchanged: string[] = [];
  const additions: Release[] = [];
  for (const row of rows) {
    seen.add(row.occurrenceKey);
    const old = existing.get(row.occurrenceKey);
    if (!old) {
      if (row.referencePeriod && previous.some((p) => p.seriesKey === row.seriesKey && p.referencePeriod === row.referencePeriod)) {
        throw new Error('Unverified replacement');
      }
      additions.push(row);
      continue;
    }
    if (old.seriesKey !== row.seriesKey || old.referencePeriod !== row.referencePeriod
      || (old.sequence !== null && (row.sequence === null || row.sequence < old.sequence))) throw new Error('Conflicting update');
    const moved = old.sourceDate !== row.sourceDate || old.scheduledAt?.getTime() !== row.scheduledAt?.getTime();
    const changed = moved || old.status !== row.status || old.source !== source;
    if (!changed && old.sequence === row.sequence) {
      unchanged.push(old.id);
      continue;
    }
    await tx.update(events).set({
      ...row, source, lastSeenAt: now, revision: old.revision + Number(changed),
      updatedAt: changed ? now : old.updatedAt,
      ...(moved || row.status !== 'scheduled' ? { observations: {} } : {}),
    }).where(eq(events.id, old.id));
  }
  if (additions.length) await tx.insert(events).values(additions.map((row) => ({ ...row, source, lastSeenAt: now })));
  if (unchanged.length) await tx.update(events).set({ lastSeenAt: now }).where(inArray(events.id, unchanged));

  // Rolling feeds drop past rows. Missing future occurrences are uncertain, never cancelled by inference.
  const missing = previous.filter((row) => row.source === source && !seen.has(row.occurrenceKey) && row.status !== 'cancelled'
    && (row.scheduledAt ? row.scheduledAt > now : row.sourceDate >= today));
  const uncertain = missing.filter((row) => row.status !== 'unknown');
  if (uncertain.length) await tx.update(events).set({ status: 'unknown', revision: sql`${events.revision} + 1`, updatedAt: now })
    .where(inArray(events.id, uncertain.map((row) => row.id)));

  const coverage: Coverage[] = [];
  for (const seriesKey of new Set(rows.map((row) => row.seriesKey))) {
    const series = rows.filter((row) => row.seriesKey === seriesKey);
    const dates = series.map((row) => row.sourceDate).sort();
    const periods = series.map((row) => row.referencePeriod).sort();
    const gap = periods.some((period, index) => {
      const prior = periods[index - 1];
      if (!prior || !period) return false;
      if (source === 'eia') return plusDays(prior, 7) !== period;
      if (period.includes('Q')) return true; // Do not infer complete historical estimate coverage.
      return plusDays(period + '-01', -1).slice(0, 7) !== prior;
    });
    coverage.push({
      seriesKey, from: dates[0]!, to: plusDays(dates.at(-1)!, 1),
      partial: gap || source === 'ons' || source === 'fed' || source === 'eurostat'
        || missing.some((row) => row.seriesKey === seriesKey) || series.some((row) => row.status === 'unknown'),
    });
  }
  return coverage;
}

export async function saveFigures(tx: Transaction, key: Measure, figures: Figures, now: Date) {
  const series = measures[key].series;
  const ons = Object.hasOwn(onsFigureTitles, key);
  const cutoff = new Date(now.getTime() - figurePublicationDelay(key));
  // For a date-only FRED event, wait 24 hours after the entire Eastern release day.
  const fredEligible = ons ? undefined : and(eq(events.source, 'fred'), isNull(events.scheduledAt),
    lt(events.sourceDate, localDay(cutoff, 'America/New_York')));
  const rows = await tx.select().from(events).where(and(eq(events.seriesKey, series),
    eq(events.status, 'scheduled'), or(lte(events.scheduledAt, cutoff), fredEligible))).orderBy(events.id).for('update');
  for (const row of rows) {
    if (!row.referencePeriod) continue;
    const value = observation(key, figures, row.referencePeriod, row.sourceDate);
    if (!value) continue;
    const old = row.observations[key];
    const previous = old?.previous ?? value.previous;
    const revisedPrevious = value.previous === null ? old?.revisedPrevious ?? null : value.previous !== previous ? value.previous : null;
    if (old && old.actual === value.actual && old.preliminary === value.preliminary
      && old.previous === previous && old.revisedPrevious === revisedPrevious) continue;
    const next = { ...value, previous, revisedPrevious, asOf: now.toISOString() };
    await tx.update(events).set({
      observations: { ...row.observations, [key]: next }, revision: row.revision + 1, updatedAt: now,
    }).where(eq(events.id, row.id));
  }
  return [];
}

export async function trimHistory(tx: Transaction, now: Date) {
  await tx.delete(events).where(lt(events.sourceDate, plusDays(isoDay(now), -182)));
  await trimMarketEvents(tx, new Date(now.getTime() - 182 * 86400000));
  return [];
}
