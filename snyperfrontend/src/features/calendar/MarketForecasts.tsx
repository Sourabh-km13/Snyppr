import { useEffect, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { ImpactMark } from './CalendarEvents';
import { daysIn, forecastJumpDay, formatDay, formatTime, type MarketEvent, type MarketList } from './calendar-model';

type Props = {
  data: MarketList | undefined; events: (MarketEvent & { impact: Exclude<MarketEvent['impact'], 'holiday'> })[]; zone: string; today: string; now: number;
  todayJump: number;
  embedded?: boolean;
  weekly?: boolean;
  showMissingPublisher?: boolean;
  pending: boolean; error: string | null; filtersActive: boolean; reset?: () => void; retry: () => void;
};

const missing = <span aria-label="Not available">—</span>;

function MarketPublisher({ event, showMissingPublisher }: { event: MarketEvent; showMissingPublisher: boolean }) {
  const verifiedLink = event.sourceLink?.kind === 'publisher' ? event.sourceLink : undefined;
  const officialSource = event.enrichment?.source;
  const publisher = verifiedLink ?? (officialSource && { label: officialSource.institution, url: officialSource.url });

  if (!publisher && !showMissingPublisher) return null;

  return <small className="mc-market-source">
    {publisher ? <a href={publisher.url} target="_blank" rel="noreferrer">{publisher.label}</a> : 'Publisher unavailable'}
  </small>;
}

export function MarketForecasts({ data, events, zone, today, now, todayJump, embedded = false, weekly = false,
  showMissingPublisher = false, pending, error, filtersActive, reset, retry }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const jumpRow = useRef<HTMLTableRowElement>(null);
  const handledJump = useRef(todayJump);
  const weekStart = data?.meta.range.from;
  const includesToday = !!data && data.meta.range.from <= today && data.meta.range.to > today;
  const jumpDay = weekly && includesToday && !filtersActive ? today : forecastJumpDay(events, today);
  useEffect(() => {
    // Open the desktop list at today. Where the list does not scroll on its own this does nothing.
    const box = scroller.current;
    const row = jumpRow.current;
    if (box && row && jumpDay === today) box.scrollTop = row.offsetTop - (box.querySelector('thead')?.offsetHeight ?? 0);
  }, [weekStart, zone, today]);

  useEffect(() => {
    if (handledJump.current === todayJump || pending) return;
    if (!includesToday) {
      if (error) handledJump.current = todayJump;
      return;
    }
    handledJump.current = todayJump;
    const row = jumpRow.current;
    const box = scroller.current;
    if (!row) return;
    row.focus({ preventScroll: true });
    // On desktop the table scrolls independently. Keep range controls in view when possible.
    if (box && box.scrollHeight > box.clientHeight) {
      box.scrollTo({ top: row.offsetTop - (box.querySelector('thead')?.offsetHeight ?? 0), behavior: 'instant' });
      const { top, bottom } = row.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) row.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    } else {
      row.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    }
  }, [todayJump, includesToday, pending, jumpDay, error]);
  if (!data) {
    return <section className={embedded ? 'mc-agenda' : 'mc-panel mc-agenda'} aria-label="Market forecasts" aria-busy={pending}>
      {error ? <div className="mc-placeholder" role="alert"><p>{error}</p>
        <button type="button" className="mc-control" onClick={retry}><RefreshCw size={16} aria-hidden /> Retry</button></div>
        : <p className="mc-placeholder" role="status">Loading forecasts…</p>}
    </section>;
  }
  const nextId = events.find(event => Date.parse(event.scheduledAt) > now)?.id;
  const grouped = new Map<string, typeof events>((weekly && !filtersActive ? daysIn(data.meta.range) : []).map(day => [day, []]));
  for (const event of events) {
    const group = grouped.get(event.displayDate);
    if (group) group.push(event);
    else grouped.set(event.displayDate, [event]);
  }
  const days = [...grouped];
  const { source } = data.meta;
  const late = source.degraded || source.freshness === 'stale';
  return <section className={embedded ? 'mc-agenda' : 'mc-panel mc-agenda'} aria-label="Market forecasts">
    {todayJump > 0 && includesToday && jumpDay !== today && <p className="mc-market-jump-note" role="status">
      {jumpDay ? `No matching events today. Next listed day is ${formatDay(jumpDay, { weekday: 'long', day: 'numeric', month: 'short' })}.` : 'No matching events today or later this week.'}
    </p>}
    {days.length ? <div className={'mc-table-scroll mc-market-scroll' + (weekly ? ' mc-weekly-scroll' : '')} ref={scroller} role="region" aria-label="Forecasts by day" tabIndex={0}>
      <table className="mc-table mc-market-table">
        <caption className="sr-only">Economic releases, official actual values, forecasts and previous values. Times in {zone}.</caption>
        <thead><tr><th scope="col">Time</th><th scope="col" aria-label="Currency">Cur</th><th scope="col">Impact</th><th scope="col">Event</th><th scope="col">Actual</th><th scope="col">Forecast</th><th scope="col">Previous</th></tr></thead>
        {days.map(([day, items]) => <tbody key={day}>
          <tr ref={day === jumpDay ? jumpRow : undefined} tabIndex={day === jumpDay ? -1 : undefined}><th colSpan={7} scope="rowgroup" className="mc-release-day">{day === today && 'Today · '}{formatDay(day, { dateStyle: 'full' })}</th></tr>
          {!items.length && <tr><td colSpan={7} className="mc-muted">
            {day < today ? 'No market news was listed for this date.' : 'No market news listed yet. Check back here for updates.'}
          </td></tr>}
          {items.map(event => <tr key={event.id} data-past={Date.parse(event.scheduledAt) <= now || undefined} data-next={event.id === nextId || undefined}
            tabIndex={event.id === nextId ? -1 : undefined}>
            <td>{formatTime(event.scheduledAt, zone)}</td>
            <td>{event.currency}</td>
            <td><ImpactMark value={event.impact} market /></td>
            <td>{event.title}{event.id === nextId && <small>Next</small>}
              <MarketPublisher event={event} showMissingPublisher={showMissingPublisher} /></td>
            <td className="mc-num">
              {event.enrichment?.actual != null ? <>
                <a className="mc-market-actual" href={event.enrichment.figureUrl ?? event.enrichment.source?.url} target="_blank" rel="noreferrer"
                  title={`Latest available${event.enrichment.calculated ? ', calculated from official series' : ''}${event.enrichment.referencePeriod ? ` · ${event.enrichment.referencePeriod}` : ''}${event.enrichment.asOf ? ` · Checked ${event.enrichment.asOf.slice(0, 10)}` : ''}`}>{event.enrichment.actual}</a>
                {event.enrichment.surprise != null && <small>vs {event.enrichment.surprise}</small>}
                {event.enrichment.preliminary && <small>Preliminary</small>}
              </> : event.enrichment?.trackingWindow && event.enrichment.status === 'pending' && Date.parse(event.scheduledAt) <= now
                ? <small title="The official figure has not been published or imported yet">Awaiting data</small>
                : <span aria-label={event.enrichment?.status === 'pending' ? 'Awaiting release' : 'Actual unavailable'}>—</span>}
            </td>
            <td className="mc-num">{event.forecast ?? missing}</td>
            <td className="mc-num">{event.previous ?? missing}
              {event.enrichment?.revisedPrevious != null ? <small>Revised {event.enrichment.revisedPrevious}</small>
                : event.enrichment?.officialPrevious != null && event.enrichment.officialPrevious !== event.previous && <small>Official {event.enrichment.officialPrevious}</small>}</td>
          </tr>)}
        </tbody>)}
      </table>
    </div> : <div className="mc-placeholder">
      <p>{filtersActive ? 'No matching events. Try changing the filters.' : embedded ? 'No forecasts listed for today.' : 'No forecasts listed for this week yet.'}</p>
      {filtersActive && reset && <button type="button" className="mc-control" onClick={reset}>Reset filters</button>}
    </div>}
    {late && <p className="mc-sources">
      <strong>Updates are delayed (last checked {formatTime(source.checkedAt, zone)}, {formatDay(source.checkedAt.slice(0, 10), { day: 'numeric', month: 'short' })}).</strong>
    </p>}
  </section>;
}
