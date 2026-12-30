import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../api/http';
import { authenticatedRequest, useAuthStore } from '../../state/useAuthStore';
import { dayMs, defaultFilters, detailSchema, isTrackingMarketRelease, listSchema, marketListSchema, plusDays, preferencesSchema, type CalendarPreferences, type CalendarRange, type CalendarList, type MarketList } from './calendar-model';

const base = '/calendar/events';
const queryOptions = {
  staleTime: 60_000, refetchInterval: 300_000, refetchOnWindowFocus: true,
  retry: (count: number, error: Error) => !(error instanceof ApiError) && count < 1,
};

async function fetchRange(range: CalendarRange, zone: string, signal: AbortSignal): Promise<CalendarList> {
  try {
    return listSchema.parse(await authenticatedRequest<unknown>(base + '?' + new URLSearchParams({ ...range, timeZone: zone }), { signal }));
  } catch (error) {
    signal.throwIfAborted();
    const days = (Date.parse(range.to) - Date.parse(range.from)) / dayMs;
    if (!(error instanceof ApiError) || error.code !== 'RANGE_TOO_DENSE' || days < 2) throw error;
    const middle = plusDays(range.from, Math.floor(days / 2));
    const [left, right] = await Promise.all([
      fetchRange({ from: range.from, to: middle }, zone, signal),
      fetchRange({ from: middle, to: range.to }, zone, signal),
    ]);
    const events = [...new Map([...left.events, ...right.events].map(event => [event.id, event])).values()];
    return { events, meta: {
      ...right.meta, range: { from: left.meta.range?.from ?? range.from, to: right.meta.range?.to ?? range.to },
    } };
  }
}

export function useCalendarRange(range: CalendarRange, zone: string, enabled = true) {
  const userId = useAuthStore(state => state.currentUser?.id);
  return useQuery({
    ...queryOptions, queryKey: ['calendar', userId, zone, range.from, range.to],
    enabled: Boolean(userId) && enabled,
    queryFn: ({ signal }) => fetchRange(range, zone, signal),
  });
}

export function useMarketEvents(range: CalendarRange, zone: string, enabled: boolean) {
  const userId = useAuthStore(state => state.currentUser?.id);
  const now = useCalendarNow();
  return useQuery<MarketList>({
    ...queryOptions, queryKey: ['calendar', userId, zone, 'market', range.from, range.to], enabled: Boolean(userId) && enabled,
    refetchInterval: query => query.state.data?.events.some(event => isTrackingMarketRelease(event, now)) ? 60_000 : 300_000,
    queryFn: async ({ signal }) => {
      try {
        return marketListSchema.parse(await authenticatedRequest<unknown>(
          '/calendar/market-events?' + new URLSearchParams({ ...range, timeZone: zone }), { signal }));
      } catch (error) { signal.throwIfAborted(); throw error; }
    },
  });
}

export function marketError(error: unknown) {
  if (error instanceof ApiError && error.status === 404) return 'Market forecasts are not enabled on this server.';
  if (error instanceof ApiError && error.status === 503) return 'Forecast data is not available yet.';
  return calendarError(error);
}

export function useCalendarDetail(id: string | undefined, zone: string) {
  const userId = useAuthStore(state => state.currentUser?.id);
  return useQuery({
    ...queryOptions, queryKey: ['calendar', userId, zone, 'event', id], enabled: Boolean(userId && id),
    queryFn: async ({ signal }) => {
      try {
        const data = detailSchema.parse(await authenticatedRequest<unknown>(
          base + '/' + id + '?' + new URLSearchParams({ timeZone: zone }), { signal },
        ));
        if (data.event.id.toLowerCase() !== id?.toLowerCase()) throw new Error('Unexpected calendar event');
        return data;
      } catch (error) { signal.throwIfAborted(); throw error; }
    },
  });
}

function readPreferences(userId: string): CalendarPreferences {
  try {
    const result = preferencesSchema.safeParse(JSON.parse(localStorage.getItem('snyper:calendar:' + userId) ?? 'null'));
    if (result.success) return result.data;
  } catch { /* A blocked or invalid store falls back to defaults. */ }
  return { ...defaultFilters, zone: null, mode: 'simple', view: 'forecasts' };
}

// The calendar page is keyed by account. Compact surfaces read the same per-account preferences.
export function useCalendarPreferences(userId: string) {
  const [preferences, setPreferences] = useState(() => readPreferences(userId));
  useEffect(() => {
    try { localStorage.setItem('snyper:calendar:' + userId, JSON.stringify(preferences)); } catch { /* In-memory controls still work. */ }
  }, [userId, preferences]);
  return [preferences, setPreferences] as const;
}

export function useCalendarNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(update, 15_000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  return now;
}

export function calendarError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'This account does not have calendar access.';
    if (error.status === 401) return 'Sign in again to view the calendar.';
    if (error.status === 503 || error.status === 404) return 'Calendar coverage is currently unavailable.';
    if (error.code === 'RANGE_TOO_DENSE') return 'This date has too many events to display.';
  }
  return 'Could not load calendar data. Try again.';
}

export function calendarDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}
