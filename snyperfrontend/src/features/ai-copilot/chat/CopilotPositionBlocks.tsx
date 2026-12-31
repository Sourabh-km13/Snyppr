import { useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, CircleHelp, Minus } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '../../../components/workspace-ui/button';
import { useReducedMotion } from '../../../hooks/use-reduced-motion';
import { motionTransitions } from '../../../lib/motion/variants';
import { CoinMark } from '../../charts/InstrumentControls';
import { findMarket } from '../../charts/market-domain';
import { ReplyDetailLabel } from './CopilotAnalysisFigures';
import { formatCopilotNumber } from './copilot-display';
import type { PositionReplyBlock } from './copilot-reply';
import './copilot-position-blocks.css';

type PositionBlock<Kind extends PositionReplyBlock['kind']> = Extract<PositionReplyBlock, { kind: Kind }>;
type Currency = PositionBlock<'position_pnl'>['currency'];

const timestamp = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const priceChange = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const moneyFormats = {
  USD: new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 }),
  INR: new Intl.NumberFormat(undefined, { style: 'currency', currency: 'INR', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 }),
};
const instrumentLabels = { spot: 'Spot', margin: 'Margin', futures: 'Futures' };
const movementLabels = { favourable: 'Favourable move', unfavourable: 'Unfavourable move', flat: 'At entry price' };
const exitPresets = [25, 50, 75];

function money(value: number, currency: Currency, signed = false) {
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  const amount = Math.abs(value);
  if (currency === 'USDT') return `${sign}${formatCopilotNumber(amount)}\u00a0USDT`;
  if (amount > 0 && amount < 0.01) {
    const parts = moneyFormats[currency].formatToParts(amount);
    const symbol = parts.find(part => part.type === 'currency')?.value ?? currency;
    return `${sign}${symbol}${formatCopilotNumber(amount)}`;
  }
  return sign + moneyFormats[currency].format(amount);
}

function assetAmount(value: number, asset: string) {
  return `${formatCopilotNumber(value, { digits: 6 })}\u00a0${asset}`;
}

function outcome(value: number) {
  return value > 0 ? 'gain' : value < 0 ? 'loss' : 'flat';
}

function PositionPrice({ value, currency, digits, fallback }: { value?: number; currency?: 'USD' | 'USDT'; digits?: number; fallback: string }) {
  if (value === undefined) return <span className="copilot-position-unavailable">{fallback}</span>;
  return <><span translate="no">{currency === 'USD' && '$'}{formatCopilotNumber(value, { digits })}</span>
    {currency === 'USDT' && <small translate="no">USDT</small>}</>;
}

function EntryComparison({ entry, current, movement }: {
  entry: number; current: number; movement: PositionBlock<'position_insight'>['movement'];
}) {
  const lowest = Math.min(entry, current);
  const highest = Math.max(entry, current);
  const span = Math.max(highest - lowest, highest * 0.08);
  const center = lowest + (highest - lowest) / 2;
  const location = (value: number) => 50 + ((value - center) / span) * 84;
  const entryPoint = location(entry);
  const currentPoint = location(current);
  const DifferenceIcon = current === entry ? Minus : current > entry ? ArrowUp : ArrowDown;

  return <div className="copilot-position-comparison" data-movement={movement}>
    <div className="copilot-position-price-scale" aria-hidden="true" dir="ltr" style={{
      '--entry-point': `${entryPoint}%`, '--current-point': `${currentPoint}%`,
      '--segment-start': `${Math.min(entryPoint, currentPoint)}%`, '--segment-length': `${Math.abs(entryPoint - currentPoint)}%`,
    } as CSSProperties}>
      <span className="copilot-position-price-segment" />
      <span className="copilot-position-point" data-point="entry" />
      <span className="copilot-position-point" data-point="current" />
    </div>
    <p className="copilot-position-move">
      <DifferenceIcon aria-hidden="true" />
      <strong>{movement ? movementLabels[movement] : current === entry ? 'At entry price' : 'Price movement'}</strong>
      <span>{priceChange.format((current - entry) / entry)} from entry</span>
    </p>
  </div>;
}

function PositionInsight({ block, headingId }: { block: PositionBlock<'position_insight'>; headingId: string }) {
  const market = findMarket(`${block.asset}/USDT`);
  const reference = block.reference;
  const referenceIsLower = Boolean(reference && block.entry !== undefined && reference.price < block.entry);
  const spread = reference && block.entry !== undefined ? Math.abs(reference.price - block.entry) : 0;
  const digits = spread > 0 ? Math.min(8, Math.max(market?.precision ?? 2, Math.ceil(-Math.log10(spread)))) : market?.precision;
  const details = [
    block.quantity === undefined ? null : ['Position size', assetAmount(block.quantity, block.asset)],
    block.leverage === undefined ? null : ['Leverage', `${formatCopilotNumber(block.leverage)}×`],
    block.stop === undefined ? null : ['Reported stop', block.entryCurrency === 'USD'
      ? `$${formatCopilotNumber(block.stop, { digits: market?.precision })}`
      : `${formatCopilotNumber(block.stop, { digits: market?.precision })}\u00a0USDT`],
  ];

  return <>
    <header className="copilot-position-header">
      <div className="copilot-position-identity">
        {market && <CoinMark market={market} />}
        <div>
          <h3 id={headingId}>{block.title}</h3>
          <p translate="no">{block.asset}</p>
        </div>
      </div>
      {(block.direction || block.instrument) && <div className="copilot-position-tags">
        {block.direction && <span>{block.direction === 'short' ? 'Short' : 'Long'}</span>}
        {block.instrument && <span>{instrumentLabels[block.instrument]}</span>}
      </div>}
    </header>
    <div className="copilot-position-prices">
      <dl className="copilot-position-quote" data-reference-lower={referenceIsLower}>
        <div className="copilot-position-entry"><dt><span className="copilot-position-key" data-point="entry" aria-hidden="true" />Entry price</dt>
          <dd><PositionPrice value={block.entry} currency={block.entryCurrency} digits={digits} fallback="Unreported" /></dd></div>
        <div className="copilot-position-reference"><dt><span className="copilot-position-key" data-point="current" aria-hidden="true" />Current price</dt>
          <dd><PositionPrice value={reference?.price} currency="USDT" digits={digits} fallback="Unavailable" /></dd></div>
      </dl>
      {block.entry !== undefined && reference && <EntryComparison entry={block.entry} current={reference.price} movement={block.movement} />}
    </div>
    {reference && <p className="copilot-position-source">
      <span>{reference.source}</span><time dateTime={reference.asOf}>{timestamp.format(new Date(reference.asOf))}</time>
    </p>}
    {details.some(Boolean) && <dl className="copilot-position-facts">
      {details.map(item => item && <div key={item[0]}><dt>{item[0]}</dt><dd>{item[1]}</dd></div>)}
    </dl>}
    {(Boolean(block.missing?.length) || block.note) && <div className="copilot-position-note">
      {Boolean(block.missing?.length) && <CircleHelp aria-hidden="true" />}
      <div>
        {Boolean(block.missing?.length) && <p><strong>To confirm</strong> · {block.missing?.join(' · ')}</p>}
        {block.note && <p>{block.note}</p>}
      </div>
    </div>}
  </>;
}

function PositionPnl({ block }: { block: PositionBlock<'position_pnl'> }) {
  const amount = block.net ?? block.gross;
  const display = (value: number, signed = false) => money(value, block.currency, signed);
  const result = outcome(amount);
  return <>
    <div className="copilot-position-pnl-total">
      <div>
        <p>{block.net === undefined ? 'Before fees' : 'After reported fees'}</p>
        <strong data-outcome={result} translate="no">{display(amount, true)}</strong>
      </div>
      <span className="copilot-position-state" data-outcome={block.conditional ? undefined : result} data-conditional={block.conditional}>
        {block.conditional ? 'Conditional estimate' : result === 'flat' ? 'Flat estimate' : result === 'gain' ? 'Estimated gain' : 'Estimated loss'}
      </span>
    </div>
    <dl className="copilot-position-statement">
      {block.reference && <div><dt>{block.reference.source}</dt><dd>{money(block.reference.price, 'USDT')}</dd></div>}
      <div><dt>Position size</dt><dd>{assetAmount(block.quantity, block.asset)}</dd></div>
      <div><dt>Price difference per {block.asset}</dt><dd>{display(block.perUnit, true)}</dd></div>
      {block.net !== undefined && <div><dt>Gross profit or loss</dt><dd>{display(block.gross, true)}</dd></div>}
      <div><dt>Reported fees</dt><dd>{block.fees === undefined ? 'Unavailable' : display(-block.fees)}</dd></div>
      {block.rate !== undefined && <div><dt>Reported exchange rate</dt><dd>{money(block.rate, 'INR')} per USD</dd></div>}
    </dl>
    {block.reference && <p className="copilot-position-source">Price checked <time dateTime={block.reference.asOf}>
      {timestamp.format(new Date(block.reference.asOf))}
    </time></p>}
    {block.assumptions.length > 0 && <details className="copilot-position-disclosure">
      <ReplyDetailLabel>How this estimate works</ReplyDetailLabel>
      <ul>{block.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul>
    </details>}
  </>;
}

function PositionManagement({ block }: { block: PositionBlock<'position_management'> }) {
  return <>
    <ul className="copilot-position-scenarios">
      {block.scenarios.map((scenario, index) => <li key={index}>
        <div><strong>{scenario.label}</strong><p>{scenario.detail}</p></div>
        <div className="copilot-position-scenario-exposure">
          <span><strong>{percent.format(scenario.exposure / 100)}</strong> open</span>
          <span aria-hidden="true" className="copilot-position-scenario-rail">
            <span style={{ transform: `scaleX(${scenario.exposure / 100})` }} />
          </span>
        </div>
      </li>)}
    </ul>
    {block.note && <p className="copilot-position-support">{block.note}</p>}
  </>;
}

function PartialExit({ block }: { block: PositionBlock<'partial_exit'> }) {
  const reducedMotion = useReducedMotion();
  const [share, setShare] = useState(block.initialPercent ?? 50);
  const [draft, setDraft] = useState(String(block.initialPercent ?? 50));
  const [error, setError] = useState('');
  const [animate, setAnimate] = useState(false);
  const fieldId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const closing = share / 100;
  const remaining = (100 - share) / 100;
  const estimated = block.net ?? block.gross;

  function apply(value: number, pointer: boolean) {
    setAnimate(pointer);
    setShare(value);
    setDraft(String(value));
    setError('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = draft.trim().replace(',', '.');
    if (!/^\d{1,3}(?:\.\d{1,2})?$/u.test(value) || Number(value) > 100) {
      setError('Enter a percentage from 0 to 100 with up to two decimal places.');
      fieldRef.current?.focus();
      return;
    }
    apply(Number(value), false);
  }

  return <>
    <form className="copilot-partial-form" onSubmit={submit} noValidate>
      <fieldset>
        <legend>How much would you close?</legend>
        <div className="copilot-partial-presets">
          {exitPresets.map(value => <Button key={value} type="button" variant="outline" aria-pressed={share === value}
            aria-label={`Close ${percent.format(value / 100)}`} onClick={event => apply(value, event.detail > 0)}>{percent.format(value / 100)}</Button>)}
        </div>
      </fieldset>
      <div className="copilot-partial-custom">
        <label htmlFor={fieldId}>Custom percentage</label>
        <div>
          <input ref={fieldRef} id={fieldId} name="partial-exit-percent" type="text" inputMode="decimal" autoComplete="off" maxLength={12}
            value={draft} onChange={event => { setDraft(event.currentTarget.value); if (error) setError(''); }}
            aria-invalid={Boolean(error)} aria-describedby={error ? `${fieldId}-error` : undefined} />
          <span aria-hidden="true">%</span>
          <Button variant="secondary" type="submit">Apply</Button>
        </div>
        {error && <p id={`${fieldId}-error`} className="copilot-partial-error" aria-live="polite">{error}</p>}
      </div>
    </form>
    <div className="copilot-partial-result" aria-live="polite" aria-atomic="true">
      <dl className="copilot-partial-balances">
        <div><dt>Portion closed</dt><dd>{percent.format(closing)}
          {block.quantity !== undefined && <small>{assetAmount(block.quantity * closing, block.asset)}</small>}</dd></div>
        <div><dt>Remaining position</dt><dd>{percent.format(remaining)}
          {block.quantity !== undefined && <small>{assetAmount(block.quantity * remaining, block.asset)}</small>}</dd></div>
      </dl>
      <div className="copilot-partial-rail" aria-hidden="true">
        <motion.span initial={false} animate={{ transform: `scaleX(${closing})` }}
          transition={animate && !reducedMotion ? motionTransitions.enter : motionTransitions.immediate} />
      </div>
      {(estimated !== undefined || block.sensitivity !== undefined) && <dl className="copilot-position-statement copilot-partial-effects">
        {estimated !== undefined && <div><dt>{block.net === undefined ? 'Closed portion before fees' : 'Estimated result on closed portion'}</dt>
          <dd>{money(estimated * closing, block.currency, true)}</dd></div>}
        {block.sensitivity !== undefined && <div><dt>Remaining result for a {block.quoteCurrency === 'USD' ? '$1' : '1 USDT'} price rise</dt>
          <dd>{money(block.sensitivity * remaining, block.quoteCurrency ?? 'USDT', true)}</dd></div>}
      </dl>}
    </div>
    <p className="copilot-position-support">{block.note ?? 'Practice scenario. The remaining amount keeps moving with the market.'}</p>
  </>;
}

function MarketContext({ block }: { block: PositionBlock<'position_market'> }) {
  const technical = block.items.filter(item => item.detail);
  return <>
    <p className="copilot-position-source">
      <span>{block.timeframe} closed candles</span><time dateTime={block.asOf}>{timestamp.format(new Date(block.asOf))}</time>
    </p>
    <dl className="copilot-position-market-findings">
      {block.items.map((item, index) => <div key={index}><dt>{item.label}</dt><dd>{item.meaning}</dd></div>)}
    </dl>
    {technical.length > 0 && <details className="copilot-position-disclosure">
      <ReplyDetailLabel>View technical details</ReplyDetailLabel>
      <dl>{technical.map((item, index) => <div key={index}><dt>{item.label}</dt><dd>{item.detail}</dd></div>)}</dl>
    </details>}
  </>;
}

function TradeReview({ block }: { block: PositionBlock<'trade_review'> }) {
  return <ol className="copilot-position-review">
    {block.items.map((item, index) => <li key={index}>
      {index === block.items.length - 1 && <ArrowRight aria-hidden="true" />}
      <div><strong>{item.label}</strong>{item.value && <strong className="copilot-position-review-value">{item.value}</strong>}</div>
      <p>{item.detail}</p>
    </li>)}
  </ol>;
}

function PositionBlockContent({ block, headingId }: { block: PositionReplyBlock; headingId: string }) {
  switch (block.kind) {
    case 'position_insight': return <PositionInsight block={block} headingId={headingId} />;
    case 'position_pnl': return <PositionPnl block={block} />;
    case 'position_management': return <PositionManagement block={block} />;
    case 'partial_exit': return <PartialExit block={block} />;
    case 'position_market': return <MarketContext block={block} />;
    case 'trade_review': return <TradeReview block={block} />;
  }
}

export function CopilotPositionBlock({ block }: { block: PositionReplyBlock }) {
  const headingId = useId();
  return <section className="copilot-reply-block copilot-position-block" data-kind={block.kind} aria-labelledby={headingId}>
    {block.kind !== 'position_insight' && <h3 id={headingId}>{block.title}</h3>}
    <PositionBlockContent block={block} headingId={headingId} />
  </section>;
}
