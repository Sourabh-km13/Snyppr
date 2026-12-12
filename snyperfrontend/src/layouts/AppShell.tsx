import type { ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { useLocation } from 'react-router-dom';
import { Topbar } from './Topbar';
import { ToastContainer } from '../components/feedback/Toast';
import { GlobalSearchModal } from '../components/search/GlobalSearchModal';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useLocation().pathname;
  const title = ({ '/dashboard': 'Charts', '/performance': 'Performance', '/ai-copilot': 'AI Copilot', '/news': 'News', '/calendar': 'Calendar', '/admin/setups': 'Setups', '/settings/telegram': 'Telegram alerts' } as Record<string, string>)[pathname] ?? 'Workspace';
  return (
    <div className={`trading-workspace min-h-dvh bg-background text-foreground${pathname === '/dashboard' ? ' charts-shell' : ''}`}>
      <Helmet><title>{title} · Snypper AI</title></Helmet>
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-3">
        Skip to content
      </a>
      <Topbar />
      <main id="workspace-content" tabIndex={-1} className="workspace-content mx-auto w-full max-w-[1920px] px-3 py-3 sm:px-5 sm:py-5">
        {children}
      </main>
      <GlobalSearchModal />
      <ToastContainer />
    </div>
  );
}
