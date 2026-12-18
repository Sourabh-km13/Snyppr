import { ArrowUpRight, CalendarClock } from 'lucide-react';
import { calendarOutlook, countdown, coverageOf, daysIn, formatDay, markets, plusDays, type CalendarList, type CalendarRange } from './calendar-model';
import { Importance, timing, valueWithUnit } from './CalendarEvents';

type Props = {
  data?: CalendarList; range: CalendarRange; now: number; zone: string; selected: string;
  pending: boolean; failed: boolean; pick: (day: string) => void; open: (id: string, trigger: HTMLElement) => void;
  compact?: boolean;
};

export function CalendarOutlook({ data, range, now, zone, selected, pending, failed, pick, open, compact = false }: Props) {
  const { events, next, coverage, delayed } = calendarOutlook(data, range, now, failed);
  const limited = coverage === 'partial' || coverage === 'limited';
  const headline = pending ? 'Checking schedules…' : !data ? 'Schedule unavailable' : events.length ? `${events.length} ${events.length === 1 ? 'release' : 'releases'} in the next 7 days` : 'No releases listed for the next 7 days';
  const notes = data ? [events.length && !next ? 'Times unconfirmed' : '', delayed ? 'publisher updates delayed' : '',
    limited ? 'coverage incomplete on some days' : '', coverage === 'unavailable' ? 'coverage unavailable this week' : ''].filter(Boolean).join(' · ') : '';
  const previous = next?.figures.find(figure => (figure.revisedPrevious ?? figure.previous) !== null);
  const previousValue = previous?.revisedPrevious ?? previous?.previous;

  return <section className={`mc-panel mc-overview${compact ? ' mc-overview-compact' : ''}`} aria-labelledby="mc-outlook-title">
    <div className="mc-summary">
      <h2 id="mc-outlook-title" className="mc-eyebrow"><CalendarClock size={16} aria-hidden /> Next seven days</h2>
      {next?.scheduledAt ? <>
        <button type="button" className="mc-next mc-event-action" onClick={event => open(next.id, event.currentTarget)}>
          {next.title}<ArrowUpRight size={16} aria-hidden />
        </button>
        <div className="mc-next-meta">
          <Importance value={next.importance} showLabel />
          <span>{formatDay(next.displayDate, { weekday: 'short', day: 'numeric', month: 'short' })} · {timing(next, zone)}</span>
          <span className="mc-countdown">{countdown(next.scheduledAt, now)}</span>
        </div>
        <div className="mc-next-context">
          {previous && previousValue != null && <span>Previous <strong>{valueWithUnit(previousValue, previous.unit)}</strong></span>}
          <div className="mc-market-tags">Watch {markets(next).map(market => <span key={market}>{market}</span>)}</div>
        </div>
      </> : <p className="mc-next mc-next-status" role="status">{headline}</p>}
      {notes && <p className="mc-coverage">{notes.charAt(0).toUpperCase() + notes.slice(1)}</p>}
    </div>
    {data && !compact && <div className="mc-outlook-days" role="group" aria-label="Listed releases by day">
      <div className="mc-strip">{daysIn(range).map(day => {
        const listed = events.filter(event => event.displayDate === day);
        const dayCoverage = coverageOf(data.meta, { from: day, to: plusDays(day, 1) });
        const partial = dayCoverage === 'partial' || dayCoverage === 'limited';
        const count = !listed.length && (partial || dayCoverage === 'unavailable') ? 'No data' : listed.length;
        const label = `${listed.length} listed ${listed.length === 1 ? 'release' : 'releases'}`;
        const high = listed.some(event => event.importance === 'high');
        const note = dayCoverage === 'unavailable' ? (listed.length ? ', coverage unavailable' : 'coverage unavailable')
          : partial ? ', incomplete coverage' : '';
        return <button type="button" key={day} aria-pressed={day === selected} aria-current={day === range.from ? 'date' : undefined}
          aria-label={formatDay(day, { dateStyle: 'full' }) + ', ' + (listed.length || dayCoverage !== 'unavailable' ? label : '') + note
            + (high ? ', high-priority release' : '')} onClick={() => pick(day)}>
          <span>{day === range.from ? 'Today' : formatDay(day, { weekday: 'short' })}</span><strong>{Number(day.slice(-2))}</strong>
          <small>{high && <Importance value="high" />}{count}</small>
        </button>;
      })}</div>
    </div>}
  </section>;
}
