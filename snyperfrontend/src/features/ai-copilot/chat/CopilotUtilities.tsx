import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { deleteCopilotHabit, deleteCopilotLearning, getCopilotJournal, getCopilotLearning,
  recordCopilotHabit, saveCopilotLearning, type Habit, type JournalMarket } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading } from '../../../components/workspace-ui/dialog';
import { formatCopilotNumber } from './copilot-display';

export { CopilotCalculators, InlineCopilotCalculator } from './CopilotCalculators';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const habitLabels: Record<Habit, string> = {
  followed_plan: 'I followed my plan', moved_stop: 'I moved my stop', chased_loss: 'I chased a loss',
  unplanned_add: 'I added without planning', skipped_review: 'I skipped my review', paused: 'I paused before acting',
};
const marketLabels: Record<JournalMarket, string> = { spot: 'Spot', perps: 'Perpetual futures', options: 'Options', memes: 'Memecoins', defi: 'DeFi' };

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
