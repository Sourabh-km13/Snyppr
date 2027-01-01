import { Activity, lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CalendarDays, CandlestickChart, Monitor, UsersRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { authenticatedRequest, useAuthStore } from '../../state/useAuthStore';
import { getCopilotBootstrap } from '../../api/copilot';
import { Button } from '@/components/workspace-ui/button';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { ConsultationError, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { AdminAccounts } from './AdminAccounts';
import { AdminSessions } from './AdminSessions';
import { accountFreshness } from './admin-accounts-api';
import { CopilotReview } from './CopilotReview';
import './admin-dashboard.css';

const AdminConsultationsPage = lazy(() => import('../consultations/AdminConsultationsPage'));
const AccountCharts = lazy(() => import('./AccountCharts'));
const adminViews = [
  { value: 'users', label: 'Users', to: '/admin', icon: <UsersRound size={18} /> },
  { value: 'consultations', label: 'Consultations', to: '/admin?view=consultations', icon: <CalendarDays size={18} /> },
  { value: 'sessions', label: 'Sessions', to: '/admin?view=sessions', icon: <Monitor size={18} /> },
];
type Metrics = { users: { total: number; active: number; suspended: number }; subscriptions: Record<string, number> };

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
  const canManageUsers = useAuthStore(state => Boolean(state.currentUser?.adminAccess));
  const [search] = useSearchParams();
  const copilot = useQuery({ queryKey: ['admin', accountId, 'copilot-availability'], enabled: Boolean(accountId),
    retry: false, queryFn: ({ signal }) => getCopilotBootstrap(signal) });
  const showConsultations = !canManageUsers || search.get('view') === 'consultations';
  const view = showConsultations ? 'consultations' : search.get('view') === 'sessions' ? 'sessions' : 'users';
  const [navigation, setNavigation] = useState({ view, visited: showConsultations, revision: 0 });
  if (navigation.view !== view) {
    setNavigation({ view, visited: navigation.visited || showConsultations, revision: navigation.revision + 1 });
  }
  if (!accountId) return null;
  return <div className="admin-dashboard">
    <header className="admin-dashboard-toolbar">
      {canManageUsers && <AnimatedTabs kind="navigation" label="Administration views" className="admin-dashboard-views"
        value={view} items={adminViews} />}
      <Button asChild variant="outline" className="min-h-11 px-4"><Link to="/admin/charts"><CandlestickChart aria-hidden="true" /> Admin Charts <ArrowUpRight aria-hidden="true" /></Link></Button>
    </header>
    <div className="admin-dashboard-content">
      {canManageUsers && <Activity mode={view === 'users' ? 'visible' : 'hidden'} key={`users-${accountId}`}>
        <AnimatedContent className="admin-dashboard-view" transitionKey={navigation.revision}>
          <AccountOverview userId={accountId} /><AdminAccounts userId={accountId} />
        </AnimatedContent>
      </Activity>}
      {canManageUsers && view === 'sessions' && <AnimatedContent className="admin-dashboard-view" transitionKey={navigation.revision}>
        <AdminSessions userId={accountId} />
      </AnimatedContent>}
      {navigation.visited && <Activity mode={showConsultations ? 'visible' : 'hidden'} key={`consultations-${accountId}`}>
        <Suspense fallback={<ConsultationSkeleton label="Loading consultation workspace" />}>
          <AnimatedContent className="admin-dashboard-view" transitionKey={navigation.revision} animateOnMount>
            <AdminConsultationsPage />
          </AnimatedContent>
        </Suspense>
      </Activity>}
      {view !== 'sessions' && copilot.data?.chatEnabled && <CopilotReview userId={accountId} />}
    </div>
  </div>;
}
