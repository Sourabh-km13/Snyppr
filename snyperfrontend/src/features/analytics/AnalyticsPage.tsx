import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, ChevronDown } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { CoinMark } from '../charts/InstrumentControls';
import { findMarket } from '../charts/market-domain';
import { setupRequest } from '../charts/setup-api';

type Counts = {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  closed: number;
  running: number;
  entered: number;
  targetHits: number;
  tp2Hits: number;
  stopped: number;
};
const periods = [['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']] as const;
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const count = new Intl.NumberFormat();

function PairBadge({ symbol }: { symbol: string }) {
  const market = findMarket(symbol);
  if (market) return <CoinMark market={market} />;
  return <span className="results-coin-fallback" aria-hidden="true">{symbol.slice(0, 2)}</span>;
}

export function PerformanceAnalytics() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const [params] = useSearchParams();
  const period = periods.find(([key]) => key === params.get('period'))?.[0] ?? 'all';
  const report = useQuery({
    queryKey: ['performance-analytics', userId, period],
    queryFn: ({ signal }) => setupRequest<Counts[]>('/analytics?period=' + period, undefined, signal),
  });
  const rows = report.data ?? [];
  const total = (key: 'closed' | 'running' | 'entered' | 'targetHits' | 'tp2Hits' | 'stopped') =>
    rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
  const closed = total('closed');
  const running = total('running');
  const entered = total('entered');
  const targetHits = total('targetHits');
  const tp2Hits = total('tp2Hits');
  const stopped = total('stopped');
  const hitRate = entered ? targetHits / entered : null;
  const hitPct = hitRate !== null ? Math.min(100, Math.max(0, hitRate * 100)) : 0;
  const stopPct = entered ? Math.min(100 - hitPct, Math.max(0, (stopped / entered) * 100)) : 0;

  const supportMetrics = [
    ['Closed setups', count.format(closed)],
    ['Entered', count.format(entered)],
    ['Reached TP1', count.format(targetHits)],
    ['Reached TP2', count.format(tp2Hits)],
  ] as const;

  return <section aria-labelledby="analytics-title" className="results-panel results-outcomes-panel">
    <header className="results-panel-heading">
      <div>
        <h2 id="analytics-title">Setup outcomes</h2>
      </div>
      <nav aria-label="Analytics period" className="results-period">
        {periods.map(([key, label]) => (
          <Link
            key={key}
            aria-current={key === period ? 'true' : undefined}
            preventScrollReset
            to={{ search: '?' + new URLSearchParams({ ...Object.fromEntries(params), period: key }) }}
          >
            {label}
          </Link>
        ))}
      </nav>
    </header>
    {report.isError ? (
      <div role="status" className="results-message">
        <p>Could not load analytics.</p>
        <Button variant="outline" onClick={() => void report.refetch()}>Retry</Button>
      </div>
    ) : (
      <>
        <div aria-busy={report.isPending} className="results-summary-grid">
          <div className="results-lead-metric">
            <span className="results-metric-label">Target hit rate</span>
            <strong className="results-lead-value">
              {report.isPending ? <><span className="sr-only">Loading…</span><i className="results-metric-skeleton results-lead-skeleton" aria-hidden="true" /></> : hitRate !== null ? percent.format(hitRate) : '—'}
            </strong>
            {report.isPending ? (
              <i className="results-bar-skeleton" aria-hidden="true" />
            ) : entered > 0 ? (
              <div className="results-distribution">
                <div className="results-distribution-bar" aria-hidden="true">
                  {hitPct > 0 && <span className="results-bar-up" style={{ width: `${hitPct}%` }} />}
                  {stopPct > 0 && <span className="results-bar-down" style={{ width: `${stopPct}%` }} />}
                </div>
                <p className="results-distribution-legend">
                  <span><i className="results-dot-up" aria-hidden="true" />{count.format(targetHits)} reached TP1</span>
                  <span><i className="results-dot-tp2" aria-hidden="true" />{count.format(tp2Hits)} reached TP2</span>
                  <span><i className="results-dot-down" aria-hidden="true" />{count.format(stopped)} stopped</span>
                  {running > 0 && <span><i className="results-dot-running" aria-hidden="true" />{count.format(running)} running</span>}
                </p>
              </div>
            ) : (
              <p className="results-distribution-empty">No entered setups in this period</p>
            )}
          </div>
          <dl className="results-metrics">
            {supportMetrics.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{report.isPending ? <><span className="sr-only">Loading…</span><i className="results-metric-skeleton" aria-hidden="true" /></> : value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="results-method">Target hit rate measures entered setups that reached TP1 (including active TP1 hits). Setups that hit TP1 and later hit SL count as TP1 hits only.</p>
        {rows.length > 0 && (
          <details className="results-breakdown">
            <summary>
              <span>By pair and direction</span>
              <span className="results-breakdown-meta">
                <span>{rows.length} {rows.length === 1 ? 'market' : 'markets'}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </summary>
            <ul>
              {rows.map(row => {
                const Direction = row.direction === 'LONG' ? ArrowUpRight : ArrowDownRight;
                const rowHitRate = row.entered ? row.targetHits / row.entered : null;
                const rowHitPct = rowHitRate !== null ? Math.min(100, Math.max(0, rowHitRate * 100)) : 0;
                return (
                  <li key={row.symbol + row.direction}>
                    <div className="results-pair">
                      <PairBadge symbol={row.symbol} />
                      <span>
                        <strong>{row.symbol.replace(/USDT$/, '/USDT')}</strong>
                        <small className="results-direction" data-direction={row.direction}>
                          <Direction size={14} aria-hidden="true" />
                          {row.direction === 'LONG' ? 'Long' : 'Short'}
                        </small>
                      </span>
                    </div>
                    <dl>
                      {([
                        ['Closed', count.format(row.closed)],
                        ['Entered', count.format(row.entered)],
                        ['Reached TP1', count.format(row.targetHits)],
                        ['TP2', count.format(row.tp2Hits ?? 0)],
                        ['Stopped', count.format(row.stopped)],
                      ] as const).map(([label, value]) => (
                        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                      ))}
                      <div className="results-breakdown-rate">
                        <dt>Hit rate</dt>
                        <dd>
                          <span>{rowHitRate !== null ? percent.format(rowHitRate) : '—'}</span>
                          <i className="results-mini-bar" aria-hidden="true">
                            <span style={{ width: `${rowHitPct}%` }} />
                          </i>
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </>
    )}
  </section>;
}
