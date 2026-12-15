import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatPrice, type Interval, type Market } from './market';
import { multiple, percent, readableDate, setupLabels, setupPricePrecision, type Setup } from './setup-api';
import { entryGauge, rewardMultiple, type LevelFocus } from './setup-levels';

const SetupAnalysis = lazy(() => import('./SetupAnalysis'));

type Props = {
  setup: Setup; market: Market; quote?: number; interval: Interval;
  context: { averageRange: number; structure: string } | null;
  detailed: boolean; toggleDetails: () => void; levelsVisible: boolean; toggleLevels: () => void;
  selectedLevel?: LevelFocus; onSelectLevel: (level: LevelFocus) => void;
  selectInterval: (interval: Interval) => void;
};
const notices = {
  STALE: 'Tracking delayed', REVIEW: 'Tracking under review', RECONCILING: 'Reconciling prices',
  CURRENT: '', CLOSED: '',
};

export function SetupTicket({ setup, market, quote, interval, context, detailed, toggleDetails,
  levelsVisible, toggleLevels, selectedLevel, onSelectLevel, selectInterval }: Props) {
  const analysisId = useId();
  const [analysisOpened, setAnalysisOpened] = useState(detailed);
  useEffect(() => { if (detailed) setAnalysisOpened(true); }, [detailed]);
  const expand = useRef<HTMLButtonElement>(null);
  const requested = useRef(false);
  useLayoutEffect(() => {
    if (requested.current && detailed) expand.current?.scrollIntoView({ block: 'start' });
    requested.current = false;
  }, [detailed]);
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

  function levelProps(level: LevelFocus) {
    return {
      type: 'button' as const,
      'aria-pressed': selectedLevel === level,
      onClick: () => onSelectLevel(level),
    };
  }

  return <article className="setup-ticket" data-side={setup.direction}>
    <div className="ticket-heading">
      <h3>Trade setup</h3>
      <span role="status" className="ticket-status" data-awaiting={setup.state === 'WAITING'}>
        {setupLabels[setup.state]}
      </span>
    </div>
    <section className="ticket-entry">
      <button {...levelProps('entry')} className="ticket-entry-level">
        <span><span>Entry zone <small>USDT</small></span><span className="ticket-direction"><Arrow size={16} aria-hidden="true" />{setup.direction === 'LONG' ? 'Long' : 'Short'}</span></span>
        <strong className="ticket-figure">{entry}</strong>
      </button>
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
    <div className="ticket-levels">
      <div className="ticket-level-head" aria-hidden="true"><span>Level</span><span>Price</span><span>Move</span><span>R:R</span></div>
      {([['targetOne', 'TP1'], ['targetTwo', 'TP2'], ['stop', 'Stop']] as const).map(([key, label]) => {
        const value = setup[key];
        const ratio = key === 'stop' ? null : rewardMultiple(setup.reference, setup.stop, value);
        const movement = Math.abs(Number(value) - reference) / reference;
        return <button {...levelProps(key)} key={key} data-level={key === 'stop' ? 'stop' : 'target'}>
          <span><i aria-hidden="true" className="setup-level-swatch" />{label}</span>
          <strong>{price(value)}</strong>
          <span>{key === 'stop' ? '−' : '+'}{percent(movement)}</span>
          <span>{ratio === null ? '–' : multiple(ratio)}</span>
        </button>;
      })}
    </div>
    <div className="ticket-meta">
      <span className="ticket-reference">Reference entry <span>{price(reference)}</span></span>
      <button type="button" className="ticket-text-action" aria-pressed={levelsVisible} onClick={toggleLevels}>
        <ChartNoAxesCombined size={14} aria-hidden="true" /> Chart levels
      </button>
    </div>
    {setup.state === 'WAITING' && setup.deadline && <p className="ticket-trigger">Entry deadline {readableDate(setup.deadline)}</p>}
    <section className="ticket-thesis">
      <h3>Why this setup</h3>
      <p className={detailed ? undefined : 'line-clamp-3'}>{explanation.thesis}</p>
    </section>
    <button ref={expand} className="ticket-expand" type="button" aria-expanded={detailed} aria-controls={analysisId} onClick={() => {
      requested.current = true;
      toggleDetails();
    }}>
      {detailed ? 'Hide detailed analysis' : 'View detailed analysis'}<ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={analysisId} className="ticket-analysis" hidden={!detailed}>
      {(detailed || analysisOpened) && <Suspense fallback={<p className="ticket-caption" role="status">Loading analysis…</p>}>
        <SetupAnalysis setup={setup} coin={market.coin} precision={precision} interval={interval} context={context}
          selectedLevel={selectedLevel} onSelectLevel={onSelectLevel} selectInterval={selectInterval} />
      </Suspense>}
    </div>
    {setup.closedAt && <Link className="inline-flex min-h-11 items-center" to="/performance">View performance <ArrowUpRight size={16} /></Link>}
  </article>;
}
