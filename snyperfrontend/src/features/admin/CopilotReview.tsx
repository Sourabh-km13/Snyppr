import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCopilotReview, grantCopilotCreditsByEmail, openCopilotReport } from '../../api/copilot';
import { Button } from '../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../components/workspace-ui/dialog';
import { ConsultationError, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { Input } from '../../components/ui/Input';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const numbers = new Intl.NumberFormat();
const states: Record<string, string> = { queued: 'Queued', working: 'Working', replied: 'Completed', care: 'Care response',
  redirected: 'Redirected', failed: 'Failed', stopped: 'Stopped' };

export function CopilotReview({ userId }: { userId: string }) {
  const [selection, setSelection] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const overview = useQuery({ queryKey: ['admin', userId, 'copilot-review'], queryFn: ({ signal }) => getCopilotReview(signal), gcTime: 0, retry: false });
  const excerpt = useQuery({ queryKey: ['admin', userId, 'copilot-report', selection],
    queryFn: ({ signal }) => openCopilotReport(selection!, signal), enabled: Boolean(selection), gcTime: 0, retry: false, refetchOnWindowFocus: false });
  return <section className="admin-dashboard-panel" aria-labelledby="copilot-review-heading">
    <header className="admin-dashboard-panel-header"><h2 id="copilot-review-heading">Co-pilot review</h2></header>
    <GrantCredits />
    {overview.isPending && <ConsultationSkeleton label="Loading Co-pilot review" />}
    {overview.isError && <ConsultationError error={overview.error} retry={() => void overview.refetch()} />}
    {overview.data && <div className="space-y-4 px-4 pb-4">
      <h3>Last 7 days</h3>
      {overview.data.outcomes.length ? <dl className="consult-detail-list">{overview.data.outcomes.map(outcome => <div key={outcome.state}>
        <dt>{states[outcome.state] ?? outcome.state}</dt><dd>{numbers.format(outcome.count)} turns · {numbers.format(outcome.inputTokens + outcome.outputTokens)} generation tokens</dd>
      </div>)}</dl> : <p>No turns recorded yet.</p>}
      <h3>Replies shared for review</h3>
      {overview.data.reports.length ? <ul className="space-y-1">{overview.data.reports.map(report => <li key={report.id}>
        <Button variant="outline" className="min-h-11" onClick={event => { trigger.current = event.currentTarget; setSelection(report.id); }}>
          Open reply from {date.format(new Date(report.createdAt))}
        </Button>
      </li>)}</ul> : <p>No reports to review.</p>}
    </div>}
    <WorkspaceDialog open={Boolean(selection)} onOpenChange={open => { if (!open) setSelection(undefined); }} returnFocus={trigger}>
      <DialogHeading title="Reported Co-pilot reply" description="This excerpt was shared by the account owner." />
      {excerpt.isPending && <p role="status">Loading excerpt…</p>}
      {excerpt.isError && <ConsultationError error={excerpt.error} />}
      {excerpt.data && <div role="region" aria-label="Shared reply excerpt" className="max-h-64 overflow-auto whitespace-pre-wrap break-words" tabIndex={0}>
        {excerpt.data.text}
      </div>}
    </WorkspaceDialog>
  </section>;
}

function GrantCredits() {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const request = useRef<{ key: string; fingerprint: string } | undefined>(undefined);
  return <form className="space-y-3 px-4 pb-4" noValidate onSubmit={async event => {
    event.preventDefault();
    if (working) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email') ?? '').trim().toLowerCase();
    const amount = Number(values.get('amount'));
    setStatus(''); setError('');
    if (!email || !Number.isInteger(amount) || amount < 1 || amount > 10_000) {
      setError(!email ? 'Enter the account email.' : 'Enter a whole number from 1 to 10,000.');
      form.querySelector<HTMLElement>(!email ? '[name="email"]' : '[name="amount"]')?.focus();
      return;
    }
    const fingerprint = `${email}:${amount}`;
    if (request.current?.fingerprint !== fingerprint) request.current = { key: crypto.randomUUID(), fingerprint };
    setWorking(true);
    try {
      await grantCopilotCreditsByEmail(email, amount, request.current.key);
      setStatus(`Granted ${numbers.format(amount)} credits.`);
      request.current = undefined;
      form.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The credit grant couldn’t be saved.'); }
    finally { setWorking(false); }
  }}>
    <h3>Grant credits</h3>
    <Input label="Account email" name="email" type="email" autoComplete="off" spellCheck={false} readOnly={working} />
    <Input label="Credit amount" name="amount" inputMode="numeric" autoComplete="off" readOnly={working} />
    <Button type="submit" loading={working}>Grant credits</Button>
    {error && <p role="status">{error}</p>}
    {status && <p role="status">{status}</p>}
  </form>;
}
