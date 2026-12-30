import { ArrowDownRight, ArrowUpRight, ChevronDown, Minus } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { ReplyBlock } from './copilot-reply';
import { displayPriceChange, exposureShares, formatCopilotMetric, formatCopilotNumber, formatExactCopilotNumber, marketDisplayCopy } from './copilot-display';

const time = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

const figureCopy = {
  en: { last: 'Latest Closing Price', period: 'Change in this window', history: 'View Closing Prices', entry: 'Entry Price', market: 'Market Reference',
    since: 'Price difference before fees', exact: 'View Exact Prices', up: 'Up', down: 'Down', flat: 'No change' },
  hi: { last: 'आखिरी बंद भाव', period: 'इस अवधि में बदलाव', history: 'बंद भाव देखें', entry: 'आपकी एंट्री', market: 'बाज़ार भाव',
    since: 'फीस से पहले भाव का अंतर', exact: 'सटीक भाव देखें', up: 'ऊपर', down: 'नीचे', flat: 'भाव वही है' },
};
const sequenceLabels: Record<string, string> = {
  'Becha hua hissa': 'Closed Portion', 'Bacha hua hissa': 'Remaining Position',
  'Exit par profit': 'Gain at Exit', 'Exit ke baad': 'Move After Exit',
  'Trade se pehle': 'Before the Trade', 'Darr lage toh': 'When You Feel Pressure', 'Trade ke baad': 'After the Trade',
};

function figureMove(change: number, language: keyof typeof figureCopy) {
  if (language === 'en') return displayPriceChange(change);
  const copy = figureCopy[language];
  return change === 0 ? copy.flat : `${formatCopilotNumber(Math.abs(change * 100))}% ${change > 0 ? copy.up : copy.down}`;
}

export function ReplyDetailLabel({ children }: { children: ReactNode }) {
  return <summary><span>{children}</span><ChevronDown aria-hidden="true" /></summary>;
}

export function PriceHistory({ block, digits }: { block: Extract<ReplyBlock, { kind: 'price_history' }>; digits?: number }) {
  const language = block.language === 'hi' ? 'hi' : 'en';
  const copy = figureCopy[language];
  const first = block.points[0]!;
  const last = block.points.at(-1)!;
  const low = Math.min(...block.points.map(point => point.price));
  const high = Math.max(...block.points.map(point => point.price));
  const span = high - low;
  const move = last.price / first.price - 1;
  const MoveIcon = move > 0 ? ArrowUpRight : move < 0 ? ArrowDownRight : Minus;
  const price = (value: number) => formatCopilotNumber(value, { digits });
  const coordinates = block.points.map(point => {
    const x = 4 + (Date.parse(point.at) - Date.parse(first.at)) / (Date.parse(last.at) - Date.parse(first.at)) * 392;
    const y = span ? 8 + (high - point.price) / span * 70 : 43;
    return [x, y] as const;
  });
  const [endX, endY] = coordinates.at(-1)!;
  const trace = coordinates.map(point => point.join(',')).join(' ');
  return <figure data-picture className="copilot-data-picture" aria-label={block.title} lang={language}
    data-movement={move > 0 ? 'up' : move < 0 ? 'down' : 'flat'}>
    <figcaption className="copilot-figure-caption">
      <div><span className="copilot-figure-label">{copy.last} · {block.timeframe}</span><span className="copilot-figure-number">{price(last.price)} <small>{block.currency}</small></span></div>
      <div className="copilot-figure-window-move">
        <span className="copilot-figure-label">{copy.period}</span>
        <span className="copilot-figure-change"><MoveIcon aria-hidden="true" /> {figureMove(move, language)}</span>
      </div>
    </figcaption>
    <div className="copilot-price-path">
      <svg viewBox="0 0 400 86" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className="copilot-price-guide" d="M 4 8 H 396 M 4 43 H 396 M 4 78 H 396" vectorEffect="non-scaling-stroke" />
        {span > 0 && <polygon className="copilot-price-area" points={`4,78 ${trace} 396,78`} />}
        <path className="copilot-price-last-guide" d={`M ${endX} ${endY} V 78`} vectorEffect="non-scaling-stroke" />
        <polyline points={trace} vectorEffect="non-scaling-stroke" />
        <circle cx={endX} cy={endY} r="2.5" />
      </svg>
      <div className="copilot-price-bounds"><span>{price(high)}</span>{low < high && <span>{price(low)}</span>}</div>
    </div>
    <div className="copilot-figure-window"><time dateTime={first.at}>{time.format(new Date(first.at))} UTC</time>
      <time dateTime={last.at}>{time.format(new Date(last.at))} UTC</time></div>
    <details className="copilot-figure-details">
      <ReplyDetailLabel>{copy.history}</ReplyDetailLabel>
      <table className="copilot-reply-metrics">
        <caption>{marketDisplayCopy(block.source)} · {block.timeframe} prices at close</caption>
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Price ({block.currency})</th></tr></thead>
        <tbody>{block.points.map(point => <tr key={point.at}><th scope="row"><time dateTime={point.at}>{time.format(new Date(point.at))}</time></th>
          <td>{formatExactCopilotNumber(point.price)}</td></tr>)}</tbody>
      </table>
    </details>
  </figure>;
}

export function PriceComparison({ block, digits, pair }: { block: Extract<ReplyBlock, { kind: 'price_comparison' }>; digits?: number; pair?: string }) {
  const language = block.language === 'hi' ? 'hi' : 'en';
  const copy = figureCopy[language];
  const movement = block.reference / block.entry - 1;
  const min = Math.min(block.entry * .98, block.reference);
  const max = Math.max(block.entry * 1.02, block.reference);
  const point = (value: number) => 5 + (value - min) / (max - min) * 90;
  const entry = point(block.entry);
  const reference = point(block.reference);
  const price = (value: number) => formatCopilotNumber(value, { digits });
  return <figure data-picture className="copilot-data-picture" aria-label={block.title} lang={language}>
    <div className="copilot-position-measurement">
      <dl className="copilot-price-endpoints">
        <div><dt><i aria-hidden="true" /> {copy.entry}</dt><dd>{price(block.entry)} <small>{block.currency}</small></dd></div>
        <div><dt><i aria-hidden="true" /> {copy.market}</dt><dd>{price(block.reference)} <small>{block.currency}</small></dd></div>
      </dl>
      <div className="copilot-price-rail" aria-hidden="true">
        <span style={{ insetInlineStart: `${Math.min(entry, reference)}%`, inlineSize: `${Math.abs(entry - reference)}%` }} />
        <i style={{ insetInlineStart: `${entry}%` }} />
        <i style={{ insetInlineStart: `${reference}%` }} />
      </div>
    </div>
    <p className="copilot-position-caption">
      <strong>{figureMove(movement, language)}</strong>
      <span>{copy.since}</span>
    </p>
    <p className="copilot-figure-window"><span>{pair && <>{pair} · </>}{marketDisplayCopy(block.source)}</span><time dateTime={block.asOf}>{time.format(new Date(block.asOf))} UTC</time></p>
    <details className="copilot-figure-details">
      <ReplyDetailLabel>{copy.exact}</ReplyDetailLabel>
      <table className="copilot-reply-metrics" aria-label={copy.exact}>
        <tbody><tr><th scope="row">{copy.entry}</th><td>{formatExactCopilotNumber(block.entry)} {block.currency}</td></tr>
          <tr><th scope="row">{copy.market}</th><td>{formatExactCopilotNumber(block.reference)} {block.currency}</td></tr></tbody>
      </table>
    </details>
  </figure>;
}

export function AnalysisSequence({ block }: { block: Extract<ReplyBlock, { kind: 'sequence' }> }) {
  const List = block.purpose === 'exposure' ? 'ul' : 'ol';
  const closed = block.purpose === 'exposure' ? exposureShares(block.items) : null;
  return <>
    {block.description && <p className="copilot-reply-source-detail">{block.description}</p>}
    {closed !== null && <div className="copilot-exposure-track" aria-hidden="true" style={{ '--copilot-exited-share': `${closed}%` } as CSSProperties}><span /></div>}
    <List className="copilot-analysis-sequence" data-purpose={block.purpose} aria-label={block.title} role="list">
      {block.items.map(({ label, value, detail }, index) => <li key={index}>
        <div><strong>{sequenceLabels[label] ?? label}</strong>{value && <span>{formatCopilotMetric(value)}</span>}</div>
        <p>{detail}</p>
      </li>)}
    </List>
  </>;
}
