import { useId, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { calculateCopilot, deleteCopilotHabit, deleteCopilotLearning, getCopilotJournal, getCopilotLearning,
  recordCopilotHabit, saveCopilotLearning, type Habit, type JournalMarket } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading } from '../../../components/workspace-ui/dialog';
import type { InteractiveCalculator } from './copilot-reply';
import { ReplyDetailLabel } from './CopilotAnalysisFigures';
import { formatCopilotNumber, formatExactCopilotNumber } from './copilot-display';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const sides = ['long', 'short'];
type Field = [key: string, label: string, choices?: string[]];
const calculators: { id: string; title: string; fields: Field[] }[] = [
  { id: 'drawdown', title: 'Drawdown and recovery', fields: [['lossPct', 'Drawdown (%)']] },
  { id: 'reward_risk', title: 'Reward-to-risk', fields: [['entry', 'Entry price'], ['stop', 'Stop price'], ['target', 'Target price']] },
  { id: 'size', title: 'Position size', fields: [['capital', 'Capital (quote currency)'], ['riskPct', 'Risk budget (%)'],
    ['entry', 'Entry price'], ['stop', 'Stop price'], ['side', 'Exposure', sides], ['leverage', 'Leverage (×)'],
    ['feePct', 'Fee per side (%)'], ['slippagePct', 'Adverse stop slippage (%)'], ['lot', 'Lot step (base units)']] },
  { id: 'liquidation', title: 'Liquidation estimate', fields: [['entry', 'Entry price'], ['quantity', 'Quantity (base units)'],
    ['collateral', 'Collateral (quote currency)'], ['maintenancePct', 'Maintenance margin (%)'], ['side', 'Exposure', sides],
    ['mode', 'Margin mode', ['isolated', 'cross']], ['otherExposure', 'Other cross exposure', ['none', 'present']]] },
  { id: 'funding', title: 'Leverage and funding', fields: [['notional', 'Notional (quote currency)'], ['leverage', 'Leverage (×)'],
    ['changePct', 'Price change (%)'], ['fundingPct', 'Funding per interval (%)'], ['intervals', 'Intervals'], ['side', 'Exposure', sides]] },
  { id: 'expectancy', title: 'Average result per trade', fields: [['winPct', 'Win rate (%)'], ['averageWin', 'Average win'],
    ['averageLoss', 'Average loss'], ['roundTripCost', 'Total fees per trade']] },
  { id: 'partial_exit', title: 'Partial exit', fields: [['entry', 'Entry price'], ['quantity', 'Quantity (base units)'],
    ['firstExit', 'First exit price'], ['firstPct', 'Share in first exit (%)'], ['finalExit', 'Final exit price'],
    ['side', 'Exposure', sides], ['feePct', 'Fee per side (%)']] },
  { id: 'break_even', title: 'Break-even after fees', fields: [['entry', 'Entry price'], ['side', 'Exposure', sides], ['feePct', 'Fee per side (%)']] },
  { id: 'fee_pnl', title: 'Fee-adjusted P&L', fields: [['entry', 'Entry price'], ['exit', 'Exit price'], ['quantity', 'Quantity (base units)'],
    ['side', 'Exposure', sides], ['feePct', 'Fee per side (%)']] },
  { id: 'exposure', title: 'Leverage and exposure', fields: [['collateral', 'Collateral (quote currency)'], ['leverage', 'Leverage (×)'],
    ['changePct', 'Price change (%)'], ['side', 'Exposure', sides]] },
  { id: 'dca', title: 'Averaging down and planned DCA', fields: [['firstPrice', 'First fill price'], ['firstSpend', 'Initial spend (quote currency)'],
    ['addPrice', 'Additional fill price'], ['unplannedAdd', 'Unplanned additional spend'], ['plannedAdd', 'Planned additional spend'],
    ['adversePrice', 'Adverse exit price'], ['feePct', 'Fee per side (%)']] },
  { id: 'session', title: 'Session and loss limit', fields: [['start', 'Start time with UTC offset'], ['end', 'End time with UTC offset'],
    ['lossLimit', 'Session loss limit (quote currency)'], ['lossRecorded', 'Recorded loss (quote currency)']] },
];
const habitLabels: Record<Habit, string> = {
  followed_plan: 'I followed my plan', moved_stop: 'I moved my stop', chased_loss: 'I chased a loss',
  unplanned_add: 'I added without planning', skipped_review: 'I skipped my review', paused: 'I paused before acting',
};
const marketLabels: Record<JournalMarket, string> = { spot: 'Spot', perps: 'Perpetual futures', options: 'Options', memes: 'Memecoins', defi: 'DeFi' };

export function CopilotCalculators() {
  const [tool, setTool] = useState(calculators[0]!);
  return <>
    <DialogHeading title="Trading calculators" description="Use hypothetical values in a consistent quote currency." />
    <label htmlFor="copilot-tool">Calculator</label>
    <select id="copilot-tool" className="copilot-utility-input" value={tool.id} onChange={event => {
      const selection = calculators.find(item => item.id === event.target.value);
      if (selection) setTool(selection);
    }}>{calculators.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</select>
    <CalculatorForm key={tool.id} tool={tool} />
  </>;
}

export function InlineCopilotCalculator({ id, initialValues }: { id: InteractiveCalculator; initialValues?: Record<string, number> }) {
  const tool = calculators.find(item => item.id === id);
  return tool ? <CalculatorForm key={tool.id} tool={tool} initialValues={initialValues} /> : null;
}

function CalculatorForm({ tool, initialValues }: { tool: typeof calculators[number]; initialValues?: Record<string, number> }) {
  const baseId = useId();
  const pending = useRef(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState('');
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof calculateCopilot>>>();
  const expectancy = tool.id === 'expectancy';

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const invalid = tool.fields.find(([key, , choices]) => {
      const value = String(fields.get(key) ?? '').trim();
      return !value || (!choices && key !== 'start' && key !== 'end' && !/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value));
    });
    if (invalid) {
      setMissing(invalid[0]); setError('Enter a valid value to continue.');
      form.querySelector<HTMLElement>(`[name="${invalid[0]}"]`)?.focus();
      return;
    }
    pending.current = true;
    setMissing(''); setError(''); setWorking(true);
    try {
      const values = Object.fromEntries(tool.fields.map(([key, , choices]) => {
        const raw = String(fields.get(key)).trim();
        return [key, choices || key === 'start' || key === 'end' ? raw : Number(raw.replace(',', '.'))];
      }));
      setResult(await calculateCopilot(tool.id, values));
      setDirty(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The calculation couldn’t run.'); }
    finally { pending.current = false; setWorking(false); }
  }

  return <form className="copilot-utility-form" data-calculator={tool.id} onSubmit={calculate} noValidate onChange={() => {
    if (result) setDirty(true);
    setMissing('');
    setError('');
  }}>
    {expectancy && <p id={`${baseId}-units`} className="copilot-calculator-hint">Use the same currency for wins, losses and fees. Enter losses as a positive amount.</p>}
    <fieldset className="copilot-utility-fields" disabled={working} aria-label={tool.title} aria-describedby={expectancy ? `${baseId}-units` : undefined}>
      {tool.fields.map(([key, label, choices]) => {
        const id = `${baseId}-${key}`;
        const time = key === 'start' || key === 'end';
        return <div key={key}>
          <label htmlFor={id}>{label}</label>
          {choices ? <select className="copilot-utility-input" name={key} id={id}>
            {choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
          </select> : <input id={id} className="copilot-utility-input" name={key} type="text" defaultValue={initialValues?.[key]}
            inputMode={time ? 'text' : 'decimal'} autoComplete="off" aria-invalid={missing === key || undefined}
            aria-describedby={missing === key ? `${id}-error` : undefined} placeholder={time ? '2026-01-15T09:00:00+05:30' : undefined} />}
          {missing === key && <p className="copilot-error" id={`${id}-error`} role="status">{error}</p>}
        </div>;
      })}
    </fieldset>
    <Button type="submit" loading={working}>Calculate</Button>
    {error && !missing && <p className="copilot-error" role="status">{error}</p>}
    {result && <CalculatorResult result={result} expectancy={expectancy} dirty={dirty} />}
  </form>;
}

const expectancyLabels: Record<string, string> = {
  'Expected outcome per trade after costs': 'Average result per trade',
  'Average win required to break even': 'Average win to break even',
  'Reward per unit of loss before costs': 'Win size compared with loss',
};

function CalculatorResult({ result, expectancy, dirty }: {
  result: Awaited<ReturnType<typeof calculateCopilot>>; expectancy: boolean; dirty: boolean;
}) {
  const values = result.values.map(item => ({ ...item, title: expectancy ? expectancyLabels[item.label] ?? item.label : item.label,
    display: formatCopilotNumber(item.value), full: formatExactCopilotNumber(item.value),
    unit: expectancy && item.unit === 'quote currency' ? '' : item.unit }));
  const main = expectancy ? values.find(item => item.label === 'Expected outcome per trade after costs') : values.length === 1 ? values[0] : undefined;
  const secondary = values.filter(item => item !== main);
  const exact = values.filter(item => item.display !== item.full);
  const render = (item: typeof values[number], digits: string) => <div key={item.label}><dt>{item.title}</dt><dd>{digits}{item.unit && <small> {item.unit}</small>}</dd></div>;
  return <div className="copilot-utility-result">
    <div role="status" className="copilot-calculator-results" data-stale={dirty} data-paired={Boolean(main && secondary.length)}>
      {main && <dl className="copilot-calculator-main">{render(main, main.display)}</dl>}
      {secondary.length > 0 && <dl className="copilot-calculator-values">{secondary.map(item => render(item, item.display))}</dl>}
      <p className="copilot-calculator-hint">{dirty ? 'Values changed. Calculate to update the result.'
        : expectancy ? 'After fees, in the currency you entered.' : result.assumption}</p>
    </div>
    {exact.length > 0 && <details className="copilot-figure-details">
      <ReplyDetailLabel>View full numbers</ReplyDetailLabel>
      <dl className="copilot-calculator-values">{exact.map(item => render(item, item.full))}</dl>
    </details>}
  </div>;
}

export function CopilotJournal({ queryKey }: { queryKey: string[] }) {
  const client = useQueryClient();
  const journalKey = [...queryKey, 'journal'];
  const learningKey = [...queryKey, 'learning'];
  const journal = useQuery({ queryKey: journalKey, queryFn: ({ signal }) => getCopilotJournal(signal), gcTime: 0 });
  const learning = useQuery({ queryKey: learningKey, queryFn: ({ signal }) => getCopilotLearning(signal), gcTime: 0 });
  const [habit, setHabit] = useState<Habit>('followed_plan');
  const [working, setWorking] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [focus, setFocus] = useState<Habit>('followed_plan');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const requestKey = useRef<string>(crypto.randomUUID());

  async function mutate(action: () => Promise<unknown>, done: string, key: string[]) {
    if (working) return;
    setWorking(true); setStatus(''); setError('');
    try {
      await action();
      await client.invalidateQueries({ queryKey: key });
      setStatus(done);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Try again.'); }
    finally { setWorking(false); }
  }

  return <>
    <DialogHeading title="Trading journal" description="Review the decisions you made and the rules you followed." />
    <form className="copilot-utility-form" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const market = String(fields.get('market') ?? '') as JournalMarket | '';
      const recorded = String(fields.get('riskMultiple') ?? '').trim().replace('−', '-');
      const riskMultiple = recorded ? Number(recorded) : undefined;
      if (riskMultiple !== undefined && (!Number.isFinite(riskMultiple) || Math.abs(riskMultiple) > 1_000 || Number(riskMultiple.toFixed(3)) !== riskMultiple)) {
        setError('Enter a result between −1,000 and 1,000 R with up to three decimal places.');
        form.querySelector<HTMLElement>('[name="riskMultiple"]')?.focus();
        return;
      }
      void mutate(async () => {
        await recordCopilotHabit({ habit, requestKey: requestKey.current, market: market || undefined, riskMultiple });
        requestKey.current = crypto.randomUUID();
        form.reset();
      }, 'Journal entry saved.', journalKey);
    }}>
      <label htmlFor="copilot-journal-habit">What did you notice?</label>
      <select className="copilot-utility-input" id="copilot-journal-habit" name="habit" value={habit} onChange={event => {
        setHabit(event.target.value as Habit); requestKey.current = crypto.randomUUID();
      }}>{Object.entries(habitLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <div className="copilot-utility-fields" onChange={() => { requestKey.current = crypto.randomUUID(); }}>
        <div><label htmlFor="copilot-journal-market">Market (optional)</label>
          <select className="copilot-utility-input" id="copilot-journal-market" name="market">
            <option value="">Choose a market</option>
            {Object.entries(marketLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></div>
        <div><label htmlFor="copilot-journal-result">Result in R (optional)</label>
          <input className="copilot-utility-input" id="copilot-journal-result" name="riskMultiple" inputMode="decimal" autoComplete="off" placeholder="Example: −0.5…" /></div>
      </div>
      <Button type="submit" loading={working}>Save journal entry</Button>
    </form>
    {journal.isPending && <p role="status">Loading your journal…</p>}
    {journal.isError && <Button variant="outline" onClick={() => void journal.refetch()}>Reload journal</Button>}
    {journal.data && <div className="copilot-utility-result">
      <h3>Last 7 days</h3>
      {journal.data.score === null ? <p>Save an entry to start your weekly review.</p>
        : <><p><strong>{journal.data.score}% discipline score</strong>. {journal.data.positiveCount} of {journal.data.total} entries report pausing or following your plan.</p>
          <p>{journal.data.streak} consecutive journal days, measured in UTC.</p>
          {journal.data.aggregate.map(item => <p key={item.habit}>{habitLabels[item.habit]} ({item.count})</p>)}</>}
      {journal.data.entries.map(entry => <div className="copilot-journal-row" key={entry.id}>
        <div><p>{habitLabels[entry.habit]}</p><time dateTime={entry.occurredAt}>{date.format(new Date(entry.occurredAt))}</time>
          {entry.market && <p>{marketLabels[entry.market]}</p>}{entry.riskMultiple !== null && <p>{formatCopilotNumber(Number(entry.riskMultiple))} R</p>}</div>
        {removing === entry.id ? <div className="copilot-action-group"><Button variant="outline" onClick={() => setRemoving(undefined)}>Keep entry</Button>
          <Button variant="destructive" loading={working} onClick={() => void mutate(async () => {
            await deleteCopilotHabit(entry.id); setRemoving(undefined);
          }, 'Journal entry deleted.', journalKey)}>Confirm deletion</Button></div>
          : <Button variant="ghost" onClick={() => setRemoving(entry.id)}>Delete entry…</Button>}
      </div>)}
    </div>}
    {learning.data?.enabled && <form className="copilot-utility-form" onSubmit={event => {
      event.preventDefault();
      if (!consent) { setError('Select the consent checkbox to save a preference.'); return; }
      void mutate(() => saveCopilotLearning(focus), 'Coaching preference saved.', learningKey);
    }}>
      <h3>Coaching across chats</h3>
      {learning.data.preference?.focus && <p>Saved focus: {habitLabels[learning.data.preference.focus]}</p>}
      <label htmlFor="copilot-focus">Focus habit</label>
      <select className="copilot-utility-input" id="copilot-focus" name="focus" value={focus} onChange={event => setFocus(event.target.value as Habit)}>
        {Object.entries(habitLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <label className="copilot-utility-check"><input type="checkbox" name="learningConsent" checked={consent} onChange={event => setConsent(event.target.checked)} />
        Use my selected habit to tailor future chats.</label>
      <div className="copilot-action-group"><Button type="submit" loading={working}>Save preference</Button>
        {learning.data.preference && <Button type="button" variant="outline" disabled={working} onClick={() => void mutate(async () => {
          await deleteCopilotLearning(); setConsent(false);
        }, 'Coaching preference removed.', learningKey)}>Withdraw consent</Button>}</div>
    </form>}
    <p role="status">{status}</p>
    {error && <p className="copilot-error" role="status">{error}</p>}
  </>;
}
