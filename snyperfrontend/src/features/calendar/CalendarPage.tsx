import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { ApiError } from '../../api/http';
import { useAuthStore } from '../../state/useAuthStore';
import { CalendarGrid } from './CalendarGrid';
import { EventDetail, EventRows, SourceNotes } from './CalendarEvents';
import { CalendarOutlook } from './CalendarOutlook';
import { SessionClock } from './SessionClock';
import {
  categories, clampDay, coverageOf, daysIn, daySchema, defaultFilters, deviceZone, eventId,
  formatDay, localDay, matches, matchesMarket, monthRange, plusDays, shiftMonth, statuses, validZone, weekStart,
  type CalendarEvent, type CalendarPreferences,
} from './calendar-model';
import { calendarDenied, calendarError, marketError, useCalendarDetail, useCalendarNow, useCalendarPreferences, useCalendarRange, useMarketEvents } from './use-calendar';
import { WorkspaceDialog, DialogHeading } from '@/components/workspace-ui/dialog';
import { ReleaseTable } from './ReleaseTable';
import { MarketForecasts } from './MarketForecasts';
import './calendar.css';

const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const compactRange = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const none: CalendarEvent[] = [];
const views = ['forecasts', 'agenda', 'week', 'month'] as const;
const modes = ['simple', 'detailed'] as const;
const viewItems = [
  { value: 'forecasts', label: 'Forecasts' }, { value: 'agenda', label: 'Agenda' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' },
] as const;
const impactItems = [{ value: 'low', label: 'All impact' }, { value: 'medium', label: 'Medium+' }, { value: 'high', label: 'High' }] as const;
const modeItems = [{ value: 'simple', label: 'Simple' }, { value: 'detailed', label: 'Detailed' }] as const;
const commonZones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin',
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
// Below the two-column breakpoint the detail would open off-screen under the list, so it becomes a sheet.
const mobileMedia = '(max-width: 1039px)';

export default function CalendarPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  return userId ? <CalendarWorkspace key={userId} userId={userId} /> : null;
}

function CalendarWorkspace({ userId }: { userId: string }) {
  const [params, setParams] = useSearchParams();
  const latestParams = useRef(params);
  useLayoutEffect(() => { latestParams.current = params; }, [params]);
  const [preferences, setPreferences] = useCalendarPreferences(userId);
  const [search, setSearch] = useState('');
  const [todayJump, setTodayJump] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [preview, setPreview] = useState<string>();
  const [clockEvent, setClockEvent] = useState<CalendarEvent>();
  const [mobile, setMobile] = useState(() => matchMedia(mobileMedia).matches);
  const reduced = useReducedMotion();
  const now = useCalendarNow();
  const zoneParam = params.get('tz');
  const local = deviceZone();
  const zone = zoneParam && validZone(zoneParam) ? zoneParam : preferences.zone ?? local;
  const today = localDay(now, zone);
  const validId = eventId.safeParse(params.get('event')).data;
  const requestedDay = daySchema.safeParse(params.get('date')).data;
  const requestedView = views.find(view => view === params.get('view')) ?? preferences.view;
  const mode = modes.find(value => value === params.get('mode')) ?? preferences.mode;

  const [opened, setOpened] = useState<{ event: CalendarEvent; zone: string }>();
  const localEvent = opened?.event.id === validId && opened?.zone === zone ? opened.event : undefined;
  const detail = useCalendarDetail(validId, zone);
  const linked = detail.isError ? undefined : detail.data?.event ?? localEvent;
  const supported = detail.data?.meta.supported ?? { from: plusDays(today, -90), to: plusDays(today, 91) };
  const selected = clampDay(linked?.displayDate ?? requestedDay ?? today, supported);
  const week = weekStart(selected);
  const calendarRange = requestedView === 'month' ? monthRange(selected) : { from: week, to: plusDays(week, 7) };
  const outlookRange = { from: today, to: plusDays(today, 7) };
  const range = useCalendarRange(calendarRange, zone);
  const market = useMarketEvents(calendarRange, zone, requestedView === 'forecasts');
  // Servers without the opt-in Forex Factory stream answer 404, so the default view falls back to the official agenda.
  const marketOff = market.error instanceof ApiError && market.error.status === 404;
  const preferredView = requestedView === 'forecasts' && marketOff ? 'agenda' : requestedView;
  const forecasts = preferredView === 'forecasts';
  const grid = preferredView === 'week' || preferredView === 'month';
  const marketData = calendarDenied(market.error) ? undefined : market.data;
  const includesOutlook = calendarRange.from <= outlookRange.from && calendarRange.to >= outlookRange.to;
  const outlook = useCalendarRange(outlookRange, zone, !includesOutlook);
  const rangeData = calendarDenied(range.error) ? undefined : range.data;
  const outlookQuery = includesOutlook ? range : outlook;
  const weekData = calendarDenied(outlookQuery.error) ? undefined : outlookQuery.data;
  const detailMeta = detail.data?.meta ?? (localEvent && (rangeData?.events.includes(localEvent) ? rangeData.meta : weekData?.meta));
  const activeDetail = linked && detailMeta ? { event: linked, meta: detailMeta } : undefined;
  const filtered = useMemo(() => (rangeData?.events ?? none).filter(event => matches(event, preferences, search)),
    [rangeData, preferences, search]);
  const marketFiltered = useMemo(() => (marketData?.events ?? []).filter(event => matchesMarket(event, preferences, search)),
    [marketData, preferences, search]);
  const byDay = useMemo(() => {
    const groups = new Map<string, CalendarEvent[]>();
    for (const event of filtered) {
      const group = groups.get(event.displayDate) ?? [];
      group.push(event);
      groups.set(event.displayDate, group);
    }
    return groups;
  }, [filtered]);
  const coverage = rangeData && coverageOf(rangeData.meta, calendarRange);
  const returnFocus = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);
  const detailsAnchor = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dayHeading = useRef<HTMLHeadingElement>(null);
  const filtersMenu = useRef<HTMLDetailsElement>(null);
  const zoneSelect = useRef<HTMLSelectElement>(null);
  const [dayOpen, setDayOpen] = useState(false);
  function showDay(day: string) { pick(day); setDayOpen(true); }

  useEffect(() => {
    const media = matchMedia(mobileMedia);
    const change = () => setMobile(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    if (!activeDetail || mobile) return;
    const panel = detailsAnchor.current;
    panel?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    if (panel) {
      const rect = panel.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight - 120) {
        panel.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      }
    }
  }, [activeDetail?.event.id, mobile, reduced]); // Focus the detail after opening or changing its presentation.

  useEffect(() => {
    if (validId || !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false;
      if (returnFocus.current?.isConnected && returnFocus.current.getClientRects().length) returnFocus.current.focus();
      else (dayHeading.current ?? heading.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [validId]);



  function update(change: Record<string, string | null>, replace = false) {
    const nextParams = new URLSearchParams(latestParams.current);
    for (const [key, value] of Object.entries(change)) {
      if (value === null) nextParams.delete(key);
      else nextParams.set(key, value);
    }
    latestParams.current = nextParams;
    setParams(nextParams, { replace, preventScrollReset: true });
  }
  function pick(day: string) {
    setOpened(undefined);
    setPreview(undefined);
    setClockEvent(undefined);
    update({ date: clampDay(day, supported), event: null });
  }
  function changeView(view: CalendarPreferences['view']) {
    setPreferences(current => ({ ...current, view }));
    update({ view }, true);
  }
  function open(id: string, trigger: HTMLElement) {
    returnFocus.current = trigger;
    restoreFocus.current = false;
    const event = rangeData?.events.find(item => item.id === id) ?? weekData?.events.find(item => item.id === id);
    setOpened(event ? { event, zone } : undefined);
    setPreview(id);
    setClockEvent(undefined);
    setFeedback('');
    update({ event: id, date: event?.displayDate ?? null });
  }
  function close(restore = true) {
    restoreFocus.current = restore;
    setOpened(undefined);
    setPreview(undefined);
    update({ event: null, date: selected }, true);
  }
  async function copy() {
    const link = new URL('/calendar', window.location.origin);
    if (!validId) return;
    link.searchParams.set('event', validId);
    try { await navigator.clipboard.writeText(link.href); setFeedback('Event link copied.'); }
    catch { setFeedback('Copy the event link from the address bar.'); }
  }
  function move(offset: number) {
    pick(preferredView === 'month' ? shiftMonth(selected, offset) : plusDays(selected, offset * 7));
  }
  function changeZone(value: string) {
    setOpened(undefined);
    setClockEvent(undefined);
    setPreferences(current => ({ ...current, zone: value || null }));
    update({ tz: value || null }, true);
  }

  const weekEnd = plusDays(week, 6);
  const title = preferredView === 'month' ? formatDay(selected, { month: 'long', year: 'numeric' })
    : compactRange.formatRange(Date.parse(week), Date.parse(weekEnd));
  const selectedEvents = byDay.get(selected) ?? none;
  const agendaDays = daysIn(calendarRange).filter(day => byDay.has(day) || day === selected);
  const hasFigures = filtered.some(event => event.figures.some(figure =>
    figure.actual !== null || figure.previous !== null || figure.revisedPrevious !== null));
  const detailed = hasFigures && mode === 'detailed';
  const frequentZones = [...new Set([...commonZones, local, zone])].sort();
  const otherZones = Intl.supportedValuesOf('timeZone').filter(value => !frequentZones.includes(value));
  const zoneOffset = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts(now).find(part => part.type === 'timeZoneName')?.value;
  const availableCategories = [...new Set((rangeData?.events ?? none).map(event => event.category))].sort();
  const menuCount = preferences.categories.length + preferences.statuses.length;
  const filtersActive = Boolean(search.trim() || menuCount || preferences.currencies.length
    || preferences.minimum !== defaultFilters.minimum);
  const dayLabel = (day: string) => formatDay(day, long);
  const currencyValues = [...new Set(['AUD', 'CAD', 'CHF', 'CNY', 'EUR', 'GBP', 'JPY', 'NZD', 'USD', ...(rangeData?.events ?? none).map(event => event.currency),
    ...(marketData?.events ?? []).map(event => event.currency).filter(value => value !== 'ALL'), ...preferences.currencies])].sort();
  const toggleFilter = (field: 'currencies' | 'categories' | 'statuses', value: string) => setPreferences(current => ({
    ...current, [field]: current[field].includes(value as never) ? current[field].filter(item => item !== value) : [...current[field], value],
  }));
  function resetFilters() {
    setSearch('');
    setPreferences(current => ({ ...current, ...defaultFilters }));
  }
  const modeSwitch = hasFigures && (preferredView === 'agenda' ? filtered.length > 0 : selectedEvents.length > 0) &&
    <AnimatedTabs kind="choice" variant="segmented" label="Release list display" value={mode} items={[...modeItems]}
      onValueChange={value => {
        setPreferences(current => ({ ...current, mode: value }));
        update({ mode: value }, true);
      }} />;

  function dayRows(events: CalendarEvent[], day: string) {
    if (events.length) return <EventRows events={events} zone={zone} now={now} selected={validId} detailed={detailed}
      open={open} meta={rangeData?.meta} />;
    if (!rangeData) return <CalendarSkeleton />;
    const unavailable = coverageOf(rangeData.meta, { from: day, to: plusDays(day, 1) }) === 'unavailable';
    return <div className="mc-placeholder">
      <p>{unavailable ? 'Coverage unavailable for this date.' : filtersActive ? 'No matching releases. Try changing the filters.'
        : 'No releases listed for this date in the available coverage.'}</p>
      {!unavailable && filtersActive && <button type="button" className="mc-control" onClick={resetFilters}>Reset filters</button>}
    </div>;
  }

  return <div className="mc">
    <header className="mc-hero">
      <h1 ref={heading} tabIndex={-1}>Market calendar</h1>
      <p>Economic events, forecasts and FX session hours.</p>
    </header>

    <WorkspaceDialog open={dayOpen} onOpenChange={setDayOpen} className="calendar-shell mc-day-dialog" fallbackFocus={() => heading.current}>
      <DialogHeading title={dayLabel(selected)} description={'All listed events · ' + zone} />
      <div className="mc">{rangeData?.events.some(event => event.displayDate === selected)
        ? <ReleaseTable events={rangeData.events.filter(event => event.displayDate === selected)} zone={zone} publisherLinks />
        : <p className="mc-placeholder">{range.isPending ? 'Loading releases…' : range.isError ? calendarError(range.error) : 'No releases listed in the available coverage.'}</p>}</div>
    </WorkspaceDialog>
    {!forecasts && <CalendarOutlook data={weekData} range={outlookRange} now={now} zone={zone} selected={selected}
      pending={outlookQuery.isPending} failed={outlookQuery.isError} pick={showDay} open={open} />}

    <div className="mc-content" data-view={preferredView}>
      <div className="mc-main">
        <section className="mc-panel mc-schedule" aria-labelledby="mc-schedule-title" aria-busy={(forecasts ? market : range).isFetching}>
          <header className="mc-panel-head mc-toolbar">
            <div className="mc-range">
              <h2 id="mc-schedule-title" aria-live="polite">{title}</h2>
            <p className="mc-zone-caption"><span className="mc-zone-prefix">Times in </span>{zone}{zoneOffset && <> ({zoneOffset})</>}
              {!forecasts && <span className="mc-zone-separator"> · </span>}
              {!forecasts && <button type="button" className="mc-zone-change" aria-label="Change time zone" onClick={() => {
                  if (filtersMenu.current) filtersMenu.current.open = true;
                  zoneSelect.current?.focus();
                }}>Change</button>}</p>
            </div>
            <div className="mc-actions" role="group" aria-label="Calendar dates">
              <button className="mc-icon" type="button" aria-label="Previous range" disabled={calendarRange.from <= supported.from} onClick={() => move(-1)}><ChevronLeft size={18} /></button>
              <button className="mc-control" type="button" onClick={() => {
                pick(today);
                if (forecasts) setTodayJump(count => count + 1);
              }}>{forecasts ? 'Jump to today' : 'Today'}</button>
              <button className="mc-icon" type="button" aria-label="Next range" disabled={calendarRange.to >= supported.to} onClick={() => move(1)}><ChevronRight size={18} /></button>
              <button className="mc-icon" type="button" aria-label="Refresh calendar" disabled={(forecasts ? market : range).isFetching}
                onClick={() => { if (forecasts) void market.refetch(); void range.refetch(); if (!includesOutlook) void outlook.refetch(); if (validId) void detail.refetch(); }}><RefreshCw size={16} /></button>
            </div>
            <AnimatedTabs kind="choice" variant="segmented" label="Calendar view" className="mc-views"
              value={preferredView} onValueChange={changeView} items={viewItems.filter(item => !marketOff || item.value !== 'forecasts')} />
          </header>
          <div className="mc-filters">
            <label className="mc-search"><Search size={16} aria-hidden /><span className="sr-only">Search releases</span>
              <input type="search" value={search} placeholder={forecasts ? 'Search events' : 'Search releases or markets'} onChange={e => setSearch(e.target.value)} /></label>
            <details className="mc-filter-menu" ref={filtersMenu} onKeyDown={event => {
              if (event.key === 'Escape' && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}><summary className="mc-control" aria-label={menuCount ? `More filters, ${menuCount} active` : undefined}>
              <SlidersHorizontal size={16} aria-hidden /> {forecasts ? 'Time zone' : 'More filters'}{menuCount > 0 && ` · ${menuCount}`}
            </summary>
              <div className="mc-filter-panel">
                <label>Time zone
                  <select ref={zoneSelect} value={zoneParam && validZone(zoneParam) ? zone : preferences.zone ?? ''} onChange={e => changeZone(e.target.value)}>
                    <option value="">Device · {local}</option>
                    <optgroup label="Common">{frequentZones.map(value => <option key={value}>{value}</option>)}</optgroup>
                    <optgroup label="All time zones">{otherZones.map(value => <option key={value}>{value}</option>)}</optgroup>
                  </select>
                </label>
                {([
                  ['categories', 'Category', [...new Set([...availableCategories, ...preferences.categories])]],
                  ['statuses', 'Status', Object.keys(statuses)],
                ] as const).filter(() => !forecasts).map(([field, label, values]) => <fieldset key={field}><legend>{label}</legend>
                  {values.map(value => {
                    const checked = (preferences[field] as string[]).includes(value);
                    const name = field === 'categories' ? categories[value] ?? value : field === 'statuses' ? statuses[value as CalendarEvent['status']] : value;
                    return <label key={value}><input type="checkbox" checked={checked} onChange={() => toggleFilter(field, value)} /> {name}</label>;
                  })}
                  {!values.length && <span className="mc-muted">No categories in this range.</span>}
                </fieldset>)}
              </div>
            </details>
            {filtersActive && <button type="button" className="mc-control" onClick={resetFilters}>Reset filters</button>}
            <div className="mc-quick">
              <AnimatedTabs kind="choice" variant="segmented" label="Minimum impact" className="mc-impact-filter"
                value={preferences.minimum} items={[...impactItems]}
                onValueChange={minimum => setPreferences(current => ({ ...current, minimum }))} />
              <div className="mc-chips" role="group" aria-label="Currencies">{currencyValues.map(value =>
                <button type="button" key={value} className="mc-chip" aria-pressed={preferences.currencies.includes(value)}
                  onClick={() => toggleFilter('currencies', value)}>{value}</button>)}</div>
            </div>
            {forecasts ? marketData && <span className="mc-filter-count" aria-live="polite">{marketFiltered.length} {marketFiltered.length === 1 ? 'event' : 'events'}</span>
              : rangeData && <span className="mc-filter-count" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'release' : 'releases'}</span>}
          </div>
          {range.isPending && grid && <p className="sr-only" role="status">Loading schedule…</p>}
          {range.isError && !forecasts && <div className="mc-placeholder" role="alert">
            <p>{rangeData ? 'Refresh failed. Showing the last loaded schedule.' : calendarError(range.error)}</p>
            <button type="button" className="mc-control" onClick={() => { void range.refetch(); if (!includesOutlook) void outlook.refetch(); }}>Retry</button>
          </div>}
          {(rangeData || range.isPending) && grid && <CalendarGrid range={calendarRange} supported={supported} view={preferredView}
            selected={selected} today={today} zone={zone} eventsByDay={byDay} choose={pick} open={open}
            showDay={showDay} />}
          {rangeData && preferredView === 'agenda' && <div className="mc-agenda-strip" aria-label="Days in this week">{daysIn(calendarRange).map(day =>
            <button type="button" className="mc-control" key={day} aria-pressed={selected === day} disabled={day < supported.from || day >= supported.to}
              onClick={() => showDay(day)}>{formatDay(day, { weekday: 'short' })} {Number(day.slice(-2))}</button>)}</div>}
          {rangeData && !forecasts && <SourceNotes meta={rangeData.meta} rangePartial={coverage === 'partial' || coverage === 'unavailable'} zone={zone} />}
        </section>

        {forecasts && <MarketForecasts data={marketData} events={marketFiltered} zone={zone} today={today} now={now}
          todayJump={todayJump}
          pending={market.isPending} error={market.isError ? marketError(market.error) : null} filtersActive={filtersActive}
          reset={resetFilters} retry={() => { void market.refetch(); }} />}

        {preferredView === 'agenda' && (rangeData || range.isPending) && <section className="mc-panel mc-agenda" aria-label="Week agenda">
          <header className="mc-panel-head"><h2>Week agenda</h2>{modeSwitch}</header>
          {agendaDays.map(day => <section className="mc-agenda-day" key={day} data-selected={day === selected}>
            <h3 className="mc-day-heading" id={day === selected ? 'mc-selected-day' : undefined}
              ref={day === selected ? dayHeading : undefined} tabIndex={day === selected ? -1 : undefined}>
              {day === today && 'Today · '}{dayLabel(day)}
            </h3>
            {dayRows(byDay.get(day) ?? none, day)}
          </section>)}
        </section>}
      </div>

      <div className="mc-rail">
        {grid && (rangeData || range.isPending) && <section className="mc-panel mc-agenda" aria-labelledby="mc-selected-day"
          hidden={Boolean(validId && !mobile)}>
          <header className="mc-panel-head">
            <div><p className="mc-eyebrow">Selected day</p>
              <h2 id="mc-selected-day" ref={dayHeading} tabIndex={-1}>{dayLabel(selected)}</h2></div>
            {modeSwitch}
          </header>
          {dayRows(selectedEvents, selected)}
        </section>}
        {validId && <aside className={mobile && activeDetail ? 'mc-side-sheet' : 'mc-panel mc-side'} aria-label="Event intelligence" ref={detailsAnchor}>
          {activeDetail ? (
            <EventDetail userId={userId} event={activeDetail.event} meta={activeDetail.meta} zone={zone} now={now} close={() => close()} copy={() => { void copy(); }}
              feedback={feedback} mobile={mobile} filteredOut={!matches(activeDetail.event, preferences, search)} showSession={() => {
                setClockEvent(activeDetail.event);
                if (mobile) close(false);
                requestAnimationFrame(() => {
                  const clock = document.getElementById('mc-session-title');
                  clock?.focus({ preventScroll: true });
                  clock?.scrollIntoView({ block: 'start' });
                });
              }} />
          ) : <div className="mc-placeholder">
            <p role="status">{detail.isPending ? 'Opening event…' : detail.error instanceof ApiError && detail.error.status === 404
              ? 'This event is outside the supported window or is no longer available.' : calendarError(detail.error)}</p>
            <button className="mc-control" type="button" onClick={() => close()}>Back to schedule</button>
          </div>}
        </aside>}
        {forecasts && <CalendarOutlook compact data={weekData} range={outlookRange} now={now} zone={zone} selected={selected}
          pending={outlookQuery.isPending} failed={outlookQuery.isError} pick={showDay} open={open} />}
        <SessionClock now={now} zone={zone} preview={clockEvent ?? (activeDetail && (preview === validId || !opened) && preview !== '' ? activeDetail.event : undefined)}
          stopPreview={() => { setClockEvent(undefined); setPreview(''); }} />
      </div>
    </div>
  </div>;
}

function CalendarSkeleton() {
  return <>
    <span className="sr-only" role="status">Loading releases</span>
    <ul className="mc-events" aria-hidden>{Array.from({ length: 4 }, (_, index) => <li className="mc-skeleton-row" key={index}>
      <span className="mc-skeleton" /><div><span className="mc-skeleton" /><span className="mc-skeleton" /><span className="mc-skeleton" /></div>
    </li>)}</ul>
  </>;
}
