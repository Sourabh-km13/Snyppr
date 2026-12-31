import { memo, useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { deleteCopilotLearning, deleteCopilotPreference, getCopilotLearning,
  saveCopilotPreference } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { useAuthStore } from '../../../state/useAuthStore';
import { CoinMark } from '../../charts/InstrumentControls';
import { findMarket } from '../../charts/market-domain';
import { CopilotDeleteDialog } from '../onboarding/CopilotProfileView';
import { displayedReplyBlocks, type MemoryChange, type PositionReplyBlock, type PreferenceField, type ReplyBlock } from './copilot-reply';
import { InlineCopilotCalculator } from './CopilotUtilities';
import { AnalysisSequence, PriceComparison, PriceHistory, ReplyDetailLabel } from './CopilotAnalysisFigures';
import { CopilotPositionBlock } from './CopilotPositionBlocks';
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
  'Reference pair': 'Market Pair', 'Reported entry': 'Entry Price', 'Reported leverage': 'Leverage',
  'Binance Spot reference': 'Spot Reference Price', 'Close': 'Closing Price', 'Change vs. prior close': 'Change Since Previous Close',
  'Change vs. candle open': 'Change Since Open', 'Candle volume': 'Volume', 'Volume vs. recent average': 'Volume vs. Average',
  'Mean true range (14 closed candles)': 'Average Price Range (14 Candles)', 'Simple RSI (14)': 'RSI (14 Candles)',
  'SMA (20)': 'Average Close (20 Candles)', 'Last reported funding rate': 'Latest Funding Rate',
  'Mark data as of': 'Price checked at', 'Open interest as of': 'Open interest checked at',
  'Close price': 'Closing Price', 'Price at close': 'Closing Price', 'Pichhle close se badlav': 'Change Since Previous Close',
  'Observed price range': 'Price Range', 'Recent average se volume': 'Volume vs. Average',
  'Exit par profit': 'Gain at Exit', 'Exit ke baad': 'Move After Exit',
};

const blockTitles: Record<string, string> = {
  'Closed-candle prices': 'Price History', 'Price history': 'Price History', 'Price ka recent move': 'Price History',
  'Entry and Spot reference': 'Entry and Market Price', 'Your entry and the market price': 'Entry and Market Price',
  'Tumhari entry aur market price': 'Entry and Market Price', 'Kitna becha, kitna bacha': 'Exposure After Exit',
  'Exit plan ki practice': 'Practice Your Exit Plan', 'Position manage karne ke do tareeke': 'Position Management',
};

function replyBlockTitle(block: ReplyBlock) {
  return blockTitles[block.title] ?? marketDisplayCopy(block.title);
}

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
};

function ChartNavigation({ block }: { block: Extract<ReplyBlock, { kind: 'chart_navigation' }> }) {
  const admin = useAuthStore(state => state.currentUser?.adminAccess);
  const descriptionId = useId();
  const market = findMarket(block.symbol);
  if (!market) return null;
  const copy = chartNavigationCopy[block.language === 'hi' ? 'hi' : 'en'];
  const pair = `${market.coin}/USDT`;
  return <section className="copilot-reply-block copilot-chart-navigation" data-kind={block.kind}>
    <div className="copilot-chart-navigation-content">
      <div className="copilot-chart-navigation-market">
        <CoinMark market={market} />
        <div>
          <h3 translate="no">{pair}</h3>
          <p translate="no">{market.name} · Spot</p>
        </div>
      </div>
      <p id={descriptionId} className="copilot-chart-navigation-instruction" lang={block.language === 'hi' ? 'hi' : 'en'}>
        {admin ? copy.admin : copy.available}
      </p>
    </div>
    <Button asChild className="copilot-chart-navigation-link">
      <Link to={{ pathname: '/dashboard', search: `?pair=${market.symbol}` }} aria-label={`${copy.link} · ${pair}`}
        aria-describedby={descriptionId} lang={block.language === 'hi' ? 'hi' : 'en'}>
        {copy.link} <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  </section>;
}

export function copyableReply(text: string, presentation: unknown) {
  const details = displayedReplyBlocks(presentation).flatMap(block => {
    switch (block.kind) {
      case 'price_history': return [[replyBlockTitle(block), `${marketDisplayCopy(block.source)} · ${block.timeframe}`, ...block.points.map(point =>
        `${point.at}\t${point.price} ${block.currency}`)].join('\n')];
      case 'price_comparison': return [[replyBlockTitle(block), `Reported entry\t${block.entry} ${block.currency}`,
        `${marketDisplayCopy(block.source)} reference\t${block.reference} ${block.currency}`, block.asOf].join('\n')];
      case 'sequence': return [[block.title, ...block.items.map(item => [item.label, item.value, item.detail].filter(Boolean).join('\t'))].join('\n')];
      case 'position_insight': return [[block.title, [block.asset, block.direction, block.instrument].filter(Boolean).join(' · '),
        block.entry === undefined ? '' : `Entry Price\t${block.entry}${block.entryCurrency ? ` ${block.entryCurrency}` : ''}`,
        block.reference ? `${block.reference.source}\t${block.reference.price} USDT\t${block.reference.asOf}` : '',
        block.movement ? `Price Movement\t${block.movement}` : '', block.quantity === undefined ? '' : `Position Size\t${block.quantity} ${block.asset}`,
        block.leverage === undefined ? '' : `Leverage\t${block.leverage}×`, block.stop === undefined ? '' : `Reported Stop\t${block.stop}`,
        block.note, ...(block.missing ?? [])].filter(Boolean).join('\n')];
      case 'position_pnl': return [[block.title, block.conditional && 'Conditional estimate', `Position Size\t${block.quantity} ${block.asset}`,
        block.reference ? `${block.reference.source}\t${block.reference.price} USDT\t${block.reference.asOf}` : '',
        `Gross P&L\t${block.gross} ${block.currency}`, block.fees === undefined ? '' : `Fees\t${block.fees} ${block.currency}`,
        block.net === undefined ? '' : `Estimated Net P&L\t${block.net} ${block.currency}`,
        ...block.assumptions].filter(Boolean).join('\n')];
      case 'position_management': return [[block.title, ...block.scenarios.map(scenario =>
        `${scenario.label}\t${scenario.exposure}% exposure\t${scenario.detail}`), block.note].filter(Boolean).join('\n')];
      case 'partial_exit': return [[block.title, block.initialPercent === undefined ? '' : `Initial Exit Scenario\t${block.initialPercent}%`, block.note].filter(Boolean).join('\n')];
      case 'position_market': return [[block.title, `${block.timeframe}\t${block.asOf}`,
        ...block.items.map(item => [item.label, item.meaning, item.detail].filter(Boolean).join('\t'))].join('\n')];
      case 'trade_review': return [[block.title, ...block.items.map(item =>
        [item.label, item.value, item.detail].filter(Boolean).join('\t'))].join('\n')];
      case 'metrics': return [marketDisplayCopy([block.title, ...block.metrics.map(metric => `${metric.label}\t${metric.value}`), block.description].filter(Boolean).join('\n'))];
      case 'comparison': return [[block.title, block.columns.join(' | '), ...block.rows.map(row => row.join(' | '))].join('\n')];
      case 'steps': return [[block.title, ...block.steps.map(step => `- ${step}`)].join('\n')];
      case 'series': return [[block.title, ...block.points.map(point => `${point.label}\t${formatExactCopilotNumber(point.value)} ${block.unit}`)].join('\n')];
      case 'source': return [[block.title, marketDisplayCopy(block.source), block.asOf, block.detail, block.event?.time ?? block.event?.date].filter(Boolean).join('\n')];
      default: return [];
    }
  });
  return [marketDisplayCopy(text), ...details].join('\n\n');
}

function preferenceValue(change: MemoryChange) {
  return (Array.isArray(change.value) ? change.value : [change.value]).map(value => preferenceLabels[value]).join(', ');
}

function Series({ block }: { block: Extract<ReplyBlock, { kind: 'series' }> }) {
  const values = block.points.map(point => point.value);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const scale = Boolean(max && min) ? 50 : 100;
  const extent = Math.max(max, -min) || 1;
  const origin = max && min ? 'center' : min ? 'end' : 'start';
  return <ul className="copilot-reply-series" aria-label={block.title} data-origin={origin}>
    {block.points.map((point, index) => <li key={index}>
      <span>{point.label}</span><span className="copilot-reply-series-track" aria-hidden="true"><i data-negative={point.value < 0}
        style={{ '--copilot-series-size': `${Math.abs(point.value) / extent * scale}%` } as React.CSSProperties} /></span>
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

  return <div className="copilot-reply-preference">
    <dl><dt>{fieldLabels[block.change.field]}</dt><dd>{preferenceValue(block.change)}</dd></dl>
    <Button type="button" variant="outline" loading={state === 'pending'} aria-disabled={state === 'saved'}
      onClick={() => { if (state !== 'saved') void confirm(); }}>
      {state === 'saved' && <Check aria-hidden="true" />} {state === 'saved' ? 'Preference saved' : 'Confirm preference'}
    </Button>
    <p role="status" className="copilot-reply-inline-status">
      {state === 'error' ? 'Couldn’t save. Try again.' : state === 'saved' ? 'Your preference was saved.' : ''}
    </p>
  </div>;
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
  const goal = block.purpose === 'return_goal';
  const rows = block.metrics.map(metric => ({ ...metric,
    label: plainMetricLabels[metric.label] ?? marketDisplayCopy(metric.label).replace(/^(\d+) closed candles ka range$/, '$1-Candle Range'),
    display: goal ? metric.value : formatCopilotMetric(metric.value, metric.label, digits) }));
  const futures = block.purpose === 'market' && /\b(?:futures|perpetual)\b/i.test(block.title);
  const secondary = futures ? rows.filter(metric => /^(?:Index price|Open interest checked at|इंडेक्स प्राइस|ओपन इंटरेस्ट का समय)$/iu.test(metric.label)) : [];
  const primary = rows.filter(metric => !secondary.includes(metric));
  const details = rows.filter(metric => secondary.includes(metric) || metric.display !== metric.value);
  const lead = goal ? primary.find(metric => metric.label === 'Required return') : primary.find(metric => /^[-−+]?\s*\p{Sc}?\s*\d/u.test(metric.display) &&
    !/\b(?:time|checked at|as of)\b/i.test(metric.label) && !/\d:\d/u.test(metric.display));
  const figures = goal && lead ? [lead, ...primary.filter(metric => metric !== lead)] : primary;
  return <><dl className="copilot-metric-figures" aria-label={marketDisplayCopy(block.title)}>
    {figures.map((metric, index) => <div key={index} data-lead={metric === lead}>
      <dt>{metric.label}</dt><dd data-movement={metric.movement}>
        {metric.movement === 'up' && <ArrowUp aria-label="Up" role="img" />}
        {metric.movement === 'down' && <ArrowDown aria-label="Down" role="img" />}
        {metric.display}
      </dd>
    </div>)}
    </dl>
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
  block: Exclude<ReplyBlock, { kind: 'chart_navigation' | 'journal' } | PositionReplyBlock>; queryKey: string[]; messageId: string;
  onChoice?: (text: string) => void; disabled: boolean; digits?: number; pair?: string;
}) {
  switch (block.kind) {
    case 'price_history': return <PriceHistory block={block} digits={digits} />;
    case 'price_comparison': return <PriceComparison block={block} digits={digits} pair={pair} />;
    case 'sequence': return <AnalysisSequence block={block} />;
    case 'metrics': return <ReplyMetrics block={block} digits={digits} />;
    case 'series': return <Series block={block} />;
    case 'calculator': return <InlineCopilotCalculator id={block.calculator} initialValues={block.inputs ?? block.expectancyInputs} />;
    case 'source': return <div className="copilot-reply-source-detail">
      <div className="copilot-source-line"><strong>{marketDisplayCopy(block.source)}</strong>{block.asOf &&
        <span>{block.event && 'Checked '}<time dateTime={block.asOf}>{dateTime.format(new Date(block.asOf))}</time></span>}</div>
      {block.detail && <p>{block.detail}</p>}
      {block.event && <p className="copilot-source-event"><time dateTime={block.event.time ?? block.event.date}>{formatEventTime(block.event)}</time>
        {block.event.status === 'provisional' ? ' · Provisional' : ''}{!block.event.time && ' · Time unavailable'}</p>}
    </div>;
    case 'comparison': {
      if (block.columns.length === 3 && ['Approach', 'Tareeka', 'तरीका'].includes(block.columns[0]!)) {
        const labels = block.columns[0] === 'Tareeka' ? ['What Changes', 'Trade-Off'] : block.columns.slice(1);
        return <dl className="copilot-position-options">{block.rows.map((row, index) => <div key={index}>
          <dt>{row[0]}</dt><dd><dl>{labels.map((label, column) => <div key={column}>
            <dt>{label}</dt><dd>{row[column + 1]}</dd>
          </div>)}</dl></dd>
        </div>)}</dl>;
      }
      const timeframes = ['Timeframe', 'समयावधि'].includes(block.columns[0]!);
      const numeric = block.columns.map((_, col) => col > 0 && block.rows.every(row => /^[+−-]?\s*\p{Sc}?\s*\d[\d,.]*\s*%?$/u.test(row[col] ?? '')));
      const wide = !timeframes && block.columns.length > 3;
      return <div className="copilot-table" data-wide={wide} data-timeframes={timeframes}
        tabIndex={wide ? 0 : undefined} role={wide ? 'region' : undefined} aria-label={wide ? replyBlockTitle(block) : undefined}>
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
    case 'choices': return <div className="copilot-reply-choices" data-purpose={block.purpose}>{block.options.map((option, index) => {
      const quiz = block.purpose === 'quiz';
      const label = quiz && /^[a-z0-9][.)]?$/i.test(option.label) ? option.prompt : option.label;
      const prompt = quiz ? `${block.title}\nMy answer: ${label}\nPlease explain whether this is correct in the same language as the quiz.` : option.prompt;
      return <Button key={index} type="button" variant="outline" disabled={disabled || !onChoice}
        onClick={() => onChoice?.(prompt)}><span>{label}</span><ArrowUp aria-hidden="true" /></Button>;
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
    {visibleBlocks.map((block, index) => {
      const key = `${block.kind}:${index}`;
      switch (block.kind) {
        case 'chart_navigation': return <ChartNavigation key={key} block={block} />;
        case 'position_insight':
        case 'position_pnl':
        case 'position_management':
        case 'partial_exit':
        case 'position_market':
        case 'trade_review': return <CopilotPositionBlock key={key} block={block} />;
      }
      const content = <ReplyBlockContent block={block} queryKey={queryKey} messageId={messageId}
        onChoice={onChoice} disabled={disabled} digits={digits} pair={pair} />;
      if (block.kind === 'metrics' && block.purpose === 'market' && (hasPriceFigure || timeframeTable >= 0)) {
        return <details key={key} className="copilot-reply-block copilot-market-details" data-kind={block.kind}>
          <ReplyDetailLabel>View {replyBlockTitle(block)} Details</ReplyDetailLabel>
          {content}
        </details>;
      }
      return <section key={key} className="copilot-reply-block" data-kind={block.kind}
        data-purpose={'purpose' in block ? block.purpose : undefined}>
        {block.kind !== 'calculator' && !(block.kind === 'source' && block.title === 'Market data')
          && <h3>{block.kind === 'source' && <FileText aria-hidden="true" />}{replyBlockTitle(block)}</h3>}
        {content}
      </section>;
    })}
  </div>;
});
