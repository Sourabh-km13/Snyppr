import { eq, inArray } from 'drizzle-orm';
import { calendarSyncState } from '../../db/schemas/calendar-sync-state.schema.ts';
import type { Logger } from 'pino';
import type { Database, Transaction } from '../../db/client.ts';
import type { Coverage } from '../../db/schemas/calendar-sync-state.schema.ts';
import { calendarReleasePollMs, claimStream, finishStream, normalize, saveFigures, saveSchedule, trimHistory } from './calendar.repository.ts';
import { catalogue, measureStreams, measures, onsFigureTitles, type Measure, type Source } from './catalogue.ts';
import { parseSubscription } from './ical.ts';
import { parseCpiBatch, parseFigures } from './figures.ts';
import { parseFed, parsePetroleum } from './us-schedules.ts';
import { transportDetail, UpstreamError, type FredResponses, type Reader } from './reader.ts';
import { isReviewedSource, parseReviewed } from './central-banks.ts';
import { parseFred } from './fred.ts';
import { parseForexFactory, readHighImpactMarketEvents, readMarketOfficialEvents, saveMarketEvents } from './forexfactory.ts';
import { marketFigureWindows } from './market-enrichment.ts';
import { isoDay, plusDays } from './dates.ts';

const hour = 3600000;

export function schedule(source: Source, body: string | FredResponses, now: Date) {
  if (source === 'fred') {
    if (typeof body === 'string') throw new UpstreamError('fred_format');
    return normalize(source, parseFred(body, now), now);
  }
  if (isReviewedSource(source)) return normalize(source, parseReviewed(source, now), now);
  if (typeof body !== 'string') throw new UpstreamError('format');
  const rows = source === 'fed' ? parseFed(body, now) : source === 'eia' ? parsePetroleum(body, now) : parseSubscription(source, body);
  return normalize(source, rows, now);
}

export function streamsFor(sources: Source[]) {
  return measureStreams.filter((key) => sources.includes(catalogue[measures[key].series].source));
}

type Stream = Source | Measure | 'forexfactory' | 'retention';

async function trackingWindows(db: Database, sources: Source[], now: Date, through: Date) {
  // Include yesterday's releases because BLS observations are delayed by 24 hours.
  const from = new Date(+now - 26 * hour);
  const rows = await readHighImpactMarketEvents(db, from, through);
  if (!rows.length) return [];
  const official = await readMarketOfficialEvents(db,
    { from: isoDay(from), to: plusDays(isoDay(through), 1), timeZone: 'UTC' }, sources);
  return marketFigureWindows(rows, official, sources, now);
}

export async function nextCalendarWake(db: Database, sources: Source[], marketEvents: boolean, now = new Date()) {
  const figures = streamsFor(sources);
  const streams: Stream[] = [...sources, ...figures, 'retention'];
  if (marketEvents) streams.push('forexfactory');
  const rows = await db.select().from(calendarSyncState).where(inArray(calendarSyncState.stream, streams));
  const state = new Map(rows.map(row => [row.stream, row]));
  let next = Infinity;
  for (const stream of streams) {
    if (Object.hasOwn(measures, stream) && !state.get(catalogue[measures[stream as Measure].series].source)?.lastSuccess) continue;
    const row = state.get(stream);
    next = Math.min(next, Math.max(row?.nextDueAt.getTime() ?? +now, row?.leaseUntil?.getTime() ?? 0));
  }
  if (marketEvents && figures.length && next > +now) {
    for (const window of await trackingWindows(db, sources, now, new Date(next))) {
      const row = state.get(window.stream);
      if (row?.failure || !row?.lastAttempt) continue;
      const due = Math.max(+now, window.from, +row.lastAttempt + calendarReleasePollMs, row.leaseUntil?.getTime() ?? 0);
      if (due < window.to) next = Math.min(next, due);
    }
  }
  return next;
}

async function runStream(db: Database, logger: Logger, stream: Stream, read: Reader, signal: AbortSignal, trackingRelease = false) {
  if (Object.hasOwn(measures, stream)) {
    const source = catalogue[measures[stream as Measure].series].source;
    const [scheduleState] = await db.select({ lastSuccess: calendarSyncState.lastSuccess })
      .from(calendarSyncState).where(eq(calendarSyncState.stream, source));
    if (!scheduleState?.lastSuccess) return;
  }
  const lease = await claimStream(db, stream, trackingRelease);
  if (!lease) return;
  let stage = 'network';
  try {
    const body = stream === 'retention' || isReviewedSource(stream) ? '' : await read(stream, signal);
    signal.throwIfAborted();
    const now = new Date();
    stage = 'format';
    let write: (tx: Transaction) => Promise<Coverage[]>;
    let count = 0;
    if (stream === 'retention') {
      write = (tx) => trimHistory(tx, now);
    } else if (Object.hasOwn(measures, stream)) {
      const key = stream as Measure;
      if (typeof body !== 'string') throw new UpstreamError('format');
      const batch = key === 'CUUR0000SA0' ? parseCpiBatch(body) : [{ key, figures: parseFigures(key, body) }];
      count = batch.reduce((sum, item) => sum + item.figures.values.size, 0);
      write = async (tx) => {
        for (const item of batch) await saveFigures(tx, item.key, item.figures, now);
        return [];
      };
    } else if (stream === 'forexfactory') {
      if (typeof body !== 'string') throw new UpstreamError('format');
      const rows = parseForexFactory(body);
      count = rows.length;
      write = (tx) => saveMarketEvents(tx, rows, now);
    } else {
      const source = stream as Source;
      const rows = schedule(source, body, now);
      count = rows.length;
      write = (tx) => saveSchedule(tx, source, rows, now);
    }
    stage = 'reconciliation';
    const saved = await finishStream(db, lease, (stream === 'retention' ? 24 : stream === 'forexfactory' ? 1 : 6) * hour, null, write);
    if (saved) logger.info({ stream, count }, 'Calendar stream updated');
    else logger.warn({ stream }, 'Calendar lease superseded');
    return saved;
  } catch (error) {
    const upstream = error instanceof UpstreamError;
    const code = upstream ? error.message : stage;
    const wait = upstream ? error.retryMs : 0;
    // Local or transient transport failures (DNS, reset, timeout) retry sooner than publisher refusals.
    const transport = stage === 'network' && (!upstream || code === 'fred_request_failed');
    const detail = upstream ? error.detail : transport ? transportDetail(error) : undefined;
    const minimum = ['http_401', 'http_403'].includes(code) ? 24 * hour
      : Object.hasOwn(measures, stream) && !Object.hasOwn(onsFigureTitles, stream) ? 4 * hour : 15 * 60000;
    const delay = Math.max(minimum, wait, Math.min(transport ? hour : 6 * hour, 900000 * 2 ** Math.min(lease.failures, 5)));
    await finishStream(db, lease, delay + Math.floor(Math.random() * 60000), (detail ? code + ':' + detail : code).slice(0, 40));
    logger.warn({ stream, code, detail, failures: lease.failures + 1, retryMinutes: Math.round(delay / 60000) },
      'Calendar update failed, retaining prior snapshot');
    return false;
  }
}

export async function syncDue(db: Database, logger: Logger, sources: Source[], read: Reader, signal: AbortSignal, marketEvents = false) {
  let succeeded = true;
  async function run(stream: Stream, trackingRelease = false) {
    try {
      if (await runStream(db, logger, stream, read, signal, trackingRelease) === false) succeeded = false;
    } catch {
      succeeded = false;
      logger.error({ stream }, 'Calendar database operation failed');
    }
  }
  for (const stream of [...(marketEvents ? ['forexfactory'] as const : []), ...sources]) {
    if (signal.aborted) return false;
    await run(stream);
  }
  const figures = streamsFor(sources);
  let tracking: ReadonlySet<Stream> = new Set();
  if (marketEvents && figures.length && !signal.aborted) {
    try {
      const now = new Date();
      const windows = await trackingWindows(db, sources, now, now);
      tracking = new Set(windows.filter(window => window.from <= +now && +now < window.to).map(window => window.stream));
    } catch {
      succeeded = false;
      logger.error('High-impact calendar tracking lookup failed');
    }
  }
  for (const stream of [...tracking, ...figures.filter(stream => !tracking.has(stream)), 'retention'] as Stream[]) {
    if (signal.aborted) return false;
    await run(stream, tracking.has(stream));
  }
  return succeeded;
}

export function startCalendar(db: Database, logger: Logger, sources: Source[], reader: Reader, marketEvents = false) {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  async function run() {
    const succeeded = await syncDue(db, logger, sources, reader, controller.signal, marketEvents);
    if (controller.signal.aborted) return;
    let wait = 60_000;
    try {
      const next = await nextCalendarWake(db, sources, marketEvents);
      wait = Math.max(succeeded ? 1_000 : 60_000, next - Date.now());
    } catch {
      logger.error('Calendar next import time could not be read');
    }
    if (!controller.signal.aborted) {
      timer = setTimeout(() => { pending = run(); }, Math.min(wait, 2_147_483_647));
      timer.unref();
    }
  }
  let pending = run();
  return async () => {
    clearTimeout(timer);
    controller.abort();
    await pending;
  };
}
