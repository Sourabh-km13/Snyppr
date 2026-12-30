import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { newsFeedState as state } from '../../db/schemas/news-feed-state.schema.ts';
import { newsItems as items } from '../../db/schemas/news-items.schema.ts';
import type { NewsFeed, NewsSource } from './news.catalogue.ts';
import type { NewsItem } from './news.parser.ts';
import type { NewsValidators } from './news.reader.ts';

type Lease = typeof state.$inferSelect;

export async function claimFeed(db: Database, feed: NewsFeed | 'retention') {
  await db.insert(state).values({ feed }).onConflictDoNothing();
  const [lease] = await db.update(state).set({
    leaseToken: randomUUID(), leaseUntil: sql`now() + interval '90 seconds'`, lastAttempt: sql`now()`,
  }).where(and(eq(state.feed, feed), lte(state.nextDueAt, sql`now()`),
    or(isNull(state.leaseUntil), lte(state.leaseUntil, sql`now()`)))).returning();
  return lease;
}

export async function releaseFeed(db: Database, lease: Lease) {
  await db.update(state).set({ leaseToken: null, leaseUntil: null }).where(and(
    eq(state.feed, lease.feed), eq(state.leaseToken, lease.leaseToken!),
  ));
}

export async function finishFeed(db: Database, lease: Lease, delayMs: number, failure: string | null,
  write?: (tx: Transaction) => Promise<void>, validators?: NewsValidators) {
  const owned = and(eq(state.feed, lease.feed), eq(state.leaseToken, lease.leaseToken!),
    gt(state.leaseUntil, sql`clock_timestamp()`));
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(state).where(owned).for('update');
    if (!locked) return false;
    await write?.(tx);
    const result = await tx.update(state).set({
      leaseToken: null, leaseUntil: null, failure, failures: failure ? lease.failures + 1 : 0,
      nextDueAt: sql`clock_timestamp() + ${delayMs} * interval '1 millisecond'`,
      ...(failure ? {} : { lastSuccess: sql`clock_timestamp()`, ...validators }),
    }).where(owned).returning({ feed: state.feed });
    if (!result.length) throw new Error('Expired news lease');
    return true;
  });
}

export async function saveItems(tx: Transaction, rows: NewsItem[]) {
  if (!rows.length) return;
  // shortcut: keep the first headline for an identity, revisit when publisher edits need to surface.
  await tx.insert(items).values(rows).onConflictDoNothing({ target: [items.source, items.guid] });
}

export async function trimNews(tx: Transaction, now: Date) {
  await tx.delete(items).where(lt(items.publishedAt, new Date(+now - 90 * 86400000)));
}

export async function readNews(db: Database, { feeds, limit, sources }: {
  feeds: NewsFeed[];
  limit: number;
  sources?: NewsSource[];
}) {
  return db.transaction(async (tx) => {
    const streams = await tx.select().from(state);
    const rows = await tx.select().from(items).where(and(
      inArray(items.feed, feeds), sources ? inArray(items.source, sources) : undefined,
    )).orderBy(desc(items.publishedAt), desc(items.id)).limit(limit);
    return { rows, streams };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
