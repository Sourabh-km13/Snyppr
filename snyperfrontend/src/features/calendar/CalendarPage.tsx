import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Globe2, RefreshCw, Search, Sparkles } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/http';
import { useAuthStore } from '../../state/useAuthStore';
import { CalendarGrid } from './CalendarGrid';
import { EventDetail, EventRows, Importance, SourceNotes, timing } from './CalendarEvents';
import { SessionClock } from './SessionClock';
import {
  canCountDown, categories, clampDay, countdown, coverageOf, daysIn, daySchema, defaultFilters, deviceZone, eventId,
  formatDay, isActive, isUpcoming, localDay, matches, monthRange, plusDays, shiftMonth, statuses, validZone, weekStart,
  type CalendarEvent, type CalendarPreferences, type CalendarRange,
} from './calendar-model';
import { calendarDenied, calendarError, useCalendarDetail, useCalendarNow, useCalendarPreferences, useCalendarRange } from './use-calendar';
import './calendar.css';

const short = { weekday: 'short', day: 'numeric', month: 'short' } as const;
const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const none: CalendarEvent[] = [];
const views = ['month', 'week', 'agenda'] as const;
const modes = ['simple', 'detailed'] as const;
const commonZones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin',
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
const mobileMedia = '(max-width: 760px)';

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
  const [feedback, setFeedback] = useState('');
  const [preview, setPreview] = useState<string>();
  const [clockEvent, setClockEvent] = useState<CalendarEvent>();
  const [mobile, setMobile] = useState(() => matchMedia(mobileMedia).matches);
  const now = useCalendarNow();
  const zoneParam = params.get('tz');
  const local = deviceZone();
  const zone = zoneParam && validZone(zoneParam) ? zoneParam : preferences.zone ?? local;
  const today = localDay(now, zone);
  const validId = eventId.safeParse(params.get('event')).data;
  const requestedDay = daySchema.safeParse(params.get('date')).data;
  const preferredView = views.find(view => view === params.get('view')) ?? preferences.view;
  const mode = modes.find(value => value === params.get('mode')) ?? preferences.mode;

  const [opened, setOpened] = useState<{ event: CalendarEvent; zone: string }>();
  const localEvent = opened?.event.id === validId && opened?.zone === zone ? opened.event : undefined;
  const detail = useCalendarDetail(validId, zone);
  const linked = detail.isError ? undefined : detail.data?.event ?? localEvent;
  const supported = detail.data?.meta.supported ?? { from: plusDays(today, -90), to: plusDays(today, 91) };
  const selected = clampDay(linked?.displayDate ?? requestedDay ?? today, supported);
  const week = weekStart(selected);
  const calendarRange = preferredView === 'month' ? monthRange(selected) : { from: week, to: plusDays(week, 7) };
  const outlookRange = { from: today, to: plusDays(today, 7) };
  const range = useCalendarRange(calendarRange, zone);
  const includesOutlook = calendarRange.from <= outlookRange.from && calendarRange.to >= outlookRange.to;
  const outlook = useCalendarRange(outlookRange, zone, !includesOutlook);
  const rangeData = calendarDenied(range.error) ? undefined : range.data;
  const outlookQuery = includesOutlook ? range : outlook;
  const weekData = calendarDenied(outlookQuery.error) ? undefined : outlookQuery.data;
  const detailMeta = detail.data?.meta ?? rangeData?.meta;
  const activeDetail = linked && detailMeta ? { event: linked, meta: detailMeta } : undefined;
  const filtered = useMemo(() => (rangeData?.events ?? none).filter(event => matches(event, preferences, search)),
    [rangeData, preferences, search]);
  const byDay = useMemo(() => {
    const groups = new Map<string, CalendarEvent[]>();
    for (const event of filtered) {
      const group = groups.get(event.displayDate) ?? [];
      group.push(event);
      groups.set(event.displayDate, group);
    }
    return groups;
  }, [filtered]);
  const matchesInWeek = (weekData?.events ?? none).filter(event => event.displayDate >= today && event.displayDate < outlookRange.to
    && isActive(event) && matches(event, preferences, search));
  const upcoming = matchesInWeek.filter(event => isUpcoming(event, today, now));
  const timed = outlookQuery.isError ? none : upcoming.filter(event => weekData && canCountDown(event, weekData.meta, now));
  const next = timed.find(event => event.importance === 'high') ?? timed.find(event => event.importance === 'medium');
  const updatesDelayed = outlookQuery.isError || weekData?.meta.sources.some(source =>
    source.degraded || source.freshness !== 'fresh');
  const counts = matchesInWeek.filter(event => event.displayDate === today);
  const todayCoverage = weekData && coverageOf(weekData.meta, { from: today, to: plusDays(today, 1) });
  const coverage = rangeData && coverageOf(rangeData.meta, calendarRange);
  const returnFocus = useRef<HTMLElement | null>(null);
  const detailsAnchor = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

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
      if (rect.top < 88 || rect.top + Math.min(380, rect.height) > window.innerHeight) {
        panel.scrollIntoView({ block: 'start' });
      }
    }
  }, [activeDetail?.event.id, mobile]); // Focus only when opening a different release.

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
  function open(id: string) {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const event = rangeData?.events.find(item => item.id === id);
    setOpened(event ? { event, zone } : undefined);
    setPreview(id);
    setClockEvent(undefined);
    setFeedback('');
    update({ event: id, date: event?.displayDate ?? null });
  }
  function close() {
    setOpened(undefined);
    setPreview(undefined);
    update({ event: null, date: selected }, true);
    requestAnimationFrame(() => {
      if (document.activeElement?.id === 'mc-session-title') return;
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
      else heading.current?.focus();
    });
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

  const title = preferredView === 'month' ? formatDay(selected, { month: 'long', year: 'numeric' })
    : formatDay(week, short) + ' – ' + formatDay(plusDays(week, 6), { ...short, year: 'numeric' });
  const selectedEvents = byDay.get(selected) ?? none;
  const hasFigures = filtered.some(event => event.figures.some(figure => figure.actual !== null || figure.previous !== null));
  const detailed = hasFigures && mode === 'detailed';
  const optionZones = [...new Set([...commonZones, local, zone, ...Intl.supportedValuesOf('timeZone')])].sort();
  const availableCategories = [...new Set([...(rangeData?.events ?? none), ...matchesInWeek].map(event => event.category))].sort();
  const filtersActive = Boolean(search.trim() || preferences.currencies.length || preferences.categories.length || preferences.statuses.length
    || preferences.minimum !== defaultFilters.minimum);
  const dayLabel = (day: string) => formatDay(day, long);
  return <div className="mc">
    <header className="mc-hero">
      <div><p className="mc-eyebrow"><CalendarDays size={15} aria-hidden /> Macro &amp; releases</p>
        <h1 ref={heading} tabIndex={-1}>Market calendar</h1>
        <p>Official economic releases and the market sessions around them.</p></div>
      <label className="mc-zone"><Globe2 size={17} aria-hidden /><span className="sr-only">Display timezone</span>
        <select aria-label="Display timezone" value={zoneParam && validZone(zoneParam) ? zone : preferences.zone ?? ''} onChange={e => changeZone(e.target.value)}>
          <option value="">Device · {local}</option>{optionZones.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
    </header>

    <section className="mc-overview" aria-label="Calendar overview">
      <article className="mc-panel mc-summary">
        <p className="mc-eyebrow"><Sparkles size={14} aria-hidden /> {next ? 'Next ' + next.importance + '-priority release' : 'Next seven days'}</p>
        {next && next.scheduledAt ? <>
          <button type="button" className="mc-event-action mc-next" onClick={() => open(next.id)}>{next.title}</button>
          <p>{formatDay(next.displayDate, short)} · {timing(next, zone)} · {countdown(next.scheduledAt, now)}</p>
        </> : <strong className="mc-next">{outlookQuery.isPending ? 'Checking schedules…' : !weekData ? 'Schedule unavailable'
          : updatesDelayed ? 'Schedule updates delayed' : 'No matching confirmed times listed in the next seven days'}</strong>}
        {next && updatesDelayed && <p role="status">Some schedule updates are delayed.</p>}
        {todayCoverage && todayCoverage !== 'unavailable' && <p>Today · {counts.length} listed · {counts.filter(event => event.importance === 'high').length} high priority</p>}
      </article>
      <article className="mc-panel mc-summary mc-outlook"><p className="mc-eyebrow"><Clock3 size={14} aria-hidden /> Seven-day outlook</p>
        <div className="mc-strip">{daysIn(outlookRange).map(day => {
          const events = matchesInWeek.filter(event => event.displayDate === day);
          const dayCoverage = weekData && coverageOf(weekData.meta, { from: day, to: plusDays(day, 1) });
          const count = dayCoverage && dayCoverage !== 'unavailable' ? events.length + (events.length > 0 && dayCoverage === 'partial' ? '+' : '') : '—';
          return <button type="button" key={day} aria-pressed={day === selected} aria-label={dayLabel(day) + ', ' +
            (count === '—' ? 'coverage unavailable' : events.length + ' matching releases' + (dayCoverage === 'partial' ? ', incomplete coverage' : ''))} onClick={() => pick(day)}>
            <span>{formatDay(day, { weekday: 'short' })}</span><strong>{Number(day.slice(-2))}</strong>
            <small data-high={events.some(event => event.importance === 'high')}>{count}</small></button>;
        })}</div>
        {weekData && matchesInWeek.some(event => coverageOf(weekData.meta, {
          from: event.displayDate, to: plusDays(event.displayDate, 1),
        }) === 'partial') && <p>Some dates have limited coverage · + marks a minimum count</p>}
      </article>
    </section>

    <div className="mc-content" data-view={preferredView}>
      <section className="mc-panel mc-schedule" aria-labelledby="mc-schedule-title" aria-busy={range.isFetching}>
      <header className="mc-panel-head mc-toolbar">
        <div><span className="mc-eyebrow">Release schedule</span><h2 id="mc-schedule-title" aria-live="polite">{title}</h2></div>
        <div className="mc-actions">
          <button className="mc-icon" type="button" aria-label="Previous range" disabled={calendarRange.from <= supported.from} onClick={() => move(-1)}><ChevronLeft size={18} /></button>
          <button className="mc-control" type="button" onClick={() => pick(today)}>Today</button>
          <button className="mc-icon" type="button" aria-label="Next range" disabled={calendarRange.to >= supported.to} onClick={() => move(1)}><ChevronRight size={18} /></button>
          <input className="mc-control mc-jump" aria-label="Jump to date" type="date" value={selected} min={supported.from}
            max={plusDays(supported.to, -1)} onChange={e => { if (daySchema.safeParse(e.target.value).success) pick(e.target.value); }} />
          <button className="mc-icon" type="button" aria-label="Refresh calendar" disabled={range.isFetching}
            onClick={() => { void range.refetch(); if (!includesOutlook) void outlook.refetch(); if (validId) void detail.refetch(); }}><RefreshCw size={16} /></button>
        </div>
        <div className="mc-actions">
          <div className="mc-segment" role="group" aria-label="Calendar view">{views.map(view => <button type="button" key={view}
            aria-pressed={view === preferredView} onClick={() => changeView(view)}>{view}</button>)}</div>
          {hasFigures ? <div className="mc-segment" role="group" aria-label="Calendar detail level">{modes.map(value => <button type="button" key={value}
            aria-pressed={value === mode} onClick={() => { setPreferences(current => ({ ...current, mode: value })); update({ mode: value }, true); }}>{value}</button>)}</div> : rangeData && <small className="mc-muted">Detailed view available with figures</small>}
        </div>
      </header>
      <div className="mc-filters">
        <label className="mc-search"><Search size={16} aria-hidden /><span className="sr-only">Search releases</span>
          <input type="search" value={search} placeholder="Search releases or markets" onChange={e => setSearch(e.target.value)} /></label>
        <button type="button" className="mc-control" aria-pressed={preferences.minimum === 'high'} onClick={() =>
          setPreferences(current => ({ ...current, minimum: current.minimum === 'high' ? 'medium' : 'high' }))}>High priority</button>
        <details className="mc-filter-menu"><summary className="mc-control">Filters{filtersActive ? ' · Active' : ''}</summary>
          <div className="mc-filter-panel">
            <label>Minimum importance <select value={preferences.minimum} onChange={e => setPreferences(current => ({ ...current,
              minimum: e.target.value as CalendarPreferences['minimum'] }))}><option value="low">Low and above</option><option value="medium">Medium and above</option><option value="high">High only</option></select></label>
            {([
              ['currencies', 'Currency', ['USD', 'GBP', 'EUR']],
              ['categories', 'Category', [...new Set([...availableCategories, ...preferences.categories])]],
              ['statuses', 'Status', Object.keys(statuses)],
            ] as const).map(([field, label, values]) => <fieldset key={field}><legend>{label}</legend>
              {values.map(value => {
                const checked = (preferences[field] as string[]).includes(value);
                const name = field === 'categories' ? categories[value] ?? value : field === 'statuses' ? statuses[value as CalendarEvent['status']] : value;
                return <label key={value}><input type="checkbox" checked={checked} onChange={() => setPreferences(current => ({
                  ...current, [field]: checked ? (current[field] as string[]).filter(item => item !== value) : [...current[field], value],
                }))} /> {name}</label>;
              })}
              {!values.length && <span className="mc-muted">No categories in this range.</span>}
            </fieldset>)}
          </div>
        </details>
        {filtersActive && <button type="button" className="mc-control" onClick={() => {
          setSearch(''); setPreferences(current => ({ ...current, ...defaultFilters }));
        }}>Reset filters</button>}
        <span className="mc-filter-count" aria-live="polite">{rangeData ? filtered.length + ' matching' : ''}</span>
      </div>
      {rangeData && preferredView !== 'agenda' && <div className="mc-legend"><span>Priority</span><Importance value="high" /><Importance value="medium" /></div>}
      {range.isPending && <p className="mc-placeholder" role="status">Loading schedule…</p>}
      {range.isError && <div className="mc-placeholder" role="alert">
        <p>{rangeData ? 'Refresh failed. Showing the last loaded schedule.' : calendarError(range.error)}</p>
        <button type="button" className="mc-control" onClick={() => { void range.refetch(); if (!includesOutlook) void outlook.refetch(); }}>Retry</button>
      </div>}
      {(rangeData || range.isPending) && preferredView !== 'agenda' && <CalendarGrid range={calendarRange} supported={supported} view={preferredView}
        selected={selected} today={today} zone={zone} eventsByDay={byDay} choose={pick} open={open}
        showDay={day => { pick(day); requestAnimationFrame(() => document.getElementById('mc-selected-day')?.focus()); }} />}
      {rangeData && preferredView === 'agenda' && <div className="mc-agenda-strip" aria-label="Days in this week">{daysIn(calendarRange).map(day =>
        <button type="button" className="mc-control" key={day} aria-pressed={selected === day} disabled={day < supported.from || day >= supported.to}
          onClick={() => pick(day)}>{formatDay(day, { weekday: 'short' })} {Number(day.slice(-2))}</button>)}</div>}
      {rangeData && <SourceNotes meta={rangeData.meta} rangePartial={coverage === 'partial' || coverage === 'unavailable'} zone={zone} />}
    </section>

      <div className="mc-agenda-column">
      {(rangeData || range.isPending) && <section className="mc-panel mc-agenda" aria-labelledby="mc-selected-day">
        <header className="mc-panel-head"><div><p className="mc-eyebrow">{preferredView === 'agenda' ? 'Week agenda' : 'Selected day'}</p>
          <h2 id="mc-selected-day" tabIndex={-1}>{dayLabel(selected)}</h2></div></header>
        {selectedEvents.length > 0 ? <EventRows events={selectedEvents} zone={zone} now={now} selected={validId} detailed={detailed} open={open} meta={rangeData?.meta} />
          : <p className="mc-placeholder">{
            !rangeData ? 'Loading releases…' : coverageOf(rangeData.meta, { from: selected, to: plusDays(selected, 1) }) === 'unavailable' ? 'Coverage unavailable for this date.' :
            filtersActive ? 'No matching releases. Try changing the filters.' : 'No releases listed for this date in the available coverage.'}</p>}
        {preferredView === 'agenda' && daysIn(calendarRange).filter(day => day !== selected && byDay.has(day)).map(day =>
          <section key={day}><h3 className="mc-day-heading">{dayLabel(day)}</h3>
            <EventRows events={byDay.get(day)!} zone={zone} now={now} selected={validId} detailed={detailed} open={open} meta={rangeData?.meta} /></section>)}
      </section>}
      <aside className="mc-panel mc-side" aria-label="Event intelligence" ref={detailsAnchor}>
        {activeDetail ? <>
          {!matches(activeDetail.event, preferences, search) && <p className="mc-placeholder">This linked event is hidden by your current filters.</p>}
          <EventDetail event={activeDetail.event} meta={activeDetail.meta} zone={zone} now={now} close={close} copy={() => { void copy(); }}
            feedback={feedback} mobile={mobile} showSession={() => {
              setClockEvent(activeDetail.event);
              if (mobile) close();
              requestAnimationFrame(() => {
                const clock = document.getElementById('mc-session-title');
                clock?.focus({ preventScroll: true });
                clock?.scrollIntoView({ block: 'start' });
              });
            }} />
        </> : validId ? <div className="mc-placeholder">
          <p role="status">{detail.isPending ? 'Opening event…' : detail.error instanceof ApiError && detail.error.status === 404
            ? 'This event is outside the supported window or is no longer available.' : calendarError(detail.error)}</p>
          <button className="mc-control" type="button" onClick={close}>Back to schedule</button>
        </div> : <div className="mc-insight">
          <p className="mc-eyebrow">Next seven days</p><h2>Release outlook</h2>
          {!timed.length && <p className="mc-muted">{outlookQuery.isPending ? 'Checking schedules…' : !weekData ? 'Outlook unavailable.' : 'No matching confirmed times in the available outlook.'}</p>}
          <ul>{timed.slice(0, 3).map(event => <li key={event.id}><button type="button" className="mc-event-action" onClick={() => open(event.id)}>{event.title}</button>
            <p>{formatDay(event.displayDate, short)} · {timing(event, zone)} · {event.scheduledAt && countdown(event.scheduledAt, now)} <Importance value={event.importance} /></p></li>)}</ul>
          {upcoming.some(event => !event.scheduledAt || event.status === 'provisional') && <><h3>Provisional or untimed</h3>
            <ul>{upcoming.filter(event => !event.scheduledAt || event.status === 'provisional').slice(0, 3).map(event => <li key={event.id}>
              <button type="button" className="mc-event-action" onClick={() => open(event.id)}>{event.title}</button>
              <p>{formatDay(event.displayDate, short)} · {event.status === 'provisional' ? 'Provisional' : 'Time unconfirmed'}</p></li>)}</ul></>}
        </div>}
      </aside>
      </div>
      <SessionClock now={now} zone={zone} preview={clockEvent ?? (activeDetail && (preview === validId || !opened) && preview !== '' ? activeDetail.event : undefined)}
        stopPreview={() => { setClockEvent(undefined); setPreview(''); }} />
    </div>
  </div>;
}
