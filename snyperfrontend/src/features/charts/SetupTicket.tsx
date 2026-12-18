import { lazy, Suspense, useEffect, useId, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatPrice, type Interval, type Market } from './market';
import { multiple, percent, readableDate, setupLabels, setupPricePrecision, type Setup } from './setup-api';
import { entryGauge, rewardMultiple } from './setup-levels';
import { SetupSkeleton } from './ChartLoading';

const SetupAnalysis = lazy(() => import('./SetupAnalysis'));
const TradeJourney = lazy(() => import('./TradeJourney'));

type Props = {
  setup: Setup; market: Market; quote?: number; interval: Interval;
  context: { averageRange: number; structure: string } | null;
  detailed: boolean; toggleDetails: () => void;
  journey?: boolean; toggleJourney?: () => void;
  selectInterval: (interval: Interval) => void;
};
const notices = {
  STALE: 'Tracking delayed', REVIEW: 'Tracking under review', RECONCILING: 'Reconciling prices',
  CURRENT: '', CLOSED: '',
};

export function SetupTicket({ setup, market, quote, interval, context, detailed, toggleDetails,
  selectInterval, journey, toggleJourney }: Props) {
  const analysisId = useId();
  const journeyId = useId();
  const [analysisOpened, setAnalysisOpened] = useState(detailed);
  useEffect(() => { if (detailed) setAnalysisOpened(true); }, [detailed]);
  const explanation = setup.explanation;
  if (!explanation) return null;
  const precision = setupPricePrecision(setup.tickSize, market.precision);
  const price = (value: number | string) => formatPrice(value, { precision });
  const Arrow = setup.direction === 'LONG' ? ArrowUpRight : ArrowDownRight;
  const reference = Number(setup.reference);
  const gauge = setup.state === 'WAITING' ? entryGauge(setup, quote) : null;
  const notice = notices[setup.trackingState];
  const range = Number(setup.entryLow) !== Number(setup.entryHigh);
  const entryPrice = (value: string) => Number(value).toLocaleString(undefined, { maximumFractionDigits: precision });
  const entry = entryPrice(setup.entryLow) + (range ? ' – ' + entryPrice(setup.entryHigh) : '');
  const observedEntry = setup.events.find(event => event.kind === 'ENTRY')?.price;
  const journeyAvailable = Boolean(setup.releasedAt && !setup.closedAt && toggleJourney);

  return <article className="setup-ticket" data-side={setup.direction}>
    <div className="ticket-heading">
      <h3>Trade setup</h3>
      <span role="status" className="ticket-status" data-awaiting={setup.state === 'WAITING'}>
        {setupLabels[setup.state]}
      </span>
    </div>
    <section className="ticket-entry" data-level="entry">
      <div className="ticket-entry-level">
        <span><span>Entry zone <small>USDT</small></span><span className="ticket-direction"><Arrow size={18} aria-hidden="true" />{setup.direction === 'LONG' ? 'Long' : 'Short'}</span></span>
        <strong className="ticket-figure">{entry}</strong>
      </div>
      {gauge ? <>
        <span className="ticket-distance">Distance from entry
          <b>{gauge.distance === 0 ? 'In zone' : percent(Math.abs(gauge.distance)) + (gauge.distance > 0 ? ' above' : ' below')}</b>
        </span>
        <span aria-hidden="true" className="entry-gauge">
          <span style={{ left: gauge.start + '%', width: gauge.width + '%' }} />
          <i style={{ left: gauge.marker + '%' }} />
        </span>
      </> : setup.state === 'WAITING' && <span>Waiting for live price…</span>}
    </section>
    {notice && <p role="status" className="ticket-warning">{notice}{setup.trackedThroughAt && ' · As of ' + readableDate(setup.trackedThroughAt)}</p>}
    <table className="ticket-levels">
      <caption className="sr-only">Trade targets and stop-loss in USDT</caption>
      <colgroup><col /><col /><col /><col /></colgroup>
      <thead><tr>
        <th scope="col">Level</th><th scope="col">Price</th><th scope="col">Move</th><th scope="col"><abbr title="Risk to reward">R:R</abbr></th>
      </tr></thead>
      <tbody>
        {([['targetOne', 'TP1'], ['targetTwo', 'TP2'], ['stop', 'Stop']] as const).map(([key, label]) => {
          const value = setup[key];
          const ratio = key === 'stop' ? null : rewardMultiple(setup.reference, setup.stop, value);
          const movement = Math.abs(Number(value) - reference) / reference;
          return <tr key={key} data-level={key}>
            <th scope="row"><span><i aria-hidden="true" className="setup-level-swatch" />{label}</span></th>
            <td className="ticket-level-price">{price(value)}</td>
            <td>{key === 'stop' ? '−' : '+'}{percent(movement)}</td>
            <td>{ratio === null ? '–' : multiple(ratio)}</td>
          </tr>;
        })}
      </tbody>
    </table>
    <div className="ticket-meta">
      {observedEntry && <span className="ticket-reference">Observed entry <span>{price(observedEntry)}</span></span>}
      <span className="ticket-reference">Reference entry <span>{price(reference)}</span></span>
      {setup.state === 'WAITING' && setup.deadline && <span className="ticket-trigger">Entry deadline <time dateTime={setup.deadline}>{readableDate(setup.deadline)}</time></span>}
    </div>
    <section className="ticket-thesis">
      <h3>AI analysis</h3>
      <p>{explanation.thesis}</p>
    </section>
    <button className="ticket-expand" type="button" aria-expanded={detailed} aria-controls={analysisId} onClick={toggleDetails}>
      {detailed ? 'Hide detailed analysis' : 'View detailed analysis'}<ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={analysisId} className="ticket-analysis" hidden={!detailed}>
      {(detailed || analysisOpened) && <Suspense fallback={<SetupSkeleton label="Loading analysis…" />}>
        <SetupAnalysis setup={setup} precision={precision} interval={interval} context={context}
          selectInterval={selectInterval} />
      </Suspense>}
    </div>
    {journeyAvailable && <>
      <button type="button" className="ticket-expand ticket-journey-toggle" aria-expanded={!!journey} aria-controls={journeyId} onClick={toggleJourney}>
        Trade journey <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={journeyId} hidden={!journey}>
        {journey && <Suspense fallback={<SetupSkeleton label="Loading trade journey…" />}>
          <TradeJourney setup={setup} precision={precision} />
        </Suspense>}
      </div>
    </>}
    {setup.closedAt && <Link className="inline-flex min-h-11 items-center" to="/performance">View performance <ArrowUpRight size={16} /></Link>}
  </article>;
}
