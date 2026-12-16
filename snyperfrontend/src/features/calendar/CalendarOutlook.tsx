import { ArrowUpRight, CalendarClock } from 'lucide-react';
import { calendarOutlook, countdown, coverageOf, daysIn, formatDay, plusDays, type CalendarList, type CalendarRange } from './calendar-model';
import { Importance, timing } from './CalendarEvents';

type Props = {
  data?: CalendarList; range: CalendarRange; now: number; zone: string; selected: string;
  pending: boolean; failed: boolean; pick: (day: string) => void; open: (id: string, trigger: HTMLElement) => void;
};

export function CalendarOutlook({ data, range, now, zone, selected, pending, failed, pick, open }: Props) {
  const { events, next, coverage, delayed } = calendarOutlook(data, range, now, failed);
  const limited = coverage === 'partial' || coverage === 'limited';
  const headline = pending ? 'Checking schedules…' : !data ? 'Schedule unavailable' : delayed ? 'Schedule updates delayed'
    : coverage === 'unavailable' ? 'Schedule coverage unavailable' : 'No confirmed release times listed';
  const zoneLabel = next ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(Date.parse(next.scheduledAt)).find(part => part.type === 'timeZoneName')?.value : '';

  return <section className="mc-panel mc-overview" aria-labelledby="mc-outlook-title">
    <div className="mc-summary">
      <h2 id="mc-outlook-title" className="mc-eyebrow"><CalendarClock size={16} aria-hidden /> Next seven days</h2>
      {next?.scheduledAt ? <>
        <button type="button" className="mc-next mc-event-action" onClick={event => open(next.id, event.currentTarget)}>
          {next.title}<ArrowUpRight size={17} aria-hidden />
        </button>
        <div className="mc-next-meta">
          <Importance value={next.importance} />
          <span>{formatDay(next.displayDate, { weekday: 'short', day: 'numeric', month: 'short' })} · {timing(next, zone)} {zoneLabel}</span>
          <span className="mc-countdown">{countdown(next.scheduledAt, now)}</span>
        </div>
      </> : <p className="mc-next" role="status">{headline}</p>}
      {data && <p className="mc-coverage">
        {delayed && next && 'Some publisher updates are delayed. '}
        {limited ? 'Coverage is incomplete. Counts reflect listed releases.'
          : coverage === 'covered' ? 'Counts reflect the selected official sources.' : 'Dates may be missing from the selected sources.'}
      </p>}
    </div>
    {data && <div className="mc-outlook-days" role="group" aria-label="Listed releases by day">
      <div className="mc-strip">{daysIn(range).map(day => {
        const listed = events.filter(event => event.displayDate === day);
        const dayCoverage = coverageOf(data.meta, { from: day, to: plusDays(day, 1) });
        const partial = dayCoverage === 'partial' || dayCoverage === 'limited';
        const count = !listed.length && (partial || dayCoverage === 'unavailable') ? '—' : listed.length;
        const label = `${listed.length} listed ${listed.length === 1 ? 'release' : 'releases'}`;
        const high = listed.some(event => event.importance === 'high');
        const note = dayCoverage === 'unavailable' ? (listed.length ? ', coverage unavailable' : 'coverage unavailable')
          : partial ? ', incomplete coverage' : '';
        return <button type="button" key={day} aria-pressed={day === selected} aria-current={day === range.from ? 'date' : undefined}
          aria-label={formatDay(day, { dateStyle: 'full' }) + ', ' + (listed.length || dayCoverage !== 'unavailable' ? label : '') + note
            + (high ? ', high-priority release' : '')} onClick={() => pick(day)}>
          <span>{formatDay(day, { weekday: 'short' })}</span><strong>{Number(day.slice(-2))}</strong>
          <small data-high={high}>{high && <span aria-hidden>◆ </span>}{count}</small>
        </button>;
      })}</div>
    </div>}
  </section>;
}
