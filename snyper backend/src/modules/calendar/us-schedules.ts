import type { Release, Series } from './catalogue.ts';
import { eastern, isoDay, monthPeriod, pad, plusDays, usDate } from './dates.ts';

function timed(seriesKey: Series, period: string, day: string, time: string): Release {
  return {
    seriesKey, occurrenceKey: seriesKey + '/' + period, referencePeriod: period,
    sourceDate: day, scheduledAt: eastern(day, time), sequence: null, status: 'scheduled',
  };
}

// Read only the designated table's plain-text cells. Reject changed layouts as a unit.
function tableRows(body: string, heading: string, columns: number) {
  const start = body.indexOf(heading);
  const end = body.indexOf('</table>', start);
  const table = body.slice(start, end);
  const section = /<tbody>([\s\S]*?)<\/tbody>/.exec(table)?.[1];
  if (start < 0 || end < 0 || !section) throw new Error('Missing release table');
  const rows = section.replace(/<!--\s*20\d\d\s*-->/g, '').trim().split(/<\/tr>\s*/);
  if (rows.pop() !== '' || !rows.length) throw new Error('Incomplete release table');
  return rows.map((row) => {
    const cells = [...row.matchAll(/<t[dh](?: [^>]*)?>([^<]*)<\/t[dh]>/g)].map((cell) => cell[1]!.trim());
    if (!row.startsWith('<tr') || cells.length !== columns || cells.some((cell) => !cell)) throw new Error('Unexpected columns');
    return cells;
  });
}

export function parseBls(source: 'bls-cpi' | 'bls-jobs', body: string) {
  const cpi = source === 'bls-cpi';
  const heading = 'Schedule of Releases for the ' + (cpi ? 'Consumer Price Index' : 'Employment Situation');
  return tableRows(body, heading, 3).map(([month, date, time]) => {
    const period = monthPeriod(month!);
    const day = usDate(date!);
    if (day.slice(0, 7) <= period || day > plusDays(period + '-01', 100)) throw new Error('Unexpected reference period');
    return timed(cpi ? 'usCpi' : 'jobs', period, day, time!);
  });
}

export function parsePetroleum(body: string, now: Date) {
  const heading = 'The standard release time and day of the week will be at 10:30 a.m. eastern time on Wednesday with the following exceptions.';
  const exceptions = new Map<string, Release>();
  for (const [week, date, weekday, time] of tableRows(body, heading, 5)) {
    const friday = usDate(week!);
    const day = usDate(date!);
    if (new Date(friday).getUTCDay() !== 5 || day <= friday || day > plusDays(friday, 10)
      || new Date(day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) !== weekday || exceptions.has(friday)) {
      throw new Error('Invalid holiday schedule');
    }
    exceptions.set(friday, timed('petroleum', friday, day, time!));
  }
  const dates = [...exceptions.keys()].sort();
  const releases: Release[] = [];
  // Bound the weekly rule by the actual exception table. Do not project beyond its last row.
  for (let day = dates[0]!; day <= dates.at(-1)!; day = plusDays(day, 7)) {
    if (day < plusDays(isoDay(now), -190)) continue;
    if (day > plusDays(isoDay(now), 93)) break;
    releases.push(exceptions.get(day) ?? timed('petroleum', day, plusDays(day, 5), '10:30 AM'));
  }
  return releases;
}

export function parseFed(body: string, now: Date) {
  const { events } = JSON.parse(body);
  if (!Array.isArray(events)) throw new Error('Invalid Board calendar');
  const releases: Release[] = [];
  const first = plusDays(isoDay(now), -183).slice(0, 7);
  for (const event of events) {
    if (event.type !== 'FOMC' || event.title !== 'FOMC Meeting' || event.month < first || event.month === '2027-10') continue;
    if (!/^20\d\d-[01]\d$/.test(event.month) || !/^\d{1,2}$/.test(event.days) || !event.description?.includes('Two-day meeting')) {
      throw new Error('Unexpected FOMC meeting');
    }
    const day = event.month + '-' + pad(Number(event.days));
    // Require a matching press conference. A meeting alone need not announce a decision.
    if (events.some((other) => other.title === 'FOMC Press Conference' && other.month === event.month && other.days === event.days)) {
      releases.push({ ...timed('fomc', event.month, day, event.time), referencePeriod: null });
    }
  }
  if (!releases.length) throw new Error('Missing timed Fed calendar');
  // Board's revised tentative 2027 schedule, 12 Nov 2026. October is strategy only.
  // https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm
  // Supplement only beyond the monthly feed and expire at the start of the meeting month.
  for (const date of ['01-27', '03-17', '04-28', '06-09', '07-28', '09-15', '11-17']) {
    const day = '2027-' + date;
    const month = day.slice(0, 7);
    if (month <= isoDay(now).slice(0, 7) || events.some((event) => event.type === 'FOMC' && event.month === month)) continue;
    releases.push({ seriesKey: 'fomc', occurrenceKey: 'fomc/' + month, referencePeriod: null,
      sourceDate: day, scheduledAt: null, sequence: null, status: 'provisional' });
  }
  return releases;
}
