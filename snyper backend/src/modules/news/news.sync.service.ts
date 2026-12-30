import type { Logger } from 'pino';
import type { Database, Transaction } from '../../db/client.ts';
import { transportDetail, UpstreamError } from '../calendar/reader.ts';
import { feedDetails, type NewsFeed } from './news.catalogue.ts';
import { parseFeed } from './news.parser.ts';
import type { NewsReader, NewsValidators } from './news.reader.ts';
import { claimFeed, finishFeed, releaseFeed, saveItems, trimNews } from './news.repository.ts';

const minute = 60000;
const hour = 60 * minute;

async function syncFeed(db: Database, logger: Logger, feed: NewsFeed | 'retention', read: NewsReader, signal: AbortSignal) {
  const lease = await claimFeed(db, feed);
  if (!lease) return;
  let stage = 'network';
  try {
    let write: ((tx: Transaction) => Promise<void>) | undefined;
    let validators: NewsValidators | undefined;
    let count = 0;
    if (feed === 'retention') {
      const now = new Date();
      write = (tx) => trimNews(tx, now);
    } else {
      const response = await read(feed, lease, signal);
      signal.throwIfAborted();
      if (response.status === 'ok') {
        stage = 'format';
        const now = new Date();
        const rows = parseFeed(feed, response.body, now).filter(row => +row.publishedAt >= +now - 90 * 86400000);
        count = rows.length;
        validators = { etag: response.etag, lastModified: response.lastModified };
        write = (tx) => saveItems(tx, rows);
      }
    }
    signal.throwIfAborted();
    stage = 'reconciliation';
    const interval = feed === 'retention' ? 24 * hour : (['fed', 'ecb', 'boc'].includes(feedDetails(feed).source) ? 2 : 5) * minute;
    const delay = interval + (feed === 'retention' ? 0 : Math.floor(Math.random() * 15001));
    const saved = await finishFeed(db, lease, delay, null, write, validators);
    if (saved) logger.info({ feed, count }, 'News feed updated');
    else logger.warn({ feed, code: 'lease_superseded' }, 'News lease superseded');
    return saved;
  } catch (error) {
    if (signal.aborted) {
      await releaseFeed(db, lease);
      return false;
    }
    const upstream = error instanceof UpstreamError;
    const code = upstream ? error.message : stage;
    const wait = upstream ? error.retryMs : 0;
    // Local or transient transport failures (DNS, reset, timeout) retry sooner than publisher refusals.
    const transport = stage === 'network' && !upstream;
    const detail = transport ? transportDetail(error) : undefined;
    const minimum = ['http_401', 'http_403'].includes(code) ? 24 * hour : 15 * minute;
    const delay = Math.max(minimum, wait, Math.min(transport ? hour : 6 * hour, 15 * minute * 2 ** Math.min(lease.failures, 5)));
    await finishFeed(db, lease, delay + Math.floor(Math.random() * minute), detail ? code + ':' + detail : code);
    logger.warn({ feed, code, detail, failures: lease.failures + 1, retryMinutes: Math.round(delay / 60000) },
      'News update failed, retaining prior snapshot');
    return false;
  }
}

export async function syncNewsDue(db: Database, logger: Logger, feeds: NewsFeed[], read: NewsReader, signal: AbortSignal) {
  let succeeded = true;
  for (const feed of [...feeds, 'retention'] as const) {
    if (signal.aborted) return false;
    try {
      if (await syncFeed(db, logger, feed, read, signal) === false) succeeded = false;
    } catch {
      succeeded = false;
      logger.error({ feed, code: 'database' }, 'News database operation failed');
    }
  }
  return succeeded;
}

export function startNews(db: Database, logger: Logger, feeds: NewsFeed[], read: NewsReader) {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  async function run() {
    await syncNewsDue(db, logger, feeds, read, controller.signal);
    if (!controller.signal.aborted) {
      timer = setTimeout(() => { pending = run(); }, 30_000);
      timer.unref();
    }
  }
  let pending = run();
  return async () => {
    clearTimeout(timer);
    controller.abort();
    await pending;
  };
}
