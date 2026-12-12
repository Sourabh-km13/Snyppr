import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCalendarConfig } from '../src/modules/calendar/calendar.config.ts';
import { startOfDay, validateQuery } from '../src/modules/calendar/calendar.validator.ts';
import { eastern } from '../src/modules/calendar/dates.ts';
import { observation, parseFigures } from '../src/modules/calendar/figures.ts';
import { calendarReader, UpstreamError } from '../src/modules/calendar/reader.ts';
import { schedule } from '../src/modules/calendar/sync.service.ts';

const now = new Date('2026-12-12T00:00Z');
function calendar(...events: string[]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.map((body) => 'BEGIN:VEVENT\n' + body + '\nEND:VEVENT'), 'END:VCALENDAR'].join('\n');
}

test('calendar has explicit network opt-in and validates source and agent configuration', () => {
  assert.deepEqual(readCalendarConfig({}).sources, ['bea', 'ons', 'eurostat', 'fed', 'eia']);
  assert.equal(readCalendarConfig({}).sync, false);
  assert.throws(() => readCalendarConfig({ CALENDAR_SYNC_ENABLED: 'true' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_ENABLED: 'yes' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_SOURCES: 'unknown' }));
  assert.throws(() => readCalendarConfig({ CALENDAR_SYNC_ENABLED: 'true', CALENDAR_CONTACT_URL: 'https://user:secret@example.test' }));
  assert.deepEqual(readCalendarConfig({ CALENDAR_SOURCES: 'ons,bea,ons' }).sources, ['ons', 'bea']);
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

test('US reporting month and Eastern clock come from tables, EIA exceptions override Wednesdays', () => {
  const bls = 'Schedule of Releases for the Employment Situation<table><tbody><tr><td>November 2026</td><td>Dec. 04, 2026</td><td>08:30 AM</td></tr></tbody></table>';
  const [release] = schedule('bls-jobs', bls, now);
  assert.equal(release?.referencePeriod, '2026-11');
  assert.equal(release?.scheduledAt?.toISOString(), '2026-12-04T13:30:00.000Z');
  assert.throws(() => schedule('bls-cpi', bls, now));
  const eia = 'The standard release time and day of the week will be at 10:30 a.m. eastern time on Wednesday with the following exceptions.'
    + '<table><tbody><!-- 2027 --><tr><th>January 15, 2027</th><td>January 21, 2027</td><td>Thursday</td><td>12:00 p.m.</td><td>A</td></tr>'
    + '<tr><th>February 12, 2027</th><td>February 18, 2027</td><td>Thursday</td><td>12:00 p.m.</td><td>B</td></tr></tbody></table>';
  const oil = schedule('eia', eia, now);
  assert.equal(oil.length, 5);
  assert.equal(oil[0]?.scheduledAt?.toISOString(), '2027-01-21T17:00:00.000Z');
  assert.equal(oil[1]?.scheduledAt?.toISOString(), '2027-01-27T15:30:00.000Z');
  assert.throws(() => schedule('eia', eia.replace('Thursday', 'Tuesday'), now));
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
