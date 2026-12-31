import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calendarOutlook, canCountDown, countdown, referenceLabel, statusText, coverageOf, defaultFilters, eventSchema, formatTime, localDay, matches, monthRange, plusDays, shiftMonth, weekStart,
  figureChange, firstUpcoming, forecastJumpDay, isMarketRelease, isTrackingMarketRelease, marketListSchema, matchesMarket, preferencesSchema, scheduleWeek, type CalendarEvent, type CalendarMeta, type CalendarPreferences,
} from '../src/features/calendar/calendar-model.ts';
import { fxOpen, sessionDay, weekendReopen } from '../src/features/calendar/sessions.ts';

const event: CalendarEvent = {
  id: '10000000-0000-0000-0000-000000000001', revision: 1, seriesKey: 'usCpi', source: 'bls-cpi',
  title: 'US consumer price index', region: 'US', institution: 'U.S. Bureau of Labor Statistics', category: 'inflation',
  currency: 'USD', importance: 'high', explanation: 'All-items CPI index level.', sourceUrl: 'https://www.bls.gov/',
  referencePeriod: '2026-11', sourceDate: '2026-12-10', displayDate: '2026-12-10',
  scheduledAt: '2026-12-10T13:30:00.000Z', precision: 'timed', status: 'scheduled', reviewedOn: null, figures: [],
  forecast: null, releasedAt: null, exportEligible: false,
};
const meta: CalendarMeta = {
  serverNow: '2026-12-09T00:00:00Z', timeZone: 'UTC', supported: { from: '2026-09-10', to: '2027-03-10' },
  sources: [{ stream: 'bls-cpi', freshness: 'fresh', degraded: false, checkedAt: '2026-12-09T00:00:00Z',
    institution: event.institution, url: event.sourceUrl, licence: event.sourceUrl, notice: 'BLS',
    coverage: [{ seriesKey: event.seriesKey, from: '2026-12-09', to: '2027-01-10', quality: 'partial' }] }], figureStreams: [],
};

test('the weekly schedule uses civil Sundays across the year boundary', () => {
  const endOfYear = { from: '2026-12-27', to: '2027-01-03' };
  assert.deepEqual(scheduleWeek('2026-12-27'), endOfYear);
  assert.deepEqual(scheduleWeek('2027-01-02'), endOfYear);
  assert.deepEqual(scheduleWeek('2027-01-03'), { from: '2027-01-03', to: '2027-01-10' });
});

test('Gregorian navigation remains Monday-first and clamps leap and short months', () => {
  assert.deepEqual(monthRange('2026-12-01'), { from: '2026-11-30', to: '2027-01-04' });
  assert.deepEqual(monthRange('2026-03-20'), { from: '2026-02-23', to: '2026-04-06' });
  assert.equal(shiftMonth('2028-01-31', 1), '2028-02-29');
  assert.equal(weekStart('2027-01-03'), '2026-12-28');
  assert.equal(plusDays('2026-12-31', 1), '2027-01-01');
});

test('floating dates, numeric zero and HTTPS provenance survive validation', () => {
  const valid = eventSchema.parse({ ...event, figures: [{ key: 'CPI', label: 'CPI-U', unit: 'index points',
    sourceUrl: event.sourceUrl, actual: '0', previous: null, revisedPrevious: null, preliminary: false,
    asOf: '2026-12-11T00:00:00.000Z', vintage: 'latest_available' }] });
  assert.equal(valid.figures[0]?.actual, '0');
  assert.equal(valid.figures[0]?.unit, 'index points');
  assert.equal(eventSchema.safeParse({ ...event, precision: 'date_only' }).success, false);
  assert.equal(eventSchema.safeParse({ ...event, sourceUrl: 'javascript:alert(1)' }).success, false);
  assert.equal(eventSchema.safeParse({ ...event, sourceDate: '2026-02-30' }).success, false);
  assert.equal(localDay(Date.parse('2026-12-10T22:00:00Z'), 'Asia/Kolkata'), '2026-12-11');
  assert.equal(formatTime(event.scheduledAt!, 'Asia/Kolkata'), '19:00');
});

test('filters combine categories, currencies, statuses and search aliases', () => {
  const preferences: CalendarPreferences = { ...defaultFilters, mode: 'simple', view: 'month', zone: null,
    currencies: ['USD', 'GBP'], categories: ['inflation'], statuses: ['scheduled'] };
  assert.equal(matches(event, preferences, 'gold index'), true);
  assert.equal(matches({ ...event, status: 'released' }, preferences, ''), false);
  assert.equal(matches(event, { ...preferences, currencies: ['EUR'] }, ''), false);
  assert.equal(matches(event, preferences, 'payrolls'), false);
  assert.equal(matches({ ...event, seriesKey: 'jobs' }, { ...preferences, categories: [] }, 'nfp'), true);
});

test('coverage stays partial and stale sources cannot produce confirmed upcoming markers', () => {
  const day = { from: '2026-12-10', to: '2026-12-11' };
  assert.equal(coverageOf(meta, day), 'limited');
  assert.equal(coverageOf(meta, { from: '2026-10-01', to: '2026-10-02' }), 'unavailable');
  const now = Date.parse(meta.serverNow);
  assert.ok(canCountDown(event, meta, now));
  assert.equal(canCountDown({ ...event, status: 'provisional' }, meta, now), false);
  assert.equal(coverageOf(meta, { from: '2026-12-08', to: day.to }), 'partial');
  const source = meta.sources[0]!;
  const complete = { ...source, coverage: source.coverage.map(item => ({ ...item, quality: 'covered' as const })) };
  assert.equal(coverageOf({ ...meta, sources: [complete] }, day), 'covered');
  for (const delayed of [{ ...complete, degraded: true }, { ...complete, freshness: 'stale' as const }]) {
    const snapshot = { ...meta, sources: [delayed] };
    assert.equal(canCountDown(event, snapshot, now), false);
    assert.equal(coverageOf(snapshot, day), 'partial');
  }
});

test('countdowns never round up to the next day or extend past the scheduled instant', () => {
  const at = event.scheduledAt!;
  const end = Date.parse(at);
  assert.equal(countdown(at, end - 86_399_000), 'In 23h 59m');
  assert.equal(countdown(at, end - 1), 'In under a minute');
  assert.equal(countdown(at, end), 'Scheduled time passed');
  assert.equal(canCountDown(event, meta, end), false);
});

test('the seven-day outlook picks the earliest confirmed release at the highest available priority', () => {
  const range = { from: '2026-12-09', to: '2026-12-16' };
  const now = Date.parse(meta.serverNow);
  const other = { ...event, importance: 'medium' as const, scheduledAt: '2026-12-10T10:00:00Z' };
  const later = { ...event, scheduledAt: '2026-12-10T20:00:00Z' };
  const provisional = { ...event, status: 'provisional' as const, scheduledAt: '2026-12-10T09:00:00Z' };
  const outside = { ...event, displayDate: range.to };
  const data = { meta, events: [other, outside, later, provisional, event] };
  assert.equal(calendarOutlook(data, range, now, false).next, event);
  assert.equal(calendarOutlook({ ...data, events: [provisional, other] }, range, now, false).next, other);
  const failed = calendarOutlook(data, range, now, true);
  assert.deepEqual(failed.events, [other, later, provisional, event]);
  assert.equal(failed.delayed, true);
  assert.equal(failed.next, undefined);
  assert.equal(calendarOutlook(data, range, now + 12 * 3_600_000, false).next, undefined);
  assert.equal(calendarOutlook(undefined, range, now, true).coverage, 'unavailable');
});

test('FX sessions respect DST in both hemispheres, mismatch weeks and weekend boundaries', () => {
  const hours = (day: string, city: string) => sessionDay(day, 'UTC').tracks.find(track => track.name === city)!.spans;
  assert.equal(formatTime(hours('2026-03-10', 'New York')[0]!.start, 'UTC'), '12:00');
  assert.equal(formatTime(hours('2026-03-10', 'London')[0]!.end, 'UTC'), '17:00');
  assert.equal(formatTime(hours('2026-04-07', 'London')[0]!.end, 'UTC'), '16:00');
  assert.equal(formatTime(hours('2026-01-07', 'Sydney')[0]!.end, 'UTC'), '05:00');
  assert.equal(formatTime(hours('2026-07-07', 'Sydney')[0]!.end, 'UTC'), '06:00');
  assert.equal(fxOpen(Date.parse('2026-03-08T20:59:00Z')), false);
  assert.equal(fxOpen(Date.parse('2026-03-08T21:00:00Z')), true);
  assert.equal(fxOpen(Date.parse('2026-03-13T21:00:00Z')), false);
  assert.ok(sessionDay('2026-11-07', 'America/New_York').tracks.every(track => track.spans.length === 0));
  const day = sessionDay('2026-11-01', 'America/New_York');
  assert.equal(day.end - day.start, 25 * 3_600_000);
  const spring = sessionDay('2026-03-08', 'America/New_York');
  assert.equal(spring.end - spring.start, 23 * 3_600_000);
  const overlap = hours('2026-03-10', 'London')[0]!.end - hours('2026-03-10', 'New York')[0]!.start;
  assert.equal(overlap, 5 * 3_600_000);
});

test('floating dates expire in the display zone without inferring publication', () => {
  const floating = { ...event, status: 'unknown' as const, scheduledAt: null, precision: 'date_only' as const };
  const now = Date.parse('2026-12-10T22:30Z');
  assert.equal(statusText(floating, now, 'Asia/Kolkata'), 'Release date passed');
  assert.equal(statusText(floating, now, 'UTC'), 'Unconfirmed');
  assert.equal(referenceLabel('2026-11'), 'November 2026');
  assert.equal(referenceLabel('2026-Q3'), 'Q3 2026');
  assert.equal(weekendReopen(Date.parse('2026-12-12T15:00Z')), Date.parse('2026-12-13T22:00Z'));
});

test('figure changes retain the precision and units of the reported values', () => {
  assert.deepEqual(figureChange('2.9', '2.7', '%'), { direction: 'up', text: '+0.2 pp' });
  assert.deepEqual(figureChange('0.3', '0.1', '%'), { direction: 'up', text: '+0.2 pp' });
  assert.deepEqual(figureChange('256', '227', 'thousand'), { direction: 'up', text: '+29 thousand' });
  assert.deepEqual(figureChange('1,234.5', '1,200', ''), { direction: 'up', text: '+34.5' });
  assert.deepEqual(figureChange('4.1', '4.3', '%'), { direction: 'down', text: '−0.2 pp' });
  assert.deepEqual(figureChange('2.7', '2.70', '%'), { direction: 'flat', text: 'Unchanged' });
  assert.equal(figureChange(null, '2.7', '%'), null);
  assert.equal(figureChange('n/a', '2.7', '%'), null);
  assert.equal(figureChange('2.7', null, '%'), null);
});

test('the now line finds the first timed release strictly after now', () => {
  const now = Date.parse(meta.serverNow);
  const past: CalendarEvent = { ...event, scheduledAt: '2026-12-08T13:30:00Z' };
  const floating: CalendarEvent = { ...event, scheduledAt: null, precision: 'date_only' };
  assert.equal(firstUpcoming([past, floating, event], now), 2);
  assert.equal(firstUpcoming([past, { ...event, scheduledAt: meta.serverNow }], now), -1);
  assert.equal(firstUpcoming([floating], now), -1);
});

test('market forecasts parse strictly and use the shared importance and currency filters', () => {
  const row = { id: '11111111-1111-4111-8111-111111111111', title: 'Official Bank Rate', currency: 'GBP', impact: 'high' as const,
    scheduledAt: '2026-12-17T12:00:00.000Z', displayDate: '2026-12-17', forecast: '4.25%', previous: null };
  const source = { institution: 'Forex Factory', url: 'https://www.forexfactory.com/calendar', licence: 'https://www.forexfactory.com/notices',
    notice: 'n', checkedAt: '2026-12-17T12:00:00.000Z', degraded: false, freshness: 'fresh' };
  const range = { from: '2026-12-14', to: '2026-12-21' };
  const meta = { serverNow: '2026-12-17T12:00:00.000Z', timeZone: 'UTC', supported: range, range, source };
  assert.equal(marketListSchema.safeParse({ events: [row], meta }).success, true);
  const enriched = { ...row, enrichment: { status: 'released', source: { institution: 'Example official publisher', url: 'https://example.test/release', notice: 'Source notice' },
    actual: '4.25%', officialPrevious: '4.0%', revisedPrevious: null, surprise: '0 pp', referencePeriod: '2026-11', asOf: meta.serverNow,
    preliminary: false, figureUrl: 'https://example.test/series', calculated: false } };
  const parsed = marketListSchema.parse({ events: [enriched], meta });
  const from = '2026-12-30T13:30:00Z';
  const to = '2026-12-30T14:30:00Z';
  const tracking = { ...enriched, enrichment: { ...enriched.enrichment, trackingWindow: { from, to } } };
  assert.equal(isTrackingMarketRelease(tracking, Date.parse(from) - 1), false);
  assert.equal(isTrackingMarketRelease(tracking, Date.parse(from)), true);
  assert.equal(isTrackingMarketRelease(tracking, Date.parse(to)), false);
  assert.equal(parsed.events[0]?.enrichment?.actual, '4.25%');
  assert.equal(marketListSchema.safeParse({ events: [{ ...enriched, enrichment: { ...enriched.enrichment, figureUrl: 'http://example.test' } }], meta }).success, false);
  assert.equal(marketListSchema.safeParse({ events: [{ ...row, impact: 'extreme' }], meta }).success, false);
  const filters: CalendarPreferences = { ...defaultFilters, impact: 'high', mode: 'simple', view: 'forecasts', zone: null };
  assert.equal(matchesMarket(row, filters, ''), true);
  assert.equal(matchesMarket({ ...row, impact: 'low' }, { ...filters, impact: defaultFilters.impact }, ''), true);
  assert.equal(matchesMarket({ ...row, impact: 'low' }, filters, ''), false);
  assert.equal(matchesMarket({ ...row, impact: 'holiday' }, filters, ''), false);
  assert.deepEqual([row, { ...row, impact: 'holiday' as const }].filter(isMarketRelease), [row]);
  assert.equal(matchesMarket(row, { ...filters, currencies: ['USD'] }, ''), false);
  assert.equal(matchesMarket(row, filters, 'bank gbp'), true);
  assert.equal(matchesMarket(row, filters, 'cpi'), false);
  for (const impact of ['all', 'low', 'medium', 'high'] as const) {
    for (const level of ['low', 'medium', 'high'] as const) {
      const selected = { ...filters, impact };
      const expected = impact === 'all' || impact === level;
      assert.equal(matches({ ...event, importance: level }, selected, ''), expected);
      assert.equal(matchesMarket({ ...row, impact: level }, selected, ''), expected);
    }
  }
});

test('saved threshold preferences migrate without discarding currencies or time zone', () => {
  const saved = { currencies: ['GBP'], categories: [], statuses: [], mode: 'simple', view: 'forecasts', zone: 'UTC' };
  for (const [minimum, impact] of [['low', 'all'], ['medium', 'medium'], ['high', 'high']]) {
    assert.deepEqual(preferencesSchema.parse({ ...saved, minimum }), { ...saved, impact });
  }
  assert.deepEqual(preferencesSchema.parse({ ...saved, impact: 'low' }), { ...saved, impact: 'low' });
});

test('forecast jump selects today or the next available day in the filtered range', () => {
  const events = [{ displayDate: '2026-12-18' }, { displayDate: '2026-12-14' }, { displayDate: '2026-12-16' }];
  assert.equal(forecastJumpDay(events, '2026-12-16'), '2026-12-16');
  assert.equal(forecastJumpDay(events, '2026-12-17'), '2026-12-18');
  assert.equal(forecastJumpDay(events, '2026-12-19'), undefined);
  assert.equal(forecastJumpDay([], '2026-12-16'), undefined);
});
