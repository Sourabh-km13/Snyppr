import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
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
  const go = (destination: number) => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('page', String(destination));
    next.delete('timeline');
    return next;
  });
  return <div className="results-workspace">
    <header className="results-heading"><h1>Performance</h1><p>Results for published trade setups.</p></header>
    <PerformanceAnalytics />
    <section className="results-panel" aria-labelledby="results-history-title">
      <header className="results-panel-heading"><h2 id="results-history-title">Setup history</h2></header>
      {archive.isPending ? <div role="status" className="results-history-list">
        <span className="sr-only">Loading closed setups…</span>
        {[0, 1, 2].map(index => <div className="results-history-row results-row-skeleton" key={index} aria-hidden="true"><i /><i /><i /></div>)}
      </div> : archive.isError
        ? <div role="status" className="results-message"><p>Could not load setup history.</p><Button variant="outline" onClick={() => { void archive.refetch(); }}>Retry</Button></div>
        : !archive.data.items.length ? <div className="results-message">
          <p>{page ? 'No setups on this page.' : 'Published setups appear here after they close.'}</p>
          <Link to="/dashboard" className="results-link">Explore charts <ArrowUpRight size={14} aria-hidden="true" /></Link>
        </div>
        : <ul className="results-history-list">
          {archive.data.items.map(item => {
            const active = params.get('timeline') === item.id;
            const next = new URLSearchParams(params);
            if (active) next.delete('timeline');
            else next.set('timeline', item.id);
            const pair = item.symbol.replace(/USDT$/, '/USDT');
            const Direction = item.direction === 'LONG' ? ArrowUpRight : ArrowDownRight;
            return <li key={item.id}>
              <details open={active}>
                <summary className="results-history-row" onClick={event => {
                  event.preventDefault();
                  setParams(next, { preventScrollReset: true });
                }}>
                  <span className="results-pair"><Direction aria-hidden="true" size={16} data-direction={item.direction} />
                    <span><strong>{pair}</strong><small>{item.direction === 'LONG' ? 'Long' : 'Short'}</small></span>
                  </span>
                  <span className="results-outcome" data-outcome={item.state}>{setupLabels[item.state]}</span>
                  <span className="results-date">{item.closedAt && <time dateTime={item.closedAt}>{readableDate(item.closedAt)}</time>}</span>
                  <ChevronDown className="results-chevron" size={16} aria-hidden="true" />
                </summary>
                {active && <div className="results-timeline">
                  <ol>
                    <li><span>Published</span><time dateTime={item.publishedAt}>{readableDate(item.publishedAt)}</time></li>
                    {item.events.map((event, index) => <li key={event.kind + index}>
                      <span>{event.kind === 'ENTRY' ? 'Entry' : event.kind === 'TP1' ? 'TP1 reached' : setupLabels[item.state]}</span>
                      <time dateTime={event.time}>{readableDate(event.time)}</time>
                      {event.reason && <p>{event.reason}</p>}
                    </li>)}
                  </ol>
                  {item.canOpen ? <Link className="results-link"
                    to={'/dashboard?pair=' + item.symbol + '&setup=' + item.id + '&archive=1'}>Open archived chart <ArrowUpRight size={14} aria-hidden="true" /></Link>
                    : <p className="results-date">Setup summary</p>}
                </div>}
              </details>
            </li>;
          })}
        </ul>}
    </section>
    {(page > 0 || archive.data?.hasMore) && <nav aria-label="Performance pages" className="flex items-center justify-end gap-3">
      <Button variant="outline" size="icon" className="size-11" disabled={!page} aria-label="Previous page" onClick={() => go(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></Button>
      <span className="text-sm tabular-nums">{page + 1}</span>
      <Button variant="outline" size="icon" className="size-11" disabled={!archive.data?.hasMore} aria-label="Next page" onClick={() => go(page + 1)}><ChevronRight size={16} aria-hidden="true" /></Button>
    </nav>}
  </div>;
}
