import { useId, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { EconomicCalendarFull } from '../../components/news/EconomicCalendar';
import { useAuthStore } from '../../state/useAuthStore';
import { calendarDenied, useCalendarPreferences } from '../calendar/use-calendar';
import { deviceZone, formatDay, formatTime } from '../calendar/calendar-model';
import '../calendar/calendar.css';
import { groupHeadlines, mergeHeadlines, type NewsItem, type NewsPreferences, type NewsResponse } from './news-model';
import { newsError, useNews, useNewsPreferences } from './use-news';
import './news.css';

const sources = { all: 'All', fed: 'Fed', ecb: 'ECB', boc: 'Bank of Canada' } as const;
const types = { all: 'All', policy: 'Policy', speech: 'Speeches', press: 'Press' } as const;
const labels = { policy: 'Policy', speech: 'Speech', press: 'Press' } as const;
const feedLabels: Record<NewsResponse['meta']['feeds'][number]['feed'], string> = {
  'fed-policy': 'Fed policy', 'fed-speeches': 'Fed speeches', 'ecb-press': 'ECB press',
  'boc-press': 'Bank of Canada press', 'boc-speeches': 'Bank of Canada speeches',
};

function FilterButtons<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return <div className="news-filter" role="group" aria-labelledby={id}>
    <span className="news-filter-label" id={id}>{label}</span>
    {(Object.keys(options) as T[]).map((key) =>
      <button key={key} type="button" className="mc-control" aria-pressed={value === key} onClick={() => onChange(key)}>
        {options[key]}
      </button>
    )}
  </div>;
}

function Headlines({ latest, category, zone }: { latest: NewsItem[]; category: NewsPreferences['category']; zone: string }) {
  const [accepted, setAccepted] = useState(latest);
  const [highlight, setHighlight] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);
  const { items, pending } = mergeHeadlines(accepted, latest);
  if (items !== accepted) setAccepted(items);
  const matches = (item: NewsItem) => category === 'all' || item.category === category;
  const visible = items.filter(matches);
  const count = pending.filter(matches).length;
  const announcement = count ? count + (count === 1 ? ' new headline' : ' new headlines') : '';
  function reveal() {
    setHighlight(new Set(pending.map((item) => item.id)));
    setAccepted(mergeHeadlines(accepted, latest, true).items);
    list.current?.focus({ preventScroll: true });
  }

  return <div className="news-stream" ref={list} tabIndex={-1} role="region" aria-label="Headlines">
    <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
    {count > 0 && <div className="news-new">
      <button type="button" className="mc-control" onClick={reveal}>{announcement}</button>
    </div>}
    {!visible.length && <p className="mc-placeholder">No headlines match these filters.</p>}
    {[...groupHeadlines(visible, zone)].map(([day, rows]) => <section key={day}>
      <h2 className="mc-day-heading">{formatDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <ul className="news-rows">{rows.map((item) => <li className="news-row" key={item.id} data-new={highlight.has(item.id)}>
        <time className="news-time" dateTime={item.publishedAt}>{formatTime(item.publishedAt, zone)}</time>
        <span className="news-currency">{item.currency}</span>
        <span title={item.institution}>{sources[item.source]}</span>
        <span>{labels[item.category]}</span>
        <a className="news-headline" href={item.url} target="_blank" rel="noopener noreferrer" title={item.title}>
          <span className="news-headline-text">{item.title}</span><span className="sr-only"> (opens in a new tab)</span>
        </a>
      </li>)}</ul>
    </section>)}
  </div>;
}

function NewsWorkspace({ userId }: { userId: string }) {
  const [tab, setTab] = useState('headlines');
  const [preferences, setPreferences] = useNewsPreferences(userId);
  const [calendar] = useCalendarPreferences(userId);
  const zone = calendar.zone ?? deviceZone();
  const query = useNews(userId, preferences.source);
  const data = calendarDenied(query.error) ? undefined : query.data;
  const delayed = data?.meta.feeds.filter((feed) => feed.freshness !== 'fresh' || feed.degraded) ?? [];
  const live = query.isSuccess && !!data?.meta.feeds.length && !delayed.length;
  const refresh = () => { if (!query.isFetching) void query.refetch(); };

  return <Tabs.Root className={'mc news-page' + (tab === 'headlines' ? ' mc-panel' : '')} value={tab} onValueChange={setTab}>
    <header className="news-header">
      <div className="mc-hero">
        <h1>Market News</h1>
        {tab === 'headlines' && <p>Policy decisions, statements and speeches from central banks</p>}
      </div>
      {tab === 'headlines' && <div className="news-status">
        {data && <time className="mc-muted" dateTime={new Date(query.dataUpdatedAt).toISOString()}>
          Updated {formatTime(query.dataUpdatedAt, zone)}
        </time>}
        {(data || query.isError) && <span className="news-freshness" data-live={live}>{live ? 'Live' : 'Delayed'}</span>}
        {!!delayed.length && <span className="news-feed-names">{delayed.map((feed) => feedLabels[feed.feed]).join(', ')}</span>}
        <button type="button" className="mc-icon" aria-label="Refresh headlines" aria-disabled={query.isFetching} onClick={refresh}>
          <RefreshCw size={16} aria-hidden />
        </button>
      </div>}
    </header>
    <Tabs.List className="news-tabs" aria-label="Market news views">
      <Tabs.Trigger className="mc-control" value="headlines">Headlines</Tabs.Trigger>
      <Tabs.Trigger className="mc-control" value="calendar">Economic calendar</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="headlines">
      <div className="news-filters">
        <FilterButtons label="Source" options={sources} value={preferences.source}
          onChange={(source) => setPreferences((current) => ({ ...current, source }))} />
        <FilterButtons label="Type" options={types} value={preferences.category}
          onChange={(category) => setPreferences((current) => ({ ...current, category }))} />
      </div>
      {query.isPending && <div role="status" className="mc-placeholder">
        Loading headlines…
        <div className="news-skeletons" aria-hidden>{Array.from({ length: 6 }, (_, index) => <span key={index} />)}</div>
      </div>}
      {query.isError && <div role="alert" className="mc-placeholder">
        <p>{data ? 'Refresh failed. Showing the last loaded headlines.' : newsError(query.error)}</p>
        <button type="button" className="mc-control" onClick={refresh}>Retry</button>
      </div>}
      {data && <>
        <Headlines key={preferences.source} latest={data.items} category={preferences.category} zone={zone} />
        <footer className="news-credits">
          {data.meta.sources.map((source) => <span key={source.source}>
            {source.notice} <a href={source.licence} target="_blank" rel="noopener noreferrer"
              aria-label={source.institution + ' terms (opens in a new tab)'}>Terms</a>
          </span>)}
        </footer>
      </>}
    </Tabs.Content>
    <Tabs.Content className="news-calendar-pane" value="calendar">
      <EconomicCalendarFull />
    </Tabs.Content>
  </Tabs.Root>;
}

export default function NewsPage() {
  const userId = useAuthStore((state) => state.currentUser?.id);
  return userId ? <NewsWorkspace key={userId} userId={userId} /> : null;
}
