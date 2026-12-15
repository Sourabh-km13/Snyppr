import { memo } from 'react';
import { formatPrice, intervals, type Interval } from './market';
import { readableDate, type Setup } from './setup-api';
import { SetupRisk } from './SetupRisk';

type Props = {
  setup: Setup; precision: number; interval: Interval;
  context: { averageRange: number; structure: string } | null;
  selectInterval: (interval: Interval) => void;
};

export default memo(function SetupAnalysis({ setup, precision, interval, context, selectInterval }: Props) {
  const explanation = setup.explanation;
  if (!explanation) return null;
  const { hourly } = explanation;
  const trend = hourly?.trend;
  const analysisInterval = intervals.find(item => item === setup.analysisInterval);

  return <>
    <section className="ticket-section">
      <h3>What supports the setup</h3>
      {explanation.analysis && <p>{explanation.analysis}</p>}
      {hourly && <p className="ticket-caption">Hourly data through {readableDate(hourly.closedAt)}</p>}
      {trend && <div className="ticket-evidence">
        <p>{trend.interpretation}</p>
        <dl className="ticket-evidence-levels">
          {(['ema20', 'ema50'] as const).map(key => <div key={key}>
            <dt>{key === 'ema20' ? 'EMA 20' : 'EMA 50'}</dt>
            <dd className="ticket-figure">{formatPrice(trend[key], { precision })}</dd>
          </div>)}
        </dl>
      </div>}
      {hourly?.volume && <p><strong>{hourly.volume.relative.toLocaleString(undefined, { maximumSignificantDigits: 3 })}× average volume.</strong> {hourly.volume.interpretation}</p>}
      {!trend && !hourly?.volume && <p>{explanation.evidence}</p>}
      {analysisInterval && (analysisInterval === interval ? <p className="ticket-caption">Analysis timeframe {analysisInterval}</p> :
        <button type="button" className="ticket-text-action" onClick={() => selectInterval(analysisInterval)}>Switch chart to {analysisInterval}</button>)}
    </section>
    <section className="ticket-section">
      <h3>Entry &amp; invalidation</h3>
      <dl className="ticket-conditions">
        <div><dt>Entry trigger</dt><dd>{explanation.entry}</dd></div>
        <div><dt>Stop condition</dt><dd>{explanation.invalidation}</dd></div>
      </dl>
    </section>
    {context && <section className="ticket-section">
      <h3>Current market structure</h3>
      <p>{context.structure} on {interval} candles.</p>
      <p className="ticket-caption">Last seven closed candles compared with the previous seven.</p>
    </section>}
    <SetupRisk setup={setup} precision={precision} interval={interval} volatility={context?.averageRange ?? null} />
  </>;
});
