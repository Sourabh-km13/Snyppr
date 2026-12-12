import { dayMs, formatTime, localDay, plusDays } from './calendar-model.ts';

const venues = [
  { name: 'Sydney', zone: 'Australia/Sydney', open: 7, close: 16 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];
const newYork = 'America/New_York';

export function startOfDay(day: string, zone: string) {
  const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  let low = Date.parse(day) - dayMs;
  let high = low + 2 * dayMs;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (calendar.format(middle) < day) low = middle + 1;
    else high = middle;
  }
  return low;
}

// Session endpoints are local daytime hours, outside the transition hours of these four cities.
function localTime(day: string, hour: number, zone: string) {
  const atMidnight = startOfDay(day, zone);
  const approx = atMidnight + hour * 3_600_000;
  const [hours, minutes] = formatTime(approx, zone).split(':').map(Number);
  return approx + (hour * 60 - (hours! * 60 + minutes!)) * 60_000;
}

export function weekendReopen(instant: number) {
  const day = localDay(instant, newYork);
  return localTime(plusDays(day, (7 - new Date(day).getUTCDay()) % 7), 17, newYork);
}

export function fxOpen(instant: number) {
  const date = localDay(instant, newYork);
  const day = new Date(date).getUTCDay();
  const time = formatTime(instant, newYork);
  return day === 0 ? time >= '17:00' : day === 5 ? time < '17:00' : day !== 6;
}

export function sessionDay(day: string, zone: string) {
  const start = startOfDay(day, zone);
  const end = startOfDay(plusDays(day, 1), zone);
  const nyDay = localDay(start, newYork);
  const sunday = plusDays(nyDay, -new Date(nyDay).getUTCDay());
  const marketWeeks = [-7, 0, 7].map(offset => ({
    start: localTime(plusDays(sunday, offset), 17, newYork),
    end: localTime(plusDays(sunday, offset + 5), 17, newYork),
  }));
  const tracks = venues.map(venue => {
    const cityDay = localDay(start, venue.zone);
    const spans = [-1, 0, 1, 2].flatMap(delta => {
      const date = plusDays(cityDay, delta);
      const weekday = new Date(date).getUTCDay();
      if (weekday === 0 || weekday === 6) return [];
      const open = localTime(date, venue.open, venue.zone);
      const close = localTime(date, venue.close, venue.zone);
      return marketWeeks.flatMap(week => {
        const left = Math.max(open, week.start, start);
        const right = Math.min(close, week.end, end);
        return left < right ? [{ start: left, end: right }] : [];
      });
    });
    return { name: venue.name, spans };
  });
  return { start, end, tracks };
}
