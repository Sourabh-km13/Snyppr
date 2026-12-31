import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatPrice, type Market } from './market';
import { marketVenue } from './market-domain';
import { readableDate, setupLabels, setupPricePrecision, type Setup } from './setup-api';

export function SetupDetails({ setup, market, performancePath = '/performance', showDetails = false }: {
  setup: Setup; market: Market; performancePath?: string; showDetails?: boolean;
}) {
  const entry = Number(setup.reference);
  const risk = Math.abs(entry - Number(setup.stop));
  const ratio = (target: string) => risk ? (Math.abs(Number(target) - entry) / risk).toLocaleString(undefined, { maximumFractionDigits: 2 }) + 'R' : '—';
  const price = (value: string) => formatPrice(value, { precision: setupPricePrecision(setup.tickSize, market.precision) });
  const levels = [
    ['Entry zone', price(setup.entryLow) + (setup.entryHigh === setup.entryLow ? '' : ' – ' + price(setup.entryHigh)), 'entry'],
    ['TP1', price(setup.targetOne), 'targetOne'],
    ['TP2', price(setup.targetTwo), 'targetTwo'],
    ['Stop-loss', price(setup.stop), 'stop'],
  ] as const;
  const milestoneLabels: Record<string, string> = {
    ENTRY: 'Entry observed', TP1: 'TP1 reached', TP2: 'TP2 reached', STOP: 'Stop-loss hit',
    EXPIRED: 'Entry deadline passed', CANCELLED: 'Cancelled', MANUALLY_CLOSED: 'Manually closed',
  };
  const trackingNotice = setup.trackingState === 'REVIEW' ? 'Market evidence is incomplete. The outcome is under review.'
    : setup.trackingState === 'RECONCILING' ? 'Confirming the first market prices…'
      : setup.trackingState === 'STALE' ? 'Trade tracking is delayed. Showing the last confirmed status.' : undefined;
  return <>
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold">{setup.direction === 'LONG' ? 'Long' : 'Short'}</span>
      <span className="setup-state">{setupLabels[setup.state]}</span>
    </div>
    {trackingNotice && <p role="status" className="text-sm text-muted-foreground">{trackingNotice}</p>}
    <dl className="setup-levels">
      {levels.map(([label, value, kind]) => <div key={label} className="setup-level-row" data-level={kind}>
        <dt><span className="setup-level-swatch" aria-hidden="true" />{label}</dt>
        <dd>{value}</dd>
      </div>)}
    </dl>
    {setup.state === 'WAITING' && setup.deadline && <p className="text-xs text-muted-foreground">Entry closes {readableDate(setup.deadline)}</p>}
    <details key={setup.id} open={showDetails || undefined} className="setup-disclosure setup-reader-details">
      <summary>Setup details <ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="setup-disclosure-content setup-reader-content">
        {setup.explanation && <section className="setup-reader-section">
          <h3>AI analysis</h3>
          <p>{setup.explanation.thesis}</p>
          <dl className="setup-reader-analysis">
            <div><dt>Market evidence</dt><dd>{setup.explanation.evidence}</dd></div>
            <div><dt>Entry conditions</dt><dd>{setup.explanation.entry}</dd></div>
            <div><dt>Invalidation</dt><dd>{setup.explanation.invalidation}</dd></div>
          </dl>
        </section>}
        {(setup.adminAnalysis || setup.invalidationNote) && <section className="setup-reader-section">
          <h3>Admin’s notes</h3>
          {setup.adminAnalysis && <p className="whitespace-pre-line">{setup.adminAnalysis}</p>}
          {setup.invalidationNote && <dl className="setup-reader-analysis">
            <div><dt>Invalidation note</dt><dd className="whitespace-pre-line">{setup.invalidationNote}</dd></div>
          </dl>}
        </section>}
        <section className="setup-reader-section">
          <h3>Trade context</h3>
          <dl className="setup-reader-facts">
            <div><dt>Market</dt><dd>{market.coin}/USDT · {marketVenue(market)}</dd></div>
            {setup.analysisInterval && <div><dt>Analysis timeframe</dt><dd>{setup.analysisInterval}</dd></div>}
            <div><dt>{setup.releasedAt === null ? 'Prepared' : 'Published'}</dt><dd>{readableDate(setup.publishedAt)}</dd></div>
            {setup.trackedThroughAt && <div><dt>Tracked through</dt><dd>{readableDate(setup.trackedThroughAt)}</dd></div>}
            <div><dt>Reference entry</dt><dd>{price(setup.reference)}</dd></div>
            <div><dt>Planned reward to risk</dt><dd>{ratio(setup.targetOne)} at TP1 · {ratio(setup.targetTwo)} at TP2</dd></div>
          </dl>
        </section>
        {setup.events.length > 0 && <section className="setup-reader-section">
          <h3>Tracking history</h3>
          <ol className="setup-reader-events">
            {setup.events.map(event => <li key={event.kind} data-outcome={event.kind}>
              <strong>{milestoneLabels[event.kind] ?? setupLabels[setup.state]}</strong>
              <span>{readableDate(event.time)}{event.price && ' · ' + price(event.price)}</span>
              {event.reason && <p>{event.reason}</p>}
            </li>)}
          </ol>
        </section>}
      </div>
    </details>
    {setup.closedAt && <Link to={performancePath} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--desk-purple)] hover:underline">View Performance <ArrowUpRight size={15} className="ms-1" aria-hidden="true" /></Link>}
  </>;
}
