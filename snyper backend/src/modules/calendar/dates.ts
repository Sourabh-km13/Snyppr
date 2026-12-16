const months = 'January February March April May June July August September October November December'.split(' ');
export const pad = (n: number) => String(n).padStart(2, '0');

export function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function validDate(day: string) {
  return /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && isoDay(new Date(day)) === day;
}

export function plusDays(day: string, days: number) {
  return isoDay(new Date(Date.parse(day) + days * 86400000));
}

export function scheduleWindow(now: Date) {
  const day = isoDay(now);
  return { from: plusDays(day, -182), to: plusDays(day, 93) };
}

export function monthPeriod(text: string) {
  const [month, year] = text.split(' ');
  const index = months.findIndex((name) => name === month || name.slice(0, 3) + '.' === month);
  if (index < 0 || !year || !/^20\d\d$/.test(year)) throw new Error('Invalid month');
  return year + '-' + pad(index + 1);
}

export function usDate(text: string) {
  const match = /^([A-Za-z]+\.?) (\d{1,2}), (20\d\d)$/.exec(text);
  if (!match) throw new Error('Invalid US date');
  const day = monthPeriod(match[1] + ' ' + match[3]) + '-' + pad(Number(match[2]));
  if (!validDate(day)) throw new Error('Invalid US date');
  return day;
}

export function localDay(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

// These US publications use daytime Eastern wall clocks. Reject gaps and folds.
const easternClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function eastern(day: string, time: string) {
  const match = /^(\d{1,2}):([0-5]\d) ([ap])\.?m\.?$/i.exec(time);
  if (!validDate(day) || !match || Number(match[1]) < 1 || Number(match[1]) > 12) throw new Error('Invalid Eastern time');
  const hour = Number(match[1]) % 12 + (match[3]?.toLowerCase() === 'p' ? 12 : 0);
  const wall = day + ' ' + pad(hour) + ':' + match[2];
  const instants = ['-04:00', '-05:00'].map((offset) => new Date(wall.replace(' ', 'T') + offset))
    .filter((date) => easternClock.format(date) === wall);
  if (instants.length !== 1) throw new Error('Ambiguous or missing Eastern time');
  return instants[0]!;
}
