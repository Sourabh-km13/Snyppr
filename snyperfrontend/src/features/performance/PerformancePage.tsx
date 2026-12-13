import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, History } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { readableDate, setupLabels, setupRequest, type SetupSummary } from '../charts/setup-api';

import { PerformanceAnalytics } from '../analytics/AnalyticsPage';

export default function PerformancePage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const [params, setParams] = useSearchParams();
  const value = params.get('page');
  const page = value && /^\d{1,4}$/.test(value) ? Number(value) : 0;
  const archive = useQuery({
    queryKey: ['setup-archive', userId, page],
    queryFn: ({ signal }) => setupRequest<{ items: (SetupSummary & { canOpen: boolean })[]; hasMore: boolean }>('/archive?page=' + page, undefined, signal),
  });
  const go = (destination: number) => setParams(previous => { const next = new URLSearchParams(previous); next.set('page', String(destination)); return next; });
  return <div className="space-y-4">
    <header><h1 className="text-[27px] font-semibold tracking-tight">Performance</h1><p className="text-sm text-muted-foreground">Outcomes and timelines for published setups.</p></header>
    <PerformanceAnalytics />
    <h2 className="pt-2 text-lg font-medium tracking-tight">Setup history</h2>
    <section aria-label="Closed setups" className="overflow-hidden rounded-xl border border-border bg-popover">
      {archive.isPending ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading closed setups…</p> : archive.isError
        ? <div role="status" className="space-y-2 p-5"><p>Could not load closed setups.</p><Button onClick={() => { void archive.refetch(); }}>Retry</Button></div>
        : !archive.data.items.length ? <div className="space-y-2 p-6">
          <History size={22} className="text-muted-foreground" aria-hidden="true" />
          <h2 className="font-semibold">No closed setups yet</h2>
          <p className="text-sm text-muted-foreground">Results appear here as published setups close.</p>
          <Link to="/dashboard" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--desk-purple)] hover:underline">Explore charts</Link>
        </div>
        : <div className="overflow-x-auto"><table className="w-full min-w-[660px] text-left text-sm">
          <thead className="border-b border-border bg-muted text-muted-foreground"><tr>{['Pair', 'Direction', 'Outcome', 'Timeline', 'Details'].map(label => <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {archive.data.items.map(item => <tr key={item.id}>
              <th scope="row" className="whitespace-nowrap px-4 py-3.5 font-semibold">{item.symbol.replace('USDT', '/USDT')}</th>
              <td className="px-4 py-3.5">{item.direction === 'LONG' ? 'Long' : 'Short'}</td>
              <td className="px-4 py-3.5 font-medium">{setupLabels[item.state]}</td>
              <td className="px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                <p>Published {readableDate(item.publishedAt)}</p>
                {item.events.map(event => <p className="max-w-64 break-words" key={event.kind}>
                  {event.kind === 'ENTRY' ? 'Entry' : event.kind === 'TP1' ? 'TP1 reached' : setupLabels[item.state]} · {readableDate(event.time)}{event.reason && ' · ' + event.reason}
                </p>)}
              </td>
              <td className="px-4 py-3.5">{item.canOpen ? <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-[var(--desk-purple)] hover:underline" to={'/dashboard?pair=' + item.symbol + '&setup=' + item.id + '&archive=1'}>Open chart <ExternalLink size={13} aria-hidden="true" /></Link> : <span className="text-muted-foreground">Summary only</span>}</td>
            </tr>)}
          </tbody>
        </table></div>}
    </section>
    {(page > 0 || archive.data?.hasMore) && <nav aria-label="Performance pages" className="flex items-center justify-end gap-3">
      <Button variant="outline" size="icon" className="size-11" disabled={!page} aria-label="Previous page" onClick={() => go(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></Button>
      <span className="text-sm tabular-nums">{page + 1}</span>
      <Button variant="outline" size="icon" className="size-11" disabled={!archive.data?.hasMore} aria-label="Next page" onClick={() => go(page + 1)}><ChevronRight size={16} aria-hidden="true" /></Button>
    </nav>}
  </div>;
}
