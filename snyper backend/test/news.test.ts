import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { UpstreamError } from '../src/modules/calendar/reader.ts';
import { newsFeeds, newsSources, type NewsFeed } from '../src/modules/news/news.catalogue.ts';
import { readNewsConfig } from '../src/modules/news/news.config.ts';
import { parseFeed } from '../src/modules/news/news.parser.ts';
import { newsReader } from '../src/modules/news/news.reader.ts';
import { validateNewsQuery } from '../src/modules/news/news.validator.ts';

const now = new Date('2026-12-16T12:00:00Z');
const link = 'https://www.federalreserve.gov/example';
const date = 'Tue, 15 Dec 2026 19:00:00 GMT';

test('news configuration defaults to disabled and validates the worker opt-in', () => {
  const defaults = readNewsConfig({});
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.sync, false);
  assert.deepEqual(defaults.feeds, Object.keys(newsFeeds));
  assert.throws(() => readNewsConfig({ NEWS_FEEDS: 'unrecognized' }), /Invalid NEWS_FEEDS/);
  assert.throws(() => readNewsConfig({ NEWS_ENABLED: 'maybe' }), /NEWS_ENABLED must be true or false/);
  assert.throws(() => readNewsConfig({ NEWS_SYNC_ENABLED: 'true' }), /NEWS_CONTACT_URL/);
  assert.throws(() => readNewsConfig({
    NEWS_SYNC_ENABLED: 'true', NEWS_CONTACT_URL: 'https://example.test/contact?invalid=yes',
  }), /NEWS_CONTACT_URL/);
  assert.deepEqual(readNewsConfig({
    NEWS_ENABLED: 'true', NEWS_SYNC_ENABLED: 'true', NEWS_CONTACT_URL: 'https://example.test/contact',
    NEWS_FEEDS: 'fed-policy, ecb-press,fed-policy',
  }), {
    enabled: true, sync: true, feeds: ['fed-policy', 'ecb-press'], agent: 'SnyperNews/1.0 (+https://example.test/contact)',
  });
});

const samples = {
  'fed-policy': ['Federal Reserve issues FOMC statement', '2026-12-09T19:00:00.000Z'],
  'fed-speeches': ['Bowman, Supervision and Regulation', '2026-12-14T21:00:00.000Z'],
  'ecb-press': ['ECB selects design for new euro banknotes', '2026-12-14T16:40:00.000Z'],
  'boc-press': ['Bank of Canada raises the policy rate by 25 basis points to 2¾%', '2026-12-09T09:47:11.000Z'],
  'boc-speeches': ['Media Availability: Greater Vancouver Board of Trade', '2026-12-15T16:00:09.000Z'],
} as const satisfies Record<NewsFeed, readonly [string, string]>;

for (const feed of Object.keys(samples) as NewsFeed[]) {
  test('parses the official ' + feed + ' sample', () => {
    const xml = readFileSync(new URL('./fixtures/news/' + feed + '.xml', import.meta.url), 'utf8');
    const parsed = parseFeed(feed, xml, now);
    assert.equal(parsed.length, 3);
    const first = parsed[0]!;
    const { source, category } = newsFeeds[feed];
    const [title, publishedAt] = samples[feed];
    assert.deepEqual({
      feed: first.feed, source: first.source, category: first.category, currency: first.currency,
      guid: first.guid, host: new URL(first.url).host, title: first.title, publishedAt: first.publishedAt.toISOString(),
    }, {
      feed, source, category, currency: newsSources[source].currency,
      guid: first.url, host: newsSources[source].hosts[0], title, publishedAt,
    });
  });
}

function rss(...items: string[]) {
  return '<rss version="2.0"><channel>' + items.join('') + '</channel></rss>';
}
function item(title = 'A release', url = link, published = date, guid = '') {
  return '<item><title>' + title + '</title><link>' + url + '</link><guid>' + guid
    + '</guid><pubDate>' + published + '</pubDate></item>';
}

test('unwraps CDATA, decodes entities and strips embedded tags from headlines', () => {
  const xml = rss(item('<![CDATA[  A &amp; B <b>policy</b> &lt;i&gt;move&lt;/i&gt; &quot;yes&quot; &apos;okay&apos; &#49; &#x32;  ]]>'));
  assert.equal(parseFeed('fed-policy', xml, now)[0]?.title, 'A & B policy move "yes" \'okay\' 1 2');
});

test('rejects invalid individual items and fails a snapshot above half invalid', () => {
  for (const invalid of [
    item('A', 'http://www.federalreserve.gov/example'),
    item('A', 'https://foreign.example.test/example'),
    item('A', 'https://username:password@www.federalreserve.gov/example'),
    item('A', 'https://www.federalreserve.gov:8888/example'),
    item('A', link, ''),
    item('A', link, 'nonsense'),
    item('A', link, 'Fri, 18 Dec 2026 19:00:00 GMT'),
    item('x'.repeat(501)),
    item('A', link + 'x'.repeat(1025)),
    item('A', link, date, 'x'.repeat(513)),
  ]) {
    assert.equal(parseFeed('fed-policy', rss(invalid, item()), now).length, 1);
    assert.throws(() => parseFeed('fed-policy', rss(invalid, invalid, item()), now), new UpstreamError('format'));
  }
  assert.throws(() => parseFeed('fed-policy', '<html>garbage</html>', now), new UpstreamError('format'));
  assert.equal(parseFeed('fed-policy', rss(...Array.from({ length: 205 }, () => item())), now).length, 200);
});

test('reader sends validators and restricts upstream status, format and size', async (t) => {
  const read = newsReader('SnyperNews/1.0 (+https://example.test/contact)');
  const validators = { etag: '"item-1"', lastModified: 'Wed, 09 Dec 2026 19:00:00 GMT' };
  const signal = new AbortController().signal;
  const mockFetch = t.mock.method(globalThis, 'fetch', async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('If-None-Match'), validators.etag);
    assert.equal(headers.get('If-Modified-Since'), validators.lastModified);
    assert.equal(headers.get('User-Agent'), 'SnyperNews/1.0 (+https://example.test/contact)');
    assert.equal(init?.redirect, 'error');
    return new Response(null, { status: 304 });
  });
  assert.deepEqual(await read('fed-policy', validators, signal), { status: 'unchanged' });
  mockFetch.mock.mockImplementation(async () => new Response('wrong', { headers: { 'content-type': 'text/html' } }));
  await assert.rejects(read('fed-policy', validators, signal), new UpstreamError('format'));
  mockFetch.mock.mockImplementation(async () => new Response(new Uint8Array(1_048_577), {
    headers: { 'content-type': 'application/rss+xml' },
  }));
  await assert.rejects(read('fed-policy', validators, signal), new UpstreamError('oversized'));
  mockFetch.mock.mockImplementation(async () => new Response(new Uint8Array([0xff]), {
    headers: { 'content-type': 'text/xml' },
  }));
  await assert.rejects(read('fed-policy', validators, signal), new UpstreamError('format'));
  mockFetch.mock.mockImplementation(async () => new Response('Denied', { status: 403, headers: { 'Retry-After': '120' } }));
  await assert.rejects(read('fed-policy', validators, signal), { message: 'http_403', retryMs: 120000 });
});

test('news query rejects out-of-range, unknown and repeated parameters', () => {
  assert.deepEqual(validateNewsQuery({}), { limit: 50 });
  assert.deepEqual(validateNewsQuery({ limit: '25', source: 'fed,ecb,fed' }), { limit: 25, sources: ['fed', 'ecb'] });
  for (const query of [
    { extra: 'value' }, { limit: ['1', '2'] }, { source: ['fed'] }, { limit: '0' }, { limit: '101' },
    { source: 'unknown' }, { source: 'fed,' }, { limit: '1.5' }, { limit: '1e1' },
  ]) assert.equal(validateNewsQuery(query), undefined);
});
