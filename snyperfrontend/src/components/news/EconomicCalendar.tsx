import { useState } from 'react';
import { ArrowUpRight, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { EventRows, SourceNotes } from '../../features/calendar/CalendarEvents';
import { calendarDenied, calendarError, useCalendarNow, useCalendarPreferences, useCalendarRange } from '../../features/calendar/use-calendar';
import { coverageOf, deviceZone, formatDay, isUpcoming, localDay, plusDays } from '../../features/calendar/calendar-model';
import '../../features/calendar/calendar.css';

export function EconomicCalendarFull() {
  return <CompactSurface widget={false} />;
}

export function EconomicCalendarWidget() {
  return <CompactSurface widget />;
}

function CompactSurface({ widget }: { widget: boolean }) {
  const id = useAuthStore(state => state.currentUser?.id);
  return id ? <CompactCalendar key={id} userId={id} widget={widget} /> : null;
}

function CompactCalendar({ userId, widget }: { userId: string; widget: boolean }) {
  const [preferences] = useCalendarPreferences(userId);
  const [upcomingOnly, setUpcomingOnly] = useState(true);
  const now = useCalendarNow();
  const zone = preferences.zone ?? deviceZone();
  const today = localDay(now, zone);
  const window = { from: widget || upcomingOnly ? today : plusDays(today, -7), to: plusDays(today, 7) };
  const query = useCalendarRange(window, zone);
  const data = calendarDenied(query.error) ? undefined : query.data;
  const upcoming = widget || upcomingOnly;
  const events = (data?.events ?? []).filter(event =>
    (!upcoming || isUpcoming(event, today, now)) && (!widget || event.importance === 'high'));
  const shown = widget ? events.slice(0, 5) : events;
  const days = [...new Set(shown.map(event => event.displayDate))];
  const coverage = data && coverageOf(data.meta, window);
  return <section className="mc mc-panel mc-compact" aria-label={widget ? 'Upcoming high-priority releases' : 'Economic calendar'}>
    <header className="mc-panel-head">
      <div><p className="mc-eyebrow"><CalendarDays size={14} aria-hidden /> {zone}</p>
        <h2>{widget ? 'Upcoming high-priority releases' : 'Economic releases'}</h2>
        <p className="mc-muted">{upcoming ? 'Next seven days' : 'Previous seven days and the seven-day outlook'}</p></div>
      <div className="mc-actions">
        {!widget && <button type="button" className="mc-control" aria-pressed={upcomingOnly} onClick={() => setUpcomingOnly(value => !value)}>Upcoming only</button>}
        <Link className="mc-control" to="/calendar">Full calendar <ArrowUpRight size={14} aria-hidden /></Link>
      </div>
    </header>
    {query.isPending && <p className="mc-placeholder" role="status">Loading releases…</p>}
    {query.isError && <div className="mc-placeholder" role="alert">
      <p>{data ? 'Refresh failed. Showing the last loaded schedule.' : calendarError(query.error)}</p>
      <button type="button" className="mc-control" onClick={() => { void query.refetch(); }}>Retry</button>
    </div>}
    {data && <>
      {!shown.length && <p className="mc-placeholder">{coverage === 'unavailable' ? 'Coverage unavailable for this window.'
        : 'No matching releases in the available coverage.'}</p>}
      {days.map(day => <section key={day}>
        <h3 className="mc-day-heading">{formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        <EventRows events={shown.filter(event => event.displayDate === day)} zone={zone} now={now} meta={data.meta} />
      </section>)}
      <SourceNotes meta={data.meta} rangePartial={coverage === 'partial'} zone={zone} />
    </>}
  </section>;
}
