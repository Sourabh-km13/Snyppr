import { z } from 'zod';
import { localDay } from '../calendar/calendar-model.ts';

export const newsSourceSchema = z.enum(['fed', 'ecb', 'boc']);
export const newsCategorySchema = z.enum(['policy', 'speech', 'press']);
const feedSchema = z.enum(['fed-policy', 'fed-speeches', 'ecb-press', 'boc-press', 'boc-speeches']);
const httpsUrl = z.url({ protocol: /^https$/ });
const sourceSchema = z.object({
  source: newsSourceSchema, institution: z.string(), url: httpsUrl, licence: httpsUrl, notice: z.string(),
});
const itemSchema = z.object({
  id: z.uuid(), source: newsSourceSchema, institution: z.string(), category: newsCategorySchema,
  currency: z.enum(['USD', 'EUR', 'CAD']), title: z.string(), url: httpsUrl, publishedAt: z.iso.datetime(),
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
