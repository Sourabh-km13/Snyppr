import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Topbar } from './Topbar';
import { GlobalSearchModal } from '../components/search/GlobalSearchModal';
import { setupLevelPalette } from '../features/charts/setup-levels';
import { useUIStore } from '../state/useUIStore';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useLocation().pathname;
  const isConsultations = pathname === '/consultations';
  const title = ({ '/dashboard': 'Charts', '/performance': 'Performance', '/ai-copilot': 'AI Copilot', '/news': 'News', '/calendar': 'Calendar', '/admin': 'Admin Dashboard', '/admin/charts': 'Admin Charts', '/admin/news': 'News', '/admin/calendar': 'Calendar', '/admin/ai-copilot': 'AI Copilot', '/admin/performance': 'Performance', '/settings/telegram': 'Telegram alerts' } as Record<string, string>)[pathname] ?? 'Workspace';
  const isCharts = pathname === '/dashboard' || pathname === '/admin/charts';
  const isResults = pathname === '/performance' || pathname === '/admin/performance';
  const isCalendar = pathname === '/calendar' || pathname === '/admin/calendar';
  const isNews = pathname === '/news' || pathname === '/admin/news';
  const isCopilot = /^\/ai-copilot\/?$/.test(pathname);
  const isAccount = ['/profile', '/subscriptions', '/settings', '/settings/telegram'].includes(pathname);
  const { entry, targetOne, targetTwo } = useUIStore(state => setupLevelPalette[state.theme]);
  const setupColors = { '--setup-entry': entry, '--setup-target-one': targetOne, '--setup-target-two': targetTwo } as CSSProperties;
  useEffect(() => { document.title = `${isConsultations ? 'Consultations' : title} · Snypper AI`; }, [isConsultations, title]);
  return (
    <div className={`trading-workspace min-h-dvh bg-background text-foreground${isCharts ? ' charts-shell' : ''}${isResults ? ' results-shell' : ''}${isCalendar ? ' calendar-shell' : ''}${isNews ? ' news-shell' : ''}${isAccount ? ' account-shell' : ''}${isCopilot ? ' copilot-shell' : ''}`} style={setupColors}>
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-3">
        Skip to content
      </a>
      <Topbar />
      <main id="workspace-content" tabIndex={-1} className="workspace-content mx-auto w-full max-w-[1920px] px-3 py-3 sm:px-5 sm:py-5">
        {children}
      </main>
      <GlobalSearchModal />
    </div>
  );
}
