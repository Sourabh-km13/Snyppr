import { z } from 'zod';
import { fredReleaseIds, type Release } from './catalogue.ts';
import { eastern, plusDays, scheduleWindow, validDate } from './dates.ts';
import { UpstreamError, type FredResponses } from './reader.ts';

const response = z.object({
  release_dates: z.array(z.object({ release_id: z.number().int(), date: z.string().refine(validDate) })),
});

// Official BLS release schedule (https://www.bls.gov/schedule/2027/home.htm), copied from a browser on
// 2026-12-15 because bls.gov refuses scripted requests. FRED had not yet published these future dates.
// FRED dates win; these only fill reference months FRED lacks. Copy the 2028 schedule when BLS posts it.
export const blsReleaseTime = '8:30 AM';
export const reviewedBlsDates = {
  usCpi: [
    '2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10',
    '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10',
  ],
  jobs: [
    '2026-12-04', '2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04',
    '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03',
  ],
} as const;

export function validateFredReferencePeriod(day: string, period: string) {
  const start = period + '-01';
  if (!validDate(day) || !validDate(start) || day.slice(0, 7) <= period || day > plusDays(start, 100)) {
    throw new UpstreamError('fred_invalid_reference_period');
  }
}

export function parseFred(bodies: FredResponses, now: Date): Release[] {
  const { from, to } = scheduleWindow(now);
  // The October–November 2025 shutdown interrupted normal monthly reporting.
  if (from <= '2025-11-30') throw new UpstreamError('fred_reference_window');
  const rows: Release[] = [];
  for (const seriesKey of ['usCpi', 'jobs'] as const) {
    let data: unknown;
    try {
      data = JSON.parse(bodies[seriesKey]);
    } catch {
      throw new UpstreamError('fred_format');
    }
    const parsed = response.safeParse(data);
    if (!parsed.success) throw new UpstreamError('fred_format');
    const periods = new Set<string>();
    const start = rows.length;
    const release = (day: string, referencePeriod: string) => rows.push({
      seriesKey, occurrenceKey: seriesKey + '/' + referencePeriod, referencePeriod,
      sourceDate: day, scheduledAt: eastern(day, blsReleaseTime), sequence: null, status: 'scheduled',
    });
    for (const { date: day, release_id: id } of parsed.data.release_dates) {
      if (id !== fredReleaseIds[seriesKey]) throw new UpstreamError('fred_format');
      if (day < from) continue;
      const referencePeriod = previousMonth(day);
      validateFredReferencePeriod(day, referencePeriod);
      if (periods.has(referencePeriod)) throw new UpstreamError('fred_duplicate_reference_period');
      periods.add(referencePeriod);
      if (day < to) release(day, referencePeriod);
    }
    for (const day of reviewedBlsDates[seriesKey]) {
      const referencePeriod = previousMonth(day);
      if (day < from || day >= to || periods.has(referencePeriod)) continue;
      validateFredReferencePeriod(day, referencePeriod);
      periods.add(referencePeriod);
      release(day, referencePeriod);
    }
    if (rows.length === start) throw new UpstreamError('fred_empty_release_window');
  }
  return rows;
}

function previousMonth(day: string) {
  return plusDays(day.slice(0, 7) + '-01', -1).slice(0, 7);
}
