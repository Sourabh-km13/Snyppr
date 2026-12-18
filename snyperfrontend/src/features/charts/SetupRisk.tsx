import { useState } from 'react';
import { formatPrice, type Interval } from './market';
import { rewardMultiple } from './setup-levels';
import { multiple, percent, type Setup } from './setup-api';

export function SetupRisk({ setup, precision, volatility, interval }: {
  setup: Setup; precision: number; volatility: number | null; interval: Interval;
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
        {([['stop', 'Price risk', 1, percent(risk / entry)], ['targetOne', 'TP1', first, multiple(first)], ['targetTwo', 'TP2', second, multiple(second)]] as const)
          .map(([level, label, value, display]) => <div key={level} data-level={level}>
            <dt>{label}</dt><dd><i aria-hidden="true" style={{ transform: 'scaleX(' + value / max + ')' }} /><strong>{display}</strong></dd>
          </div>)}
      </dl>
      <p>Break-even win rate <strong>TP1 {percent(1 / (1 + first))} · TP2 {percent(1 / (1 + second))}</strong></p>
      {volatility !== null && volatility > 0 && <p>Stop distance is {(risk / volatility).toLocaleString(undefined, { maximumSignificantDigits: 3 })}× the average true range of the last 14 closed {interval} candles.</p>}
    </div>
    <p className="ticket-caption">Full exit at one target or the stop, before fees, slippage and leverage.</p>
  </section>;
}
