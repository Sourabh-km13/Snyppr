import React, { lazy, Suspense } from 'react';
import { createBrowserRouter, Link, Navigate, RouterProvider, Outlet, ScrollRestoration, useLocation, useNavigate, useNavigation } from 'react-router-dom';
import { AppShell } from '../../layouts/AppShell';
import { AuthLayout } from '../../layouts/AuthLayout';
import { restoreSession, useAuthStore } from '../../state/useAuthStore';
import { useQueryClient } from '@tanstack/react-query';
import { calendarEventLink } from '../../features/calendar/calendar-link';
import { ChartsPageSkeleton } from '../../features/charts/ChartLoading';
import { Button } from '@/components/workspace-ui/button';

// Lazy-loaded pages
const LandingPage = lazy(() => import('../../features/landing/LandingPage'));
const PricingPage = lazy(() => import('../../features/pricing/PricingPage'));
const LoginPage = lazy(() => import('../../features/auth/LoginPage'));
const SignupPage = lazy(() => import('../../features/auth/SignupPage'));
const SignupEmailPage = lazy(() => import('../../features/auth/SignupEmailPage'));
const AdminPage = lazy(() => import('../../features/admin/AdminPage'));
const OTPVerificationPage = lazy(() => import('../../features/auth/OTPVerificationPage'));
const UserDashboardPage = lazy(() => import('../../features/dashboard/UserDashboardPage'));
const TradersDirectoryPage = lazy(() => import('../../features/traders/TradersDirectoryPage'));
const TraderProfilePage = lazy(() => import('../../features/traders/TraderProfilePage'));
const WatchlistPage = lazy(() => import('../../features/watchlist/WatchlistPage'));
const NotificationsPage = lazy(() => import('../../features/notifications/NotificationsPage'));
const SubscriptionsPage = lazy(() => import('../../features/subscriptions/SubscriptionsPage'));
const ConsultationsPage = lazy(() => import('../../features/consultations/ConsultationsPage'));
const CalendarPage = lazy(() => import('../../features/calendar/CalendarPage'));
const ProfilePage = lazy(() => import('../../features/profile/ProfilePage'));
const SettingsPage = lazy(() => import('../../features/settings/SettingsPage'));
const PerformancePage = lazy(() => import('../../features/performance/PerformancePage'));
const ContactPage = lazy(() => import('../../features/contact/ContactPage'));
const ForgotPasswordPage = lazy(() => import('../../features/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../../features/auth/ResetPasswordPage'));
const AboutPage = lazy(() => import('../../features/landing/AboutPage'));
const TestimonialsPage = lazy(() => import('../../features/landing/TestimonialsPage'));
const PublicContactPage = lazy(() => import('../../features/landing/PublicContactPage'));
const TermsPage = lazy(() => import('../../features/landing/TermsPage'));
const PrivacyPage = lazy(() => import('../../features/landing/PrivacyPage'));
const RefundPage = lazy(() => import('../../features/landing/RefundPage'));
const NewsPage = lazy(() => import('../../features/news/NewsPage'));
const AICopilotPage = lazy(() => import('../../features/ai-copilot/AICopilotPage'));

const PageLoader = () => (
  <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-[var(--bg-base)]/60 backdrop-blur-sm">
    <div className="flex flex-col items-center gap-4">
      <div className="w-12 h-12 rounded-full border-[3px] border-[var(--brand-primary)]/20 border-t-[var(--brand-primary)] animate-spin shadow-[0_0_20px_var(--brand-primary)]" />
      <p className="text-xs font-semibold text-[var(--text-muted)] tracking-widest uppercase animate-pulse">Loading...</p>
    </div>
  </div>
);

// Keep fast route changes immediate. A quiet progress line appears only for
// genuinely pending pathname changes, never for chart query-parameter changes.
const NavigationProgress = () => {
  const navigation = useNavigation();
  const pathname = useLocation().pathname;
  const pending = navigation.state !== 'idle' && navigation.location?.pathname !== pathname;
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    if (!pending) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), 140);
    return () => clearTimeout(timer);
  }, [pending]);

  if (!pending || !visible) return null;

  return (
      <div role="status" aria-label="Loading page" className="pointer-events-none fixed top-0 left-0 right-0 z-[9999] h-0.5 bg-[var(--brand-primary)]/15">
        <div
          className="h-full bg-[var(--brand-primary)] rounded-full motion-safe:animate-[nav-progress_1s_linear_infinite]"
        />
      </div>
  );
};

const WorkspacePageLoader = () => (
  <div className="workspace-page-loading" role="status"><span className="chart-loading-spinner" aria-hidden="true" /> Loading workspace</div>
);

function WorkspaceRouteError({ title }: { title: string }) {
  return <section className="mx-auto max-w-[776px] space-y-4 py-6" aria-labelledby="consultation-route-error">
    <div role="alert" className="space-y-2">
      <h1 id="consultation-route-error" className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">Reload this page to try again.</p>
    </div>
    <Button className="min-h-11" onClick={() => window.location.reload()}>Reload page</Button>
  </section>;
}

// Root Layout with scroll restoration on route change
const RootLayout = () => (
  <>
    <NavigationProgress />
    <ScrollRestoration />
    <Outlet />
  </>
);

const setupReturnKey = 'snypper:setup-return';

function SetupLoginRedirect({ returnTo }: { returnTo: string }) {
  const navigate = useNavigate();
  React.useEffect(() => {
    try { sessionStorage.setItem(setupReturnKey, returnTo); } catch { /* Navigation still works. */ }
    void navigate('/login', { replace: true });
  }, [navigate, returnTo]);
  return <PageLoader />;
}

const AppLayout = () => {
  const location = useLocation();
  const adminCharts = location.pathname === '/admin/charts';
  const charts = adminCharts || location.pathname === '/dashboard';
  const navigate = useNavigate();
  const { currentUser, restoring, restoreError } = useAuthStore();
  const client = useQueryClient();
  React.useEffect(() => useAuthStore.subscribe((state, previous) => {
    const id = previous.currentUser?.id;
    if (!id || (id === state.currentUser?.id && previous.currentUser?.adminAccess === state.currentUser?.adminAccess
      && previous.currentUser?.developmentAdmin === state.currentUser?.developmentAdmin
      && previous.currentUser?.subscriptionTier === state.currentUser?.subscriptionTier)) return;
    for (const resource of ['calendar', 'trade-setup', 'trade-setup-access', 'setup-admin', 'setup-archive', 'admin', 'consultations', 'admin-consultations', 'consultation-notifications']) {
      client.removeQueries({ queryKey: [resource, id] });
    }
  }), [client]);
  React.useEffect(() => {
    if (!currentUser || restoring) return;
    try {
      const returnTo = sessionStorage.getItem(setupReturnKey);
      if (!returnTo) return;
      sessionStorage.removeItem(setupReturnKey);
      const url = new URL(returnTo, window.location.origin);
      if (url.origin === window.location.origin && url.pathname === '/dashboard' && (url.searchParams.has('alert') || url.searchParams.has('setup'))) {
        void navigate(url.pathname + url.search, { replace: true });
      }
    } catch { /* A stale link does not block the workspace. */ }
  }, [currentUser, navigate, restoring]);
  if (restoring) return charts ? <AppShell><ChartsPageSkeleton admin={adminCharts} /></AppShell> : <PageLoader />;
  if (!currentUser && restoreError) return <main className="p-8 space-y-4"><p role="alert">{restoreError}</p><button className="underline" onClick={() => void restoreSession()}>Try again</button></main>;
  if (!currentUser) {
    const params = new URLSearchParams(location.search);
    if (location.pathname === '/calendar' && calendarEventLink(params.get('event'))) {
      return <Navigate to={'/login?event=' + params.get('event')} replace />;
    }
    if (location.pathname === '/dashboard' && (params.has('alert') || params.has('setup'))) {
      return <SetupLoginRedirect returnTo={location.pathname + location.search} />;
    }
    return <Navigate to="/login" replace />;
  }
  return (
  <AppShell>
    <Suspense fallback={charts ? <ChartsPageSkeleton admin={adminCharts} /> : <WorkspacePageLoader />}>
      <Outlet />
    </Suspense>
  </AppShell>
  );
};

const TelegramSetupPage = React.lazy(() => import('../../features/settings/TelegramSetupPage'));
const SetupAdminPage = React.lazy(() => import('../../features/admin/SetupAdminPage'));
const AdminRoute = () => useAuthStore(state => state.currentUser?.adminAccess) ? <Outlet /> : <Navigate to="/dashboard" replace />;
function ChartsRoute() {
  const admin = useAuthStore(state => state.currentUser?.adminAccess);
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (admin && !params.has('setup') && !params.has('alert')) {
    return <Navigate to={{ pathname: '/admin/charts', search }} replace />;
  }
  return <UserDashboardPage />;
}
const DevelopmentAdminRoute = () => useAuthStore(state => state.currentUser?.developmentAdmin) ? <AdminPage /> : <Navigate to="/admin" replace />;
function AdminLanding() {
  return <section className="max-w-lg space-y-4">
    <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
    <p className="text-sm text-muted-foreground">Open Charts to research a pair, publish a setup or review its progress.</p>
    <Link className="inline-flex min-h-11 items-center font-medium text-[var(--desk-purple)] hover:underline" to="/admin/charts">Open Admin Charts</Link>
  </section>;
}
function LegacySetupRoute() {
  const { search } = useLocation();
  return <Navigate to={'/admin/charts' + search} replace />;
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      // Public Routes
      {
        path: '/',
        element: <Suspense fallback={<PageLoader />}><LandingPage /></Suspense>,
      },
      {
        path: '/pricing',
        element: <Suspense fallback={<PageLoader />}><PricingPage /></Suspense>,
      },
      {
        path: '/login',
        element: <AuthLayout><Suspense fallback={<PageLoader />}><LoginPage /></Suspense></AuthLayout>,
      },
      {
        path: '/signup',
        element: <AuthLayout><Suspense fallback={<PageLoader />}><SignupEmailPage /></Suspense></AuthLayout>,
      },
      {
        path: '/complete-signup',
        element: <AuthLayout><Suspense fallback={<PageLoader />}><SignupPage /></Suspense></AuthLayout>,
      },
      {
        path: '/forgot-password',
        element: (
          <AuthLayout>
            <Suspense fallback={<PageLoader />}>
              <ForgotPasswordPage />
            </Suspense>
          </AuthLayout>
        ),
      },
      {
        path: '/reset-password',
        element: (
          <AuthLayout>
            <Suspense fallback={<PageLoader />}>
              <ResetPasswordPage />
            </Suspense>
          </AuthLayout>
        ),
      },
      {
        path: '/verify-otp',
        element: (
          <AuthLayout>
            <Suspense fallback={<PageLoader />}>
              <OTPVerificationPage />
            </Suspense>
          </AuthLayout>
        ),
      },
      {
        path: '/about',
        element: <Suspense fallback={<PageLoader />}><AboutPage /></Suspense>,
      },
      {
        path: '/testimonials',
        element: <Suspense fallback={<PageLoader />}><TestimonialsPage /></Suspense>,
      },
      {
        path: '/contact-us',
        element: <Suspense fallback={<PageLoader />}><PublicContactPage /></Suspense>,
      },
      {
        path: '/terms',
        element: <Suspense fallback={<PageLoader />}><TermsPage /></Suspense>,
      },
      {
        path: '/privacy',
        element: <Suspense fallback={<PageLoader />}><PrivacyPage /></Suspense>,
      },
      {
        path: '/refund',
        element: <Suspense fallback={<PageLoader />}><RefundPage /></Suspense>,
      },

      // App routes
      {
        element: <AppLayout />,
        children: [
          { path: '/dashboard', element: <ChartsRoute /> },
          { path: '/admin', element: <AdminRoute />, children: [
            { index: true, element: <AdminPage />, errorElement: <WorkspaceRouteError title="Administration could not load" /> },
            { path: 'charts', element: <SetupAdminPage /> },
            { path: 'setups', element: <LegacySetupRoute /> },
            { path: 'news', element: <NewsPage /> },
            { path: 'calendar', element: <CalendarPage /> },
            { path: 'consultations', element: <Navigate to="/admin?view=consultations" replace /> },
            { path: 'ai-copilot', element: <AICopilotPage /> },
            { path: 'performance', element: <PerformancePage /> },
            { path: 'development', element: <Navigate to="/admin" replace /> },
          ] },
          { path: '/traders', element: <TradersDirectoryPage /> },
          { path: '/traders/:id', element: <TraderProfilePage /> },
          { path: '/watchlist', element: <WatchlistPage /> },
          { path: '/notifications', element: <NotificationsPage /> },
          { path: '/analytics', element: <Navigate to="/performance" replace /> },
          { path: '/performance', element: <PerformancePage /> },
          { path: '/calendar', element: <CalendarPage /> },
          { path: '/subscriptions', element: <SubscriptionsPage /> },
          { path: '/consultations', element: <ConsultationsPage />, errorElement: <WorkspaceRouteError title="Consultations could not load" /> },
          { path: '/profile', element: <ProfilePage /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/settings/telegram', element: <TelegramSetupPage /> },
          { path: '/contact', element: <ContactPage /> },
          { path: '/news', element: <NewsPage /> },
          { path: '/ai-copilot', element: <AICopilotPage /> },

          // Catch-all 404
          {
            path: '*',
            element: (
              <div className="flex flex-col items-center justify-center min-h-[60vh] text-center gap-4 p-8">
                <p className="text-7xl font-extrabold text-[var(--brand-primary)] font-mono-num">404</p>
                <h2 className="text-2xl font-bold text-[var(--text-primary)]">Page Not Found</h2>
                <p className="text-sm text-[var(--text-muted)] max-w-sm">
                  The page you're looking for doesn't exist or has been moved.
                </p>
                <Link
                  to="/"
                  className="mt-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-semibold hover:bg-[var(--brand-vivid)] transition-all"
                >
                  Back to Home
                </Link>
              </div>
            ),
          },
        ],
      },
    ],
  },
]);

export const Router: React.FC = () => <RouterProvider router={router} />;
