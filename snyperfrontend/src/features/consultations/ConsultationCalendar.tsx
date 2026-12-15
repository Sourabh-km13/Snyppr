import { memo, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import type { Direction } from '@/lib/motion/variants';
import { daysIn, formatDay, localDay, monthRange, plusDays, shiftMonth, weekStart } from '../calendar/calendar-model';
import { adminConsultationKey, adminRefresh, getMeetingCalendar, type Meeting } from './consultation-api';
import { ConsultationError, ConsultationSkeleton } from './ConsultationUI';
import { calendarDayMeetings, meetingInstant, meetingTime, meetingTimes } from './consultation-time';

type View = 'month' | 'week' | 'day';
const views: View[] = ['month', 'week', 'day'];
const viewLabels: Record<View, string> = { month: 'Month', week: 'Week', day: 'Day' };
const viewItems = views.map(value => ({ value, label: viewLabels[value] }));
const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type OpenMeeting = (id: string, trigger: HTMLButtonElement) => void;

export function useMeetingCalendar(account: string | undefined, from: string, to: string, enabled = true) {
  return useQuery({ ...adminRefresh, queryKey: [...adminConsultationKey(account), 'calendar', from, to],
    queryFn: ({ signal }) => getMeetingCalendar(from, to, signal), enabled: Boolean(account) && enabled, gcTime: 0 });
}

function MeetingButton({ meeting, zone, open, compact }: { meeting: Meeting; zone: string; open: OpenMeeting; compact: boolean }) {
  return <button type="button" className="consult-calendar-meeting" data-status={meeting.status} onClick={event => open(meeting.id, event.currentTarget)} title={meeting.name}>
    <strong>{meeting.name}</strong>
    <span>{compact ? meetingTime(meeting.startAt, zone) : meetingTimes(meeting.startAt, meeting.endAt, zone)} · {meeting.durationMinutes} min</span>
  </button>;
}

export const ConsultationCalendar = memo(function ConsultationCalendar({ account, zone, open }: { account: string | undefined; zone: string; open: OpenMeeting }) {
  const today = localDay(Date.now(), zone);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<View>('month');
  const [direction, setDirection] = useState<Direction | 0>(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const offsets = useRef<Partial<Record<View, number>>>({});
  const beginning = weekStart(selected);
  const range = view === 'month' ? monthRange(selected) : view === 'week' ? { from: beginning, to: plusDays(beginning, 7) } : { from: selected, to: plusDays(selected, 1) };
  const query = useMeetingCalendar(account, meetingInstant(range.from), meetingInstant(range.to));
  const meetings = query.data?.meetings ?? [];
  const days = daysIn(range);
  const title = view === 'month' ? formatDay(selected, { month: 'long', year: 'numeric' }) : view === 'week'
    ? `${formatDay(range.from, { day: 'numeric', month: 'short' })} – ${formatDay(plusDays(range.to, -1), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : formatDay(selected, { dateStyle: 'full' });

  useLayoutEffect(() => {
    if (query.isSuccess && scroll.current) scroll.current.scrollLeft = offsets.current[view] ?? 0;
  }, [query.isSuccess, range.from, view]);

  function navigate(next: Direction) {
    setDirection(next);
    setSelected(day => view === 'month' ? shiftMonth(day, next) : plusDays(day, next * (view === 'week' ? 7 : 1)));
  }

  function openDay(day: string) {
    heading.current?.focus({ preventScroll: true });
    setDirection(0);
    setSelected(day);
    setView('day');
  }

  return <section className="consult-panel consult-calendar" aria-label="Consultation calendar">
    <div className="consult-calendar-header">
      <div><h2 ref={heading} tabIndex={-1} aria-live="polite">{title}</h2><p className="consult-secondary">India Standard Time ({zone})</p></div>
      <div className="consult-toolbar">
        <div className="consult-calendar-navigation" role="group" aria-label="Calendar navigation">
          <Button className="consult-icon" variant="ghost" aria-label={`Previous ${view}`} onClick={() => navigate(-1)}><ChevronLeft aria-hidden="true" /></Button>
          <Button className="consult-button" variant="ghost" onClick={() => { setDirection(0); setSelected(today); }}>Today</Button>
          <Button className="consult-icon" variant="ghost" aria-label={`Next ${view}`} onClick={() => navigate(1)}><ChevronRight aria-hidden="true" /></Button>
        </div>
        <AnimatedTabs kind="choice" label="Calendar view" variant="segmented" items={viewItems} value={view}
          onValueChange={next => { setDirection(0); setView(next); }} />
      </div>
    </div>
    <AnimatedContent className="consult-calendar-body" transitionKey={`${view}:${range.from}`}
      ready={!query.isPending} mode={direction ? 'directional' : 'fade'} direction={direction || undefined}>
      {query.isPending && <ConsultationSkeleton label="Loading meeting calendar" />}
      {query.isError && <ConsultationError error={query.error} retrying={query.isFetching} retry={() => { void query.refetch(); }} />}
      {query.isSuccess && <>
      {!meetings.length && <p className="consult-calendar-empty">No meetings in this {view}.</p>}
      <div ref={scroll} className="consult-calendar-scroll" tabIndex={view === 'day' ? undefined : 0} aria-label="Calendar dates"
        onScroll={event => { offsets.current[view] = event.currentTarget.scrollLeft; }}>
        <div className="consult-calendar-grid" data-view={view}>
          {view !== 'day' && weekday.map(name => <div className="consult-weekday" key={name}>{name}</div>)}
          {days.map(day => {
            const { list, scheduledCount } = calendarDayMeetings(day, meetings);
            const dateLabel = formatDay(day, { dateStyle: 'full' });
            const meetingLabel = scheduledCount === 1 ? '1 scheduled meeting' : `${scheduledCount} scheduled meetings`;
            const visible = view === 'month' ? list.slice(0, 2) : list;
            return <section key={day} className="consult-calendar-day" data-today={day === today} data-scheduled={scheduledCount > 0}
              data-outer={view === 'month' && day.slice(0, 7) !== selected.slice(0, 7)}
              aria-current={view === 'day' && day === today ? 'date' : undefined}
              aria-label={scheduledCount ? `${dateLabel}, ${meetingLabel}` : dateLabel}>
              {view !== 'day' && <Button className="consult-icon consult-day-number" variant="ghost" aria-current={day === today ? 'date' : undefined}
                aria-label={`Open ${dateLabel}`} onClick={() => openDay(day)}>{Number(day.slice(-2))}</Button>}
              {day === today && view !== 'month' && <span className="consult-now">Now {meetingTime(Date.now(), zone)}</span>}
              {visible.map(meeting => <MeetingButton key={meeting.id} meeting={meeting} zone={zone} open={open} compact={view !== 'day'} />)}
              {visible.length < list.length && <Button variant="ghost" className="consult-button" onClick={() => openDay(day)}>+{list.length - visible.length} more</Button>}
            </section>;
          })}
        </div>
      </div>
      </>}
    </AnimatedContent>
  </section>;
});
