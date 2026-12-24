import { and, asc, desc, gte, inArray, lte } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { economicEvents } from '../../db/schemas/economic-events.schema.ts';
import { newsItems } from '../../db/schemas/news-items.schema.ts';
import { catalogue, publishers, type Series, type Source } from '../calendar/catalogue.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { newsSources, type NewsFeed, type NewsSource } from '../news/news.catalogue.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import { relevantCryptoHeadline, type MarketRequest } from './copilot-market.ts';

export type PublicDataFeeds = { news: NewsFeed[]; calendar: Source[] };
type PublicTool = 'news' | 'calendar';
export type PublicFinding = { availability: 'available' | 'empty' | 'unavailable'; guidance: string; blocks: ReplyBlock[] };
const day = 86_400_000;
const cryptoCalendar = new Set<Series>(['fomc', 'usCpi', 'pce', 'jobs', 'ecbRate', 'hicpFlash']);
const terms = [
  { pattern: /\b(?:cpi|inflation|pce|consumer prices)\b/i, related: /\b(?:inflation|consumer prices?|personal income and outlays|pce|cpi|hicp)\b/i },
  { pattern: /\b(?:jobs|payrolls|nfp|employment)\b/i, related: /employment|payrolls|jobs|labou?r/i },
  { pattern: /\b(?:fed|federal reserve|fomc|rate decision|interest rates)\b/i, related: /federal reserve|interest rate|monetary policy|fomc/i },
  { pattern: /\b(?:gdp|growth)\b/i, related: /gdp|growth|gross domestic product/i },
  { pattern: /\b(?:crude oil|oil inventories|petroleum)\b/i, related: /\b(?:crude oil|petroleum|oil inventories)\b/i },
];

export async function publicContext(db: Database, userId: string, feeds: PublicDataFeeds, tool: PublicTool, query: string,
  { now = Date.now(), asset }: { now?: number; asset?: MarketRequest['asset'] } = {}): Promise<PublicFinding> {
  const blocks: ReplyBlock[] = [];
  const termsForQuery = terms.filter(item => item.pattern.test(query));
  const relevant = (text: string) => !termsForQuery.length || termsForQuery.some(item => item.related.test(text));
  if (tool === 'news') {
    if (!feeds.news.length || !await findFeatureAccess(db, userId, 'market_news')) return { availability: 'unavailable', guidance: 'The official news feed is unavailable to this chat.', blocks };
    const rows = await db.select({ title: newsItems.title, source: newsItems.source, publishedAt: newsItems.publishedAt })
      .from(newsItems).where(and(inArray(newsItems.feed, feeds.news), gte(newsItems.publishedAt, new Date(now - 7 * day)), lte(newsItems.publishedAt, new Date(now))))
      .orderBy(desc(newsItems.publishedAt), desc(newsItems.id)).limit(120);
    const unique = new Set<string>();
    const matches = rows.flatMap(row => {
      if (!Object.hasOwn(newsSources, row.source) || unique.has(row.title)) return [];
      const source = newsSources[row.source as NewsSource].institution;
      if (termsForQuery.length ? !relevant(`${row.title} ${source}`) : asset && !relevantCryptoHeadline(row.title, asset)) return [];
      unique.add(row.title);
      return [{ headline: row.title.slice(0, 300), source, publishedAt: row.publishedAt.toISOString() }];
    }).slice(0, 3);
    for (const row of matches.slice(0, 2)) blocks.push({ kind: 'source', title: 'Official news', source: row.source, asOf: row.publishedAt, detail: row.headline });
    return { availability: matches.length ? 'available' : 'empty', blocks,
      guidance: matches.length ? `The source cards contain published headlines and times. Mention relevance without reciting the headlines or inferring any price impact. ${JSON.stringify(matches)}`
        : 'No matching headlines were found in the configured official feeds in the past seven days. Their coverage is limited.' };
  }

  if (!feeds.calendar.length || !await findFeatureAccess(db, userId, 'economic_calendar')) return { availability: 'unavailable', guidance: 'The official economic calendar is unavailable to this chat.', blocks };
  const rows = await db.select({ source: economicEvents.source, series: economicEvents.seriesKey, date: economicEvents.sourceDate,
    scheduledAt: economicEvents.scheduledAt, status: economicEvents.status, observedAt: economicEvents.lastSeenAt })
    .from(economicEvents).where(and(inArray(economicEvents.source, feeds.calendar), inArray(economicEvents.status, ['scheduled', 'provisional']),
      gte(economicEvents.sourceDate, new Date(now).toISOString().slice(0, 10)),
      lte(economicEvents.sourceDate, new Date(now + 14 * day).toISOString().slice(0, 10))))
    .orderBy(asc(economicEvents.sourceDate), asc(economicEvents.scheduledAt)).limit(120);
  const matches = rows.flatMap(row => {
    if (!Object.hasOwn(catalogue, row.series) || !Object.hasOwn(publishers, row.source) || (row.scheduledAt && +row.scheduledAt < now)) return [];
    const label = catalogue[row.series as Series].title;
    const source = publishers[row.source as Source].institution;
    if (!relevant(`${label} ${source}`) || +row.observedAt < now - 14 * day) return [];
    if (asset && !termsForQuery.length && !cryptoCalendar.has(row.series as Series)) return [];
    return [{ event: label, source, status: row.status === 'provisional' ? 'provisional' as const : 'scheduled' as const,
      publisherDate: row.date, scheduledAt: row.scheduledAt?.toISOString(), verifiedAt: row.observedAt.toISOString() }];
  }).slice(0, 3);
  for (const row of matches.slice(0, 2)) blocks.push({ kind: 'source', title: asset ? 'Upcoming macro event' : 'Economic calendar', source: row.source, asOf: row.verifiedAt,
    detail: row.event, event: { status: row.status, date: row.publisherDate, time: row.scheduledAt } });
  return { availability: matches.length ? 'available' : 'empty', blocks, guidance: matches.length ? `The source cards show upcoming scheduled events. Preserve schedule uncertainty. Do not recite the cards, guess release figures, or claim an event will move the asset. ${JSON.stringify(matches)}`
    : 'No matching confirmed calendar coverage is available for the next 14 days. Do not guess release dates.' };
}
