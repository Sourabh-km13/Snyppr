import { useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { useAuthStore } from '../../state/useAuthStore';
import { calendarDenied, marketError, useCalendarNow, useCalendarPreferences, useCalendarRange, useMarketEvents } from '../calendar/use-calendar';
import { ReleaseTable } from '../calendar/ReleaseTable';
import { MarketForecasts } from '../calendar/MarketForecasts';
import { deviceZone, formatDay, formatTime, isMarketRelease, localDay, plusDays } from '../calendar/calendar-model';
import '../calendar/calendar.css';
import {
  ago, dailyReleases, groupHeadlines, mergeHeadlines, newsCategoryLabels, relativeDay,
  type NewsPreferences, type NewsResponse,
} from './news-model';
import { newsError, useNews, useNewsPreferences } from './use-news';
import './news.css';

const sources: Record<NewsPreferences['source'], string> = { all: 'All sources', fed: 'Fed', ecb: 'ECB', boc: 'Bank of Canada',
  bls: 'BLS', bea: 'BEA', census: 'U.S. Census', eia: 'EIA', statcan: 'Statistics Canada', rbnz: 'RBNZ', ons: 'ONS', hmt: 'HM Treasury' };
const types = { all: 'All', policy: 'Policy', speech: 'Speeches', press: 'Press' } as const;
const filterTypes = { all: 'headlines', policy: 'policy releases', speech: 'speeches', press: 'press releases' };
const feedLabel = (feed: NewsResponse['meta']['feeds'][number]) => `${sources[feed.source]} ${feed.feed.slice(feed.source.length + 1).replace(/-/g, ' ')}`;
const pageSize = 40;
const shortDay = { weekday: 'short', day: 'numeric', month: 'short' } as const;
const fullDay = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const;

function NewsFilter<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void;
}) {
  return <div className="news-filter">
    <span className="news-filter-label">{label}</span>
    <AnimatedTabs kind="choice" variant="segmented" label={label} value={value} onValueChange={onChange}
      items={(Object.keys(options) as T[]).map(key => ({ value: key, label: options[key] }))} />
  </div>;
}

function HeadlinesPanel({ children }: { children: ReactNode }) {
  return <section className="mc-panel news-list" aria-labelledby="news-list-title">
    <h2 id="news-list-title" className="sr-only">Headlines</h2>
    {children}
  </section>;
}

function Headlines({ data, category, source, zone, now, setCategory, setSource, error, checked }: {
  data: NewsResponse; category: NewsPreferences['category']; source: NewsPreferences['source']; zone: string; now: number;
  setCategory: (category: NewsPreferences['category']) => void; setSource: (source: NewsPreferences['source']) => void;
  error: ReactNode; checked: number;
}) {
  const [accepted, setAccepted] = useState(data.items);
  const [highlight, setHighlight] = useState<Set<string>>(() => new Set());
  const [limit, setLimit] = useState(pageSize);
  const [acknowledged, setAcknowledged] = useState(checked);
  const list = useRef<HTMLDivElement>(null);
  const { items, pending } = mergeHeadlines(accepted, data.items, acknowledged !== checked);
  if (acknowledged !== checked) setAcknowledged(checked);
  if (items !== accepted) setAccepted(items);
  const matches = (item: NewsResponse['items'][number]) => category === 'all' || item.category === category;
  const visible = items.filter(matches);
  const lead = visible.find(item => {
    const elapsed = now - Date.parse(item.publishedAt);
    return item.category === 'policy' && elapsed >= 0 && elapsed < 72 * 3_600_000;
  });
  const headlines = visible.filter(item => item !== lead);
  const today = localDay(now, zone);
  const count = pending.filter(matches).length;
  const announcement = count ? count + (count === 1 ? ' new headline' : ' new headlines') : '';

  function reveal() {
    setHighlight(new Set(pending.map(item => item.id)));
    setAccepted(mergeHeadlines(accepted, data.items, true).items);
    list.current?.focus({ preventScroll: true });
  }

  return <>
    {lead && <article className="news-lead" data-new={highlight.has(lead.id)}>
      <p className="news-lead-label">Latest policy release</p>
      <a className="news-lead-title" href={lead.url} target="_blank" rel="noopener noreferrer">
        {lead.title}<span className="sr-only"> (opens in a new tab)</span>
      </a>
      <p className="news-meta">
        <span className="news-source">{lead.institution}</span>
        <span>{formatDay(localDay(Date.parse(lead.publishedAt), zone), shortDay)} {formatTime(lead.publishedAt, zone)}</span>
        {ago(lead.publishedAt, now) && <span>{ago(lead.publishedAt, now)}</span>}
        <ArrowUpRight size={16} aria-hidden />
      </p>
    </article>}
    <HeadlinesPanel>
      {error}
      <div className="news-stream" ref={list} tabIndex={-1}>
        <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
        {count > 0 && <div className="news-new">
          <button type="button" className="mc-control" onClick={reveal}>{announcement}</button>
        </div>}
        {!visible.length && <div className="mc-placeholder news-list-state">
          <p>No {filterTypes[category]} from {source === 'all' ? 'any source' : sources[source]} in this feed.</p>
          {category !== 'all' ? <button type="button" className="mc-control" onClick={() => setCategory('all')}>Show all types</button>
            : source !== 'all' && <button type="button" className="mc-control" onClick={() => setSource('all')}>Show all sources</button>}
        </div>}
        {[...groupHeadlines(headlines.slice(0, limit), zone)].map(([day, rows]) => {
          const relative = relativeDay(day, today);
          const date = formatDay(day, fullDay);
          return <section key={day}>
            <h3 className="mc-day-heading news-day-heading">{relative && relative + ' · '}{date}</h3>
            <ul className="news-rows">{rows.map(item => {
              const time = formatTime(item.publishedAt, zone);
              const age = ago(item.publishedAt, now);
              return <li className="news-row" key={item.id} data-category={item.category} data-new={highlight.has(item.id)}>
                <time className="news-time" dateTime={item.publishedAt} title={date + ' · ' + time + ' · ' + zone}>{time}</time>
                <div className="news-body">
                  <a className="news-headline" href={item.url} target="_blank" rel="noopener noreferrer" title={item.title}>
                    {item.title}<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <p className="news-meta">
                    <span className="news-source" title={item.institution}>{sources[item.source]}</span>
                    <span>{newsCategoryLabels[item.category]}</span>
                    {age && <span>{age}</span>}<ArrowUpRight size={16} aria-hidden />
                  </p>
                </div>
              </li>;
            })}</ul>
          </section>;
        })}
        {headlines.length > limit && <button type="button" className="mc-control news-older" onClick={() => setLimit(limit + pageSize)}>
          Show older headlines
        </button>}
      </div>
      <footer className="news-credits">
        {data.meta.sources.map(source => <span key={source.source}>
          {source.notice} <a href={source.licence} target="_blank" rel="noopener noreferrer"
            aria-label={source.institution + ' terms (opens in a new tab)'}>Terms</a>
        </span>)}
      </footer>
    </HeadlinesPanel>
  </>;
}

function NewsSkeleton() {
  return <>
    <span className="sr-only" role="status">Loading headlines…</span>
    <ul aria-hidden>{Array.from({ length: 6 }, (_, index) => <li className="news-row news-skeleton-row" key={index}>
      <span className="mc-skeleton" /><div><span className="mc-skeleton" /><span className="mc-skeleton" /></div>
    </li>)}</ul>
  </>;
}

function DailyReleases({ now, zone }: { now: number; zone: string }) {
  const today = localDay(now, zone);
  const range = { from: today, to: plusDays(today, 1) };
  const query = useCalendarRange(range, zone);
  const market = useMarketEvents(range, zone, true);
  const marketData = !calendarDenied(market.error) && market.data?.events.length ? market.data : undefined;
  if (calendarDenied(query.error) && !marketData) return null;
  const events = dailyReleases(query.data?.events ?? [], today, 'all');
  const marketEvents = marketData?.events.filter(isMarketRelease).filter(event => event.displayDate === today) ?? [];
  const releaseCount = marketData ? marketEvents.length : query.data ? events.length : null;
  return <section className="mc-panel news-releases" aria-label="Daily economic releases">
    <header className="mc-panel-head"><div><h2>Today's releases</h2><p className="mc-muted">{releaseCount !== null && `${releaseCount} listed · `}{zone}</p></div>
      <Link className="mc-control" to="/calendar">Full calendar <ArrowRight size={16} aria-hidden /></Link>
    </header>
    {marketData ? <MarketForecasts embedded data={marketData} events={marketEvents} zone={zone} today={today} now={now} todayJump={0}
      pending={market.isPending} error={market.isError ? marketError(market.error) : null} filtersActive={false}
      retry={() => { void market.refetch(); }} /> : <>
      {market.isPending ? <p className="mc-placeholder" role="status">Loading market releases…</p> : <>
        {market.isError && <p className="mc-market-jump-note">{marketError(market.error)}{query.data && ' Showing official releases.'}</p>}
        {query.isError && <p className="mc-placeholder" role="alert">Calendar refresh failed. <button className="mc-control" onClick={() => void query.refetch()}>Retry</button></p>}
        {query.isPending ? <p className="mc-placeholder" role="status">Loading releases…</p>
          : events.length ? <ReleaseTable events={events} zone={zone} /> : query.data && <p className="mc-placeholder">No official releases listed for today.</p>}
      </>}
    </>}
  </section>;
}

function NewsWorkspace({ userId }: { userId: string }) {
  const [preferences, setPreferences] = useNewsPreferences(userId);
  const [calendar] = useCalendarPreferences(userId);
  const zone = calendar.zone ?? deviceZone();
  const now = useCalendarNow();
  const [checked, setChecked] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const query = useNews(userId, preferences.source, 100);
  const data = calendarDenied(query.error) ? undefined : query.data;
  const today = localDay(now, zone);
  const todayCount = data?.items.filter(item => localDay(Date.parse(item.publishedAt), zone) === today
    && (preferences.category === 'all' || item.category === preferences.category)).length;
  const feeds = data?.meta.feeds.filter(feed => (preferences.source === 'all' || feed.source === preferences.source)
    && (preferences.category === 'all' || feed.category === preferences.category)) ?? [];
  const delayed = feeds.filter(feed => feed.freshness !== 'fresh' || feed.degraded);
  const latestCheck = feeds.reduce<string | null>((latest, feed) =>
    feed.checkedAt && (!latest || feed.checkedAt > latest) ? feed.checkedAt : latest, null);
  const live = query.isSuccess && !!feeds.length && !delayed.length;
  async function refresh() {
    if (query.isFetching) return;
    setAnnouncement('Checking for imported headlines…');
    const known = new Set(data?.items.map(item => item.id));
    const result = await query.refetch({ cancelRefetch: false });
    if (result.isError) {
      setAnnouncement('Could not check for headlines.');
      return;
    }
    const count = result.data?.items.filter(item => !known.has(item.id)
      && (preferences.category === 'all' || item.category === preferences.category)).length ?? 0;
    setChecked(current => current + 1);
    setAnnouncement(count ? `Loaded ${count} new ${count === 1 ? 'headline' : 'headlines'}.` : 'No new headlines in the latest snapshot.');
  }
  const setSource = (source: NewsPreferences['source']) => setPreferences(current => ({ ...current, source }));
  const setCategory = (category: NewsPreferences['category']) => setPreferences(current => ({ ...current, category }));
  const error = query.isError && <div role="alert" className="mc-placeholder news-list-state">
    <p>{data ? 'Refresh failed. Showing the last loaded headlines.' : newsError(query.error)}</p>
    <button type="button" className="mc-control" onClick={refresh}>Retry</button>
  </div>;

  return <div className="mc news-page">
    <header className="news-header">
      <div className="mc-hero">
        <h1>Market news</h1>
      </div>
      <div className="news-status">
        {(data || query.isError) && <span className="news-freshness" data-live={live}>
          {live ? 'Sources current' : 'Coverage delayed'}{delayed.length > 0 && <span title={delayed.map(feedLabel).join(', ')}>{' · ' + (delayed.length > 2 ? delayed.length + ' feeds' : delayed.map(feedLabel).join(', '))}</span>}
        </span>}
        {latestCheck && <time dateTime={latestCheck}>Last source check {formatDay(localDay(Date.parse(latestCheck), zone), shortDay)} {formatTime(latestCheck, zone)}</time>}
        <button type="button" className="mc-icon" aria-label="Check for imported headlines" aria-disabled={query.isFetching} onClick={refresh}>
          <RefreshCw size={16} aria-hidden />
        </button>
      </div>
    </header>
    <p className="news-refresh-message mc-muted" role="status">{announcement}</p>
    <div className="news-layout">
    {!query.isPending && !calendarDenied(query.error) && <DailyReleases now={now} zone={zone} />}
    <div className="news-main">
    {!data && query.isError && error}
    <section className="mc-panel news-archive" aria-labelledby="news-archive-title">
    <header className="mc-panel-head"><div><h2 id="news-archive-title">Publisher headlines</h2>{todayCount !== undefined && <p className="mc-muted">{todayCount} {todayCount === 1 ? 'headline' : 'headlines'} today · {zone}</p>}</div>
      <a className="mc-control" href="https://www.forexfactory.com/news" target="_blank" rel="noreferrer">Forex Factory news <ArrowUpRight size={16} aria-hidden /></a>
    </header>
    <div className="news-toolbar">
      <div className="news-filter"><label className="news-filter-label" htmlFor="news-source-filter">Source</label>
        <select id="news-source-filter" className="mc-control news-source-select" value={preferences.source} onChange={event => setSource(event.target.value as NewsPreferences['source'])}>
          {(Object.entries(sources) as [NewsPreferences['source'], string][]).filter(([key]) => key === 'all' || key === preferences.source || !data || data.meta.sources.some(source => source.source === key))
            .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <NewsFilter label="Type" options={types} value={preferences.category} onChange={setCategory} />
    </div>

    {data ? <Headlines key={preferences.source + ':' + preferences.category} data={data} category={preferences.category}
      source={preferences.source} zone={zone} now={now} setSource={setSource} setCategory={setCategory} error={error} checked={checked} />
      : query.isPending && <HeadlinesPanel><NewsSkeleton /></HeadlinesPanel>}
    </section>
    </div>
    </div>
  </div>;
}

export default function NewsPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  return userId ? <NewsWorkspace key={userId} userId={userId} /> : null;
}
