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
  return <section aria-labelledby="analytics-title" className="rounded-lg border border-border bg-popover">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
      <h2 id="analytics-title" className="text-lg font-medium tracking-tight">Setup analytics</h2>
      <nav aria-label="Analytics period" className="flex items-center gap-1">{periods.map(([key, label]) =>
        <Button asChild variant="ghost" size="sm" key={key} className="min-h-9 aria-current:bg-muted aria-current:text-foreground pointer-coarse:min-h-11">
          <Link aria-current={key === period ? 'true' : undefined} preventScrollReset to={'/performance?period=' + key}>{label}</Link>
        </Button>)}</nav>
    </header>
    {report.isError ? <div role="status" className="flex items-center gap-3 p-5">Could not load analytics.<Button variant="outline" onClick={() => void report.refetch()}>Retry</Button></div> : <>
      <dl aria-busy={report.isPending} className="grid grid-cols-2 gap-y-5 px-5 py-5 lg:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-3xl font-medium tracking-tight tabular-nums">{report.isPending ? '…' : value}</dd></div>)}
      </dl>
      {rows.length > 0 && <div className="overflow-x-auto border-t border-border">
        <table className="w-full min-w-[510px] text-start text-sm tabular-nums">
          <caption className="sr-only">Closed setups by pair and direction</caption>
          <thead className="text-muted-foreground"><tr>{['Pair', 'Direction', 'Closed', 'Reached TP1', 'Stopped'].map(label => <th className="px-5 py-2 text-start font-medium" key={label}>{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">{rows.map(row => <tr key={row.symbol + row.direction}>
            <th scope="row" className="px-5 py-2 text-start font-medium">{row.symbol.replace('USDT', '/USDT')}</th>
            <td className="px-5 py-2">{row.direction === 'LONG' ? 'Long' : 'Short'}</td>
            {[row.closed, row.targetHits, row.stopped].map((n, i) => <td className="px-5 py-2" key={i}>{count.format(n)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Target hit rate is the share of entered setups that reached their first target.</p>
    </>}
  </section>;
}
