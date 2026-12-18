import { z } from 'zod';
import { canCountDown, localDay, plusDays, type CalendarEvent, type CalendarList } from '../calendar/calendar-model.ts';

export const newsSourceSchema = z.enum(['fed', 'ecb', 'boc', 'bls', 'bea', 'census', 'eia', 'statcan', 'rbnz', 'ons', 'hmt']);
export const newsCategorySchema = z.enum(['policy', 'speech', 'press']);
const feedSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const httpsUrl = z.url({ protocol: /^https$/ });
const sourceSchema = z.object({
  source: newsSourceSchema, institution: z.string(), url: httpsUrl, licence: httpsUrl, notice: z.string(),
});
const itemSchema = z.object({
  id: z.uuid(), source: newsSourceSchema, institution: z.string(), category: newsCategorySchema,
  currency: z.enum(['USD', 'EUR', 'CAD', 'NZD', 'GBP']), title: z.string(), url: httpsUrl, publishedAt: z.iso.datetime(),
});

export const newsSchema = z.object({
  items: z.array(itemSchema),
  meta: z.object({
    serverNow: z.iso.datetime(),
    feeds: z.array(z.object({
      feed: feedSchema, source: newsSourceSchema, category: newsCategorySchema,
      freshness: z.enum(['fresh', 'stale', 'unavailable']), checkedAt: z.iso.datetime().nullable(), degraded: z.boolean(),
    })),
    sources: z.array(sourceSchema),
  }),
});

export const newsPreferencesSchema = z.object({
  source: z.union([z.literal('all'), newsSourceSchema]),
  category: z.union([z.literal('all'), newsCategorySchema]),
});

export type NewsResponse = z.infer<typeof newsSchema>;
export type NewsItem = z.infer<typeof itemSchema>;
export type NewsPreferences = z.infer<typeof newsPreferencesSchema>;
export const newsCategoryLabels = { policy: 'Policy', speech: 'Speech', press: 'Press' } as const;

export function relativeDay(day: string, today: string) {
  if (day === today) return 'Today';
  if (day === plusDays(today, -1)) return 'Yesterday';
  return null;
}

export function ago(instant: string, now: number) {
  const minutes = Math.floor((now - Date.parse(instant)) / 60_000);
  if (minutes < 0 || minutes >= 360) return null;
  if (minutes < 1) return 'Just now';
  return minutes < 60 ? minutes + 'm ago' : Math.floor(minutes / 60) + 'h ago';
}

export function groupHeadlines(items: NewsItem[], zone: string) {
  const groups = new Map<string, NewsItem[]>();
  for (const item of items) {
    const day = localDay(Date.parse(item.publishedAt), zone);
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }
  return groups;
}

export function mergeHeadlines(rendered: NewsItem[], latest: NewsItem[], reveal = false) {
  const known = new Set(rendered.map((item) => item.id));
  const pending = latest.filter((item) => !known.has(item.id));
  return { items: reveal || !pending.length ? latest : rendered, pending: reveal ? [] : pending };
}

export function nextHighImpact(list: CalendarList | undefined, now: number, limit = 3) {
  if (!list) return [];
  return list.events
    .filter((event): event is CalendarEvent & { scheduledAt: string } =>
      event.importance === 'high' && event.scheduledAt !== null && canCountDown(event, list.meta, now))
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    .slice(0, limit);
}

const rank = { low: 0, medium: 1, high: 2 } as const;
export function dailyReleases(events: CalendarEvent[], day: string, impact: 'all' | 'medium' | 'high') {
  return events.filter(event => event.displayDate === day && rank[event.importance] >= (impact === 'all' ? 0 : rank[impact]));
}
