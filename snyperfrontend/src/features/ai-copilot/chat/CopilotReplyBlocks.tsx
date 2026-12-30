import { memo, useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, Check, ChevronDown, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { deleteCopilotLearning, deleteCopilotPreference, getCopilotLearning,
  saveCopilotPreference } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { useAuthStore } from '../../../state/useAuthStore';
import { CoinMark } from '../../charts/InstrumentControls';
import { findMarket } from '../../charts/market-domain';
import { CopilotDeleteDialog } from '../onboarding/CopilotProfileView';
import { displayedReplyBlocks, type MemoryChange, type PreferenceField, type ReplyBlock } from './copilot-reply';
import { InlineCopilotCalculator } from './CopilotUtilities';
import { AnalysisSequence, PriceComparison, PriceHistory, ReplyDetailLabel } from './CopilotAnalysisFigures';
import { formatCopilotMetric, formatCopilotNumber, formatExactCopilotNumber, marketDisplayCopy } from './copilot-display';
import './copilot-reply-blocks.css';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const publisherDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const eventTimeFormats = {
  UTC: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }),
  'Asia/Kolkata': new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }),
};
const fieldLabels: Record<PreferenceField, string> = { markets: 'Trading markets', language: 'Language', experience: 'Experience', focus: 'Learning focus' };
const preferenceLabels: Record<string, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', spot: 'Spot', futures: 'Futures', options: 'Options',
  beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', risk: 'Risk', discipline: 'Discipline', journaling: 'Journaling', strategy: 'Strategy' };
const plainMetricLabels: Record<string, string> = {
  'Reference pair': 'Market pair', 'Reported entry': 'Your entry', 'Reported leverage': 'Your leverage',
  'Binance Spot reference': 'Spot price when checked', 'Close': 'Price at close', 'Change vs. prior close': 'Move since last close',
  'Change vs. candle open': 'Move since open', 'Candle volume': 'Amount traded', 'Volume vs. recent average': 'Activity vs. usual',
  'Mean true range (14 closed candles)': 'Average price range (14 candles)', 'Simple RSI (14)': 'RSI momentum (14 candles)',
  'SMA (20)': 'Average closing price (20 candles)', 'Last reported funding rate': 'Latest funding rate',
  'Mark data as of': 'Price checked at', 'Open interest as of': 'Open interest checked at',
};

function replyMarket(blocks: ReplyBlock[]) {
  const candidates = blocks.flatMap(block => block.kind === 'metrics' ? [block.title, ...block.metrics.map(metric => metric.value)] : [block.title]);
  const symbols = new Set(candidates.flatMap(value => Array.from(value.matchAll(/\b([A-Z]{2,6})\/?USDT\b/g), match => findMarket(match[0])?.symbol).filter(Boolean)));
  return symbols.size === 1 ? findMarket([...symbols][0]) : undefined;
}

function formatEventTime(event: NonNullable<Extract<ReplyBlock, { kind: 'source' }>['event']>) {
  if (!event.time) return publisherDate.format(new Date(event.date));
  if (!event.timeZone) return dateTime.format(new Date(event.time));
  const label = event.timeZone === 'Asia/Kolkata' ? 'IST' : 'UTC';
  return `${eventTimeFormats[event.timeZone].format(new Date(event.time))} ${label}`;
}

const chartNavigationCopy = {
  en: { link: 'Open Chart', available: 'Select Find Setup to check for published analysis.', admin: 'View the selected market in Admin Charts.' },
  hi: { link: 'चार्ट खोलें', available: 'प्रकाशित विश्लेषण देखने के लिए Find Setup चुनें।', admin: 'इस बाज़ार को Admin Charts में देखें।' },
  hinglish: { link: 'Open Chart', available: 'Published analysis check karne ke liye Find Setup select karo.', admin: 'Is market ko Admin Charts mein dekho.' },
};

function ChartNavigation({ block }: { block: Extract<ReplyBlock, { kind: 'chart_navigation' }> }) {
  const admin = useAuthStore(state => state.currentUser?.adminAccess);
  const descriptionId = useId();
  const market = findMarket(block.symbol);
  if (!market) return null;
  const copy = chartNavigationCopy[block.language];
  const pair = `${market.coin}/USDT`;
  return <section className="copilot-reply-block copilot-chart-navigation" data-kind={block.kind}>
    <div className="copilot-chart-navigation-market">
      <CoinMark market={market} />
      <div>
        <h3 translate="no">{pair}</h3>
        <p translate="no">{market.name} · Spot</p>
      </div>
    </div>
    <p id={descriptionId} className="copilot-chart-navigation-instruction" lang={block.language === 'hinglish' ? 'hi-Latn' : block.language}>
      {admin ? copy.admin : copy.available}
    </p>
    <Button asChild className="copilot-chart-navigation-link">
      <Link to={{ pathname: '/dashboard', search: `?pair=${market.symbol}` }} aria-label={`${copy.link} · ${pair}`}
        aria-describedby={descriptionId} lang={block.language === 'hinglish' ? 'hi-Latn' : block.language}>
        {copy.link} <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  </section>;
}

export function copyableReply(text: string, presentation: unknown) {
  const details = displayedReplyBlocks(presentation).flatMap(block => {
    switch (block.kind) {
      case 'price_history': return [[block.title, `${block.source} · ${block.timeframe}`, ...block.points.map(point =>
        `${point.at}\t${point.price} ${block.currency}`)].join('\n')];
      case 'price_comparison': return [[block.title, `Reported entry\t${block.entry} ${block.currency}`,
        `${block.source} reference\t${block.reference} ${block.currency}`, block.asOf].join('\n')];
      case 'sequence': return [[block.title, ...block.items.map(item => [item.label, item.value, item.detail].filter(Boolean).join('\t'))].join('\n')];
      case 'metrics': return [[block.title, ...block.metrics.map(metric => `${metric.label}\t${metric.value}`), block.description].filter(Boolean).join('\n')];
      case 'comparison': return [[block.title, block.columns.join(' | '), ...block.rows.map(row => row.join(' | '))].join('\n')];
      case 'steps': return [[block.title, ...block.steps.map(step => `- ${step}`)].join('\n')];
      case 'series': return [[block.title, ...block.points.map(point => `${point.label}\t${formatExactCopilotNumber(point.value)} ${block.unit}`)].join('\n')];
      case 'source': return [[block.title, block.source, block.asOf, block.detail, block.event?.time ?? block.event?.date].filter(Boolean).join('\n')];
      default: return [];
    }
  });
  return marketDisplayCopy([text, ...details].join('\n\n'));
}

function preferenceValue(change: MemoryChange) {
  return (Array.isArray(change.value) ? change.value : [change.value]).map(value => preferenceLabels[value]).join(', ');
}

function Series({ block }: { block: Extract<ReplyBlock, { kind: 'series' }> }) {
  const extent = Math.max(...block.points.map(point => Math.abs(point.value)), 1);
  return <ul className="copilot-reply-series" aria-label={block.title}>
    {block.points.map((point, index) => <li key={index}>
      <span>{point.label}</span><span className="copilot-reply-series-track" aria-hidden="true"><i data-negative={point.value < 0}
        style={{ '--copilot-series-size': `${Math.abs(point.value) / extent * 50}%` } as React.CSSProperties} /></span>
      <span>{formatCopilotNumber(point.value)} {block.unit === 'count' ? '' : block.unit}</span>
    </li>)}
  </ul>;
}

function ConfirmReplyAction({ block, queryKey }: { block: Extract<ReplyBlock, { kind: 'memory' }>; queryKey: string[] }) {
  const client = useQueryClient();
  const [state, setState] = useState<'idle' | 'pending' | 'saved' | 'error'>('idle');

  async function confirm() {
    setState('pending');
    try {
      await saveCopilotPreference(block.change);
      void client.invalidateQueries({ queryKey: [...queryKey, 'learning'] });
      setState('saved');
    } catch { setState('error'); }
  }

  return <>
    <p>{fieldLabels[block.change.field]} · {preferenceValue(block.change)}</p>
    {state === 'saved' ? <p role="status" className="copilot-reply-confirmed"><Check aria-hidden="true" /> Saved</p>
      : <Button type="button" variant="outline" loading={state === 'pending'} onClick={() => void confirm()}>
        Confirm preference
      </Button>}
    {state === 'error' && <p role="status">Couldn’t save. Try again.</p>}
  </>;
}

function MemorySettings({ queryKey }: { queryKey: string[] }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<PreferenceField | 'all'>();
  const [notice, setNotice] = useState('');
  const settingsId = useId();
  const learningKey = [...queryKey, 'learning'];
  const settings = useQuery({ queryKey: learningKey, queryFn: ({ signal }) => getCopilotLearning(signal), enabled: open, gcTime: 0 });
  const preferences = settings.data?.preference?.preferences ?? [];
  const [editing, setEditing] = useState<MemoryChange>();

  async function remove(signal: AbortSignal) {
    if (removing === 'all') await deleteCopilotLearning();
    else if (removing) await deleteCopilotPreference(removing, signal);
    await client.invalidateQueries({ queryKey: learningKey });
    setNotice('Saved preference removed.');
  }

  return <>
    <Button type="button" variant="outline" aria-expanded={open} aria-controls={settingsId} onClick={() => setOpen(value => !value)}>
      Review saved data <ChevronDown aria-hidden="true" />
    </Button>
    <div id={settingsId} hidden={!open} className="copilot-reply-memory">
      {open && (settings.isPending ? <p role="status">Loading saved preferences…</p> : settings.isError
        ? <Button type="button" variant="ghost" onClick={() => void settings.refetch()}>Retry loading</Button>
        : <>
          {!preferences.length && !settings.data?.preference?.focus && <p>No preferences saved across chats.</p>}
          {preferences.map(item => <div className="copilot-reply-memory-row" key={item.field}>
            <div><strong>{fieldLabels[item.field]}</strong><p>{preferenceValue(item)} · Confirmed {dateTime.format(new Date(item.updatedAt))}</p></div>
            <Button type="button" variant="ghost" onClick={() => setEditing(item)} disabled={!settings.data?.enabled}>Change…</Button>
            <Button type="button" variant="ghost" onClick={() => setRemoving(item.field)}>Remove…</Button>
          </div>)}
          {editing && <MemoryEdit change={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); setNotice('Preference updated.'); void client.invalidateQueries({ queryKey: learningKey }); }} />}
          {settings.data?.preference && <Button type="button" variant="ghost" onClick={() => setRemoving('all')}>Clear all preferences…</Button>}
        </>)}
    </div>
    <p role="status" className="copilot-reply-inline-status">{notice}</p>
    <CopilotDeleteDialog open={Boolean(removing)} onOpenChange={next => { if (!next) setRemoving(undefined); }}
      title="Remove saved preference data?"
      description="Anchor will stop retrieving this saved information in future chats." remove={remove} />
  </>;
}

const choicesByField = {
  markets: ['spot', 'futures', 'options'], language: ['en', 'hi', 'hinglish'], experience: ['beginner', 'intermediate', 'advanced'],
  focus: ['risk', 'discipline', 'strategy'],
} as const;

function MemoryEdit({ change, onClose, onSaved }: { change: MemoryChange; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return <form className="copilot-reply-memory-edit" onSubmit={async event => {
    event.preventDefault();
    const selected = new FormData(event.currentTarget).getAll('preference');
    if (!selected.length) { setFailed(true); return; }
    setBusy(true); setFailed(false);
    try {
      await saveCopilotPreference({ field: change.field, value: change.field === 'markets' ? selected : selected[0] } as MemoryChange);
      onSaved();
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy}><legend>{fieldLabels[change.field]}</legend>
      {choicesByField[change.field].map(value => <label key={value}>
        <input type={change.field === 'markets' ? 'checkbox' : 'radio'} name="preference" value={value}
          defaultChecked={Array.isArray(change.value) ? (change.value as string[]).includes(value) : change.value === value} /> {preferenceLabels[value]}
      </label>)}
    </fieldset>
    {failed && <p role="status">Choose an option or try saving again.</p>}
    <Button type="submit" variant="outline" loading={busy}>Save change</Button>
    <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
  </form>;
}

function ReplyMetrics({ block, digits }: { block: Extract<ReplyBlock, { kind: 'metrics' }>; digits?: number }) {
  const rows = block.metrics.map(metric => ({ ...metric, label: plainMetricLabels[metric.label] ?? marketDisplayCopy(metric.label),
    display: formatCopilotMetric(metric.value, metric.label, digits) }));
  const futures = block.purpose === 'market' && /\b(?:futures|perpetual)\b/i.test(block.title);
  const secondary = futures ? rows.filter(metric => /^(?:Index price|Open interest checked at|इंडेक्स प्राइस|ओपन इंटरेस्ट का समय)$/iu.test(metric.label)) : [];
  const primary = rows.filter(metric => !secondary.includes(metric));
  const details = rows.filter(metric => secondary.includes(metric) || metric.display !== metric.value);
  return <><table className="copilot-reply-metrics" aria-label={marketDisplayCopy(block.title)}>
    <tbody>{primary.map((metric, index) => <tr key={index}><th scope="row">{metric.label}</th>
      <td data-movement={metric.movement}>{metric.display}</td></tr>)}</tbody></table>
    {block.description && <p className="copilot-reply-source-detail">{marketDisplayCopy(block.description)}</p>}
    {details.length > 0 && <details className="copilot-figure-details">
      <ReplyDetailLabel>{secondary.length ? 'View futures details' : 'View full numbers'}</ReplyDetailLabel>
      <table className="copilot-reply-metrics" aria-label={`Full numbers for ${marketDisplayCopy(block.title)}`}>
        <tbody>{details.map((metric, index) => <tr key={index}><th scope="row">{metric.label}</th><td>{metric.value}</td></tr>)}</tbody>
      </table>
    </details>}
  </>;
}

function ReplyBlockContent({ block, queryKey, messageId, onChoice, disabled, digits, pair }: {
  block: Exclude<ReplyBlock, { kind: 'chart_navigation' | 'journal' }>; queryKey: string[]; messageId: string;
  onChoice?: (text: string) => void; disabled: boolean; digits?: number; pair?: string;
}) {
  switch (block.kind) {
    case 'price_history': return <PriceHistory block={block} digits={digits} />;
    case 'price_comparison': return <PriceComparison block={block} digits={digits} pair={pair} />;
    case 'sequence': return <AnalysisSequence block={block} />;
    case 'metrics': return <ReplyMetrics block={block} digits={digits} />;
    case 'series': return <Series block={block} />;
    case 'calculator': return <InlineCopilotCalculator id={block.calculator} initialValues={block.expectancyInputs} />;
    case 'source': return <p className="copilot-reply-source-detail"><strong>{marketDisplayCopy(block.source)}</strong>{block.asOf && <> · {block.event && 'Checked '}
      <time dateTime={block.asOf}>{dateTime.format(new Date(block.asOf))}</time></>}
      {block.detail && <span>{block.detail}</span>}
      {block.event && <span><time dateTime={block.event.time ?? block.event.date}>{formatEventTime(block.event)}</time>
        {block.event.status === 'provisional' ? ' · Provisional' : ''}{!block.event.time && ' · Time unavailable'}</span>}</p>;
    case 'comparison': {
      if (block.columns.length === 3 && ['Approach', 'Tareeka', 'तरीका'].includes(block.columns[0]!)) {
        return <dl className="copilot-position-options">{block.rows.map((row, index) => <div key={index}>
          <dt>{row[0]}</dt><dd><p>{row[1]}</p><p>{row[2]}</p></dd>
        </div>)}</dl>;
      }
      const timeframes = ['Timeframe', 'समयावधि'].includes(block.columns[0]!);
      const numeric = block.columns.map((_, col) => col > 0 && block.rows.every(row => /^[+−-]?\s*\p{Sc}?\s*\d[\d,.]*\s*%?$/u.test(row[col] ?? '')));
      return <div className="copilot-table" data-narrative={!numeric.some(Boolean)} data-timeframes={timeframes}
        tabIndex={0} role="region" aria-label={marketDisplayCopy(block.title)}>
        <table><thead><tr>{block.columns.map((column, col) => <th scope="col" key={col} data-numeric={numeric[col]}>{column}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, index) => <tr key={index}>{block.columns.map((_, col) => col === 0
            ? <th scope="row" key={col}>{row[col]}</th> : <td key={col} data-numeric={numeric[col]}>{formatCopilotMetric(row[col] ?? '', block.columns[col], digits)}</td>)}</tr>)}</tbody></table>
      </div>;
    }
    case 'steps': return block.purpose === 'checklist'
      ? <ul className="copilot-reply-checklist">{block.steps.map((step, index) => <li key={index}><label>
        <input type="checkbox" name={`reply-check-${messageId}-${index}`} /> <span>{step}</span>
      </label></li>)}</ul>
      : <ol className="copilot-reply-steps">{block.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>;
    case 'choices': return <div className="copilot-reply-choices">{block.options.map((option, index) => {
      const quiz = block.purpose === 'quiz';
      const label = quiz && /^[a-z0-9][.)]?$/i.test(option.label) ? option.prompt : option.label;
      const prompt = quiz ? `${block.title}\nMy answer: ${label}\nPlease explain whether this is correct in the same language as the quiz.` : option.prompt;
      return <Button key={index} type="button" variant="outline" disabled={disabled || !onChoice}
        onClick={() => onChoice?.(prompt)}>{label}<ArrowUpRight aria-hidden="true" /></Button>;
    })}</div>;
    case 'memory': return <ConfirmReplyAction block={block} queryKey={queryKey} />;
    case 'memory_settings': return <MemorySettings queryKey={queryKey} />;
  }
}

export const CopilotReplyBlocks = memo(function CopilotReplyBlocks({ presentation, queryKey, messageId, onChoice, disabled = false, reveal = false }: {
  presentation: unknown; queryKey: string[]; messageId: string; onChoice?: (text: string) => void; disabled?: boolean; reveal?: boolean;
}) {
  const parsed = useMemo(() => displayedReplyBlocks(presentation), [presentation]);
  const market = replyMarket(parsed);
  const alreadyShowsSpotPair = Boolean(market && parsed.some(block => block.kind === 'price_comparison'));
  const blocks = parsed.filter(block => block.kind !== 'journal')
    .filter(block => !(alreadyShowsSpotPair && block.kind === 'metrics' && block.purpose === 'trade_review'
      && block.metrics.every(metric => ['Reference pair', 'Market pair', 'Market', 'संदर्भ पेयर', 'मार्केट'].includes(metric.label))))
    .filter(block => !(block.kind === 'memory' && block.change.field === 'focus' && block.change.value === 'journaling'));
  if (!blocks.length) return null;
  const hasPriceFigure = blocks.some(block => block.kind === 'price_history' || block.kind === 'price_comparison');
  const digits = market?.precision;
  const pair = market ? `${market.coin}/USDT` : undefined;
  const timeframeTable = blocks.findIndex(block => block.kind === 'comparison' && ['Timeframe', 'समयावधि'].includes(block.columns[0]!));
  const figure = timeframeTable >= 0 ? timeframeTable : blocks.findIndex(block => block.kind === 'price_comparison' || block.kind === 'price_history');
  const visibleBlocks = figure > 0 && blocks[0]?.kind === 'metrics'
    && (timeframeTable >= 0 || blocks[0].purpose === 'trade_review')
    ? [blocks[figure]!, ...blocks.slice(0, figure), ...blocks.slice(figure + 1)] : blocks;
  return <div className="copilot-reply-blocks" data-reveal={reveal}>
    {visibleBlocks.map((block, index) => block.kind === 'chart_navigation' ? <ChartNavigation key={`${block.kind}:${index}`} block={block} />
      : block.kind === 'metrics' && block.purpose === 'market' && (hasPriceFigure || timeframeTable >= 0)
        ? <details key={`${block.kind}:${index}`} className="copilot-reply-block copilot-market-details" data-kind={block.kind}>
          <ReplyDetailLabel>{marketDisplayCopy(block.title)} details</ReplyDetailLabel>
          <ReplyBlockContent block={block} queryKey={queryKey} messageId={messageId} onChoice={onChoice} disabled={disabled} digits={digits} />
        </details>
      : <section key={`${block.kind}:${index}`} className="copilot-reply-block" data-kind={block.kind}>
      {!(block.kind === 'source' && block.title === 'Market data') && <h3>{block.kind === 'source' && <FileText aria-hidden="true" />}{block.kind === 'price_history' && block.title === 'Closed-candle prices'
        ? 'Price history' : block.kind === 'price_comparison' && block.title === 'Entry and Spot reference'
          ? 'Your entry and the market price' : block.kind === 'calculator' && block.title === 'Explore trading expectancy' ? 'Profit and loss calculator' : marketDisplayCopy(block.title)}</h3>}
      <ReplyBlockContent block={block} queryKey={queryKey} messageId={messageId} onChoice={onChoice} disabled={disabled} digits={digits} pair={pair} />
    </section>)}
  </div>;
});
