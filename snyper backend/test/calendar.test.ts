import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readCalendarConfig } from '../src/modules/calendar/calendar.config.ts';
import { parseReviewed, reviewedDecisions, zonedInstant } from '../src/modules/calendar/central-banks.ts';
import { catalogue, cpiBatchIds, publishers, type BankSource, type EventRow } from '../src/modules/calendar/catalogue.ts';
import { startOfDay, validateQuery } from '../src/modules/calendar/calendar.validator.ts';
import { eastern, plusDays, scheduleWindow, validDate } from '../src/modules/calendar/dates.ts';
import { observation, parseCpiBatch, parseFigures } from '../src/modules/calendar/figures.ts';
import { parseFred, reviewedBlsDates, validateFredReferencePeriod } from '../src/modules/calendar/fred.ts';
import { calendarReader, transportDetail, UpstreamError, type FredResponses } from '../src/modules/calendar/reader.ts';
import { schedule, streamsFor } from '../src/modules/calendar/sync.service.ts';
import { parseForexFactory } from '../src/modules/calendar/forexfactory.ts';
import { activeMarketFigureStreams, enrichMarketEvents, forecastSurprise } from '../src/modules/calendar/market-enrichment.ts';

const now = new Date('2026-12-12T00:00Z');

test('CPI batch uses one BLS request and computes comparable seasonal monthly and unadjusted annual changes', async t => {
  const sample = cpiBatchIds.map(seriesID => ({ seriesID, data: [
    { year: '2025', period: 'M11', value: '100', footnotes: [] },
    { year: '2026', period: 'M10', value: '102', footnotes: [] },
    { year: '2026', period: 'M11', value: '103', footnotes: [] },
  ] }));
  const body = JSON.stringify({ status: 'REQUEST_SUCCEEDED', Results: { series: sample } });
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init: RequestInit) => {
    assert.equal(String(input), 'https://api.bls.gov/publicAPI/v1/timeseries/data/');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), { seriesid: cpiBatchIds });
    return new Response(body, { headers: { 'content-type': 'application/json' } });
  });
  const result = await calendarReader('test')('CUUR0000SA0', new AbortController().signal);
  assert.equal(typeof result, 'string');
  const batch = parseCpiBatch(result as string);
  assert.deepEqual(batch.map(({ key, figures }) => [key, observation(key, figures, '2026-11', '2026-12-10')?.actual]), [
    ['CUUR0000SA0', '103'], ['usCpiAnnual', '3.0'], ['usCpiMonthly', '1.0'], ['usCoreCpiAnnual', '3.0'], ['usCoreCpiMonthly', '1.0'],
  ]);
  assert.equal(observation('usCpiAnnual', batch[1]!.figures, '2026-10', '2026-11-10'), undefined);
  assert.throws(() => parseCpiBatch(JSON.stringify({ status: 'REQUEST_SUCCEEDED', Results: { series: sample.slice(1) } })));
});

test('market enrichment matches currency, indicator and exact official occurrence, with unit-safe surprises', () => {
  const scheduledAt = new Date('2026-12-10T13:30:00Z');
  const row = { title: ' CPI y/y ', currency: 'USD', scheduledAt, forecast: '2.7%' };
  const official: EventRow = {
    id: 'official', source: 'fred', occurrenceKey: 'usCpi/2026-11', seriesKey: 'usCpi', referencePeriod: '2026-11',
    sequence: null, sourceDate: '2026-12-10', scheduledAt, status: 'scheduled', revision: 1,
    lastSeenAt: now, createdAt: now, updatedAt: now, observations: {
      CUUR0000SA0: { actual: '320', previous: '310', revisedPrevious: null, preliminary: false, asOf: now.toISOString() },
      usCpiAnnual: { actual: '3.0', previous: '2.9', revisedPrevious: '2.8', preliminary: false, asOf: now.toISOString() },
    },
  };
  const read = (input = row, records = [official], sources: ['fred'] | [] = ['fred'], clock = now) =>
    enrichMarketEvents([input], records, sources, clock)[0]!.enrichment;
  const value = read();
  assert.equal(value.status, 'released');
  assert.equal(value.actual, '3.0%');
  assert.equal(value.officialPrevious, '2.9%');
  assert.equal(value.revisedPrevious, '2.8%');
  assert.equal(value.surprise, '+0.3 pp');
  assert.equal(value.source?.institution, 'U.S. Bureau of Labor Statistics');
  assert.equal(read({ ...row, title: 'CPI m/m' }).actual, null);
  assert.equal(read({ ...row, currency: 'GBP' }).actual, null);
  assert.equal(read({ ...row, scheduledAt: new Date('2026-12-10T14:30Z') }).actual, null);
  assert.equal(read(row, [official, { ...official, id: 'ambiguous' }]).actual, null);
  assert.equal(read(row, [{ ...official, status: 'cancelled' }]).actual, null);
  assert.equal(read(row, [official], []).actual, null);
  assert.equal(read(row, [official], ['fred'], new Date('2026-12-09')).status, 'pending');
  assert.equal(read({ ...row, title: 'Mystery index' }).status, 'unmapped');
  const exactTitle = { ...row, title: catalogue.usCpi.title };
  assert.equal(read(exactTitle).source?.institution, publishers.fred.institution);
  assert.equal(read(exactTitle, [official, { ...official, id: 'ambiguous' }]).source, null);
  assert.equal(read({ ...exactTitle, currency: 'GBP' }).source, null);
  assert.equal(read({ ...row, title: 'Federal Funds Rate' }).status, 'source_only');
  assert.equal(read({ ...row, title: 'FOMC Member New Member Speaks' }).source?.institution, 'Federal Reserve System');
  assert.equal(read({ ...row, title: 'German Flash Manufacturing PMI', currency: 'EUR' }).source?.institution, 'S&P Global PMI');
  assert.equal(read({ ...row, title: 'Spanish Flash CPI y/y', currency: 'EUR' }).source?.institution, 'Instituto Nacional de Estadística');

  const high = { ...row, impact: 'high' as const };
  const nextDay = new Date(+scheduledAt + 86_400_000);
  assert.equal(enrichMarketEvents([high], [official], ['fred'], nextDay)[0]?.enrichment.trackingWindow?.from, nextDay.toISOString());
  assert.deepEqual([...activeMarketFigureStreams([high], [official], ['fred'], nextDay)], ['CUUR0000SA0']);
  assert.equal(activeMarketFigureStreams([high], [official], ['fred'], new Date(+nextDay - 1)).size, 0);
  assert.equal(activeMarketFigureStreams([high], [official], ['fred'], new Date(+nextDay + 3_600_000)).size, 0);
  assert.equal(activeMarketFigureStreams([high], [official, { ...official, id: 'ambiguous' }], ['fred'], nextDay).size, 0);
  assert.equal(activeMarketFigureStreams([{ ...high, impact: 'medium' }], [official], ['fred'], nextDay).size, 0);
  assert.equal(forecastSurprise('125', '0.12M', 'thousand jobs'), '+5K');
  assert.equal(forecastSurprise('125', '120%', 'thousand jobs'), null);
  assert.equal(forecastSurprise('2.4', '<2.50%', '%'), null);
  assert.equal(forecastSurprise('0.0', '0%', '%'), '0 pp');
});
function calendar(...events: string[]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.map((body) => 'BEGIN:VEVENT\n' + body + '\nEND:VEVENT'), 'END:VCALENDAR'].join('\n');
}

test('calendar has explicit network opt-in and validates source and agent configuration', () => {
  assert.deepEqual(readCalendarConfig({}).sources, ['bea', 'ons', 'eurostat', 'fed', 'eia', 'ecb', 'boe', 'boc', 'boj', 'snb', 'rba', 'rbnz']);
  assert.equal(readCalendarConfig({}).sync, false);
  assert.throws(() => readCalendarConfig({ CALENDAR_SYNC_ENABLED: 'true' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_ENABLED: 'yes' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_SOURCES: 'unknown' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_SOURCES: 'fed,fred' }),
    { message: 'FRED_API_KEY is required when CALENDAR_SOURCES includes fred' });
  assert.throws(() => readCalendarConfig({ CALENDAR_SOURCES: 'fred', FRED_API_KEY: '   ' }), /FRED_API_KEY is required/);
  const testKey = randomBytes(16).toString('hex');
  assert.equal(readCalendarConfig({ CALENDAR_SOURCES: 'fred', FRED_API_KEY: testKey }).fredApiKey, testKey);
  assert.throws(() => readCalendarConfig({ CALENDAR_SYNC_ENABLED: 'true', CALENDAR_CONTACT_URL: 'https://user:secret@example.test' }));
  assert.deepEqual(readCalendarConfig({ CALENDAR_SOURCES: 'ons,bea,ons' }).sources, ['ons', 'bea']);
});

test('reviewed rate decisions stay inside the calendar ingestion window', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const ecb = parseReviewed('ecb', now);
  assert.deepEqual(ecb.map((event) => event.sourceDate), ['2026-07-23', '2026-09-10', '2026-10-29', '2026-12-17', '2027-02-04']);
  assert.equal(ecb[0]?.scheduledAt?.toISOString(), '2026-07-23T12:15:00.000Z');
  const anchor = ecb.find((event) => event.sourceDate === '2026-12-17');
  assert.equal(anchor?.scheduledAt?.toISOString(), '2026-12-17T13:15:00.000Z');
  assert.equal(anchor?.occurrenceKey, 'ecbRate/2026-12-17');
  assert.equal(anchor?.status, 'scheduled');
  assert.equal(anchor?.referencePeriod, null);
  assert.equal(anchor?.sequence, null);
  assert.equal(parseReviewed('boj', now).find((event) => event.sourceDate === '2026-12-18')?.scheduledAt, null);
  assert.deepEqual(parseReviewed('ecb', new Date('2030-01-01T00:00:00Z')), []);
});

test('reviewed schedules use ordered unique official dates and reject ambiguous local times', async () => {
  for (const [source, review] of Object.entries(reviewedDecisions)) {
    const bank = source as BankSource;
    const days = review.dates.map(({ day }) => day);
    assert.ok(days.every(validDate));
    assert.deepEqual(days, [...new Set(days)].sort());
    assert.equal(review.url, publishers[bank].url);
    assert.equal(publishers[bank].feed, null);
    const events = parseReviewed(bank, new Date('2026-12-15T00:00:00Z'));
    assert.equal(new Set(events.map((event) => event.occurrenceKey)).size, events.length);
  }
  assert.throws(() => zonedInstant('2027-03-28', '02:30', 'Europe/Berlin'), /Ambiguous or missing/);
  assert.throws(() => zonedInstant('2027-10-31', '02:30', 'Europe/Berlin'), /Ambiguous or missing/);
  await assert.rejects(calendarReader('SnyperCalendar/1.0')('ecb', new AbortController().signal), /Reviewed schedules have no feed/);
});

test('range validation and display boundaries account for short, long and half-hour days', () => {
  const query = { from: '2026-12-01', to: '2027-01-12', timeZone: 'Asia/Kolkata' };
  assert.ok(validateQuery(query, undefined, now));
  for (const change of [{ to: '2027-01-13' }, { to: query.from }, { timeZone: 'Asia/Unknown' }, { timeZone: '+05:30' },
    { from: '2026-11-31' }, { from: [query.from] }, { extra: 'parameter' }]) {
    assert.equal(validateQuery({ ...query, ...change }, undefined, now), undefined);
  }
  const ny = (day: string) => startOfDay(day, 'America/New_York').getTime();
  assert.equal(ny('2026-03-09') - ny('2026-03-08'), 23 * 3600000);
  assert.equal(ny('2026-11-02') - ny('2026-11-01'), 25 * 3600000);
  assert.equal(startOfDay(query.from, query.timeZone).toISOString(), '2026-11-30T18:30:00.000Z');
  assert.throws(() => eastern('2026-11-01', '01:30 AM'));
  assert.throws(() => eastern('2026-03-08', '02:30 AM'));
});

test('subscription normalization rejects conflicts, truncated snapshots and unsupported recurrence', () => {
  const event = 'UID:pce\nSUMMARY:Personal Income and Outlays\\, Novem\r\n ber 2026\nDTSTART;VALUE=DATE-TIME:20261223T133000Z\nSEQUENCE:2';
  const rows = schedule('bea', calendar(event, event), now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.referencePeriod, '2026-11');
  assert.equal(rows[0]?.scheduledAt?.toISOString(), '2026-12-23T13:30:00.000Z');
  for (const body of [calendar(event).slice(0, -2), calendar(event + '\nRRULE:FREQ=WEEKLY'),
    calendar(event, event.replace('pce', 'other')), calendar(event.replace('133000Z', '133000')),
    calendar(event.replace('20261223', '20261232')), calendar(event.replace('UID:pce', ''))]) {
    assert.throws(() => schedule('bea', body, now));
  }
});

test('only the ONS primary release survives, and Eurostat date listings survive UID churn', () => {
  const cpi = 'UID:uk\nSTATUS:Provisional\nDTSTART:20261216T070000Z\nSUMMARY:Consumer price inflation, UK: November 2026';
  const rows = schedule('ons', calendar(cpi, cpi.replace('UID:uk', 'UID:series') + ' time series'), now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.status, 'provisional');
  const eu = 'UID:temporary\nDTSTART;VALUE=DATE:20261216\nSUMMARY:Inflation (HICP)';
  const euro = schedule('eurostat', calendar(eu), now);
  assert.deepEqual(schedule('eurostat', calendar(eu.replace('temporary', 'regenerated')), now), euro);
  assert.equal(euro[0]?.scheduledAt, null);
  assert.equal(euro[0]?.sourceDate, '2026-12-16');
});

test('EIA exceptions override Wednesdays and use the stated Eastern clock', () => {
  const eia = 'The standard release time and day of the week will be at 10:30 a.m. eastern time on Wednesday with the following exceptions.'
    + '<table><tbody><!-- 2027 --><tr><th>January 15, 2027</th><td>January 21, 2027</td><td>Thursday</td><td>12:00 p.m.</td><td>A</td></tr>'
    + '<tr><th>February 12, 2027</th><td>February 18, 2027</td><td>Thursday</td><td>12:00 p.m.</td><td>B</td></tr></tbody></table>';
  const oil = schedule('eia', eia, now);
  assert.equal(oil.length, 5);
  assert.equal(oil[0]?.scheduledAt?.toISOString(), '2027-01-21T17:00:00.000Z');
  assert.equal(oil[1]?.scheduledAt?.toISOString(), '2027-01-27T15:30:00.000Z');
  assert.throws(() => schedule('eia', eia.replace('Thursday', 'Tuesday'), now));
});

const fredNow = new Date('2026-12-15T12:00:00Z');
const fixture = JSON.parse(readFileSync(new URL('./fixtures/fred/release-dates.json', import.meta.url), 'utf8'));
const fredFixture: FredResponses = { usCpi: JSON.stringify(fixture.usCpi), jobs: JSON.stringify(fixture.jobs) };

test('FRED dates win, reviewed BLS dates fill later months, and both use the 8:30 a.m. Eastern release', () => {
  assert.deepEqual(scheduleWindow(fredNow), { from: '2026-06-16', to: '2027-03-18' });
  assert.ok(scheduleWindow(fredNow).from > '2025-11-30');
  const rows = schedule('fred', fredFixture, fredNow);
  // The fixture's 2026-12-17 CPI date overrides the reviewed 2026-12-10 for the same reference month.
  assert.deepEqual(rows.map(({ occurrenceKey, sourceDate, referencePeriod, scheduledAt }) =>
    [occurrenceKey, sourceDate, referencePeriod, scheduledAt?.toISOString()]), [
    ['usCpi/2026-11', '2026-12-17', '2026-11', '2026-12-17T13:30:00.000Z'],
    ['usCpi/2026-12', '2027-01-13', '2026-12', '2027-01-13T13:30:00.000Z'],
    ['usCpi/2027-01', '2027-02-11', '2027-01', '2027-02-11T13:30:00.000Z'],
    ['usCpi/2027-02', '2027-03-10', '2027-02', '2027-03-10T13:30:00.000Z'],
    ['jobs/2026-11', '2026-12-04', '2026-11', '2026-12-04T13:30:00.000Z'],
    ['jobs/2026-12', '2027-01-08', '2026-12', '2027-01-08T13:30:00.000Z'],
    ['jobs/2027-01', '2027-02-05', '2027-01', '2027-02-05T13:30:00.000Z'],
    ['jobs/2027-02', '2027-03-05', '2027-02', '2027-03-05T13:30:00.000Z'],
  ]);
  assert.equal(parseFred(fredFixture, new Date('2027-06-01T12:00Z')).find((row) => row.occurrenceKey === 'jobs/2027-05')
    ?.scheduledAt?.toISOString(), '2027-06-04T12:30:00.000Z', 'daylight saving time uses UTC-4');
  for (const dates of Object.values(reviewedBlsDates)) {
    assert.deepEqual([...dates].sort(), [...dates], 'reviewed dates stay sorted');
    for (const day of dates) assert.doesNotThrow(() => validateFredReferencePeriod(day, plusDays(day.slice(0, 7) + '-01', -1).slice(0, 7)));
  }
  assert.ok(rows.every(({ sequence, status }) => sequence === null && status === 'scheduled'));
});

test('FRED rejects invalid reference bounds and duplicate release months', () => {
  assert.doesNotThrow(() => validateFredReferencePeriod('2026-12-10', '2026-09'));
  assert.throws(() => validateFredReferencePeriod('2026-12-11', '2026-09'), /fred_invalid_reference_period/);
  assert.throws(() => validateFredReferencePeriod('2026-11-30', '2026-11'), /fred_invalid_reference_period/);
  const usCpi = JSON.stringify({ release_dates: ['2027-01-13', '2027-01-22'].map((date) => ({ release_id: 10, date })) });
  assert.throws(() => parseFred({ ...fredFixture, usCpi }, fredNow), /fred_duplicate_reference_period/);
  assert.throws(() => parseFred(fredFixture, new Date('2026-05-30T00:00Z')), /fred_reference_window/);
});

test('FRED drives the three existing BLS series without changing how their figures are parsed', () => {
  const configured = streamsFor(['fred']);
  assert.deepEqual(configured, ['CUUR0000SA0', 'CES0000000001', 'LNS14000000']);
  const expected = [
    { actual: '320', previous: '310', preliminary: false },
    { actual: '10', previous: '10', preliminary: false },
    { actual: '4.3', previous: '4.2', preliminary: false },
  ];
  const samples = [['300', '310', '320'], ['100', '110', '120'], ['4.1', '4.2', '4.3']];
  for (const [index, key] of configured.entries()) {
    const data = samples[index]!.map((value, month) => ({ year: '2026', period: 'M' + (9 + month).toString().padStart(2, '0'), value, footnotes: [] }));
    const figures = parseFigures(key, JSON.stringify({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: key, data }] } }));
    assert.deepEqual(observation(key, figures, '2026-11', '2026-12-17'), expected[index]);
  }
});

test('FRED fetches each allowed release once and redacts transport errors', async (t) => {
  const testKey = randomBytes(16).toString('hex');
  const read = calendarReader('test', testKey);
  const signal = new AbortController().signal;
  const calls: string[] = [];
  let fail = false;
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init: RequestInit) => {
    const url = new URL(input);
    const id = url.searchParams.get('release_id');
    if (fail) throw new Error('Request failed at ' + url);
    calls.push(id ?? '');
    assert.ok(url.searchParams.get('api_key') === testKey, 'FRED authentication parameter missing');
    assert.equal(url.hostname, 'api.stlouisfed.org');
    assert.equal(url.pathname, '/fred/release/dates');
    assert.equal(url.searchParams.get('include_release_dates_with_no_data'), 'true');
    assert.equal(url.searchParams.get('realtime_start'), scheduleWindow(new Date()).from);
    assert.equal(url.searchParams.get('sort_order'), 'asc');
    assert.equal(url.searchParams.get('file_type'), 'json');
    assert.equal(init.redirect, 'error');
    return new Response(JSON.stringify({ release_dates: [] }), { headers: { 'content-type': 'application/json' } });
  });
  await read('fred', signal);
  assert.deepEqual(calls, ['10', '50']);
  fail = true;
  await assert.rejects(read('fred', signal), (error: unknown) => error instanceof UpstreamError
    && error.message === 'fred_request_failed' && !error.message.includes(testKey) && error.cause === undefined);
});

test('transport failure detail names the cause without echoing messages', () => {
  const refused = new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
  assert.equal(transportDetail(refused), 'ECONNREFUSED');
  assert.equal(transportDetail(new TypeError('fetch failed', { cause: { errors: [{ code: 'ETIMEDOUT' }] } })), 'ETIMEDOUT');
  assert.equal(transportDetail(new TypeError('fetch failed', { cause: new Error('unexpected redirect') })), 'redirect');
  assert.equal(transportDetail(new DOMException('timed out', 'TimeoutError')), 'TimeoutError');
  assert.equal(transportDetail(null), 'unknown');
  // A message or code carrying a secret or free text never becomes detail.
  const testKey = randomBytes(16).toString('hex');
  const leaky = new Error('GET https://api.example/?api_key=' + testKey, { cause: { code: 'api_key=' + testKey } });
  assert.equal(transportDetail(leaky), 'unknown');
  assert.equal(transportDetail(new Error('GET ?api_key=' + testKey)), 'Error');
  assert.equal(transportDetail(Object.assign(new Error('x'), { name: 'bad name ' + testKey })), 'unknown');
});

test('Board minutes and strategy meetings cannot produce decisions', () => {
  const events = ['2027-09', '2027-10'].flatMap((month) => ['FOMC Meeting', 'FOMC Minutes', 'FOMC Press Conference']
    .map((title) => ({ title, type: 'FOMC', month, days: '15', time: '2:00 p.m.', description: 'Two-day meeting' })));
  const rows = schedule('fed', JSON.stringify({ events }), new Date('2027-09-10'));
  assert.equal(rows[0]?.scheduledAt?.toISOString(), '2027-09-15T18:00:00.000Z');
  assert.equal(rows.some((row) => row.sourceDate.startsWith('2027-10')), false);
  assert.equal(rows.at(-1)?.status, 'provisional');
});

test('figures require exact series, publication and periods, payroll differences use adjacent months', () => {
  const csv = ['"Title","CPI ANNUAL RATE 00: ALL ITEMS 2015=100"', '"CDID","D7G7"', '"Source dataset ID","MM23"',
    '"PreUnit",""', '"Unit","%"', '"Release date","16-12-2026"', '"2026","3.1"', '"2026 NOV","0.0"'].join('\n');
  const cpi = parseFigures('D7G7', csv);
  assert.equal(observation('D7G7', cpi, '2026-11', '2026-12-16')?.actual, '0.0');
  assert.equal(observation('D7G7', cpi, '2026-11', '2026-12-17'), undefined);
  assert.throws(() => parseFigures('D7G7', csv.replace('MM23', 'other')));
  const monthly = csv.replace('CPI ANNUAL RATE', 'CPI MONTHLY RATE').replace('D7G7', 'D7OE');
  const core = csv.replace('CPI ANNUAL RATE 00: ALL ITEMS', 'CPI 12mth: Excluding Energy, food, alcoholic beverages & tobacco').replace('D7G7', 'DKO8');
  assert.equal(observation('D7OE', parseFigures('D7OE', monthly), '2026-11', '2026-12-16')?.actual, '0.0');
  assert.equal(observation('DKO8', parseFigures('DKO8', core), '2026-11', '2026-12-16')?.actual, '0.0');
  assert.throws(() => parseFigures('D7OE', core));
  const key = 'CES0000000001';
  const data = ['100', '110', '105'].map((value, index) => ({
    year: '2026', period: 'M' + (10 + index), value, footnotes: index === 2 ? [{ code: 'P' }] : [{}],
  }));
  const body = JSON.stringify({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: key, data }] } });
  const figures = parseFigures(key, body);
  assert.deepEqual(observation(key, figures, '2026-12', ''), { actual: '-5', previous: '10', preliminary: true });
  assert.equal(observation(key, figures, '2026-10', ''), undefined);
  assert.throws(() => parseFigures('LNS14000000', body));
  assert.throws(() => parseFigures(key, body.replace('REQUEST_SUCCEEDED', 'REQUEST_FAILED')));
});

test('reader rejects upstream errors, oversized data and unexpected content types', async (t) => {
  const read = () => calendarReader('test')('bea', new AbortController().signal);
  let response = new Response('', { status: 429, headers: { 'retry-after': '7200' } });
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(read, (error) => error instanceof UpstreamError && error.retryMs === 7200000);
  response = new Response('', { status: 403 });
  await assert.rejects(read, /http_403/);
  response = new Response('oops', { headers: { 'content-type': 'text/html' } });
  await assert.rejects(read, /format/);
  response = new Response('x'.repeat(1048577));
  await assert.rejects(read, /oversized/);
});

test('Forex Factory is opt-in and its weekly snapshot parses strictly', () => {
  assert.equal(readCalendarConfig({}).marketEvents, false);
  assert.equal(readCalendarConfig({ CALENDAR_FOREXFACTORY_ENABLED: 'true' }).marketEvents, true);
  assert.throws(() => readCalendarConfig({ CALENDAR_FOREXFACTORY_ENABLED: 'yes' }));
  const row = { title: 'Official Bank Rate', country: 'GBP', date: '2026-12-17T07:00:00-05:00', impact: 'High', forecast: '4.25%', previous: '' };
  const [parsed] = parseForexFactory(JSON.stringify([row, { ...row }, { ...row, title: 'G20 Meetings', country: 'All', impact: 'Low' }]));
  assert.deepEqual([parsed!.currency, parsed!.impact, parsed!.forecast, parsed!.previous, parsed!.scheduledAt.toISOString()],
    ['GBP', 'high', '4.25%', null, '2026-12-17T12:00:00.000Z']);
  assert.equal(parseForexFactory(JSON.stringify([row, { ...row, title: 'G20 Meetings', country: 'All' }]))[1]!.currency, 'ALL');
  assert.equal(parseForexFactory(JSON.stringify([row, row])).length, 1);
  for (const bad of [[], {}, [{ ...row, impact: 'Extreme' }], [{ ...row, date: '2026-12-17' }], [{ ...row, country: 'Britain' }],
    [row, { ...row, forecast: '4.50%' }], [{ ...row, title: '' }]]) {
    assert.throws(() => parseForexFactory(JSON.stringify(bad)));
  }
});
