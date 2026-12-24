import { memo, useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, ChevronDown, FileText } from 'lucide-react';
import { calculateCopilot, clearCopilotJournal, deleteCopilotLearning, deleteCopilotPreference, getCopilotLearning, recordCopilotHabit,
  saveCopilotPreference } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { CopilotDeleteDialog } from '../onboarding/CopilotProfileView';
import { replyPresentationSchema, type MemoryChange, type PreferenceField, type ReplyBlock } from './copilot-reply';
import './copilot-reply-blocks.css';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const publisherDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const valueFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const calculationFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 10 });
const fieldLabels: Record<PreferenceField, string> = { markets: 'Trading markets', language: 'Language', experience: 'Experience', focus: 'Learning focus' };
const preferenceLabels: Record<string, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', spot: 'Spot', futures: 'Futures', options: 'Options',
  beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', risk: 'Risk', discipline: 'Discipline', journaling: 'Journaling', strategy: 'Strategy' };

export function copyableReply(text: string, presentation: unknown) {
  const parsed = replyPresentationSchema.safeParse(presentation);
  if (!parsed.success) return text;
  const details = parsed.data.blocks.flatMap(block => {
    switch (block.kind) {
      case 'metrics': return [[block.title, ...block.metrics.map(metric => `${metric.label} — ${metric.value}`), block.description].filter(Boolean).join('\n')];
      case 'comparison': return [[block.title, block.columns.join(' | '), ...block.rows.map(row => row.join(' | '))].join('\n')];
      case 'steps': return [[block.title, ...block.steps.map(step => `- ${step}`)].join('\n')];
      case 'series': return [[block.title, ...block.points.map(point => `${point.label} — ${valueFormat.format(point.value)} ${block.unit}`)].join('\n')];
      case 'source': return [[block.title, block.source, block.asOf, block.detail, block.event?.time ?? block.event?.date].filter(Boolean).join('\n')];
      default: return [];
    }
  });
  return [text, ...details].join('\n\n');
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
      <span>{valueFormat.format(point.value)} {block.unit === 'count' ? '' : block.unit}</span>
    </li>)}
  </ul>;
}

const ratioFields = [{ key: 'entry', label: 'Entry' }, { key: 'stop', label: 'Stop' }, { key: 'target', label: 'Target' }] as const;

function RewardCalculator({ calculator }: { calculator: 'reward_risk' }) {
  const id = useId();
  const [result, setResult] = useState<Awaited<ReturnType<typeof calculateCopilot>>>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ field?: typeof ratioFields[number]['key']; text: string }>();
  return <form className="copilot-reply-calculator" noValidate onSubmit={async event => {
    event.preventDefault();
    if (loading) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const inputs: Record<string, number> = {};
    setResult(undefined);
    for (const { key, label } of ratioFields) {
      const raw = String(values.get(key) ?? '').trim();
      const amount = /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
      if (!Number.isFinite(amount) || amount <= 0) {
        setError({ field: key, text: `Enter a positive ${label.toLowerCase()} value.` });
        (form.elements.namedItem(key) as HTMLInputElement).focus();
        return;
      }
      inputs[key] = amount;
    }
    setLoading(true); setError(undefined);
    try { setResult(await calculateCopilot(calculator, inputs)); }
    catch (cause) { setError({ text: cause instanceof Error ? cause.message : 'Couldn’t calculate. Check the values and try again.' }); }
    finally { setLoading(false); }
  }}>
    <div className="copilot-reply-calculator-fields">{ratioFields.map(({ key, label }) => <div key={key}>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} name={key} inputMode="decimal" autoComplete="off" required aria-invalid={error?.field === key || undefined}
        aria-describedby={error?.field === key ? `${id}-error` : undefined} />
      {error?.field === key && <p id={`${id}-error`} role="status">{error.text}</p>}
    </div>)}</div>
    <Button type="submit" variant="outline" loading={loading}>Calculate ratio</Button>
    {error && !error.field && <p role="status">{error.text}</p>}
    <div aria-live="polite">{result && <>
      <dl className="copilot-reply-metrics">{result.values.map(item => <div key={item.label}>
        <dt>{item.label}</dt><dd>{calculationFormat.format(item.value)} {item.unit}</dd>
      </div>)}</dl>
      <p className="copilot-reply-source-detail">{result.assumption}</p>
    </>}</div>
  </form>;
}

function ConfirmReplyAction({ block, queryKey, messageId }: { block: Extract<ReplyBlock, { kind: 'memory' | 'journal' }>; queryKey: string[]; messageId: string }) {
  const client = useQueryClient();
  const [state, setState] = useState<'idle' | 'pending' | 'saved' | 'error'>('idle');

  async function confirm() {
    setState('pending');
    try {
      if (block.kind === 'memory') {
        await saveCopilotPreference(block.change);
        void client.invalidateQueries({ queryKey: [...queryKey, 'learning'] });
      } else {
        await recordCopilotHabit({ habit: block.habit, requestKey: messageId });
        void client.invalidateQueries({ queryKey: [...queryKey, 'journal'] });
      }
      setState('saved');
    } catch { setState('error'); }
  }

  return <>
    {block.kind === 'memory' && <p>{fieldLabels[block.change.field]} · {preferenceValue(block.change)}</p>}
    {state === 'saved' ? <p role="status" className="copilot-reply-confirmed"><Check aria-hidden="true" /> Saved</p>
      : <Button type="button" variant="outline" loading={state === 'pending'} onClick={() => void confirm()}>
        {block.kind === 'memory' ? 'Confirm preference' : 'Save journal entry'}
      </Button>}
    {state === 'error' && <p role="status">Couldn’t save. Try again.</p>}
  </>;
}

function MemorySettings({ queryKey }: { queryKey: string[] }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<PreferenceField | 'all' | 'journal'>();
  const [notice, setNotice] = useState('');
  const settingsId = useId();
  const learningKey = [...queryKey, 'learning'];
  const settings = useQuery({ queryKey: learningKey, queryFn: ({ signal }) => getCopilotLearning(signal), enabled: open, gcTime: 0 });
  const preferences = settings.data?.preference?.preferences ?? [];
  const [editing, setEditing] = useState<MemoryChange>();

  async function remove(signal: AbortSignal) {
    if (removing === 'journal') await clearCopilotJournal(signal);
    else if (removing === 'all') await deleteCopilotLearning();
    else if (removing) await deleteCopilotPreference(removing, signal);
    await client.invalidateQueries({ queryKey: removing === 'journal' ? [...queryKey, 'journal'] : learningKey });
    setNotice(removing === 'journal' ? 'Journal records deleted.' : 'Saved preference removed.');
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
          <Button type="button" variant="ghost" onClick={() => setRemoving('journal')}>Delete trading journal…</Button>
        </>)}
    </div>
    <p role="status" className="copilot-reply-inline-status">{notice}</p>
    <CopilotDeleteDialog open={Boolean(removing)} onOpenChange={next => { if (!next) setRemoving(undefined); }}
      title={removing === 'journal' ? 'Delete all trading journal entries?' : 'Remove saved preference data?'}
      description={removing === 'journal' ? 'This permanently deletes your journal records and their recorded outcomes.' : 'Anchor will stop retrieving this saved information in future chats.'} remove={remove} />
  </>;
}

const choicesByField = {
  markets: ['spot', 'futures', 'options'], language: ['en', 'hi', 'hinglish'], experience: ['beginner', 'intermediate', 'advanced'],
  focus: ['risk', 'discipline', 'journaling', 'strategy'],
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

function ReplyBlockContent({ block, queryKey, messageId, onChoice, disabled }: { block: ReplyBlock; queryKey: string[]; messageId: string; onChoice?: (text: string) => void; disabled: boolean }) {
  switch (block.kind) {
    case 'metrics': return <><dl className="copilot-reply-metrics">{block.metrics.map((metric, index) => <div key={index}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl>
      {block.description && <p className="copilot-reply-source-detail">{block.description}</p>}</>;
    case 'series': return <Series block={block} />;
    case 'calculator': return <RewardCalculator calculator={block.calculator} />;
    case 'source': return <p className="copilot-reply-source-detail"><strong>{block.source}</strong>{block.asOf && <> · {block.event && 'Checked '}
      <time dateTime={block.asOf}>{dateTime.format(new Date(block.asOf))}</time></>}
      {block.detail && <span>{block.detail}</span>}
      {block.event && <span><time dateTime={block.event.time ?? block.event.date}>{block.event.time ? dateTime.format(new Date(block.event.time))
        : publisherDate.format(new Date(block.event.date))}</time>{block.event.status === 'provisional' ? ' · Provisional' : ''}{!block.event.time && ' · Time unavailable'}</span>}</p>;
    case 'comparison': {
      const numeric = block.columns.map((_, col) => col > 0 && block.rows.every(row => /^[+−-]?\s*\p{Sc}?\s*\d[\d,.]*\s*%?$/u.test(row[col] ?? '')));
      return <div className="copilot-table" tabIndex={0} role="region" aria-label={block.title}>
        <table><thead><tr>{block.columns.map((column, col) => <th scope="col" key={col} data-numeric={numeric[col]}>{column}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, index) => <tr key={index}>{block.columns.map((_, col) => <td key={col} data-numeric={numeric[col]}>{row[col]}</td>)}</tr>)}</tbody></table>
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
    case 'memory': case 'journal': return <ConfirmReplyAction block={block} queryKey={queryKey} messageId={messageId} />;
    case 'memory_settings': return <MemorySettings queryKey={queryKey} />;
  }
}

export const CopilotReplyBlocks = memo(function CopilotReplyBlocks({ presentation, queryKey, messageId, onChoice, disabled = false, reveal = false }: {
  presentation: unknown; queryKey: string[]; messageId: string; onChoice?: (text: string) => void; disabled?: boolean; reveal?: boolean;
}) {
  const parsed = useMemo(() => replyPresentationSchema.safeParse(presentation), [presentation]);
  if (!parsed.success) return null;
  return <div className="copilot-reply-blocks" data-reveal={reveal}>
    {parsed.data.blocks.map((block, index) => <section key={`${block.kind}:${index}`} className="copilot-reply-block" data-kind={block.kind}>
      <h3>{block.kind === 'source' && <FileText aria-hidden="true" />}{block.title}</h3>
      <ReplyBlockContent block={block} queryKey={queryKey} messageId={messageId} onChoice={onChoice} disabled={disabled} />
    </section>)}
  </div>;
});
