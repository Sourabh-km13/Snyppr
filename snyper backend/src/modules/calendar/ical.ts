import { type Release, type Series } from './catalogue.ts';
import { localDay, monthPeriod, validDate } from './dates.ts';

type Subscription = 'ons' | 'bea' | 'eurostat';
const indicators = new Map<string, Series>([
  ['Inflation (HICP)', 'hicp'], ['Flash estimate inflation euro area', 'hicpFlash'],
  ['Unemployment', 'euJobs'], ['GDP main aggregates and employment', 'euGdp'],
  ['Preliminary flash estimate GDP - EU and euro area', 'euGdpFirst'],
  ['Flash estimate GDP and employment - EU and euro area', 'euGdpFlash'],
]);

function classify(source: Subscription, title: string): [Series, string | null] | undefined {
  if (source === 'eurostat') {
    const key = indicators.get(title);
    if (key) return [key, null];
  } else if (source === 'ons') {
    const match = /^(Consumer price inflation, UK|GDP monthly estimate, UK|Retail sales[;,] Great Britain|UK Labour Market):? ([A-Za-z]+ 20\d\d)$/i.exec(title);
    if (!match) return;
    if (/^UK Labour/i.test(title)) return ['ukLabour', null]; // Edition month spans multiple observation periods.
    const series = /^Consumer/i.test(title) ? 'ukCpi' : /^GDP/i.test(title) ? 'ukGdp' : 'ukRetail';
    return [series, monthPeriod(match[2]!)];
  } else {
    const month = /^(Personal Income and Outlays|U\.S\. International Trade in Goods and Services), ([A-Za-z]+)(?: and Annual)? (20\d\d)$/.exec(title);
    if (month) return [month[1]!.startsWith('Personal') ? 'pce' : 'trade', monthPeriod(month[2] + ' ' + month[3])];
    const gdp = /^GDP \((Advance|Second|Third) Estimate\).*?, ([1-4])(?:st|nd|rd|th) Quarter(?: and Year)? (20\d\d)/.exec(title);
    if (gdp) return [gdp[1] === 'Advance' ? 'gdpAdvance' : gdp[1] === 'Second' ? 'gdpSecond' : 'gdpThird', gdp[3] + '-Q' + gdp[2]];
  }
}

function parseEvent(source: Subscription, lines: string[]): Release | undefined {
  const fields = new Map<string, string>();
  for (const line of lines) {
    const split = line.indexOf(':');
    const property = line.slice(0, split).toUpperCase();
    const name = property.split(';')[0]!;
    if (['RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID', 'BEGIN', 'END'].includes(name)) throw new Error('Unsupported calendar component');
    if (!['DTSTART', 'SUMMARY', 'STATUS', 'UID', 'SEQUENCE'].includes(name)) continue;
    if (fields.has(name) || split <= 0) throw new Error('Invalid property');
    if (name === 'DTSTART' && !/^DTSTART(;VALUE=DATE(-TIME)?)?$/.test(property)) throw new Error('Unsupported clock');
    fields.set(name, line.slice(split + 1).trim());
  }
  const title = fields.get('SUMMARY')?.replace(/\\([,;\\])/g, '$1');
  const uid = fields.get('UID');
  const start = fields.get('DTSTART');
  if (!title || !uid || uid.length > 256 || !start) throw new Error('Incomplete calendar event');
  const classification = classify(source, title);
  if (!classification) return;
  const [seriesKey, referencePeriod] = classification;
  const date = start.replace(/^(\d{4})(\d\d)(\d\d).*$/, '$1-$2-$3');
  if (!validDate(date)) throw new Error('Invalid date');
  let scheduledAt = null;
  if (source === 'eurostat') {
    if (!/^\d{8}$/.test(start)) throw new Error('Expected floating date');
  } else {
    const time = /^\d{8}T([01]\d|2[0-3])([0-5]\d)([0-5]\d)Z$/.exec(start);
    if (!time) throw new Error('Expected UTC');
    scheduledAt = new Date(date + 'T' + time[1] + ':' + time[2] + ':' + time[3] + 'Z');
  }
  const sequence = fields.get('SEQUENCE') ?? null;
  if (sequence !== null && !/^\d{1,9}$/.test(sequence)) throw new Error('Invalid sequence');
  const status = fields.get('STATUS')?.toLowerCase() ?? (source === 'ons' ? 'unknown' : 'confirmed');
  // Eurostat regenerates UIDs. Keep an exact dated listing only, never infer a move.
  return {
    seriesKey, referencePeriod, scheduledAt, occurrenceKey: source === 'eurostat' ? seriesKey + '/' + date : uid,
    sourceDate: scheduledAt ? localDay(scheduledAt, source === 'ons' ? 'Europe/London' : 'America/New_York') : date,
    sequence: sequence === null ? null : Number(sequence),
    status: status === 'confirmed' ? 'scheduled' : status === 'tentative' || status === 'provisional' ? 'provisional'
      : status === 'cancelled' || status === 'postponed' ? status : 'unknown',
  };
}

// Only the three publishers' UTC and floating-date subscriptions are accepted.
export function parseSubscription(source: Subscription, body: string): Release[] {
  const lines = body.trim().replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  if (lines[0] !== 'BEGIN:VCALENDAR' || lines.at(-1) !== 'END:VCALENDAR' || !lines.includes('VERSION:2.0')) {
    throw new Error('Invalid calendar envelope');
  }
  const events: Release[] = [];
  let block: string[] | undefined;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      if (block) throw new Error('Nested event');
      block = [];
    } else if (line === 'END:VEVENT') {
      if (!block) throw new Error('Missing event start');
      const release = parseEvent(source, block);
      if (release) events.push(release);
      block = undefined;
    } else {
      block?.push(line);
    }
  }
  if (block || !events.length) throw new Error('Incomplete calendar');
  return events;
}
