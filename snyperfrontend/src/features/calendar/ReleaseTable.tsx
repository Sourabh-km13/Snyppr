import type { CalendarEvent } from './calendar-model';
import { formatDay } from './calendar-model';
import { Importance, timing, valueWithUnit } from './CalendarEvents';
import { Link } from 'react-router-dom';

type Props = {
  events: CalendarEvent[];
  zone: string;
  onOpen?: (id: string, trigger: HTMLElement) => void;
  publisherLinks?: boolean;
};

export function ReleaseTable({ events, zone, onOpen, publisherLinks }: Props) {
  // Actual and Previous stay out of the table until at least one release has a figure.
  const figures = events.some(event => event.figures.length);
  const labels = figures ? ['Time', 'Currency', 'Impact', 'Event', 'Actual', 'Previous'] : ['Time', 'Currency', 'Impact', 'Event'];
  return <div className="mc-table-scroll" role="region" aria-label="Economic releases" tabIndex={0}>
    <table className="mc-table mc-release-table">
      <thead><tr>{labels.map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      {events.map((event, index) => <tbody key={event.id}>
        {events[index - 1]?.displayDate !== event.displayDate && <tr><th colSpan={labels.length} className="mc-release-day">
          {formatDay(event.displayDate, { dateStyle: 'full' })}</th></tr>}
        {(event.figures.length ? event.figures : [null]).map(figure => {
          const previous = figure?.revisedPrevious ?? figure?.previous;
          const missing = <span aria-label="Unavailable">—</span>;
          return <tr key={figure?.key ?? event.id}>
            <td>{timing(event, zone)}</td><td>{event.currency}</td><td><Importance value={event.importance} /></td>
            <td>{onOpen ? <button className="mc-event-action" onClick={e => onOpen(event.id, e.currentTarget)}>{event.title}</button>
              : publisherLinks ? <a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.title}</a>
              : <Link to={'/calendar?event=' + event.id}>{event.title}</Link>}
              <small>{figure?.label ?? event.institution}</small></td>
            {figures && <><td className="mc-num">{figure?.actual != null ? valueWithUnit(figure.actual, figure.unit) : missing}</td>
            <td className="mc-num">{figure && previous != null ? valueWithUnit(previous, figure.unit) : missing}
              {figure?.revisedPrevious != null && <small>Revised</small>}</td></>}
          </tr>;
        })}
      </tbody>)}
    </table>
  </div>;
}
