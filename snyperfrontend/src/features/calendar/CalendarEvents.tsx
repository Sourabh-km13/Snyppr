import { Fragment, useEffect, useRef } from 'react';
import { ArrowRight, ArrowUpRight, Circle, Octagon, Triangle, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { ago, newsCategoryLabels } from '../news/news-model';
import { useNews } from '../news/use-news';
import {
  categories, formatDay, formatTime, markets, statusText, referenceLabel, canCountDown, countdown,
  figureChange, firstUpcoming, localDay, type CalendarEvent, type CalendarMeta,
} from './calendar-model';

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
  return event.scheduledAt ? formatTime(event.scheduledAt, zone) : 'Time TBC';
}

const importanceName = { low: 'Low', medium: 'Medium', high: 'High' } as const;
const impactIcons = { low: Circle, medium: Octagon, high: Triangle } as const;

export function ImpactMark({ value, market = false }: {
  value: CalendarEvent['importance']; market?: boolean;
}) {
  const label = importanceName[value] + (market ? ' impact · Forex Factory' : ' editorial importance');
  const Icon = impactIcons[value];
  return <span className="mc-impact-mark" data-level={value} title={label} role="img" aria-label={label}>
    <Icon size={12} fill="currentColor" aria-hidden="true" />
  </span>;
}

export function Importance({ value, showLabel = false, origin = 'editorial' }: { value: CalendarEvent['importance']; showLabel?: boolean; origin?: string }) {
  const rating = origin === 'Forex Factory' ? 'impact' : 'importance';
  const label = importanceName[value] + ' ' + rating;
  return <span className="mc-importance" data-level={value} title={label + ' (' + origin + ' rating)'}>
    {showLabel ? label : importanceName[value]}
    {!showLabel && <span className="sr-only"> {rating}</span>}
  </span>;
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
    <details><summary>Sources and coverage{rangePartial && ' · limited on some dates'}</summary>
    {delayedNames.length > 0 && <p className="mc-coverage" role="status">Updates delayed for {delayedNames.join(', ')}. Dates may change.</p>}
    {missing.length > 0 && <p className="mc-coverage">Schedule coverage unavailable for {missing.join(' and ')}.</p>}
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

type Figure = CalendarEvent['figures'][number];
const missingValue = <>—<span className="sr-only">Not available</span></>;
// Statuses already conveyed by the greyed row or the time column.
const quietStatus = new Set(['Scheduled', 'Scheduled time passed', 'Date only', 'Release date passed']);
const changeGlyph = { up: '▲', down: '▼', flat: '–' };

function FigureChange({ figure, change }: { figure: Figure; change: NonNullable<ReturnType<typeof figureChange>> }) {
  const base = figure.revisedPrevious ?? figure.previous;
  return <span className="mc-figure-change"><span aria-hidden>{changeGlyph[change.direction]} </span>{change.text}
    {base !== null && <> vs {figure.revisedPrevious !== null ? 'revised previous' : 'previous'} {valueWithUnit(base, figure.unit)}</>}
  </span>;
}

export function EventRows({ events, zone, now, detailed, open, selected, meta }: RowsProps) {
  const published = events.some(event => event.figures.some(figure => figure.actual !== null));
  const prior = events.some(event => event.figures.some(figure => figure.previous !== null));
  const revised = events.some(event => event.figures.some(figure => figure.revisedPrevious !== null));
  const changes = detailed && events.some(event => event.figures.some(figure =>
    figureChange(figure.actual, figure.revisedPrevious ?? figure.previous, figure.unit) !== null));
  if (detailed) return <div className="mc-table-scroll" tabIndex={0} role="region" aria-label="Detailed release data">
    <table className="mc-table">
      <thead><tr><th scope="col">Time</th><th scope="col">Release</th><th scope="col">Period</th>
        {published && <th className="mc-num" scope="col">Latest value</th>}{prior && <th className="mc-num" scope="col">Previous</th>}
        {changes && <th className="mc-num" scope="col">Change</th>}
        {revised && <th className="mc-num" scope="col">Revised previous</th>}<th scope="col">Publisher</th></tr></thead>
      <tbody>{events.flatMap(event => {
        const measures = event.figures.length ? event.figures : [null];
        return measures.map(figure => {
          const change = figure && figureChange(figure.actual, figure.revisedPrevious ?? figure.previous, figure.unit);
          return <tr key={event.id + (figure?.key ?? '')}>
            <td className="mc-event-time">{timing(event, zone)}</td>
            <td><EventAction event={event} open={open} selected={selected} /><small className="mc-table-release">{event.currency} · <Importance value={event.importance} /> · {statusText(event, now, zone)}</small>
              {figure && <small>{figure.label}</small>}</td>
            <td>{event.referencePeriod ? referenceLabel(event.referencePeriod) : missingValue}</td>
            {published && <td className="mc-num">{figure?.actual == null ? missingValue : <>{valueWithUnit(figure.actual, figure.unit)}{figure.preliminary && <small>Preliminary</small>}</>}</td>}
            {prior && <td className="mc-num">{figure?.previous == null ? missingValue : valueWithUnit(figure.previous, figure.unit)}</td>}
            {changes && <td className="mc-num">{figure && change ? <FigureChange figure={figure} change={change} /> : missingValue}</td>}
            {revised && <td className="mc-num">{figure?.revisedPrevious == null ? missingValue : valueWithUnit(figure.revisedPrevious, figure.unit)}</td>}
            <td><a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.institution}</a>
              {figure?.asOf && <small>Retrieved {figure.asOf.slice(0, 10)} (UTC)</small>}</td>
          </tr>;
        });
      })}</tbody>
    </table>
    {!published && <p className="mc-muted mc-table-note">No figures are available for these releases.</p>}
  </div>;
  const isToday = events[0]?.displayDate === localDay(now, zone);
  const next = isToday ? firstUpcoming(events, now) : -1;
  const lastTimed = events.map(event => event.scheduledAt !== null).lastIndexOf(true);
  const nowIndex = next >= 0 ? next : isToday && lastTimed >= 0 ? lastTimed + 1 : -1;
  const nowLine = <li className="mc-now" aria-hidden><span>Now · {formatTime(now, zone)}</span></li>;
  return <ul className="mc-events">{events.map((event, index) => {
    const figures = event.figures.filter(figure => figure.actual !== null).slice(0, 2);
    const time = timing(event, zone);
    // Like a trading calendar, print a time once per group of simultaneous releases.
    const repeat = index > 0 && index !== nowIndex && timing(events[index - 1], zone) === time;
    const status = statusText(event, now, zone);
    const caption = [quietStatus.has(status) ? '' : status,
      meta && event.scheduledAt && canCountDown(event, meta, now) ? countdown(event.scheduledAt, now) : ''].filter(Boolean).join(' · ');
    return <Fragment key={event.id}>
      {index === nowIndex && nowLine}
      <li data-selected={selected === event.id} data-past={event.scheduledAt !== null ? Date.parse(event.scheduledAt) <= now : event.displayDate < localDay(now, zone)}>
        <span className={repeat ? 'mc-event-time sr-only' : 'mc-event-time'}>{time}</span>
        {repeat && <span aria-hidden />}
        <Importance value={event.importance} />
        <span className="mc-event-ccy">{event.currency}</span>
        <div><EventAction event={event} open={open} selected={selected} />
          {caption && <p className="mc-event-caption">{caption}</p>}
          <AnimatedContent as="p" className="mc-event-figures" mode="highlight" hidden={!figures.length}
            transitionKey={event.figures.map(figure => figure.actual ?? '').join('|')}>
            {figures.map((figure, index) => {
              const change = figureChange(figure.actual, figure.revisedPrevious ?? figure.previous, figure.unit);
              return <Fragment key={figure.key}>
                {index > 0 && ' · '}{figure.label}: <strong>{valueWithUnit(figure.actual!, figure.unit)}</strong>
                {change && <> · <FigureChange figure={figure} change={change} /></>}
              </Fragment>;
            })}
          </AnimatedContent>
        </div>
      </li></Fragment>;
  })}{nowIndex === events.length && nowLine}</ul>;
}

function EventAction({ event, open, selected }: { event: CalendarEvent; open?: OpenEvent; selected?: string }) {
  if (open) return <button type="button" className="mc-event-action" aria-current={selected === event.id || undefined} onClick={click => open(event.id, click.currentTarget)}>{event.title}</button>;
  return <Link className="mc-event-action" to={'/calendar?event=' + event.id}>{event.title} <ArrowRight size={16} aria-hidden /></Link>;
}

export function valueWithUnit(value: string, unit: string) {
  return unit === '%' ? value + '%' : unit ? value + ' ' + unit : value;
}

const policySources = { USD: 'fed', EUR: 'ecb', CAD: 'boc', NZD: 'rbnz' } as const;
const policyInstitutions = { USD: 'Federal Reserve', EUR: 'ECB', CAD: 'Bank of Canada', NZD: 'Reserve Bank of New Zealand' } as const;
type PolicyCurrency = keyof typeof policySources;

function RelatedHeadlines({ userId, currency, zone, now }: { userId: string; currency: PolicyCurrency; zone: string; now: number }) {
  const query = useNews(userId, policySources[currency]);
  const institution = policyInstitutions[currency];
  if (query.isError || !query.data?.items.length) return null;
  return <section className="mc-related" aria-labelledby="mc-related-title">
    <h4 id="mc-related-title">Latest from {institution}</h4>
    <ul>{query.data.items.slice(0, 3).map(item => <li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}<span className="sr-only"> (opens in a new tab)</span></a>
      <p className="mc-event-caption">{ago(item.publishedAt, now) ??
        formatDay(localDay(Date.parse(item.publishedAt), zone), shortDay)} · {newsCategoryLabels[item.category]}</p>
    </li>)}</ul>
    <Link to="/news">All {institution} headlines <ArrowRight size={16} aria-hidden /></Link>
  </section>;
}

export function EventDetail({ userId, event, meta, now, zone, close, copy, feedback, mobile, filteredOut, showSession }: {
  userId: string; event: CalendarEvent; meta: CalendarMeta; now: number; zone: string;
  close: () => void; copy: () => void; feedback: string; mobile: boolean; filteredOut: boolean; showSession: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, [mobile, event.id]);
  const source = meta.sources.find(entry => entry.stream === event.source);
  const policyCurrency = event.category === 'policy' && Object.hasOwn(policySources, event.currency) ? event.currency as PolicyCurrency : null;
  const body = <>
    <div className="mc-detail-top"><span className="mc-eyebrow">{event.currency} · {categories[event.category] ?? event.category}</span>
      <button type="button" className="mc-icon" aria-label="Close event details" onClick={close}><X size={18} /></button></div>
    <h3 id="mc-detail-title">{event.title}</h3>
    <p className="mc-muted">{event.institution}</p>
    {filteredOut && <p className="mc-detail-notice">This release is hidden by your current filters.</p>}
    {source && (source.degraded || source.freshness !== 'fresh') &&
      <p className="mc-coverage" role="status">Schedule updates delayed. Check the official source before relying on this date.</p>}
    <div className="mc-detail-meta"><Importance value={event.importance} showLabel /><span>· {statusText(event, now, zone)}</span></div>
    <dl className="mc-detail-facts">
      <div><dt>Release date</dt><dd>{formatDay(event.displayDate, longDay)}</dd></div>
      <div><dt>{event.scheduledAt ? 'Scheduled time' : 'Release time'}</dt><dd>{timing(event, zone)}</dd></div>
      {event.scheduledAt && <div><dt>UTC</dt><dd>{formatTime(event.scheduledAt, 'UTC')} · {formatDay(event.scheduledAt.slice(0, 10), shortDay)}</dd></div>}
      {event.referencePeriod && <div><dt>Reference period</dt><dd>{referenceLabel(event.referencePeriod)}</dd></div>}
      {event.reviewedOn && <div><dt>Date reviewed</dt><dd>{event.reviewedOn}</dd></div>}
    </dl>
    <h4>What it measures</h4><p>{event.explanation}</p>
    <details className="mc-reading"><summary>How to read this release</summary>
      <p>{event.seriesKey === 'jobs' ? 'Payrolls count jobs in an employer survey. The unemployment rate measures people in a separate household survey.'
        : readingNotes[event.category] ?? 'See the publisher for definitions and revisions.'}</p>
    </details>
    <p className="mc-market-tags">{markets(event).map(market => <span key={market}>{market}</span>)}</p>
    <h4>Published figures</h4>
    {event.figures.length === 0 && <p className="mc-muted">Schedule coverage only. See the publisher for release figures.</p>}
    {event.figures.map(figure => {
      const health = meta.figureStreams.find(stream => stream.stream === figure.key);
      const change = figureChange(figure.actual, figure.revisedPrevious ?? figure.previous, figure.unit);
      const freshness = health?.degraded ? ' · latest check failed' : health?.freshness === 'stale' ? ' · source check overdue' : '';
      return <div key={figure.key} className="mc-measure">
        {figure.actual === null ? <p className="mc-muted"><strong>{figure.label}</strong> · Not yet published{freshness}</p> : <>
          <strong>{figure.label}</strong>
          <p className="mc-value">{valueWithUnit(figure.actual, figure.unit)}</p>
          {change && <p><FigureChange figure={figure} change={change} /></p>}
          <p className="mc-muted">Latest published value{figure.preliminary ? ' · preliminary' : ''}{freshness}</p>
          {figure.previous !== null && <p>Previous <strong>{valueWithUnit(figure.previous, figure.unit)}</strong></p>}
          {figure.revisedPrevious !== null && <p>Revised previous <strong>{valueWithUnit(figure.revisedPrevious, figure.unit)}</strong></p>}
          {figure.asOf && <p className="mc-muted">Retrieved {figure.asOf.slice(0, 10)} (UTC)</p>}
          <a href={figure.sourceUrl} target="_blank" rel="noreferrer">Figure source <ArrowUpRight size={16} aria-hidden /></a>
        </>}
      </div>;
    })}
    {policyCurrency && <RelatedHeadlines userId={userId} currency={policyCurrency} zone={zone} now={now} />}
    <div className="mc-detail-actions"><a className="mc-control" href={event.sourceUrl} target="_blank" rel="noreferrer">Official source <ArrowUpRight size={16} aria-hidden /></a>
      <button type="button" className="mc-control" onClick={copy}>Copy event link</button>
      {event.scheduledAt && <button type="button" className="mc-control" onClick={showSession}>View session clock</button>}</div>
    <p className="mc-muted" role="status">{feedback}</p>
    {source && <p className="mc-attribution">{source.notice} <a href={source.licence} target="_blank" rel="noreferrer">Reuse terms</a></p>}
  </>;
  return mobile
    ? <dialog ref={dialog} className="mc-detail mc-sheet" aria-labelledby="mc-detail-title" onCancel={e => { e.preventDefault(); close(); }}>
        <div className="mc-sheet-handle" aria-hidden />{body}
      </dialog>
    : <section className="mc-detail" aria-labelledby="mc-detail-title" onKeyDown={e => { if (e.key === 'Escape') close(); }}>
        <AnimatedContent transitionKey={event.id} mode="rise" animateOnMount>{body}</AnimatedContent>
      </section>;
}
