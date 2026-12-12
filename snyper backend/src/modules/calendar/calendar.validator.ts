import { localDay, plusDays, validDate } from './dates.ts';

export function validateQuery(query: unknown, id: string | undefined, now: Date) {
  if (!query || typeof query !== 'object' || !('timeZone' in query)) return;
  const { timeZone } = query;
  if (typeof timeZone !== 'string' || timeZone.length > 80 || !/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)) return;
  let today: string;
  try {
    today = localDay(now, timeZone);
  } catch {
    return;
  }
  const supported = { from: plusDays(today, -90), to: plusDays(today, 91) };
  if (id !== undefined) {
    if (Object.keys(query).length !== 1 || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return;
    return { id, timeZone, supported, ...supported };
  }
  if (Object.keys(query).length !== 3 || !('from' in query) || !('to' in query)) return;
  const { from, to } = query;
  if (typeof from !== 'string' || typeof to !== 'string' || !validDate(from) || !validDate(to)
    || from >= to || Date.parse(to) - Date.parse(from) > 42 * 86400000
    || from >= supported.to || to <= supported.from) return;
  return { id: undefined, timeZone, supported, from: from < supported.from ? supported.from : from, to: to > supported.to ? supported.to : to };
}

export type CalendarQuery = NonNullable<ReturnType<typeof validateQuery>>;

// Find each civil boundary independently, including midnight offset changes and skipped days.
export function startOfDay(day: string, timeZone: string) {
  const format = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  let low = Date.parse(day) - 86400000;
  let high = low + 172800000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (format.format(mid) < day) low = mid + 1;
    else high = mid;
  }
  return new Date(low);
}
