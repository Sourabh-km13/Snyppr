import type { Measure } from './catalogue.ts';
import { monthPeriod, plusDays, validDate } from './dates.ts';

type Point = { value: string; preliminary: boolean };
export type Figures = { values: Map<string, Point>; publicationDate?: string };

export function parseFigures(key: Measure, body: string): Figures {
  const values = new Map<string, Point>();
  if (key === 'D7G7') {
    const lines = body.trim().split(/\r?\n/);
    const release = /^"Release date","(\d\d)-(\d\d)-(\d{4})"$/.exec(lines[5] ?? '');
    if (!lines[0]?.startsWith('"Title","CPI ANNUAL RATE 00: ALL ITEMS ') || lines[1] !== '"CDID","D7G7"'
      || lines[2] !== '"Source dataset ID","MM23"' || lines[4] !== '"Unit","%"' || !release) throw new Error('Invalid ONS series');
    const publicationDate = release[3] + '-' + release[2] + '-' + release[1];
    if (!validDate(publicationDate)) throw new Error('Invalid publication date');
    for (const line of lines) {
      const row = /^"(\d{4}) ([A-Z]{3})","(-?\d{1,4}(?:\.\d{1,4})?)"$/.exec(line);
      if (!row || Number(row[1]) < 2000) continue;
      const month = row[2]![0]! + row[2]!.slice(1).toLowerCase() + '.';
      const period = monthPeriod(month + ' ' + row[1]);
      if (values.has(period)) throw new Error('Duplicate month');
      values.set(period, { value: row[3]!, preliminary: false });
    }
    if (!values.size) throw new Error('Missing CPI');
    return { values, publicationDate };
  }

  const result = JSON.parse(body);
  const series = result?.Results?.series;
  if (result?.status !== 'REQUEST_SUCCEEDED' || !Array.isArray(series) || series.length !== 1
    || series[0].seriesID !== key || !Array.isArray(series[0].data)) throw new Error('Invalid BLS series');
  for (const row of series[0].data) {
    if (row.period === 'M13') continue;
    if (!/^20\d\d$/.test(row.year) || !/^M(0[1-9]|1[0-2])$/.test(row.period) || !Array.isArray(row.footnotes)) throw new Error('Invalid BLS month');
    if (row.footnotes.some((note: { code?: string; text?: string }) => (note.code || note.text) && note.code !== 'P')) continue;
    const period = row.year + '-' + row.period.slice(1);
    if (values.has(period) || typeof row.value !== 'string' || !/^\d{1,8}(\.\d{1,5})?$/.test(row.value)) throw new Error('Invalid BLS value');
    values.set(period, { value: row.value, preliminary: row.footnotes.some((note: { code?: string }) => note.code === 'P') });
  }
  if (!values.size) throw new Error('Missing BLS data');
  return { values };
}

function previousMonth(period: string) {
  return plusDays(period + '-01', -1).slice(0, 7);
}

// Payrolls are published as seasonally adjusted levels in thousands. Difference adjacent periods in one vintage.
export function observation(key: Measure, figures: Figures, period: string, releaseDate: string) {
  if (figures.publicationDate && figures.publicationDate < releaseDate) return;
  function point(month: string) {
    const row = figures.values.get(month);
    if (!row || key !== 'CES0000000001') return row;
    const prior = figures.values.get(previousMonth(month));
    if (!prior || !/^\d+$/.test(row.value) || !/^\d+$/.test(prior.value)) return;
    return { value: String(Number(row.value) - Number(prior.value)), preliminary: row.preliminary || prior.preliminary };
  }
  const current = point(period);
  if (!current) return;
  return { actual: current.value, preliminary: current.preliminary, previous: point(previousMonth(period))?.value ?? null };
}
