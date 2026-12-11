import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authenticatedRequest, loadAccount, useAuthStore } from '../../state/useAuthStore';
import { Button } from '../../components/ui/Button';
import { GlassCard } from '../../components/ui/GlassCard';
import { Input } from '../../components/ui/Input';

const tabs = ['Users', 'Subscriptions', 'Activity'] as const;
type Tab = typeof tabs[number];
type Row = { id: string; email?: string; fullName?: string; role?: string; status?: string; plan?: string;
  userId?: string; startsAt?: string; endsAt?: string | null; scheduledEndsAt?: string | null; terminationReason?: string | null;
  kind?: string; subjectUserId?: string | null; actorUserId?: string | null; databaseActor?: string | null;
  occurredAt?: string; details?: Record<string, string> };
type Page = { items: Row[]; hasMore: boolean };
type Metrics = { users: { total: number; active: number; suspended: number }; subscriptions: Record<string, number> };

const columns: Record<Tab, string[]> = {
  Users: ['Name', 'Email', 'Role', 'Status', 'Plan'],
  Subscriptions: ['Account ID', 'Plan', 'Starts', 'Effective end', 'Scheduled end', 'Reason', 'Action'],
  Activity: ['Event', 'When', 'Account ID', 'Actor', 'Details'],
};
const date = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';

export default function AdminPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('Users');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Row | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const metrics = useQuery({ queryKey: ['admin', userId, 'dashboard'], queryFn: () => authenticatedRequest<Metrics>('/admin/dashboard'), retry: false, gcTime: 0 });
  const list = useQuery({ queryKey: ['admin', userId, tab, page], queryFn: () => authenticatedRequest<Page>(`/admin/${tab.toLowerCase()}?page=${page}`), retry: false, gcTime: 0 });

  async function revoke(event: React.FormEvent) {
    event.preventDefault();
    if (!target || working) return;
    setWorking(true);
    setError('');
    try {
      await authenticatedRequest(`/admin/subscriptions/${target.id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
      setTarget(null);
      setMessage('Subscription revoked. The account is now on FREE.');
      await Promise.allSettled([client.invalidateQueries({ queryKey: ['admin', userId] }), loadAccount()]);
    } catch (error) { setError((error as Error).message); }
    finally { setWorking(false); }
  }

  return <section className="mx-auto max-w-7xl space-y-5">
    <h1 className="text-2xl font-bold">Administration</h1>
    {metrics.error && <p role="alert">{metrics.error.message} <button className="underline" onClick={() => void metrics.refetch()}>Retry</button></p>}
    {metrics.data && <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
      {Object.entries({ Accounts: metrics.data.users.total, Active: metrics.data.users.active, Suspended: metrics.data.users.suspended, ...metrics.data.subscriptions }).map(([label, value]) => (
        <GlassCard className="p-4" key={label} hoverEffect={false}><h2 className="text-sm text-[var(--text-muted)]">{label}</h2><p className="mt-1 text-xl font-semibold">{value}</p></GlassCard>
      ))}
    </div>}
    <nav aria-label="Admin sections" className="flex flex-wrap gap-2">
      {tabs.map(item => <Button key={item} size="sm" aria-pressed={tab === item} variant={tab === item ? 'primary' : 'secondary'} onClick={() => { setTab(item); setPage(1); setTarget(null); }}>{item}</Button>)}
    </nav>
    {message && <p role="status">{message}</p>}
    {target && <GlassCard className="p-4" hoverEffect={false}>
      <form onSubmit={revoke} className="space-y-3">
        <h2 className="font-bold">Revoke {target.plan} subscription</h2>
        <p className="text-sm">Account {target.userId} will return to FREE immediately.</p>
        <Input label="Reason" autoFocus value={reason} onChange={e => setReason(e.target.value)} required maxLength={240} disabled={working} />
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2"><Button type="submit" isLoading={working}>Confirm revocation</Button><Button variant="secondary" onClick={() => setTarget(null)} disabled={working}>Cancel</Button></div>
      </form>
    </GlassCard>}
    <GlassCard className="p-4 space-y-4" hoverEffect={false}>
      <h2 className="text-lg font-bold">{tab}</h2>
      {list.isPending && <p role="status">Loading {tab.toLowerCase()}…</p>}
      {list.error && <p role="alert">{list.error.message} <button className="underline" onClick={() => void list.refetch()}>Retry</button></p>}
      {list.data?.items.length === 0 && <p>No records on this page.</p>}
      {!!list.data?.items.length && <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{columns[tab].map(column => <th scope="col" className="p-2" key={column}>{column}</th>)}</tr></thead>
        <tbody>{list.data.items.map(row => {
          const canRevoke = row.plan !== 'FREE' && Number(new Date(row.startsAt ?? '')) <= Date.now() && Number(new Date(row.endsAt ?? '')) > Date.now();
          const cells = tab === 'Users' ? [row.fullName, row.email, row.role, row.status, row.plan] : tab === 'Subscriptions' ? [
            row.userId, row.plan, date(row.startsAt), date(row.endsAt), date(row.scheduledEndsAt), row.terminationReason,
            canRevoke && <Button size="sm" variant="secondary" onClick={() => { setTarget(row); setReason(''); setError(''); setMessage(''); }}>Revoke</Button>,
          ] : [row.kind?.replaceAll('_', ' '), date(row.occurredAt), row.subjectUserId, row.actorUserId ?? row.databaseActor,
            Object.entries(row.details ?? {}).map(([key, value]) => `${key}: ${value}`).join(', ')];
          return <tr className="border-t border-[var(--border-subtle)]" key={row.id}>{cells.map((cell, index) => <td className="p-2 align-top" key={columns[tab][index]}>{cell || '—'}</td>)}</tr>;
        })}</tbody>
      </table></div>}
      <div className="flex items-center gap-3"><Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page}</span><Button size="sm" variant="secondary" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>Next</Button></div>
    </GlassCard>
  </section>;
}
