import { publishers, type BankSource, type Release, type Series } from './catalogue.ts';
import { isoDay, plusDays, validDate } from './dates.ts';

type ReviewedDate = { day: string; time?: string; zone?: string };
type ReviewedSchedule = { reviewedOn: string; url: string; dates: ReviewedDate[] };

const reviewedOn = '2026-12-15';

function timed(days: string[], time: string, zone: string): ReviewedDate[] {
  return days.map((day) => ({ day, time, zone }));
}

export const reviewedDecisions: Record<BankSource, ReviewedSchedule> = {
  ecb: {
    reviewedOn, url: publishers.ecb.url,
    dates: timed([
      '2026-06-11', '2026-07-23', '2026-09-10', '2026-10-29', '2026-12-17',
      '2027-02-04', '2027-03-18', '2027-04-29', '2027-06-10', '2027-07-22',
      '2027-09-09', '2027-10-28', '2027-12-16',
      '2028-02-03', '2028-03-23', '2028-05-04', '2028-06-08', '2028-07-20',
      '2028-09-07', '2028-10-12', '2028-12-07',
    ], '14:15', 'Europe/Berlin'),
  },
  boe: {
    reviewedOn, url: publishers.boe.url,
    dates: timed([
      '2026-06-18', '2026-07-30', '2026-09-17', '2026-11-05', '2026-12-17',
      '2027-02-04', '2027-03-18', '2027-04-29', '2027-06-17', '2027-07-29',
      '2027-09-16', '2027-11-04', '2027-12-16',
    ], '12:00', 'Europe/London'),
  },
  boc: {
    reviewedOn, url: publishers.boc.url,
    dates: timed([
      '2026-06-10', '2026-07-15', '2026-09-02', '2026-10-28', '2026-12-09',
      '2027-01-27', '2027-03-03', '2027-04-28', '2027-06-02', '2027-07-21',
      '2027-09-08', '2027-10-27', '2027-12-08',
    ], '09:45', 'America/Toronto'),
  },
  boj: {
    reviewedOn, url: publishers.boj.url,
    dates: [
      '2026-06-16', '2026-07-31', '2026-09-18', '2026-10-30', '2026-12-18',
      '2027-01-22', '2027-03-18', '2027-04-28', '2027-06-11', '2027-07-22',
      '2027-09-22', '2027-10-29', '2027-12-17',
    ].map((day) => ({ day })),
  },
  snb: {
    reviewedOn, url: publishers.snb.url,
    dates: [
      { day: '2026-06-18' },
      { day: '2026-09-24' },
      { day: '2026-12-10' },
      ...timed([
        '2027-03-18', '2027-06-24', '2027-09-23', '2027-12-16',
        '2028-03-23', '2028-06-15', '2028-09-21', '2028-12-14',
      ], '09:30', 'Europe/Zurich'),
    ],
  },
  rba: {
    reviewedOn, url: publishers.rba.url,
    dates: timed([
      '2026-06-16', '2026-08-11', '2026-09-29', '2026-11-03', '2026-12-08',
      '2027-02-09', '2027-03-23', '2027-05-04', '2027-06-22', '2027-08-10',
      '2027-09-28', '2027-11-02', '2027-12-14',
      '2028-02-08', '2028-03-28', '2028-05-02', '2028-06-20', '2028-08-01',
      '2028-09-19', '2028-11-07', '2028-12-12',
    ], '14:30', 'Australia/Sydney'),
  },
  rbnz: {
    reviewedOn, url: publishers.rbnz.url,
    dates: timed([
      '2026-07-08', '2026-09-02', '2026-10-28', '2026-12-09',
      '2027-02-10', '2027-03-17', '2027-05-05', '2027-06-16', '2027-08-04',
      '2027-09-15', '2027-10-27', '2027-12-08',
      '2028-02-09',
    ], '14:00', 'Pacific/Auckland'),
  },
};

const rateSeries = {
  ecb: 'ecbRate', boe: 'boeRate', boc: 'bocRate', boj: 'bojRate', snb: 'snbRate', rba: 'rbaRate', rbnz: 'rbnzRate',
} as const satisfies Record<BankSource, Series>;

export function isReviewedSource(source: string): source is BankSource {
  return Object.hasOwn(reviewedDecisions, source);
}

export function zonedInstant(day: string, time: string, zone: string) {
  if (!validDate(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Invalid reviewed local time');
  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const wall = day + ' ' + time;
  const utc = Date.parse(day + 'T' + time + ':00Z');
  // Sample both sides of the local date and require exactly one round trip through the zone.
  const offsets = new Set([-86400000, 0, 86400000].map((step) => {
    const probe = utc + step;
    return Date.parse(clock.format(probe).replace(' ', 'T') + ':00Z') - probe;
  }));
  const instants = [...offsets].map((offset) => new Date(utc - offset))
    .filter((instant) => clock.format(instant) === wall);
  if (instants.length !== 1) throw new Error('Ambiguous or missing reviewed local time');
  return instants[0]!;
}

export function parseReviewed(source: BankSource, now: Date): Release[] {
  const today = isoDay(now);
  const from = plusDays(today, -182);
  const to = plusDays(today, 93);
  const seriesKey = rateSeries[source];
  return reviewedDecisions[source].dates.filter(({ day }) => day >= from && day < to).map(({ day, time, zone }) => ({
    seriesKey, occurrenceKey: seriesKey + '/' + day, sourceDate: day, referencePeriod: null, sequence: null,
    status: 'scheduled', scheduledAt: time && zone ? zonedInstant(day, time, zone) : null,
  }));
}
