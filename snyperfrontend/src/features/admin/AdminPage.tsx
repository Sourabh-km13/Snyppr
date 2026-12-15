import { lazy, Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, CalendarDays, CandlestickChart, UsersRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { authenticatedRequest, loadAccount, useAuthStore } from '../../state/useAuthStore';
import { Button } from '@/components/workspace-ui/button';
import { Input } from '../../components/ui/Input';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import AccountCharts from './AccountCharts';
import './admin-dashboard.css';

const AdminConsultationsPage = lazy(() => import('../consultations/AdminConsultationsPage'));
const accountFreshness = { staleTime: 30_000, gcTime: 60_000, retry: false } as const;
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

function AdminAccounts({ userId }: { userId: string }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('Users');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Row | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const list = useQuery({ ...accountFreshness, queryKey: ['admin', userId, tab, page],
    queryFn: ({ signal }) => authenticatedRequest<Page>(`/admin/${tab.toLowerCase()}?page=${page}`, { signal }) });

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

  return <section className="admin-dashboard-panel admin-dashboard-accounts" aria-labelledby="admin-records-heading">
    <header className="admin-dashboard-panel-header"><h2 id="admin-records-heading">Account records</h2></header>
    <div aria-label="Account sections" role="group" className="admin-dashboard-tabs">
      {tabs.map(item => <Button key={item} className="min-h-11 px-4" aria-pressed={tab === item} variant="ghost" onClick={() => {
        if (item === tab) return;
        setTab(item);
        setPage(1);
        setTarget(null);
      }}>{item}</Button>)}
    </div>
    {message && <p role="status">{message}</p>}
    {target && <div className="admin-dashboard-revocation">
      <form onSubmit={revoke} className="space-y-3">
        <h2 className="font-bold">Revoke {target.plan} subscription</h2>
        <p className="text-sm">Account {target.userId} will return to FREE immediately.</p>
        <Input label="Reason" autoFocus value={reason} onChange={e => setReason(e.target.value)} required maxLength={240} disabled={working} />
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11" variant="destructive" disabled={working}>{working ? 'Revoking…' : 'Confirm revocation'}</Button><Button type="button" className="min-h-11" variant="outline" onClick={() => setTarget(null)} disabled={working}>Cancel</Button></div>
      </form>
    </div>}
    <div className="admin-dashboard-records">
      {list.isPending && <ConsultationSkeleton label={`Loading ${tab.toLowerCase()}`} />}
      {list.isError && <ConsultationError error={list.error} retrying={list.isFetching} retry={() => { void list.refetch(); }} />}
      {list.isSuccess && list.data.items.length === 0 && <p className="admin-dashboard-empty">No {tab.toLowerCase()} on this page.</p>}
      {list.isSuccess && !!list.data.items.length && <div className="admin-dashboard-scroll" role="region" aria-label={tab} tabIndex={0}><table className="admin-dashboard-table">
        <caption className="sr-only">{tab}</caption>
        <thead><tr>{columns[tab].map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{list.data.items.map(row => {
          const canRevoke = row.plan !== 'FREE' && Number(new Date(row.startsAt ?? '')) <= Date.now() && Number(new Date(row.endsAt ?? '')) > Date.now();
          const cells = tab === 'Users' ? [row.fullName, row.email, row.role, row.status, row.plan] : tab === 'Subscriptions' ? [
            row.userId, row.plan, date(row.startsAt), date(row.endsAt), date(row.scheduledEndsAt), row.terminationReason,
            canRevoke && <Button className="min-h-11" variant="outline" onClick={() => { setTarget(row); setReason(''); setError(''); setMessage(''); }}>Revoke</Button>,
          ] : [row.kind?.replaceAll('_', ' '), date(row.occurredAt), row.subjectUserId, row.actorUserId ?? row.databaseActor,
            Object.entries(row.details ?? {}).map(([key, value]) => `${key}: ${value}`).join(', ')];
          return <tr key={row.id}>{cells.map((cell, index) => <td key={columns[tab][index]}>{cell || '—'}</td>)}</tr>;
        })}</tbody>
      </table></div>}
      <ConsultationPagination page={page} hasMore={Boolean(list.data?.hasMore)} loading={list.isPending} onPage={setPage} label="Account pages" />
    </div>
  </section>;
}

function AccountOverview({ userId }: { userId: string }) {
  const metrics = useQuery({ ...accountFreshness, queryKey: ['admin', userId, 'dashboard'],
    queryFn: ({ signal }) => authenticatedRequest<Metrics>('/admin/dashboard', { signal }), refetchOnWindowFocus: true });
  return <section className="admin-dashboard-panel" aria-labelledby="admin-accounts-heading">
    <header className="admin-dashboard-panel-header"><h2 id="admin-accounts-heading"><UsersRound size={18} aria-hidden="true" /> Accounts</h2></header>
    {metrics.isPending && <ConsultationSkeleton label="Loading account counts" />}
    {metrics.isError && <ConsultationError error={metrics.error} retrying={metrics.isFetching} retry={() => { void metrics.refetch(); }} />}
    {metrics.isSuccess && <AccountCharts users={metrics.data.users} subscriptions={metrics.data.subscriptions} />}
  </section>;
}

export default function AdminPage() {
  const accountId = useAuthStore(state => state.currentUser?.id);
  const canManageUsers = useAuthStore(state => Boolean(state.currentUser?.developmentAdmin));
  const [search] = useSearchParams();
  const showConsultations = !canManageUsers || search.get('view') === 'consultations';
  if (!accountId) return null;
  return <div className="admin-dashboard">
    <header className="admin-dashboard-heading">
      <h1>Administration</h1>
      <Button asChild variant="outline" className="min-h-11 px-4"><Link to="/admin/charts"><CandlestickChart aria-hidden="true" /> Admin Charts <ArrowUpRight aria-hidden="true" /></Link></Button>
    </header>
    {canManageUsers && <nav className="admin-dashboard-views" aria-label="Administration views">
        <Link to="/admin" preventScrollReset aria-current={showConsultations ? undefined : 'page'}><UsersRound size={18} aria-hidden="true" />Users</Link>
        <Link to="/admin?view=consultations" preventScrollReset aria-current={showConsultations ? 'page' : undefined}><CalendarDays size={18} aria-hidden="true" />Consultations</Link>
    </nav>}
    <div className="admin-dashboard-content">
      {showConsultations ? <Suspense fallback={<ConsultationSkeleton label="Loading consultation workspace" />}><AdminConsultationsPage /></Suspense>
        : <><AccountOverview userId={accountId} /><AdminAccounts userId={accountId} /></>}
    </div>
  </div>;
}
