import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../api/http';
import { authenticatedRequest } from '../../state/useAuthStore';
import { newsPreferencesSchema, newsSchema, type NewsPreferences } from './news-model';

export function useNews(userId: string, source: NewsPreferences['source'], limit = 50) {
  const params = new URLSearchParams({ limit: String(limit), ...(source === 'all' ? {} : { source }) });
  return useQuery({
    queryKey: ['news', userId, source, limit],
    queryFn: async ({ signal }) => newsSchema.parse(await authenticatedRequest<unknown>('/news?' + params, { signal })),
    enabled: Boolean(userId),
    staleTime: 30_000,
    // shortcut: polling adds up to 60 seconds of display delay, revisit SSE when the session transport supports it.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: (count, error) => !(error instanceof ApiError) && count < 1,
  });
}

function readPreferences(key: string): NewsPreferences {
  try {
    const parsed = newsPreferencesSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'));
    if (parsed.success) return parsed.data;
  } catch { /* In-memory controls still work. */ }
  return { source: 'all', category: 'all' };
}

export function useNewsPreferences(userId: string) {
  const key = 'snyper:news:' + userId;
  const [preferences, setPreferences] = useState(() => readPreferences(key));
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* In-memory controls still work. */ }
  }, [key, preferences]);
  return [preferences, setPreferences] as const;
}

export function newsError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Sign in again to view market news.';
    if (error.status === 403) return "News isn't included in your plan.";
    if (error.status === 503 || error.status === 404) return 'Headlines are unavailable right now.';
  }
  return 'Could not load headlines. Try again.';
}
