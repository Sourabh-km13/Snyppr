import { Link } from 'react-router-dom';
import { coverageOf, daysIn, formatDay, plusDays, type CalendarEvent, type CalendarMeta, type CalendarRange } from './calendar-model';
import { ImpactMark, timing, valueWithUnit } from './CalendarEvents';

type Props = {
  events: CalendarEvent[];
  zone: string;
  onOpen?: (id: string, trigger: HTMLElement) => void;
  publisherLinks?: boolean;
  range?: CalendarRange;
  now?: number;
  today?: string;
  coverage?: CalendarMeta;
};

const missing = <span aria-label="Unavailable">—</span>;

export function ReleaseTable({ events, zone, onOpen, publisherLinks, range, now, today, coverage }: Props) {
  const figures = !!range || events.some(event => event.figures.length);
  const labels = ['Time', 'Currency', 'Impact', 'Event', ...(figures ? ['Actual'] : []),
    ...(range ? ['Forecast'] : []), ...(figures ? ['Previous'] : [])];
  const groups = new Map<string, CalendarEvent[]>((range ? daysIn(range) : []).map(day => [day, []]));
  for (const event of events) {
    const group = groups.get(event.displayDate);
    if (group) group.push(event);
    else groups.set(event.displayDate, [event]);
  }
  const nextId = now === undefined ? undefined : events.find(event => event.scheduledAt && Date.parse(event.scheduledAt) > now)?.id;
  return <div className={'mc-table-scroll' + (range ? ' mc-weekly-scroll' : '')} role="region" aria-label="Economic releases" tabIndex={0}>
    <table className="mc-table mc-release-table">
      <thead><tr>{labels.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      {[...groups].map(([day, rows]) => <tbody key={day}>
        <tr data-day={day} tabIndex={range ? -1 : undefined}><th colSpan={labels.length} scope="rowgroup" className="mc-release-day">
          {day === today && 'Today · '}{formatDay(day, { dateStyle: 'full' })}</th></tr>
        {!rows.length && <tr><td colSpan={labels.length} className="mc-muted">
          {coverage && coverageOf(coverage, { from: day, to: plusDays(day, 1) }) === 'unavailable'
            ? 'Coverage unavailable' : 'No releases listed'}
        </td></tr>}
        {rows.flatMap(event => (event.figures.length ? event.figures : [null]).map((figure, index) => {
          const previous = figure?.revisedPrevious ?? figure?.previous;
          const next = index === 0 && event.id === nextId;
          return <tr key={event.id + ':' + (figure?.key ?? '')} data-next={next || undefined} tabIndex={next ? -1 : undefined}>
            <td>{timing(event, zone)}</td><td>{event.currency}</td><td><ImpactMark value={event.importance} /></td>
            <td>{onOpen ? <button type="button" className="mc-event-action" onClick={e => onOpen(event.id, e.currentTarget)}>{event.title}</button>
              : publisherLinks ? <a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.title}</a>
              : <Link to={'/calendar?event=' + event.id}>{event.title}</Link>}
              {figure && <small>{next && 'Next · '}{figure.label}</small>}
              {!publisherLinks && index === 0 && <small className="mc-market-source">
                {next && !figure && 'Next · '}
                <a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.institution}</a>
              </small>}</td>
            {figures && <><td className="mc-num">{figure?.actual != null ? valueWithUnit(figure.actual, figure.unit) : missing}</td>
              {range && <td className="mc-num">{missing}</td>}
              <td className="mc-num">{figure && previous != null ? valueWithUnit(previous, figure.unit) : missing}
                {figure?.revisedPrevious != null && <small>Revised</small>}</td></>}
          </tr>;
        }))}
      </tbody>)}
    </table>
  </div>;
}
