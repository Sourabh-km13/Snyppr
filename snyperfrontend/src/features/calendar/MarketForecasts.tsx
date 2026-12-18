import { useEffect, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { Importance } from './CalendarEvents';
import { formatDay, formatTime, type MarketEvent, type MarketList } from './calendar-model';

type Props = {
  data: MarketList | undefined; events: MarketEvent[]; zone: string; today: string; now: number;
  pending: boolean; error: string | null; filtersActive: boolean; reset: () => void; retry: () => void;
};

const missing = <span aria-label="Not available">—</span>;

export function MarketForecasts({ data, events, zone, today, now, pending, error, filtersActive, reset, retry }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const todayRow = useRef<HTMLTableRowElement>(null);
  const weekStart = data?.meta.range.from;
  useEffect(() => {
    // Open the desktop list at today. Where the list does not scroll on its own this does nothing.
    const box = scroller.current;
    const row = todayRow.current;
    if (box && row) box.scrollTop = row.offsetTop - (box.querySelector('thead')?.offsetHeight ?? 0);
  }, [weekStart, zone, today]);
  if (!data) {
    return <section className="mc-panel mc-agenda" aria-label="Market forecasts" aria-busy={pending}>
      {error ? <div className="mc-placeholder" role="alert"><p>{error}</p>
        <button type="button" className="mc-control" onClick={retry}><RefreshCw size={16} aria-hidden /> Retry</button></div>
        : <p className="mc-placeholder" role="status">Loading forecasts…</p>}
    </section>;
  }
  const nextId = events.find(event => event.impact !== 'holiday' && Date.parse(event.scheduledAt) > now)?.id;
  const grouped = new Map<string, MarketEvent[]>();
  for (const event of events) grouped.set(event.displayDate, [...grouped.get(event.displayDate) ?? [], event]);
  const days = [...grouped];
  const { source } = data.meta;
  const late = source.degraded || source.freshness === 'stale';
  return <section className="mc-panel mc-agenda" aria-label="Market forecasts">
    {error && <p className="mc-placeholder" role="alert">Refresh failed. Showing the last loaded forecasts. <button type="button" className="mc-control" onClick={retry}>Retry</button></p>}
    {days.length ? <div className="mc-table-scroll mc-market-scroll" ref={scroller} role="region" aria-label="Forecasts by day" tabIndex={0}>
      <table className="mc-table mc-market-table">
        <caption className="sr-only">Forecast and previous values. Times in {zone}.</caption>
        <thead><tr><th scope="col">Time</th><th scope="col" aria-label="Currency">Cur</th><th scope="col">Impact</th><th scope="col">Event</th><th scope="col">Forecast</th><th scope="col">Previous</th></tr></thead>
        {days.map(([day, items]) => <tbody key={day}>
          <tr ref={day === today ? todayRow : undefined}><th colSpan={6} scope="colgroup" className="mc-release-day">{day === today && 'Today · '}{formatDay(day, { dateStyle: 'full' })}</th></tr>
          {items.map(event => <tr key={event.id} data-past={Date.parse(event.scheduledAt) <= now || undefined} data-next={event.id === nextId || undefined}>
            <td>{formatTime(event.scheduledAt, zone)}</td>
            <td>{event.currency}</td>
            <td>{event.impact === 'holiday' ? 'Holiday' : <Importance value={event.impact} origin="Forex Factory" />}</td>
            <td>{event.title}{event.id === nextId && <small>Next</small>}</td>
            <td className="mc-num">{event.forecast ?? missing}</td>
            <td className="mc-num">{event.previous ?? missing}</td>
          </tr>)}
        </tbody>)}
      </table>
    </div> : <div className="mc-placeholder">
      <p>{filtersActive ? 'No matching events. Try changing the filters.' : 'No forecasts listed for this week yet.'}</p>
      {filtersActive && <button type="button" className="mc-control" onClick={reset}>Reset filters</button>}
    </div>}
    <p className="mc-sources">
      {source.notice} No actual results.{' '}
      {late && <strong>Updates are delayed (last checked {formatTime(source.checkedAt, zone)}, {formatDay(source.checkedAt.slice(0, 10), { day: 'numeric', month: 'short' })}). </strong>}
      <a href={source.url} target="_blank" rel="noreferrer">Forex Factory calendar</a>
    </p>
  </section>;
}
