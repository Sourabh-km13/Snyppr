import { Activity, lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, CalendarDays, CandlestickChart, UsersRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { authenticatedRequest, loadAccount, useAuthStore } from '../../state/useAuthStore';
import { getCopilotBootstrap } from '../../api/copilot';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { notify } from '@/components/feedback/notify';
import { Input } from '../../components/ui/Input';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { CopilotReview } from './CopilotReview';
import './admin-dashboard.css';

const AdminConsultationsPage = lazy(() => import('../consultations/AdminConsultationsPage'));
const AccountCharts = lazy(() => import('./AccountCharts'));
const accountFreshness = { staleTime: 30_000, gcTime: 60_000, retry: false } as const;
const tabs = ['Users', 'Subscriptions', 'Activity'] as const;
const accountTabs = tabs.map(value => ({ value, label: value }));
const adminViews = [
  { value: 'users', label: 'Users', to: '/admin', icon: <UsersRound size={18} /> },
  { value: 'consultations', label: 'Consultations', to: '/admin?view=consultations', icon: <CalendarDays size={18} /> },
];
type Tab = typeof tabs[number];
type AccountIdentity = { fullName: string; email: string };
type AccountContact = AccountIdentity & { phone: string };
type UserRow = AccountContact & { id: string; role: string; status: string; plan: string; createdAt: string };
type SubscriptionRow = {
  id: string; user: AccountContact; plan: string; startsAt: string; endsAt: string | null;
  scheduledEndsAt: string | null; terminationReason: string | null;
};
type ActivityRow = {
  id: string; kind: string; subject: AccountContact | null; actor: AccountIdentity | null;
  databaseActor: string | null; occurredAt: string; details: Record<string, string>;
};
type Page = { items: (UserRow | SubscriptionRow | ActivityRow)[]; hasMore: boolean };
type Metrics = { users: { total: number; active: number; suspended: number }; subscriptions: Record<string, number> };

const columns: Record<Tab, string[]> = {
  Users: ['Account', 'Role', 'Status', 'Plan', 'Joined'],
  Subscriptions: ['Account', 'Plan', 'Starts', 'Effective end', 'Scheduled end', 'Reason', 'Action'],
  Activity: ['Event', 'When', 'Account', 'Actor', 'Details'],
};
const date = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';

function AccountDetails({ account }: { account: (AccountIdentity & { phone?: string }) | null }) {
  if (!account) return '—';
  return <span className="admin-dashboard-contact">
    <strong>{account.fullName}</strong>
    <span>{account.email}</span>
    {account.phone && <span className="tabular-nums">{account.phone}</span>}
  </span>;
}

function AdminAccounts({ userId }: { userId: string }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('Users');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ kind: 'user'; row: UserRow } | { kind: 'revoke'; row: SubscriptionRow } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const offsets = useRef<Partial<Record<Tab, number>>>({});
  const submission = useRef(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [updated, setUpdated] = useState<{ id: string; previousEnd: string | null; revision: number }>();
  const list = useQuery({ ...accountFreshness, queryKey: ['admin', userId, tab, page],
    queryFn: ({ signal }) => authenticatedRequest<Page>(`/admin/${tab.toLowerCase()}?page=${page}`, { signal }) });
  const showTable = list.isSuccess && list.data.items.length > 0;

  useLayoutEffect(() => {
    if (showTable && scroll.current) scroll.current.scrollLeft = offsets.current[tab] ?? 0;
  }, [showTable, tab, page]);

  async function revoke(event: React.FormEvent) {
    event.preventDefault();
    if (dialog?.kind !== 'revoke' || submission.current) return;
    const target = dialog.row;
    submission.current = true;
    setWorking(true);
    setError('');
    try {
      await authenticatedRequest(`/admin/subscriptions/${target.id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
      if (useAuthStore.getState().currentUser?.id !== userId) return;
      setUpdated(previous => ({ id: target.id, previousEnd: target.endsAt, revision: (previous?.revision ?? 0) + 1 }));
      setDialogOpen(false);
      notify.success({ title: 'Subscription revoked', description: 'The account is now on Free.' });
      await Promise.allSettled([client.invalidateQueries({ queryKey: ['admin', userId] }), loadAccount()]);
    } catch (error) { setError((error as Error).message); }
    finally { submission.current = false; setWorking(false); }
  }

  function openDialog(next: NonNullable<typeof dialog>, trigger: HTMLButtonElement) {
    returnFocus.current = trigger;
    setReason('');
    setError('');
    setDialog(next);
    setDialogOpen(true);
  }

  return <section className="admin-dashboard-panel admin-dashboard-accounts" aria-labelledby="admin-records-heading">
    <header className="admin-dashboard-panel-header"><h2 id="admin-records-heading" tabIndex={-1}>Account records</h2></header>
    <AnimatedTabs label="Account sections" variant="underline" value={tab} items={accountTabs}
      onValueChange={next => {
        setTab(next);
        setPage(1);
      }}>
    <AnimatedContent className="admin-dashboard-records" transitionKey={`${tab}:${page}`} mode="fade" ready={!list.isPending}>
      {list.isPending && <ConsultationSkeleton label={`Loading ${tab.toLowerCase()}`} />}
      {list.isError && <ConsultationError error={list.error} retrying={list.isFetching} retry={() => { void list.refetch(); }} />}
      {list.isSuccess && list.data.items.length === 0 && <p className="admin-dashboard-empty">No {tab.toLowerCase()} on this page.</p>}
      {showTable && <div ref={scroll} className="admin-dashboard-scroll" role="region" aria-label={tab} tabIndex={0}
        onScroll={event => { offsets.current[tab] = event.currentTarget.scrollLeft; }}><table className="admin-dashboard-table">
        <caption className="sr-only">{tab}</caption>
        <thead><tr>{columns[tab].map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{list.data.items.map(row => {
          let cells: ReactNode[];
          if ('role' in row) {
            cells = [<button type="button" className="admin-dashboard-user-link" aria-haspopup="dialog"
              onClick={event => openDialog({ kind: 'user', row }, event.currentTarget)}>
              <AccountDetails account={row} />
            </button>, row.role, row.status, row.plan, date(row.createdAt)];
          } else if ('startsAt' in row) {
            const now = Date.now();
            const canRevoke = row.plan !== 'FREE' && Date.parse(row.startsAt) <= now && !!row.endsAt && Date.parse(row.endsAt) > now;
            cells = [<AccountDetails account={row.user} />, row.plan, date(row.startsAt), date(row.endsAt),
              date(row.scheduledEndsAt), row.terminationReason,
              canRevoke && <Button className="min-h-11" variant="outline"
                onClick={event => openDialog({ kind: 'revoke', row }, event.currentTarget)}>Revoke</Button>,
            ];
          } else {
            cells = [row.kind.replaceAll('_', ' '), date(row.occurredAt), <AccountDetails account={row.subject} />,
              row.actor ? <AccountDetails account={row.actor} /> : row.databaseActor,
              Object.entries(row.details).map(([key, value]) => `${key}: ${value}`).join(', '),
            ];
          }
          const highlight = updated?.id === row.id && 'startsAt' in row && row.endsAt !== updated.previousEnd;
          return <AnimatedContent as="tr" key={row.id} mode="highlight" ready={highlight} transitionKey={highlight ? updated.revision : 0}>
            {cells.map((cell, index) => <td key={columns[tab][index]}>{cell || '—'}</td>)}
          </AnimatedContent>;
        })}</tbody>
      </table></div>}
      <ConsultationPagination page={page} hasMore={Boolean(list.data?.hasMore)} loading={list.isPending} onPage={setPage} label="Account pages" />
    </AnimatedContent>
    </AnimatedTabs>
    <WorkspaceDialog open={dialogOpen} onOpenChange={setDialogOpen} busy={working} returnFocus={returnFocus}
      fallbackFocus={() => document.getElementById('admin-records-heading')}>
      {dialog?.kind === 'user' && <>
        <DialogHeading title={dialog.row.fullName} description="Account details" />
        <dl className="consult-detail-list">
          <div><dt>Email</dt><dd>{dialog.row.email}</dd></div>
          <div><dt>Phone</dt><dd>{dialog.row.phone || '—'}</dd></div>
          <div><dt>Role</dt><dd>{dialog.row.role}</dd></div>
          <div><dt>Status</dt><dd>{dialog.row.status}</dd></div>
          <div><dt>Plan</dt><dd>{dialog.row.plan}</dd></div>
          <div><dt>Joined</dt><dd>{date(dialog.row.createdAt)}</dd></div>
        </dl>
      </>}
      {dialog?.kind === 'revoke' && <>
        <DialogHeading title={`Revoke ${dialog.row.plan} subscription`} description="This account will return to Free immediately." busy={working} />
        <form onSubmit={revoke} className="space-y-3" aria-busy={working}>
          <AccountDetails account={dialog.row.user} />
          <Input label="Reason" data-dialog-initial="preferred" value={reason} onChange={e => setReason(e.target.value)} required maxLength={240} disabled={working} />
          {error && <ConsultationError error={new Error(error)} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" className="min-h-11" variant="outline" onClick={() => setDialogOpen(false)} disabled={working}>Cancel</Button>
            <Button type="submit" className="min-h-11" variant="destructive" loading={working} loadingText="Revoking…">Confirm revocation</Button>
          </div>
        </form>
      </>}
    </WorkspaceDialog>
  </section>;
}

function AccountOverview({ userId }: { userId: string }) {
  const metrics = useQuery({ ...accountFreshness, queryKey: ['admin', userId, 'dashboard'],
    queryFn: ({ signal }) => authenticatedRequest<Metrics>('/admin/dashboard', { signal }), refetchOnWindowFocus: true });
  return <section className="admin-dashboard-panel" aria-labelledby="admin-accounts-heading">
    <header className="admin-dashboard-panel-header"><h2 id="admin-accounts-heading"><UsersRound size={18} aria-hidden="true" /> Accounts</h2></header>
    {metrics.isPending && <ConsultationSkeleton label="Loading account counts" />}
    {metrics.isError && <ConsultationError error={metrics.error} retrying={metrics.isFetching} retry={() => { void metrics.refetch(); }} />}
    {metrics.isSuccess && <Suspense fallback={<ConsultationSkeleton label="Loading account charts" />}>
      <AccountCharts users={metrics.data.users} subscriptions={metrics.data.subscriptions} />
    </Suspense>}
  </section>;
}

export default function AdminPage() {
  const accountId = useAuthStore(state => state.currentUser?.id);
  const canManageUsers = useAuthStore(state => Boolean(state.currentUser?.developmentAdmin));
  const [search] = useSearchParams();
  const copilot = useQuery({ queryKey: ['admin', accountId, 'copilot-availability'], enabled: Boolean(accountId),
    retry: false, queryFn: ({ signal }) => getCopilotBootstrap(signal) });
  const showConsultations = !canManageUsers || search.get('view') === 'consultations';
  const [navigation, setNavigation] = useState({ showConsultations, visited: showConsultations, revision: 0 });
  if (navigation.showConsultations !== showConsultations) {
    setNavigation({ showConsultations, visited: navigation.visited || showConsultations, revision: navigation.revision + 1 });
  }
  if (!accountId) return null;
  return <div className="admin-dashboard">
    <header className="admin-dashboard-heading">
      <h1>Administration</h1>
      <Button asChild variant="outline" className="min-h-11 px-4"><Link to="/admin/charts"><CandlestickChart aria-hidden="true" /> Admin Charts <ArrowUpRight aria-hidden="true" /></Link></Button>
    </header>
    {canManageUsers && <AnimatedTabs kind="navigation" label="Administration views" className="admin-dashboard-views"
      value={showConsultations ? 'consultations' : 'users'} items={adminViews} />}
    <div className="admin-dashboard-content">
      {canManageUsers && <Activity mode={showConsultations ? 'hidden' : 'visible'} key={`users-${accountId}`}>
        <AnimatedContent className="admin-dashboard-view" transitionKey={navigation.revision}>
          <AccountOverview userId={accountId} /><AdminAccounts userId={accountId} />
        </AnimatedContent>
      </Activity>}
      {navigation.visited && <Activity mode={showConsultations ? 'visible' : 'hidden'} key={`consultations-${accountId}`}>
        <Suspense fallback={<ConsultationSkeleton label="Loading consultation workspace" />}>
          <AnimatedContent className="admin-dashboard-view" transitionKey={navigation.revision} animateOnMount>
            <AdminConsultationsPage />
          </AnimatedContent>
        </Suspense>
      </Activity>}
      {copilot.data?.chatEnabled && <CopilotReview userId={accountId} />}
    </div>
  </div>;
}
