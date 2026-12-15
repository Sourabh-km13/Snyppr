import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { setupRequest } from '../charts/setup-api';

type Counts = { symbol: string; direction: 'LONG' | 'SHORT'; closed: number; entered: number; targetHits: number; stopped: number };
const periods = [['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']] as const;
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const count = new Intl.NumberFormat();

export function PerformanceAnalytics() {
  const [params] = useSearchParams();
  const period = periods.find(([key]) => key === params.get('period'))?.[0] ?? 'all';
  const report = useQuery({ queryKey: ['performance-analytics', period],
    queryFn: ({ signal }) => setupRequest<Counts[]>('/analytics?period=' + period, undefined, signal) });
  const rows = report.data ?? [];
  const total = (key: 'closed' | 'entered' | 'targetHits' | 'stopped') => rows.reduce((sum, row) => sum + row[key], 0);
  const entered = total('entered');
  const metrics = [
    ['Closed setups', count.format(total('closed'))],
    ['Entered', count.format(entered)],
    ['Reached TP1', count.format(total('targetHits'))],
    ['Target hit rate', entered ? percent.format(total('targetHits') / entered) : '—'],
  ];
  return <section aria-labelledby="analytics-title" className="results-panel">
    <header className="results-panel-heading">
      <h2 id="analytics-title">Setup outcomes</h2>
      <nav aria-label="Analytics period" className="results-period">{periods.map(([key, label]) =>
        <Button asChild variant="ghost" size="sm" key={key} className="min-h-9 aria-current:bg-muted aria-current:text-foreground pointer-coarse:min-h-11">
          <Link aria-current={key === period ? 'true' : undefined} preventScrollReset to={{ search: '?' + new URLSearchParams({ ...Object.fromEntries(params), period: key }) }}>{label}</Link>
        </Button>)}</nav>
    </header>
    {report.isError ? <div role="status" className="results-message">Could not load analytics.<Button variant="outline" onClick={() => void report.refetch()}>Retry</Button></div> : <>
      <dl aria-busy={report.isPending} className="results-metrics">
        {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt>
          <dd>{report.isPending ? <><span className="sr-only">Loading…</span><i className="results-metric-skeleton" aria-hidden="true" /></> : value}</dd></div>)}
      </dl>
      <p className="results-method">Target hit rate measures the share of entered setups that reached TP1.</p>
      {rows.length > 0 && <details className="results-breakdown">
        <summary>By pair and direction</summary>
        <ul>
          {rows.map(row => <li key={row.symbol + row.direction}>
            <div className="results-pair"><span><strong>{row.symbol.replace(/USDT$/, '/USDT')}</strong>
              <small>{row.direction === 'LONG' ? 'Long' : 'Short'}</small></span></div>
            <dl>{([['Closed', row.closed], ['Reached TP1', row.targetHits], ['Stopped', row.stopped]] as const)
              .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{count.format(value)}</dd></div>)}</dl>
          </li>)}
        </ul>
      </details>}
    </>}
  </section>;
}
