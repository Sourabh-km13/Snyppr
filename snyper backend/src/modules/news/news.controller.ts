import type { RequestHandler } from 'express';
import type { Database } from '../../db/client.ts';
import { newsFeeds, newsSources, type NewsFeed } from './news.catalogue.ts';
import { readNews } from './news.repository.ts';
import { validateNewsQuery } from './news.validator.ts';

export function createNewsController(db: Database, feeds: NewsFeed[]): RequestHandler {
  const sources = [...new Set(feeds.map((feed) => newsFeeds[feed].source))].map((source) => {
    const { institution, url, licence, notice } = newsSources[source];
    return { source, institution, url, licence, notice };
  });
  return async (req, res) => {
    const query = validateNewsQuery(req.query);
    if (!query) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid news query.' } });
      return;
    }
    const { rows, streams } = await readNews(db, { ...query, feeds });
    const now = new Date();
    const state = new Map(streams.map((stream) => [stream.feed, stream]));
    if (!feeds.some((feed) => state.get(feed)?.lastSuccess)) {
      res.status(503).json({ error: { code: 'NEWS_UNAVAILABLE', message: 'No news snapshot is available.' } });
      return;
    }
    res.json({
      items: rows.map(({ id, feed, title, url, publishedAt }) => {
        const { source, category } = newsFeeds[feed as NewsFeed];
        const { institution, currency } = newsSources[source];
        return { id, source, institution, category, currency, title, url, publishedAt };
      }),
      meta: {
        serverNow: now,
        feeds: feeds.map((feed) => {
          const { source, category } = newsFeeds[feed];
          const stream = state.get(feed);
          const checkedAt = stream?.lastSuccess ?? null;
          const freshness = !checkedAt ? 'unavailable' : +now - +checkedAt > 30 * 60_000 ? 'stale' : 'fresh';
          return { feed, source, category, freshness, checkedAt, degraded: (stream?.failure ?? null) !== null };
        }),
        sources,
      },
    });
  };
}
