import { useEffect, useRef } from 'react';
import { ArrowRight, ArrowUpRight, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { categories, formatDay, formatTime, markets, statusText, referenceLabel, canCountDown, countdown, type CalendarEvent, type CalendarMeta } from './calendar-model';

const longDay = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const shortDay = { weekday: 'short', day: 'numeric', month: 'short' } as const;
const readingNotes: Record<string, string> = {
  inflation: 'Compare like-for-like price measures across periods. Index levels and percentage changes answer different questions.',
  employment: 'Jobs, employment and unemployment can measure different populations. Check the period and adjustment for each series.',
  growth: 'Successive GDP estimates can revise the same period as more complete data arrive.',
  policy: 'Read the published statement for the decision and any changes to its policy guidance.',
  energy: 'Weekly stock levels and changes give context for petroleum supply. See the report for product and reserve definitions.',
  trade: 'The goods and services balance reflects changes in imports, exports and prices.',
  consumption: 'Check the publisher’s series for the difference between sales values and sales volumes.',
};

export function timing(event: CalendarEvent, zone: string) {
  return event.scheduledAt ? formatTime(event.scheduledAt, zone) : 'Time unconfirmed';
}

export function Importance({ value }: { value: CalendarEvent['importance'] }) {
  return <span className="mc-impact" data-impact={value}>{value}</span>;
}

export function SourceNotes({ meta, rangePartial, zone }: { meta: CalendarMeta; rangePartial: boolean; zone: string }) {
  const delayed = meta.sources.filter(source => source.degraded || source.freshness !== 'fresh');
  const delayedNames = [...new Set(delayed.map(source => source.institution))];
  const fred = meta.sources.find(source => source.stream === 'fred');
  const missing = [
    ['usCpi', 'US CPI'], ['jobs', 'US payrolls and unemployment'],
  ].filter(([key]) => !fred?.coverage.some(item => item.seriesKey === key && item.from && item.to))
    .map(([, label]) => label);
  return <div className="mc-sources">
    {delayedNames.length > 0 && <p role="status">Updates delayed for {delayedNames.join(', ')}. Dates may change.</p>}
    {missing.length > 0 && <p>Schedule coverage unavailable for {missing.join(' and ')}.</p>}
    <details><summary>Data sources · {rangePartial ? 'Some dates have limited coverage' : 'Selected releases only'}</summary>
    <ul>{meta.sources.map(source => <li key={source.stream}>
      <strong><a href={source.url} target="_blank" rel="noreferrer">{source.institution}</a></strong>
      {' · '}{source.freshness}{source.degraded ? ', latest check failed' : ''}
      {source.checkedAt && <> · Checked {formatDay(source.checkedAt.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })} (UTC)</>}
      <p>{source.notice} <a href={source.licence} target="_blank" rel="noreferrer">Reuse terms</a></p>
      <p>{source.coverage.map(item => item.from && item.to
        ? item.seriesKey.replace(/([a-z])([A-Z])/g, '$1 $2') + ' ' + item.from + ' to ' + item.to + ' (exclusive, ' + item.quality + ')'
        : item.seriesKey.replace(/([a-z])([A-Z])/g, '$1 $2') + ' unavailable').join(' · ')}</p>
    </li>)}</ul>
    <p>Coverage dates use the publisher’s calendar. Event times are shown in {zone}.</p>
    </details>
  </div>;
}

type OpenEvent = (id: string, trigger: HTMLElement) => void;

type RowsProps = {
  events: CalendarEvent[]; zone: string; now: number; detailed?: boolean;
  open?: OpenEvent; selected?: string; meta?: CalendarMeta;
};

export function EventRows({ events, zone, now, detailed, open, selected, meta }: RowsProps) {
  const published = events.some(event => event.figures.some(figure => figure.actual !== null));
  const prior = events.some(event => event.figures.some(figure => figure.previous !== null));
  const revised = events.some(event => event.figures.some(figure => figure.revisedPrevious !== null));
  if (detailed) return <div className="mc-table-scroll" tabIndex={0} role="region" aria-label="Detailed release data">
    <table className="mc-table">
      <thead><tr><th scope="col">Time</th><th scope="col">Release</th><th scope="col">Period</th>
        {published && <th scope="col">Latest value</th>}{prior && <th scope="col">Previous</th>}
        {revised && <th scope="col">Revised previous</th>}<th scope="col">Publisher</th></tr></thead>
      <tbody>{events.flatMap(event => {
        const measures = event.figures.length ? event.figures : [null];
        return measures.map(figure => <tr key={event.id + (figure?.key ?? '')}>
          <td>{timing(event, zone)}</td>
          <td><EventAction event={event} open={open} selected={selected} /><small>{event.currency} · {event.importance} · {statusText(event, now, zone)}</small>
            {figure && <small>{figure.label}</small>}</td>
          <td>{event.referencePeriod ? referenceLabel(event.referencePeriod) : 'Unavailable'}</td>
          {published && <td>{figure?.actual == null ? 'Unavailable' : <>{valueWithUnit(figure.actual, figure.unit)}{figure.preliminary && <small>Preliminary</small>}</>}</td>}
          {prior && <td>{figure?.previous == null ? '—' : valueWithUnit(figure.previous, figure.unit)}</td>}
          {revised && <td>{figure?.revisedPrevious == null ? '—' : valueWithUnit(figure.revisedPrevious, figure.unit)}</td>}
          <td><a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.institution}</a>
            {figure?.asOf && <small>Retrieved {figure.asOf.slice(0, 10)} (UTC)</small>}</td>
        </tr>);
      })}</tbody>
    </table>
    {!published && <p className="mc-muted mc-table-note">No figures are available for these releases.</p>}
  </div>;
  return <ul className="mc-events">{events.map(event => {
    const source = meta?.sources.find(entry => entry.stream === event.source);
    return <li key={event.id} data-selected={selected === event.id}>
      <span className="mc-event-time">{timing(event, zone)}</span>
      <div><EventAction event={event} open={open} selected={selected} />
        <p className="mc-event-caption">{event.currency} · {statusText(event, now, zone)}{meta && event.scheduledAt && canCountDown(event, meta, now) && ' · ' + countdown(event.scheduledAt, now)}{source && source.freshness !== 'fresh' ? ' · ' + source.freshness : ''}</p>
        <p className="mc-event-explanation">{event.explanation}</p>
      </div>
      <Importance value={event.importance} />
    </li>;
  })}</ul>;
}

function EventAction({ event, open, selected }: { event: CalendarEvent; open?: OpenEvent; selected?: string }) {
  if (open) return <button type="button" className="mc-event-action" aria-current={selected === event.id || undefined} onClick={click => open(event.id, click.currentTarget)}>{event.title}</button>;
  return <Link className="mc-event-action" to={'/calendar?event=' + event.id}>{event.title} <ArrowRight size={13} aria-hidden /></Link>;
}

function valueWithUnit(value: string, unit: string) {
  return unit === '%' ? value + '%' : value + ' ' + unit;
}

export function EventDetail({ event, meta, now, zone, close, copy, feedback, mobile, filteredOut, showSession }: {
  event: CalendarEvent; meta: CalendarMeta; now: number; zone: string;
  close: () => void; copy: () => void; feedback: string; mobile: boolean; filteredOut: boolean; showSession: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, [mobile, event.id]);
  const source = meta.sources.find(entry => entry.stream === event.source);
  const body = <>
    <div className="mc-detail-top"><span className="mc-eyebrow">{event.currency} · {categories[event.category] ?? event.category}</span>
      <button type="button" className="mc-icon" aria-label="Close event details" onClick={close}><X size={18} /></button></div>
    <h3 id="mc-detail-title">{event.title}</h3>
    <p className="mc-muted">{event.institution}</p>
    {filteredOut && <p className="mc-detail-notice">This release is hidden by your current filters.</p>}
    {source && (source.degraded || source.freshness !== 'fresh') && <p role="status">Schedule updates delayed. Check the official source before relying on this date.</p>}
    <div className="mc-detail-meta"><Importance value={event.importance} /><span>{statusText(event, now, zone)}</span></div>
    <dl className="mc-detail-facts">
      <div><dt>Release date</dt><dd>{formatDay(event.displayDate, longDay)}</dd></div>
      <div><dt>{event.scheduledAt ? 'Scheduled time' : 'Release time'}</dt><dd>{timing(event, zone)}{event.scheduledAt && <> · {zone}</>}</dd></div>
      {event.scheduledAt && <div><dt>UTC</dt><dd>{formatTime(event.scheduledAt, 'UTC')} · {formatDay(event.scheduledAt.slice(0, 10), shortDay)}</dd></div>}
      {event.referencePeriod && <div><dt>Reference period</dt><dd>{referenceLabel(event.referencePeriod)}</dd></div>}
      {event.reviewedOn && <div><dt>Date reviewed</dt><dd>{event.reviewedOn}</dd></div>}
    </dl>
    <h4>What it measures</h4><p>{event.explanation}</p>
    <h4>Reading the release</h4>
    <p>{event.seriesKey === 'jobs' ? 'Payrolls count jobs in an employer survey. The unemployment rate measures people in a separate household survey.'
      : readingNotes[event.category] ?? 'See the publisher for definitions and revisions.'}</p>
    <p className="mc-muted">Snyperr editorial importance · {event.importance === 'high' ? 'Primary release' : 'Supporting indicator'}</p>
    <p className="mc-market-tags">{markets(event).map(market => <span key={market}>{market}</span>)}</p>
    <h4>Published figures</h4>
    {event.figures.length === 0 && <p className="mc-muted">Schedule coverage only. See the publisher for release figures.</p>}
    {event.figures.map(figure => {
      const health = meta.figureStreams.find(stream => stream.stream === figure.key);
      return <div key={figure.key} className="mc-measure">
        <strong>{figure.label}</strong>
        {figure.actual === null ? <p className="mc-muted">Figure unavailable{health?.degraded ? ' · latest check failed' : ''}.</p> : <>
          <p className="mc-value">{valueWithUnit(figure.actual, figure.unit)}</p>
          <p className="mc-muted">Latest available vintage{figure.preliminary ? ' · preliminary' : ''}{health?.degraded ? ' · latest check failed' : health?.freshness === 'stale' ? ' · source check overdue' : ''}</p>
          {figure.previous !== null && <p>First observed previous <strong>{valueWithUnit(figure.previous, figure.unit)}</strong></p>}
          {figure.revisedPrevious !== null && <p>Revised previous <strong>{valueWithUnit(figure.revisedPrevious, figure.unit)}</strong></p>}
          {figure.asOf && <p className="mc-muted">Retrieved {figure.asOf.slice(0, 10)} (UTC)</p>}
          <a href={figure.sourceUrl} target="_blank" rel="noreferrer">Figure source <ArrowUpRight size={13} aria-hidden /></a>
        </>}
      </div>;
    })}
    <div className="mc-detail-actions"><a className="mc-control" href={event.sourceUrl} target="_blank" rel="noreferrer">Official source <ArrowUpRight size={14} aria-hidden /></a>
      <button type="button" className="mc-control" onClick={copy}>Copy event link</button>
      {event.scheduledAt && <button type="button" className="mc-control" onClick={showSession}>View session clock</button>}</div>
    <p className="mc-muted" role="status">{feedback}</p>
    {source && <p className="mc-attribution">{source.notice} <a href={source.licence} target="_blank" rel="noreferrer">Reuse terms</a></p>}
  </>;
  return mobile
    ? <dialog ref={dialog} className="mc-detail mc-sheet" aria-labelledby="mc-detail-title" onCancel={e => { e.preventDefault(); close(); }}>{body}</dialog>
    : <section className="mc-detail" aria-labelledby="mc-detail-title" onKeyDown={e => { if (e.key === 'Escape') close(); }}>{body}</section>;
}
