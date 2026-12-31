import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '../../state/useAuthStore';
import { EventDetail, ImpactMark, SourceNotes } from './CalendarEvents';
import { MarketForecasts } from './MarketForecasts';
import { ReleaseTable } from './ReleaseTable';
import { SessionClock } from './SessionClock';
import {
  clampDay, coverageOf, daySchema, defaultFilters, deviceZone, eventId, isMarketRelease, localDay, matches, matchesMarket,
  plusDays, scheduleWeek, validZone, type CalendarEvent, type CalendarPreferences,
} from './calendar-model';
import {
  calendarDenied, calendarError, marketError, useCalendarDetail, useCalendarNow, useCalendarPreferences,
  useCalendarRange, useMarketEvents,
} from './use-calendar';
import './calendar.css';

const compactRange = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const currencies = ['AUD', 'CAD', 'CHF', 'CNY', 'EUR', 'GBP', 'JPY', 'NZD', 'USD'];
const impactOptions = { all: 'All impacts', low: 'Low', medium: 'Medium', high: 'High' } as const;
const impacts = ['all', 'low', 'medium', 'high'] as const;
type FilterDraft = Pick<CalendarPreferences, 'impact' | 'currencies'>;

export default function CalendarPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  return userId ? <CalendarWorkspace key={userId} userId={userId} /> : null;
}

function CalendarWorkspace({ userId }: { userId: string }) {
  const [params, setParams] = useSearchParams();
  const [preferences, setPreferences] = useCalendarPreferences(userId);
  const [search, setSearch] = useState('');
  const [filterDraft, setFilterDraft] = useState<FilterDraft | null>(null);
  const filterMenu = useRef<HTMLDivElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const [todayJump, setTodayJump] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [clockEvent, setClockEvent] = useState<CalendarEvent>();
  const nextFocus = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const schedule = useRef<HTMLElement>(null);
  const now = useCalendarNow();
  const local = deviceZone();
  const zoneParam = params.get('tz');
  const zone = zoneParam && validZone(zoneParam) ? zoneParam : preferences.zone ?? local;
  const today = localDay(now, zone);
  const id = eventId.safeParse(params.get('event')).data;
  const detail = useCalendarDetail(id, zone);
  const supported = detail.data?.meta.supported ?? { from: plusDays(today, -90), to: plusDays(today, 91) };
  const date = clampDay(detail.data?.event.displayDate ?? daySchema.safeParse(params.get('date')).data ?? today, supported);
  const dates = scheduleWeek(date);
  const official = useCalendarRange(dates, zone);
  const market = useMarketEvents(dates, zone, true);
  const officialData = calendarDenied(official.error) ? undefined : official.data;
  const marketData = calendarDenied(market.error) ? undefined : market.data;
  const showingMarket = Boolean(marketData?.events.length);
  const filters = { ...preferences, categories: [], statuses: [] };
  const filtersActive = Boolean(search.trim() || filters.currencies.length || filters.impact !== defaultFilters.impact);
  const officialEvents = (officialData?.events ?? []).filter(event => matches(event, filters, search));
  const marketEvents = (marketData?.events ?? []).filter(isMarketRelease).filter(event => matchesMarket(event, filters, search));
  const currencyOptions = [...new Set([...currencies, ...filters.currencies,
    ...(officialData?.events ?? []).map(event => event.currency), ...(marketData?.events ?? []).map(event => event.currency)])].sort();
  const forecastNote = showingMarket ? null : market.isPending ? 'Checking forecast coverage…'
    : market.isError ? marketError(market.error) : 'No forecast coverage for these dates.';
  const filtersOpen = filterDraft !== null;

  useEffect(() => {
    if (!filtersOpen) return;
    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !filterMenu.current?.contains(event.target)) setFilterDraft(null);
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [filtersOpen]);

  function update(values: Record<string, string | null>, replace = false) {
    setParams(current => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(values)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, { replace, preventScrollReset: true });
  }

  function go(day: string) {
    update({ date: clampDay(day, supported), event: null, view: null, mode: null });
  }

  function openDetails(eventId: string, trigger: HTMLElement) {
    nextFocus.current = trigger;
    setFeedback('');
    update({ event: eventId });
  }

  function closeDetails(restore = true) {
    update({ event: null, date }, true);
    if (restore) requestAnimationFrame(() => {
      if (nextFocus.current?.isConnected) nextFocus.current.focus();
      else heading.current?.focus();
      nextFocus.current = null;
    });
  }

  function resetFilters() {
    setSearch('');
    setPreferences(current => ({ ...current, ...defaultFilters }));
  }

  function jumpToRow(selector: string) {
    const row = schedule.current?.querySelector<HTMLElement>(selector);
    if (!row) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  useEffect(() => {
    if (todayJump && !showingMarket && !official.isFetching && date === today) {
      jumpToRow('[data-day="' + today + '"]');
    }
  }, [todayJump, showingMarket, official.isFetching, date, today]);

  return <div className="mc mc-calendar">
    <header className="mc-hero"><h1 ref={heading} tabIndex={-1}>Market calendar</h1></header>
    <section ref={schedule} className="mc-panel mc-schedule" aria-labelledby="mc-schedule-title"
      aria-busy={showingMarket ? market.isFetching : official.isFetching}>
      <header className="mc-panel-head mc-toolbar">
        <div className="mc-range">
          <h2 id="mc-schedule-title" aria-live="polite">{compactRange.formatRange(Date.parse(dates.from), Date.parse(plusDays(dates.to, -1)))}</h2>
          <p className="mc-zone-caption">{zone}</p>
        </div>
        <div className="mc-actions" aria-label="Calendar dates" role="group">
          <button className="mc-icon" type="button" aria-label="Previous week" disabled={dates.from <= supported.from} onClick={() => go(plusDays(date, -7))}><ChevronLeft size={18} /></button>
          <button className="mc-icon" type="button" aria-label="Next week" disabled={dates.to >= supported.to} onClick={() => go(plusDays(date, 7))}><ChevronRight size={18} /></button>
          <button className="mc-control" type="button" onClick={() => { go(today); setTodayJump(count => count + 1); }}>Today</button>
          <button className="mc-control" type="button" onClick={() => jumpToRow('[data-next="true"]')}
            disabled={!(showingMarket ? marketEvents.some(event => Date.parse(event.scheduledAt) > now)
              : officialEvents.some(event => event.scheduledAt && Date.parse(event.scheduledAt) > now))}>Up next</button>
          <button className="mc-icon" type="button" aria-label="Refresh calendar snapshot" disabled={official.isFetching || market.isFetching}
            onClick={() => { void official.refetch(); void market.refetch(); if (id) void detail.refetch(); }}><RefreshCw size={16} /></button>
        </div>
        <div className="mc-filters">
          <label className="mc-search"><Search size={16} aria-hidden /><span className="sr-only">Search events</span>
            <input type="search" value={search} placeholder="Search events" onChange={event => setSearch(event.target.value)} /></label>
          <div className="mc-filter-menu" ref={filterMenu} onKeyDown={event => {
            if (event.key === 'Escape' && filtersOpen) {
              event.preventDefault();
              event.stopPropagation();
              setFilterDraft(null);
              filterTrigger.current?.focus();
            }
          }}>
            <button className="mc-control" type="button" ref={filterTrigger} aria-expanded={filtersOpen} aria-controls="mc-calendar-filters"
              onClick={() => setFilterDraft(current => current ? null : {
                impact: preferences.impact,
                currencies: preferences.currencies,
              })}><SlidersHorizontal size={16} aria-hidden /> Filter</button>
            {filterDraft && <form id="mc-calendar-filters" className="mc-filter-panel" aria-label="Calendar filters" tabIndex={-1} onSubmit={event => {
              event.preventDefault();
              setPreferences(current => ({ ...current, ...filterDraft }));
              setFilterDraft(null);
              filterTrigger.current?.focus();
            }}>
              <fieldset className="mc-filter-impact"><legend>Impact</legend>
                {impacts.map(value => <label key={value} htmlFor={`calendar-impact-${value}`}>
                  <input id={`calendar-impact-${value}`} type="radio" name="calendar-impact" checked={filterDraft.impact === value}
                    onChange={() => setFilterDraft({ ...filterDraft, impact: value })} />
                  <span className="mc-filter-impact-icon" aria-hidden="true">{value !== 'all' && <ImpactMark value={value} />}</span>
                  <span>{impactOptions[value]}</span>
                </label>)}
              </fieldset>
              <fieldset><legend>Currencies</legend>{currencyOptions.map(currency => <label key={currency}>
                <input type="checkbox" checked={filterDraft.currencies.includes(currency)} onChange={() => setFilterDraft({
                  ...filterDraft, currencies: filterDraft.currencies.includes(currency)
                    ? filterDraft.currencies.filter(value => value !== currency) : [...filterDraft.currencies, currency],
                })} /> {currency}
              </label>)}</fieldset>
              <div className="mc-filter-actions"><Button type="submit">Apply filters</Button></div>
            </form>}
          </div>
          {filtersActive && <button type="button" className="mc-control" onClick={resetFilters}>Reset filters</button>}
        </div>
      </header>
      {forecastNote && <p className="mc-market-jump-note" role="status">{forecastNote}{officialData && ' Showing official releases.'}</p>}
      {showingMarket ? <MarketForecasts embedded weekly data={marketData} events={marketEvents} zone={zone} today={today} now={now}
        todayJump={todayJump} pending={market.isPending} error={market.isError ? marketError(market.error) : null}
        filtersActive={filtersActive} reset={resetFilters} retry={() => { void market.refetch(); }} />
        : <>
          {official.isError && <p className="mc-placeholder" role="alert">
            {officialData ? 'Refresh failed. Showing the last loaded schedule.' : calendarError(official.error)}{' '}
            <button type="button" className="mc-control" onClick={() => { void official.refetch(); }}>Retry</button>
          </p>}
          {official.isPending && <p className="mc-placeholder" role="status">Loading schedule…</p>}
          {officialData && <>
            {(officialEvents.length > 0 || !filtersActive) && <ReleaseTable events={officialEvents} zone={zone}
              onOpen={openDetails} range={dates} now={now} today={today} coverage={officialData.meta} />}
            {!officialEvents.length && filtersActive && <p className="mc-placeholder">No matching events.</p>}
            <SourceNotes meta={officialData.meta} rangePartial={['partial', 'unavailable'].includes(coverageOf(officialData.meta, dates))} zone={zone} />
          </>}
        </>}
    </section>
    {id && detail.data && !detail.isError && <EventDetail userId={userId} event={detail.data.event} meta={detail.data.meta} zone={zone}
      now={now} mobile close={closeDetails} feedback={feedback} filteredOut={!matches(detail.data.event, filters, search)}
      copy={() => { void navigator.clipboard.writeText(new URL('/calendar?event=' + id, window.location.origin).href)
        .then(() => setFeedback('Event link copied.'), () => setFeedback('Copy the event link from the address bar.')); }}
      showSession={() => {
        setClockEvent(detail.data.event);
        closeDetails(false);
        requestAnimationFrame(() => {
          const clock = document.getElementById('mc-session-title');
          clock?.focus({ preventScroll: true });
          clock?.scrollIntoView({ block: 'start' });
        });
      }} />}
    {id && (detail.isPending || detail.isError) && <p className="mc-placeholder" role={detail.isError ? 'alert' : 'status'}>
      {detail.isPending ? 'Opening event…' : calendarError(detail.error)}{' '}
      <button className="mc-control" type="button" onClick={() => closeDetails()}>Back to schedule</button>
    </p>}
    <SessionClock now={now} zone={zone} preview={clockEvent} stopPreview={() => setClockEvent(undefined)} />
  </div>;
}
