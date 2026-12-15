import assert from 'node:assert/strict';
import test from 'node:test';
import { groupHeadlines, mergeHeadlines, newsSchema, type NewsItem } from '../src/features/news/news-model.ts';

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
