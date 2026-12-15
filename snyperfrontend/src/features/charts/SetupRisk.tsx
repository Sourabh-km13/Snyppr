import { useState } from 'react';
import { formatPrice, type Interval } from './market';
import { positionEstimate, rewardMultiple } from './setup-levels';
import { multiple, percent, type Setup } from './setup-api';

function Calculator({ entry, stop, coin }: { entry: number; stop: number; coin: string }) {
  const [budget, setBudget] = useState('');
  const [rate, setRate] = useState('');
  const estimate = budget.trim() && rate.trim() ? positionEstimate(entry, stop, Number(budget), Number(rate)) : null;
  const format = (value: number) => value.toLocaleString(undefined, { maximumSignificantDigits: 6 });
  return <details className="setup-disclosure">
    <summary>Position size &amp; fees</summary>
    <div className="setup-disclosure-content grid gap-3">
      <label className="setup-form-field">Risk budget (USDT)
        <input name="budget" type="number" inputMode="decimal" min="0" step="any" autoComplete="off"
          value={budget} onChange={event => setBudget(event.target.value)} />
      </label>
      <label className="setup-form-field">Fee per side (%)
        <input name="fee" type="number" inputMode="decimal" min="0" step="any" autoComplete="off"
          value={rate} onChange={event => setRate(event.target.value)} />
      </label>
      <output aria-live="polite">{estimate ? <>
        <strong className="ticket-figure">{format(estimate.quantity)} {coin}</strong>
        Estimated entry and stop fees of {format(estimate.fees)} USDT included in risk.
      </> : budget && rate ? 'Enter a positive budget and a fee from 0 to under 100%.' : 'Enter both values to estimate size at the selected entry.'}</output>
    </div>
  </details>;
}

export function SetupRisk({ setup, precision, coin, volatility, interval }: {
  setup: Setup; precision: number; coin: string; volatility: number | null; interval: Interval;
}) {
  const [choice, setChoice] = useState(0);
  const low = Number(setup.entryLow);
  const high = Number(setup.entryHigh);
  const long = setup.direction === 'LONG';
  const entries = [long ? low : high, (low + high) / 2, long ? high : low];
  const entry = entries[choice]!;
  const risk = Math.abs(entry - Number(setup.stop));
  const first = rewardMultiple(String(entry), setup.stop, setup.targetOne);
  const second = rewardMultiple(String(entry), setup.stop, setup.targetTwo);
  if (first === null || second === null) return null;
  const max = Math.max(1, first, second);
  return <section className="ticket-section">
    <h3>Risk &amp; reward</h3>
    {high > low && <div className="ticket-options" role="group" aria-label="Compare entry prices">
      {['Best', 'Midpoint', 'Worst'].map((label, index) =>
        <button key={label} type="button" aria-pressed={index === choice} onClick={() => setChoice(index)}>{label}</button>)}
    </div>}
    <div aria-live="polite" className="ticket-profile">
      <p className="ticket-risk-entry">Entry price <strong className="ticket-figure">{formatPrice(entry, { precision: precision + (choice === 1 && !Number.isInteger(entry * 10 ** precision) ? 1 : 0) })}</strong></p>
      <dl className="ticket-risk-bars">
        {([['Price risk', 1, percent(risk / entry)], ['TP1', first, multiple(first)], ['TP2', second, multiple(second)]] as const)
          .map(([label, value, display]) => <div key={label}>
            <dt>{label}</dt><dd><i aria-hidden="true" style={{ transform: 'scaleX(' + value / max + ')' }} /><strong>{display}</strong></dd>
          </div>)}
      </dl>
      <p>Break-even win rate <strong>TP1 {percent(1 / (1 + first))} · TP2 {percent(1 / (1 + second))}</strong></p>
      {volatility !== null && volatility > 0 && <p>Stop distance is {(risk / volatility).toLocaleString(undefined, { maximumSignificantDigits: 3 })}× the average true range of the last 14 closed {interval} candles.</p>}
    </div>
    <p className="ticket-caption">Full exit at one target or the stop, before fees, slippage and leverage.</p>
    <Calculator entry={entry} stop={Number(setup.stop)} coin={coin} />
  </section>;
}
