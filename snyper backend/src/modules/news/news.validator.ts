import { newsSources, type NewsSource } from './news.catalogue.ts';

export function validateNewsQuery(query: unknown) {
  if (!query || typeof query !== 'object' || Array.isArray(query)
    || Object.keys(query).some((key) => key !== 'limit' && key !== 'source')) return;
  const { limit = '50', source } = query as Record<string, unknown>;
  if (typeof limit !== 'string' || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) return;
  if (source === undefined) return { limit: Number(limit) };
  if (typeof source !== 'string') return;
  const sources = [...new Set(source.split(','))];
  if (!sources.every((key): key is NewsSource => Object.hasOwn(newsSources, key))) return;
  return { limit: Number(limit), sources };
}
