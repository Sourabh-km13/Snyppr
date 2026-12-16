import { flag, isPublicContactUrl } from '../calendar/calendar.config.ts';
import { newsFeeds, type NewsFeed } from './news.catalogue.ts';

export function readNewsConfig(env: NodeJS.ProcessEnv) {
  const enabled = flag(env.NEWS_ENABLED, 'NEWS_ENABLED');
  const sync = flag(env.NEWS_SYNC_ENABLED, 'NEWS_SYNC_ENABLED');
  const feeds = [...new Set(env.NEWS_FEEDS?.split(',').map((feed) => feed.trim()) ?? Object.keys(newsFeeds))];
  if (!feeds.every((feed): feed is NewsFeed => Object.hasOwn(newsFeeds, feed))) throw new Error('Invalid NEWS_FEEDS');
  const contact = env.NEWS_CONTACT_URL ?? '';
  if (sync && !isPublicContactUrl(contact)) {
    throw new Error('News sync requires a public HTTPS NEWS_CONTACT_URL');
  }
  return { enabled, sync, feeds, agent: 'SnyperNews/1.0 (+' + contact + ')' };
}
