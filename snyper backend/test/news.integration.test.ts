import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { newsFeedState } from '../src/db/schemas/news-feed-state.schema.ts';
import { newsItems } from '../src/db/schemas/news-items.schema.ts';
import { planFeatures } from '../src/db/schemas/plan-features.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import type { NewsItem } from '../src/modules/news/news.parser.ts';
import { claimFeed, finishFeed, saveItems, trimNews } from '../src/modules/news/news.repository.ts';
import { createNewsRouter } from '../src/modules/news/news.routes.ts';
import { syncNewsDue } from '../src/modules/news/news.sync.service.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const logger = pino({ level: 'silent' });

test('stopping the collector releases an interrupted fetch without starting publisher backoff', async () => {
  const feed = 'hmt-news';
  const shutdown = new AbortController();
  assert.equal(await syncNewsDue(db, logger, [feed], async () => {
    shutdown.abort();
    throw shutdown.signal.reason;
  }, shutdown.signal), false);
  const [state] = await db.select().from(newsFeedState).where(eq(newsFeedState.feed, feed));
  assert.equal(state?.failure, null);
  assert.equal(state?.failures, 0);
  assert.equal(state?.leaseToken, null);
  assert.ok(await claimFeed(db, feed));
});

test('news routes enforce access and use the latest bounded snapshot', async (t) => {
  const sessions = createSessionService({
    db, accessSecret: Buffer.alloc(32, 2), rateSecret: Buffer.alloc(32, 3),
    issuer: 'https://app.example.test', adminPolicy: { development: true },
  });
  const newsRouter = createNewsRouter(db, sessions, ['fed-policy', 'ecb-press', 'statcan-prices', 'statcan-retail', 'census-indicators']);
  const app = createApp({ logger, newsRouter, checkDatabase: () => pool.query('SELECT 1') });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (query = '', token = '') => fetch('http://127.0.0.1:' + address.port + '/api/v1/news' + query, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  const password = 'News test password';
  const email = 'news-reader@example.test';
  await db.insert(users).values({
    email, fullName: 'News Reader', phone: nextTestPhone(),
    passwordHash: await hashPassword(password), emailVerifiedAt: new Date(),
  });
  const result = await sessions.signIn(email, password, '192.0.2.11');
  assert.ok('accessToken' in result);
  const token = result.accessToken;
  assert.equal((await get()).status, 401);
  assert.equal((await get('', token)).status, 503);
  assert.equal((await get('?limit=0', token)).status, 400);

  const leases = await Promise.all([claimFeed(db, 'fed-policy'), claimFeed(db, 'fed-policy')]);
  const claimed = leases.filter((lease) => lease !== undefined);
  assert.equal(claimed.length, 1);
  const [lease] = claimed;
  assert.ok(lease);
  const now = new Date();
  const first: NewsItem = {
    feed: 'fed-policy', source: 'fed', category: 'policy', currency: 'USD',
    guid: 'oldest', url: 'https://www.federalreserve.gov/older', title: 'Older headline',
    publishedAt: new Date(+now - 60_000),
  };
  const rows: NewsItem[] = [
    first,
    { ...first, guid: 'past-retention', publishedAt: new Date(+now - 91 * 86400000) },
    { ...first, title: 'Newest headline', url: 'https://www.ecb.europa.eu/newest', guid: 'newest',
      source: 'ecb', feed: 'ecb-press', currency: 'EUR', category: 'press', publishedAt: now },
    { ...first, title: 'Disabled feed', url: 'https://www.bankofcanada.ca/news', guid: 'disabled',
      source: 'boc', feed: 'boc-press', currency: 'CAD', category: 'press', publishedAt: now },
  ];
  const validators = { etag: '"fed-1"', lastModified: 'Wed, 09 Dec 2026 19:00:00 GMT' };
  assert.equal(await finishFeed(db, lease, 120000, null, async (tx) => {
    await saveItems(tx, rows);
    await saveItems(tx, [{ ...first, title: 'Publisher title edit' }, ...rows]);
  }, validators), true);
  assert.equal((await db.select().from(newsItems)).length, 4);

  const response = await get('', token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const snapshot = await response.json();
  assert.deepEqual(snapshot.items.map((row: { title: string }) => row.title),
    ['Newest headline', 'Older headline', 'Older headline']);
  assert.equal(snapshot.meta.feeds[0].freshness, 'fresh');
  assert.equal(snapshot.meta.feeds[1].freshness, 'unavailable');
  assert.deepEqual((await (await get('?source=fed&limit=1', token)).json()).items, [snapshot.items[1]]);
  assert.deepEqual((await (await get('?limit=1', token)).json()).items, [snapshot.items[0]]);
  assert.deepEqual((await (await get('?source=boc', token)).json()).items, []);

  await db.update(newsFeedState).set({ nextDueAt: new Date(0) }).where(eq(newsFeedState.feed, 'fed-policy'));
  assert.equal(await syncNewsDue(db, logger, ['fed-policy'], async (feed, cached) => {
    assert.equal(feed, 'fed-policy');
    assert.equal(cached.etag, validators.etag);
    assert.equal(cached.lastModified, validators.lastModified);
    return { status: 'unchanged' };
  }, new AbortController().signal), true);
  const [stored] = await db.select().from(newsFeedState).where(eq(newsFeedState.feed, 'fed-policy'));
  assert.equal(stored?.etag, validators.etag);
  assert.equal(stored?.lastModified, validators.lastModified);
  await db.transaction((tx) => trimNews(tx, now));
  assert.equal((await db.select().from(newsItems)).length, 3);

  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Consumer prices</title><link href="https://www.statcan.gc.ca/daily-quotidien/example.htm"/><id>same-release</id><updated>${now.toISOString()}</updated></entry></feed>`;
  const census = (published: Date) => `<item><title>Retail sales</title><link>https://www.census.gov/retail/index.html</link><guid>retail</guid><pubDate>${published.toUTCString()}</pubDate></item>`;
  const rss = `<rss version="2.0"><channel>${census(now)}${census(new Date(+now - 30 * 86400000))}${census(new Date(+now - 91 * 86400000))}</channel></rss>`;
  assert.equal(await syncNewsDue(db, logger, ['statcan-prices', 'statcan-retail', 'census-indicators'], async feed => ({
    status: 'ok', body: feed === 'census-indicators' ? rss : atom, etag: null, lastModified: null,
  }), new AbortController().signal), true);
  const canada = await (await get('?source=statcan', token)).json();
  assert.equal(canada.items.length, 1);
  assert.equal(canada.items[0]?.title, 'Consumer prices');
  assert.equal(canada.items[0]?.currency, 'CAD');
  const recurring = await (await get('?source=census', token)).json();
  assert.equal(recurring.items.length, 2);
  assert.ok(recurring.items.every((item: { title: string }) => item.title === 'Retail sales'));

  await db.update(planFeatures).set({ enabled: false }).where(and(
    eq(planFeatures.featureKey, 'market_news'), eq(planFeatures.planCode, 'FREE'),
  ));
  assert.equal((await get('', token)).status, 403);
});
