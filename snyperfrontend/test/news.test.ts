import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyReleases, ago, groupHeadlines, mergeHeadlines, newsSchema, nextHighImpact, relativeDay, type NewsItem } from '../src/features/news/news-model.ts';
import type { CalendarEvent, CalendarList } from '../src/features/calendar/calendar-model.ts';

const first: NewsItem = {
  id: 'c8f0151f-5865-4c04-816d-6e96ec361184',
  source: 'fed', institution: 'Federal Reserve Board', category: 'policy', currency: 'USD',
  title: 'Policy decision', url: 'https://www.federalreserve.gov/example',
  publishedAt: '2026-12-15T00:10:00.000Z',
};
const second: NewsItem = {
  ...first, id: '1e270fa9-5baf-4c53-96fc-14d3059d9dd0',
  title: 'Previous policy decision', publishedAt: '2026-12-14T23:55:00.000Z',
};
const snapshot = {
  items: [first],
  meta: {
    serverNow: first.publishedAt,
    feeds: [{ feed: 'fed-policy', source: 'fed', category: 'policy', freshness: 'fresh', checkedAt: first.publishedAt, degraded: false }],
    sources: [{
      source: 'fed', institution: first.institution, url: 'https://www.federalreserve.gov/newsevents.htm',
      licence: 'https://www.federalreserve.gov/disclaimer.htm', notice: 'Source: Board of Governors of the Federal Reserve System.',
    }],
  },
};

test('accepts the news contract and rejects insecure URLs and unknown sources', () => {
  assert.deepEqual(newsSchema.parse(snapshot), snapshot);
  assert.equal(newsSchema.safeParse({ ...snapshot, items: [{ ...first, url: first.url.replace('https:', 'http:') }] }).success, false);
  assert.equal(newsSchema.safeParse({ ...snapshot, items: [{ ...first, source: 'unknown' }] }).success, false);
  assert.equal(newsSchema.safeParse({ ...snapshot, items: [{ ...first, source: 'rbnz', currency: 'NZD' }], meta: {
    ...snapshot.meta, feeds: [{ ...snapshot.meta.feeds[0], source: 'rbnz', feed: 'rbnz-news' }],
  } }).success, true);
});

test('groups the same headlines by local day and preserves their order', () => {
  assert.deepEqual([...groupHeadlines([first, second], 'UTC')], [['2026-12-15', [first]], ['2026-12-14', [second]]]);
  assert.deepEqual([...groupHeadlines([first, second], 'America/New_York')], [['2026-12-14', [first, second]]]);
  assert.deepEqual([...groupHeadlines([first, second], 'Asia/Kolkata')], [['2026-12-15', [first, second]]]);
});

test('keeps newly fetched headlines pending until the reader shows them', () => {
  assert.deepEqual(mergeHeadlines([second], [second]), { items: [second], pending: [] });
  assert.deepEqual(mergeHeadlines([second], [first, second]), { items: [second], pending: [first] });
  assert.deepEqual(mergeHeadlines([second], [first, second], true), { items: [first, second], pending: [] });
  assert.deepEqual(mergeHeadlines([first, second], [first]), { items: [first], pending: [] });
});

test('relative day headings handle today and yesterday across month boundaries', () => {
  assert.equal(relativeDay('2026-12-15', '2026-12-15'), 'Today');
  assert.equal(relativeDay('2026-12-14', '2026-12-15'), 'Yesterday');
  assert.equal(relativeDay('2026-12-13', '2026-12-15'), null);
  assert.equal(relativeDay('2026-11-30', '2026-12-01'), 'Yesterday');
});

test('short recency starts at publication and ends after six hours', () => {
  const now = Date.parse(first.publishedAt);
  const published = (secondsAgo: number) => new Date(now - secondsAgo * 1_000).toISOString();
  assert.equal(ago(published(30), now), 'Just now');
  assert.equal(ago(published(59 * 60), now), '59m ago');
  assert.equal(ago(published(61 * 60), now), '1h ago');
  assert.equal(ago(published(359 * 60), now), '5h ago');
  assert.equal(ago(published(360 * 60), now), null);
  assert.equal(ago(published(-1), now), null);
});

test('upcoming news releases are confirmed, high importance, sorted and capped', () => {
  const day = '2026-12-15';
  const now = Date.parse(day + 'T10:00:00Z');
  const event: CalendarEvent = {
    id: first.id, revision: 1, seriesKey: 'fomc', source: 'fed', title: 'Fed decision', region: 'US',
    institution: first.institution, category: 'policy', currency: 'USD', importance: 'high',
    explanation: 'Federal funds rate decision.', sourceUrl: first.url, referencePeriod: null,
    sourceDate: day, displayDate: day, scheduledAt: day + 'T13:00:00Z', precision: 'timed', status: 'scheduled',
    reviewedOn: null, figures: [], forecast: null, releasedAt: null, exportEligible: false,
  };
  const fresh = {
    stream: 'fed', institution: first.institution, url: first.url, licence: first.url, notice: 'Fed',
    checkedAt: day + 'T09:00:00Z', freshness: 'fresh', degraded: false, coverage: [],
  } as const;
  const earlier = { ...event, scheduledAt: day + 'T11:00:00Z' };
  const later = { ...event, scheduledAt: day + 'T14:00:00Z' };
  const list: CalendarList = {
    events: [
      later, event, earlier, { ...event, scheduledAt: day + 'T09:00:00Z' },
      { ...event, scheduledAt: null, precision: 'date_only' }, { ...event, source: 'stale' },
      { ...event, source: 'degraded' }, { ...event, importance: 'medium' }, { ...event, status: 'provisional' },
    ],
    meta: {
      serverNow: day + 'T10:00:00Z', timeZone: 'UTC', supported: { from: day, to: '2027-01-01' }, figureStreams: [],
      sources: [{ ...fresh, coverage: [] }, { ...fresh, coverage: [], stream: 'stale', freshness: 'stale' },
        { ...fresh, coverage: [], stream: 'degraded', degraded: true }],
    },
  };
  // A daily release view retains past and untimed releases and uses the reader's display date.
  const otherDay = { ...event, displayDate: '2026-12-16' };
  const daily = [...list.events, otherDay];
  assert.deepEqual(dailyReleases(daily, day, 'all'), list.events);
  assert.deepEqual(dailyReleases(daily, day, 'high'), list.events.filter(item => item.importance === 'high'));
  assert.deepEqual(nextHighImpact(list, now), [earlier, event, later]);
  assert.deepEqual(nextHighImpact(list, now, 2), [earlier, event]);
  assert.deepEqual(nextHighImpact(undefined, now), []);
});
