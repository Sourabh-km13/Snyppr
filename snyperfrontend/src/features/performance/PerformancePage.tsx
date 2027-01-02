import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, MinusCircle, Target, XCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { CoinMark } from '../charts/InstrumentControls';
import { findMarket } from '../charts/market-domain';
import { readableDate, setupLabels, setupReadRetry, setupRequest, type SetupState, type SetupSummary } from '../charts/setup-api';

import { PerformanceAnalytics } from '../analytics/AnalyticsPage';

const outcomeIcons: Record<SetupState, typeof CheckCircle2> = {
  WAITING: Clock3,
  ACTIVE: Target,
  TP2: CheckCircle2,
  TP1_STOP: CheckCircle2,
  STOP: XCircle,
  EXPIRED: Clock3,
  CANCELLED: MinusCircle,
  MANUALLY_CLOSED: MinusCircle,
};

function performanceOutcome(item: SetupSummary) {
  const tp1 = item.events.find(event => event.kind === 'TP1');
  const tp2 = item.events.find(event => event.kind === 'TP2');
  const isRunningTp1 = item.state === 'ACTIVE' && Boolean(tp1);
  const isTp1Closed = item.state === 'TP1_STOP';
  if (isRunningTp1) {
    return { code: 'TP1_RUNNING', label: 'TP1 hit · Running', Icon: Target, tp1, tp2, isRunningTp1, isTp1Closed };
  }
  if (isTp1Closed) {
    return { code: 'TP1', label: 'TP1 hit', Icon: CheckCircle2, tp1, tp2, isRunningTp1, isTp1Closed };
  }
  return {
    code: item.state,
    label: setupLabels[item.state],
    Icon: outcomeIcons[item.state] ?? MinusCircle,
    tp1,
    tp2,
    isRunningTp1,
    isTp1Closed,
  };
}

function milestoneLabel(kind: string, state: SetupState, isLast: boolean) {
  if (kind === 'ENTRY') return 'Entry observed';
  if (kind === 'TP1') return state === 'TP1_STOP' && isLast ? 'TP1 hit' : 'TP1 reached';
  if (kind === 'TP2') return 'TP2 reached';
  return setupLabels[state];
}

function PairMark({ symbol }: { symbol: string }) {
  const market = findMarket(symbol);
  if (market) return <CoinMark market={market} />;
  return <span className="results-coin-fallback" aria-hidden="true">{symbol.slice(0, 2)}</span>;
}

export default function PerformancePage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const value = params.get('page');
  const page = value && /^\d{1,4}$/.test(value) ? Number(value) : 0;
  const archive = useQuery({
    queryKey: ['setup-archive', userId, page],
    queryFn: ({ signal }) => setupRequest<{ items: (SetupSummary & { canOpen: boolean })[]; hasMore: boolean }>('/archive?page=' + page, undefined, signal),
  });
  const livePerformance = useQuery({
    queryKey: ['performance-watch', userId],
    enabled: !!userId,
    ...setupReadRetry,
    queryFn: ({ signal, queryKey }) => {
      const current = client.getQueryData<{ revision: string }>(queryKey);
      return setupRequest<{ revision: string }>(
        '/performance/watch' + (current ? '?after=' + encodeURIComponent(current.revision) : ''),
        undefined,
        signal,
      );
    },
    refetchInterval: query => query.state.error ? 30_000 : 300,
  });
  const previousRevision = useRef<string | undefined>(undefined);
  const watchRevision = livePerformance.data?.revision;
  useEffect(() => {
    previousRevision.current = undefined;
  }, [userId]);
  useEffect(() => {
    if (!watchRevision) return;
    if (previousRevision.current !== undefined && previousRevision.current !== watchRevision) {
      void client.invalidateQueries({ queryKey: ['setup-archive', userId] });
      void client.invalidateQueries({ queryKey: ['performance-analytics'] });
    }
    previousRevision.current = watchRevision;
  }, [client, userId, watchRevision]);

  const go = (destination: number) => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('page', String(destination));
    next.delete('timeline');
    return next;
  });

  const items = archive.data?.items ?? [];

  return <div className="results-workspace">
    <header className="results-heading">
      <h1>Performance</h1>
      <p>Verified outcomes, live TP1 progress, and milestone timelines for trade setups.</p>
    </header>
    <PerformanceAnalytics />
    <section className="results-panel" aria-labelledby="results-history-title">
      <header className="results-panel-heading">
        <h2 id="results-history-title">Setup history</h2>
        {!archive.isPending && !archive.isError && items.length > 0 && (
          <span className="results-count">
            {items.length} {items.length === 1 ? 'setup' : 'setups'}{page > 0 || archive.data?.hasMore ? ` · Page ${page + 1}` : ''}
          </span>
        )}
      </header>
      {archive.isPending ? (
        <div role="status" className="results-history-list">
          <span className="sr-only">Loading setups…</span>
          {[0, 1, 2, 3].map(index => (
            <div className="results-history-row results-row-skeleton" key={index} aria-hidden="true">
              <span className="results-pair"><i className="results-avatar-skeleton" /><span><i /><i className="results-sub-skeleton" /></span></span>
              <i />
              <i />
              <i />
              <i className="results-chevron-skeleton" />
            </div>
          ))}
        </div>
      ) : archive.isError ? (
        <div role="status" className="results-message">
          <p>Could not load setup history.</p>
          <Button variant="outline" onClick={() => { void archive.refetch(); }}>Retry</Button>
        </div>
      ) : !items.length ? (
        <div className="results-message">
          <p>{page ? 'No setups on this page.' : 'Setups appear here as soon as they hit TP1 or close.'}</p>
          <Link to="/dashboard" className="results-link">Explore charts <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
      ) : (
        <>
          <div className="results-history-columns" aria-hidden="true">
            <span>Setup</span>
            <span>Outcome</span>
            <span>TP2</span>
            <span>Closed</span>
            <span />
          </div>
          <ul className="results-history-list">
            {items.map(item => {
              const active = params.get('timeline') === item.id;
              const next = new URLSearchParams(params);
              if (active) next.delete('timeline');
              else next.set('timeline', item.id);
              const pair = item.symbol.replace(/USDT$/, '/USDT');
              const Direction = item.direction === 'LONG' ? ArrowUpRight : ArrowDownRight;
              const outcome = performanceOutcome(item);
              const OutcomeIcon = outcome.Icon;
              const timelineEvents = outcome.isTp1Closed
                ? item.events.filter(event => event.kind !== 'STOP')
                : item.events;
              return <li key={item.id}>
                <details open={active}>
                  <summary className="results-history-row" onClick={event => {
                    event.preventDefault();
                    setParams(next, { preventScrollReset: true });
                  }}>
                    <span className="results-pair">
                      <PairMark symbol={item.symbol} />
                      <span>
                        <strong>{pair}</strong>
                        <small className="results-direction" data-direction={item.direction}>
                          <Direction aria-hidden="true" size={14} />
                          {item.direction === 'LONG' ? 'Long' : 'Short'}
                        </small>
                      </span>
                    </span>
                    <span className="results-outcome" data-outcome={outcome.code}>
                      <OutcomeIcon size={15} aria-hidden="true" />
                      <span>{outcome.label}</span>
                    </span>
                    <span className="results-tp2" data-reached={Boolean(outcome.tp2)}>
                      <span className="results-cell-label">TP2: </span>
                      {outcome.tp2 ? (
                        <>
                          <span className="results-tp2-status"><Check size={13} aria-hidden="true" />Reached</span>
                          <time dateTime={outcome.tp2.time}>{readableDate(outcome.tp2.time)}</time>
                        </>
                      ) : outcome.isRunningTp1 ? (
                        <span className="results-date">Pending</span>
                      ) : (
                        <span className="results-date">—</span>
                      )}
                    </span>
                    <span className="results-date results-closed">
                      <span className="results-cell-label">Closed: </span>
                      {item.closedAt ? (
                        <time dateTime={item.closedAt}>{readableDate(item.closedAt)}</time>
                      ) : outcome.isRunningTp1 ? (
                        <span>Still running</span>
                      ) : (
                        '—'
                      )}
                    </span>
                    <ChevronDown className="results-chevron" size={16} aria-hidden="true" />
                  </summary>
                  {active && <div className="results-timeline">
                    <ol>
                      <li>
                        <span className="results-milestone-node" aria-hidden="true"><Check size={12} /></span>
                        <div className="results-milestone-body">
                          <strong>Published</strong>
                          <time dateTime={item.publishedAt}>{readableDate(item.publishedAt)}</time>
                        </div>
                      </li>
                      {timelineEvents.map((event, index) => {
                        const isLast = index === timelineEvents.length - 1;
                        const MilestoneIcon = event.kind === 'TP1' ? Target : isLast ? OutcomeIcon : Check;
                        const milestoneOutcome = outcome.isTp1Closed && event.kind === 'TP1'
                          ? 'TP1'
                          : isLast && !outcome.isRunningTp1
                            ? item.state
                            : event.kind;
                        return (
                          <li key={event.kind + index} data-outcome={milestoneOutcome}>
                            <span className="results-milestone-node" aria-hidden="true"><MilestoneIcon size={12} /></span>
                            <div className="results-milestone-body">
                              <strong>{milestoneLabel(event.kind, item.state, isLast)}</strong>
                              <time dateTime={event.time}>{readableDate(event.time)}</time>
                              {event.reason && <p>{event.reason}</p>}
                            </div>
                          </li>
                        );
                      })}
                      {outcome.isRunningTp1 && (
                        <li data-outcome="TP1_RUNNING">
                          <span className="results-milestone-node" aria-hidden="true"><Clock3 size={12} /></span>
                          <div className="results-milestone-body">
                            <strong>Still running</strong>
                            <p>TP1 hit recorded. Tracking TP2.</p>
                          </div>
                        </li>
                      )}
                    </ol>
                    {item.canOpen ? (
                      <Link
                        className="results-link"
                        to={'/dashboard?pair=' + item.symbol + '&setup=' + item.id + (item.closedAt ? '&archive=1' : '')}
                      >
                        {item.closedAt ? 'Open archived chart' : 'Open live chart'} <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                    ) : (
                      <p className="results-date">Setup summary</p>
                    )}
                  </div>}
                </details>
              </li>;
            })}
          </ul>
        </>
      )}
    </section>
    {(page > 0 || archive.data?.hasMore) && (
      <nav aria-label="Performance pages" className="results-pagination">
        <Button variant="outline" className="results-page-btn" disabled={!page} onClick={() => go(page - 1)}>
          <ChevronLeft size={16} aria-hidden="true" />
          <span>Previous</span>
        </Button>
        <span className="results-page-indicator">Page {page + 1}</span>
        <Button variant="outline" className="results-page-btn" disabled={!archive.data?.hasMore} onClick={() => go(page + 1)}>
          <span>Next</span>
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      </nav>
    )}
  </div>;
}
