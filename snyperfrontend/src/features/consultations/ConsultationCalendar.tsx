import { memo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { daysIn, formatDay, localDay, monthRange, plusDays, shiftMonth, weekStart } from '../calendar/calendar-model';
import { adminConsultationKey, adminRefresh, getMeetingCalendar, type Meeting } from './consultation-api';
import { ConsultationError, ConsultationSkeleton } from './ConsultationUI';
import { dayWindow, meetingInstant, meetingTime, meetingTimes, overlaps } from './consultation-time';

type View = 'month' | 'week' | 'day';
const views: View[] = ['month', 'week', 'day'];
const viewLabels: Record<View, string> = { month: 'Month', week: 'Week', day: 'Day' };
const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function useMeetingCalendar(account: string | undefined, from: string, to: string, enabled = true) {
  return useQuery({ ...adminRefresh, queryKey: [...adminConsultationKey(account), 'calendar', from, to],
    queryFn: ({ signal }) => getMeetingCalendar(from, to, signal), enabled: Boolean(account) && enabled, gcTime: 0 });
}

function MeetingButton({ meeting, zone, open, compact }: { meeting: Meeting; zone: string; open: (id: string) => void; compact: boolean }) {
  return <button type="button" className="consult-calendar-meeting" onClick={() => open(meeting.id)} title={meeting.name}>
    <strong>{meeting.name}</strong>
    <span>{compact ? meetingTime(meeting.startAt, zone) : meetingTimes(meeting.startAt, meeting.endAt, zone)} · {meeting.durationMinutes} min</span>
  </button>;
}

export const ConsultationCalendar = memo(function ConsultationCalendar({ account, zone, open }: { account: string | undefined; zone: string; open: (id: string) => void }) {
  const today = localDay(Date.now(), zone);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<View>('month');
  const beginning = weekStart(selected);
  const range = view === 'month' ? monthRange(selected) : view === 'week' ? { from: beginning, to: plusDays(beginning, 7) } : { from: selected, to: plusDays(selected, 1) };
  const query = useMeetingCalendar(account, meetingInstant(range.from), meetingInstant(range.to));
  const meetings = query.data?.meetings ?? [];
  const days = daysIn(range);
  const title = view === 'month' ? formatDay(selected, { month: 'long', year: 'numeric' }) : view === 'week'
    ? `${formatDay(range.from, { day: 'numeric', month: 'short' })} – ${formatDay(plusDays(range.to, -1), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : formatDay(selected, { dateStyle: 'full' });

  function navigate(direction: number) {
    setSelected(day => view === 'month' ? shiftMonth(day, direction) : plusDays(day, direction * (view === 'week' ? 7 : 1)));
  }

  return <section className="consult-panel consult-calendar" aria-label="Consultation calendar">
    <div className="consult-calendar-header">
      <div><h2 aria-live="polite">{title}</h2><p className="consult-secondary">India Standard Time ({zone})</p></div>
      <div className="consult-toolbar">
        <Button className="consult-icon" variant="outline" aria-label={`Previous ${view}`} onClick={() => navigate(-1)}><ChevronLeft aria-hidden="true" /></Button>
        <Button className="consult-button" variant="outline" onClick={() => setSelected(today)}>Today</Button>
        <Button className="consult-icon" variant="outline" aria-label={`Next ${view}`} onClick={() => navigate(1)}><ChevronRight aria-hidden="true" /></Button>
        <div className="consult-segment" role="group" aria-label="Calendar view">{views.map(item => <Button key={item} variant="ghost" className="consult-button" aria-pressed={view === item} onClick={() => setView(item)}>{viewLabels[item]}</Button>)}</div>
      </div>
    </div>
    {query.isPending && <ConsultationSkeleton label="Loading meeting calendar" />}
    {query.isError && <ConsultationError error={query.error} retrying={query.isFetching} retry={() => { void query.refetch(); }} />}
    {query.isSuccess && <>
      {!meetings.length && <p className="consult-calendar-empty">No meetings in this {view}.</p>}
      <div className="consult-calendar-scroll" tabIndex={view === 'day' ? undefined : 0} aria-label="Calendar dates">
        <div className="consult-calendar-grid" data-view={view}>
          {view !== 'day' && weekday.map(name => <div className="consult-weekday" key={name}>{name}</div>)}
          {days.map(day => {
            const window = dayWindow(day);
            const list = meetings.filter(meeting => overlaps(Date.parse(window.from), Date.parse(window.to), meeting));
            const visible = view === 'month' ? list.slice(0, 2) : list;
            return <section key={day} className="consult-calendar-day" data-today={day === today} data-outer={view === 'month' && day.slice(0, 7) !== selected.slice(0, 7)} aria-label={formatDay(day, { dateStyle: 'full' })}>
              {view !== 'day' && <Button className="consult-icon consult-day-number" variant="ghost" aria-current={day === today ? 'date' : undefined}
                aria-label={`Open ${formatDay(day, { dateStyle: 'full' })}`} onClick={() => { setSelected(day); setView('day'); }}>{Number(day.slice(-2))}</Button>}
              {day === today && view !== 'month' && <span className="consult-now">Now {meetingTime(Date.now(), zone)}</span>}
              {visible.map(meeting => <MeetingButton key={meeting.id} meeting={meeting} zone={zone} open={open} compact={view !== 'day'} />)}
              {visible.length < list.length && <Button variant="ghost" className="consult-button" onClick={() => { setSelected(day); setView('day'); }}>+{list.length - visible.length} more</Button>}
            </section>;
          })}
        </div>
      </div>
    </>}
  </section>;
});
