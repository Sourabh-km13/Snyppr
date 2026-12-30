import type { RequestHandler } from 'express';
import type { Database } from '../../db/client.ts';
import { readSlice } from './calendar.repository.ts';
import { validateQuery } from './calendar.validator.ts';
import { catalogue, measures, measureKeys, measureStream, publishers, type EventRow, type Series, type Source } from './catalogue.ts';
import { localDay } from './dates.ts';
import { isReviewedSource, reviewedDecisions } from './central-banks.ts';
import { eq } from 'drizzle-orm';
import { calendarSyncState } from '../../db/schemas/calendar-sync-state.schema.ts';
import { forexFactory, readMarketEvents, readMarketOfficialEvents } from './forexfactory.ts';
import { enrichMarketEvents } from './market-enrichment.ts';

function present(row: EventRow, zone: string, now: Date) {
  const series = catalogue[row.seriesKey as Series];
  const { currency, region, institution, url } = publishers[series.source];
  const elapsed = row.scheduledAt ? row.scheduledAt <= now : row.sourceDate < localDay(now, zone);
  const figures = measureKeys.filter((key) => measures[key].series === row.seriesKey).map((key) => {
    const { label, unit, url } = measures[key];
    const value = row.status === 'scheduled' && elapsed ? row.observations[key] : undefined;
    return {
      key, label, unit, sourceUrl: url, actual: value?.actual ?? null,
      previous: value?.previous ?? null, revisedPrevious: value?.revisedPrevious ?? null,
      preliminary: value?.preliminary ?? null, asOf: value?.asOf ?? null, vintage: 'latest_available',
    };
  });
  const released = figures.some((figure) => figure.actual !== null);
  const unverified = elapsed && (row.status === 'scheduled' || row.status === 'provisional');
  const sourceUrl = series.source === 'fed' && !row.scheduledAt
    ? 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm' : url;
  const reviewedOn = isReviewedSource(series.source) ? reviewedDecisions[series.source].reviewedOn
    : series.source === 'fed' && !row.scheduledAt ? '2026-12-12' : null;
  return {
    id: row.id, revision: row.revision, seriesKey: row.seriesKey, ...series, currency, region, institution, sourceUrl,
    sourceDate: row.sourceDate, referencePeriod: row.referencePeriod,
    displayDate: row.scheduledAt ? localDay(row.scheduledAt, zone) : row.sourceDate,
    scheduledAt: row.scheduledAt?.toISOString() ?? null, precision: row.scheduledAt ? 'timed' : 'date_only',
    status: released ? 'released' : unverified ? 'unknown' : row.status,
    reviewedOn,
    figures, forecast: null, releasedAt: null, exportEligible: false,
  };
}

export function createCalendarController(db: Database, sources: Source[]): RequestHandler {
  return async (req, res) => {
    const now = new Date();
    const id = req.params.id;
    const query = validateQuery(req.query, typeof id === 'string' ? id : undefined, now);
    if (!query) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid calendar range, event ID or time zone.' } });
      return;
    }
    const { rows, streams } = await readSlice(db, sources, query);
    const state = new Map(streams.map((s) => [s.stream, s]));
    function health(stream: string) {
      const record = state.get(stream);
      const checkedAt = record?.lastSuccess ?? null;
      const freshness = !checkedAt ? 'unavailable' : now.getTime() - checkedAt.getTime() >= 12 * 3600000 ? 'stale' : 'fresh';
      return { stream, freshness, checkedAt, degraded: !!record?.failure };
    }
    if (!sources.some((source) => state.get(source)?.lastSuccess)) {
      res.status(503).json({ error: { code: 'CALENDAR_UNAVAILABLE', message: 'No calendar snapshot is available.' } });
      return;
    }
    if (rows.length > 500) {
      res.status(422).json({ error: { code: 'RANGE_TOO_DENSE', message: 'Request a smaller date range.' } });
      return;
    }
    const events = rows.map((row) => present(row, query.timeZone, now)).sort((a, b) =>
      a.displayDate.localeCompare(b.displayDate) || (a.scheduledAt ?? 'Z').localeCompare(b.scheduledAt ?? 'Z') || a.id.localeCompare(b.id));
    const meta = {
      serverNow: now, timeZone: query.timeZone, supported: query.supported,
      range: query.id ? undefined : { from: query.from, to: query.to },
      sources: sources.map((source) => {
        const { institution, url, licence, notice } = publishers[source];
        const coverage = Object.entries(catalogue).filter(([, item]) => item.source === source).map(([seriesKey]) => {
          const interval = state.get(source)?.coverage.find((entry) => entry.seriesKey === seriesKey);
          return { seriesKey, from: interval?.from ?? null, to: interval?.to ?? null,
            quality: !interval ? 'uncovered' : interval.partial ? 'partial' : 'covered' };
        });
        return { ...health(source), institution, url, licence, notice, coverage };
      }),
      figureStreams: measureKeys.filter(key => sources.includes(catalogue[measures[key].series].source))
        .map(key => ({ ...health(measureStream(key)), stream: key })),
    };
    if (query.id && !events.length) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Calendar event not found.' } });
      return;
    }
    res.json(query.id ? { event: events[0], meta } : { events, meta });
  };
}

export function createMarketEventsController(db: Database, sources: Source[] = []): RequestHandler {
  return async (req, res) => {
    const now = new Date();
    const query = validateQuery(req.query, undefined, now);
    if (!query) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid calendar range or time zone.' } });
      return;
    }
    const { state, rows, official } = await db.transaction(async (tx) => {
      const [state] = await tx.select().from(calendarSyncState).where(eq(calendarSyncState.stream, forexFactory.stream));
      const rows = await readMarketEvents(tx, query);
      const official = rows.length > 500 ? [] : await readMarketOfficialEvents(tx, query, sources);
      return { state, rows, official };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
    if (!state?.lastSuccess) {
      res.status(503).json({ error: { code: 'CALENDAR_UNAVAILABLE', message: 'No market forecast snapshot is available.' } });
      return;
    }
    if (rows.length > 500) {
      res.status(422).json({ error: { code: 'RANGE_TOO_DENSE', message: 'Request a smaller date range.' } });
      return;
    }
    const { institution, url, licence, notice } = forexFactory;
    res.json({
      events: enrichMarketEvents(rows, official, sources, now).map((row) => ({
        id: row.id, title: row.title, currency: row.currency, impact: row.impact, scheduledAt: row.scheduledAt.toISOString(),
        displayDate: localDay(row.scheduledAt, query.timeZone), forecast: row.forecast, previous: row.previous, enrichment: row.enrichment,
        sourceLink: row.enrichment.source
          ? { kind: 'publisher', label: row.enrichment.source.institution, url: row.enrichment.source.url }
          : { kind: 'calendar', label: `${institution} calendar`, url },
      })),
      meta: {
        serverNow: now, timeZone: query.timeZone, supported: query.supported, range: { from: query.from, to: query.to },
        source: {
          institution, url, licence, notice, checkedAt: state.lastSuccess, degraded: !!state.failure,
          freshness: now.getTime() - state.lastSuccess.getTime() >= 12 * 3600000 ? 'stale' : 'fresh',
        },
      },
    });
  };
}
