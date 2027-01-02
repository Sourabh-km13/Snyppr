import { and, asc, desc, gte, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { economicEvents } from '../../db/schemas/economic-events.schema.ts';
import { newsItems } from '../../db/schemas/news-items.schema.ts';
import { catalogue, publishers, type Series, type Source } from '../calendar/catalogue.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { feedDetails, newsSources, type NewsFeed, type NewsSource } from '../news/news.catalogue.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import { relevantCryptoHeadline, type MarketRequest } from './copilot-market.ts';

export type PublicDataFeeds = { news: NewsFeed[]; calendar: Source[] };
type PublicTool = 'news' | 'calendar';
type TimeZone = 'UTC' | 'Asia/Kolkata';
export type PublicWindow = { label: string; timeZone: TimeZone; start: string; end: string };
export type PublicFinding = { availability: 'available' | 'empty' | 'unavailable'; guidance: string; blocks: ReplyBlock[]; window?: PublicWindow };
const hour = 3_600_000;
const day = 86_400_000;
const cryptoCalendar = new Set<Series>(['fomc', 'usCpi', 'pce', 'jobs', 'ecbRate', 'hicpFlash']);
const terms = [
  { pattern: /\b(?:cpi|inflation|pce|consumer prices)\b/i, related: /\b(?:inflation|consumer prices?|personal income and outlays|pce|cpi|hicp)\b/i },
  { pattern: /\b(?:jobs|payrolls|nfp|employment)\b/i, related: /employment|payrolls|jobs|labou?r/i },
  { pattern: /\b(?:fed|federal reserve|fomc|rate decision|interest rates)\b/i, related: /federal reserve|interest rate|monetary policy|fomc/i },
  { pattern: /\b(?:gdp|growth)\b/i, related: /gdp|growth|gross domestic product/i },
  { pattern: /\b(?:crude oil|oil inventories|petroleum)\b/i, related: /\b(?:crude oil|petroleum|oil inventories)\b/i },
];

// Require remaining names/topics as whole words. The feed is too narrow to substitute a general headline.
function headlineTopics(query: string) {
  let subject = query.toLowerCase();
  for (const { pattern } of terms) subject = subject.replace(pattern, ' ');
  subject = subject.replace(/\b(?:news|headlines?|announcements?|update[s]?|latest|last|past|previous|recent|current|today|today's|aaj|available|official|feeds?|crypto|related|about|on|from|of|to|in|for|and|or|an?|the|is|are|any|what|what's|show|list|me|find|tell|give|please|can|you|did|do|has|have|there|events?|calendar|hours?|hrs?|days?|ist|utc|btc|eth|sol|bitcoin|ethereum|solana|usdt|ka|ki|ke|kya|hai|par|batao|koi|abhi|mein|s)\b|\b\d+\s*[hd]?\b/giu, ' ');
  return subject.match(/[\p{L}\p{M}\d]+/gu) ?? [];
}

export function publicDataWindow(tool: PublicTool, query: string, now: number): PublicWindow {
  const indianTime = /\b(?:ist|india(?:n)?\s+(?:standard\s+)?time)\b/i.test(query) || query.includes('भारतीय समय');
  const timeZone: TimeZone = indianTime ? 'Asia/Kolkata' : 'UTC';
  const zoneLabel = indianTime ? 'IST' : 'UTC';
  const offset = indianTime ? (5 * hour + 30 * 60_000) : 0;
  const midnight = Math.floor((now + offset) / day) * day - offset;
  const iso = (value: number) => new Date(value).toISOString();
  const window = (label: string, start: number, end: number) => ({ label, timeZone, start: iso(start), end: iso(end) });
  if (/\b(?:today|aaj)\b/i.test(query) || query.includes('आज')) {
    return window(`today (${zoneLabel})`, midnight, tool === 'news' ? now + 1 : midnight + day);
  }
  if (tool === 'calendar' && /\btomorrow\b/i.test(query)) {
    return window(`tomorrow (${zoneLabel})`, midnight + day, midnight + 2 * day);
  }
  const quantity = tool === 'news'
    ? /\b(?:last|past|previous|pichhl?[ea])\s+(\d{1,3})\s*[- ]?\s*(h(?:ours?|rs?)?|ghant[ea]|d(?:ays?)?|din)\b/i.exec(query)
    : /\b(?:next|upcoming|agl[ea])\s+(\d{1,3})\s*[- ]?\s*(h(?:ours?|rs?)?|ghant[ea]|d(?:ays?)?|din)\b/i.exec(query);
  if (quantity) {
    const inHours = /^[hg]/i.test(quantity[2]!);
    const duration = inHours ? hour : day;
    const maximum = (tool === 'news' ? 7 : 14) * (inHours ? 24 : 1);
    const amount = Math.min(maximum, Math.max(1, Number(quantity[1])));
    const unit = (inHours ? 'hour' : 'day') + (amount === 1 ? '' : 's');
    return tool === 'news' ? window(`the past ${amount} ${unit}`, now - amount * duration, now + 1)
      : window(`the next ${amount} ${unit}`, now, now + amount * duration);
  }
  return tool === 'news' ? window('the past seven days', now - 7 * day, now + 1)
    : window('the next 14 days', now, now + 14 * day);
}

export async function publicContext(db: Database, userId: string, feeds: PublicDataFeeds, tool: PublicTool, query: string,
  { now = Date.now(), asset }: { now?: number; asset?: MarketRequest['asset'] } = {}): Promise<PublicFinding> {
  const blocks: ReplyBlock[] = [];
  const window = publicDataWindow(tool, query, now);
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  const termsForQuery = terms.filter(item => item.pattern.test(query));
  const relevant = (text: string) => !termsForQuery.length || termsForQuery.some(item => item.related.test(text));
  if (tool === 'news') {
    if (!feeds.news.length || !await findFeatureAccess(db, userId, 'market_news')) return { availability: 'unavailable', guidance: 'The official news feed is unavailable to this chat.', blocks, window };
    const topics = headlineTopics(query);
    const rows = await db.select({ feed: newsItems.feed, title: newsItems.title, source: newsItems.source, publishedAt: newsItems.publishedAt })
      .from(newsItems).where(and(inArray(newsItems.feed, feeds.news), gte(newsItems.publishedAt, new Date(start)), lte(newsItems.publishedAt, new Date(end - 1))))
      .orderBy(desc(newsItems.publishedAt), desc(newsItems.id)).limit(120);
    const unique = new Set<string>();
    const matches = rows.flatMap(row => {
      if (!Object.hasOwn(newsSources, row.source) || feedDetails(row.feed as NewsFeed).source !== row.source || unique.has(row.title)) return [];
      const source = newsSources[row.source as NewsSource].institution;
      const label = row.title + ' ' + source;
      const words = new Set(label.toLowerCase().match(/[\p{L}\p{M}\d]+/gu));
      if (!relevant(label) || asset && !relevantCryptoHeadline(row.title, asset)
        || topics.some(topic => !words.has(topic))) return [];
      unique.add(row.title);
      return [{ headline: row.title.slice(0, 300), source, publishedAt: row.publishedAt.toISOString() }];
    }).slice(0, 3);
    for (const row of matches.slice(0, 2)) blocks.push({ kind: 'source', title: 'Official news', source: row.source, asOf: row.publishedAt, detail: row.headline });
    return { availability: matches.length ? 'available' : 'empty', blocks, window,
      guidance: matches.length ? `The source cards show headlines published within ${window.label}. Mention relevance without reciting the headlines or inferring any price impact. ${JSON.stringify(matches)}`
        : `The configured official feeds had no matching headlines for ${window.label}. Their coverage is limited.` };
  }

  if (!feeds.calendar.length || !await findFeatureAccess(db, userId, 'economic_calendar')) return { availability: 'unavailable', guidance: 'The official economic calendar is unavailable to this chat.', blocks, window };
  const dateAt = (value: number) => new Date(value).toISOString().slice(0, 10);
  const localOffset = window.timeZone === 'Asia/Kolkata' ? 5 * hour + 30 * 60_000 : 0;
  const publisherStart = dateAt(start + localOffset);
  const publisherEnd = dateAt(end - 1 + localOffset);
  const localTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: window.timeZone });
  const rows = await db.select({ source: economicEvents.source, series: economicEvents.seriesKey, date: economicEvents.sourceDate,
    scheduledAt: economicEvents.scheduledAt, status: economicEvents.status, observedAt: economicEvents.lastSeenAt })
    .from(economicEvents).where(and(inArray(economicEvents.source, feeds.calendar), inArray(economicEvents.status, ['scheduled', 'provisional']),
      or(and(gte(economicEvents.scheduledAt, new Date(start)), lt(economicEvents.scheduledAt, new Date(end))),
        end - start < day ? undefined : and(isNull(economicEvents.scheduledAt), gte(economicEvents.sourceDate, publisherStart),
          lte(economicEvents.sourceDate, publisherEnd)))))
    .orderBy(asc(economicEvents.sourceDate), asc(economicEvents.scheduledAt)).limit(120);
  const matches = rows.flatMap(row => {
    if (!Object.hasOwn(catalogue, row.series) || !Object.hasOwn(publishers, row.source)) return [];
    const label = catalogue[row.series as Series].title;
    const source = publishers[row.source as Source].institution;
    if (!relevant(`${label} ${source}`) || +row.observedAt < now - 14 * day) return [];
    if (asset && !termsForQuery.length && !cryptoCalendar.has(row.series as Series)) return [];
    return [{ event: label, source, status: row.status === 'provisional' ? 'provisional' as const : 'scheduled' as const,
      publisherDate: row.date, scheduledAt: row.scheduledAt?.toISOString(), verifiedAt: row.observedAt.toISOString(),
      displayTime: row.scheduledAt ? localTime.format(row.scheduledAt) + (window.timeZone === 'Asia/Kolkata' ? ' IST' : ' UTC') : undefined }];
  }).slice(0, 3);
  for (const row of matches.slice(0, 2)) blocks.push({ kind: 'source', title: asset ? 'Upcoming macro event' : 'Economic calendar', source: row.source, asOf: row.verifiedAt,
    detail: row.event, event: { status: row.status, date: row.publisherDate, time: row.scheduledAt,
      ...(window.timeZone === 'Asia/Kolkata' || /\butc\b/i.test(query) ? { timeZone: window.timeZone } : {}) } });
  return { availability: matches.length ? 'available' : 'empty', blocks, window,
    guidance: matches.length ? `The source cards show scheduled events for ${window.label}. Use displayTime when present. With only publisherDate, state that an exact time was not supplied. Preserve schedule uncertainty and distinguish a schedule from a release. Do not guess release figures or claim an event will move the asset. ${JSON.stringify(matches)}`
    : `No matching scheduled event was found for ${window.label}. Do not guess release dates.` };
}
