import { memo } from 'react';
import { ArrowUpRight, Check, Clock3, Target, X } from 'lucide-react';
import { formatPrice, intervals, type Interval } from './market';
import { readableDate, type Setup } from './setup-api';
import type { LevelFocus } from './setup-levels';
import { SetupRisk } from './SetupRisk';

type Props = {
  setup: Setup; coin: string; precision: number; interval: Interval;
  context: { averageRange: number; structure: string } | null;
  selectedLevel?: LevelFocus; onSelectLevel: (level: LevelFocus) => void;
  selectInterval: (interval: Interval) => void;
};

const milestones = {
  PUBLISHED: { label: 'Setup published', Icon: Check },
  ENTRY: { label: 'Entry observed', Icon: Check },
  TP1: { label: 'First target reached', Icon: Target },
  TP2: { label: 'Final target reached', Icon: Target },
  STOP: { label: 'Stop-loss hit', Icon: X },
  EXPIRED: { label: 'Entry expired', Icon: Clock3 },
  CANCELLED: { label: 'Setup cancelled', Icon: X },
  MANUALLY_CLOSED: { label: 'Setup closed by admin', Icon: X },
};

function TradeJourney({ setup, precision }: { setup: Setup; precision: number }) {
  const events: Setup['events'] = [{ kind: 'PUBLISHED', time: setup.publishedAt }, ...setup.events];
  return <section className="ticket-section">
    <h3>Trade journey</h3>
    <ol className="ticket-journey">
      {events.map((event) => {
        const milestone = milestones[event.kind as keyof typeof milestones];
        const Icon = milestone?.Icon ?? Check;
        return <li key={event.kind + event.time}>
          <span className="ticket-milestone" aria-hidden="true"><Icon size={14} /></span>
          <div>
            <strong>{milestone?.label ?? 'Setup updated'}</strong>
            <time dateTime={event.time}>{readableDate(event.time)}</time>
            {event.reason && <p>{event.reason}</p>}
          </div>
          {event.price && <span className="ticket-event-price">{formatPrice(event.price, { precision })}</span>}
        </li>;
      })}
      {!setup.closedAt && <li className="ticket-journey-pending" aria-current="step">
        <span className="ticket-milestone" aria-hidden="true"><Clock3 size={14} /></span>
        <div><strong>{setup.state === 'WAITING' ? 'Waiting for entry' : 'Trade active'}</strong>
          {setup.trackingState === 'CURRENT' && <p>{setup.state === 'WAITING' ? 'A trade inside the zone starts the setup.' : 'Tracking the remaining targets and stop.'}</p>}
        </div>
      </li>}
    </ol>
    {setup.trackedThroughAt && <p className="ticket-caption">Tracked through <time dateTime={setup.trackedThroughAt}>{readableDate(setup.trackedThroughAt)}</time></p>}
  </section>;
}

export default memo(function SetupAnalysis({ setup, coin, precision, interval, context, selectedLevel, onSelectLevel, selectInterval }: Props) {
  const explanation = setup.explanation;
  if (!explanation) return null;
  const { hourly } = explanation;
  const trend = hourly?.trend;
  const analysisInterval = intervals.find(item => item === setup.analysisInterval);

  return <>
    <section className="ticket-section">
      <h3>Market evidence</h3>
      {hourly && <p className="ticket-caption">Hourly data through {readableDate(hourly.closedAt)}</p>}
      {trend && <div className="ticket-evidence">
        <p>{trend.interpretation}</p>
        <div className="ticket-evidence-levels">
          {(['ema20', 'ema50'] as const).map(key => <button type="button" key={key}
            aria-pressed={selectedLevel === key} onClick={() => onSelectLevel(key)}>
            {key === 'ema20' ? 'EMA 20' : 'EMA 50'}
            <strong>{formatPrice(trend[key], { precision })}</strong><ArrowUpRight size={14} aria-hidden="true" />
          </button>)}
        </div>
      </div>}
      {hourly?.volume && <p><strong>{hourly.volume.relative.toLocaleString(undefined, { maximumSignificantDigits: 3 })}× average volume.</strong> {hourly.volume.interpretation}</p>}
      {!trend && !hourly?.volume && <p>{explanation.evidence}</p>}
      {analysisInterval && (analysisInterval === interval ? <p className="ticket-caption">Analysis timeframe {analysisInterval}</p> :
        <button type="button" className="ticket-text-action" onClick={() => selectInterval(analysisInterval)}>Switch chart to {analysisInterval}</button>)}
      <dl className="ticket-conditions">
        <div><dt>Entry conditions</dt><dd>{explanation.entry}</dd></div>
        <div><dt>Invalidation</dt><dd>{explanation.invalidation}</dd>
          {setup.invalidationNote && <dd>{setup.invalidationNote}</dd>}</div>
      </dl>
      {setup.adminAnalysis && <details className="setup-disclosure"><summary>Analyst’s notes</summary>
        <p className="setup-disclosure-content whitespace-pre-line">{setup.adminAnalysis}</p></details>}
    </section>
    {context && <section className="ticket-section">
      <h3>Current market structure</h3>
      <p>{context.structure} on {interval} candles.</p>
      <p className="ticket-caption">Last seven closed candles compared with the previous seven.</p>
    </section>}
    <SetupRisk setup={setup} coin={coin} precision={precision} interval={interval} volatility={context?.averageRange ?? null} />
    <TradeJourney setup={setup} precision={precision} />
  </>;
});
