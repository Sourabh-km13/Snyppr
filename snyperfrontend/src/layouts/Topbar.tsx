import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, CalendarDays, ChartNoAxesCombined, CandlestickChart, ChevronDown, LifeBuoy, LogOut, MessagesSquare, Moon, Newspaper, Settings, ShieldCheck, Sun, Video } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { useAuthStore } from '../state/useAuthStore';
import { useUIStore } from '../state/useUIStore';
import { useNotifications } from '../hooks/useNotificationsQuery';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';
import { CopilotCreditsControl } from '../features/ai-copilot/chat/CopilotCreditsControl';
import { plans } from '../features/account/plans';

const primaryLinks = [
  { label: 'Charts', compact: 'Charts', to: '/dashboard', adminTo: '/admin/charts', icon: CandlestickChart },
  { label: 'Performance', compact: 'Stats', to: '/performance', adminTo: '/admin/performance', icon: ChartNoAxesCombined },
  { label: 'AI Copilot', compact: 'Copilot', to: '/ai-copilot', icon: MessagesSquare },
  { label: 'News', compact: 'News', to: '/news', adminTo: '/admin/news', icon: Newspaper },
  { label: 'Calendar', compact: 'Calendar', to: '/calendar', adminTo: '/admin/calendar', icon: CalendarDays },
] satisfies { label: string; compact: string; to: string; adminTo?: string; icon: typeof CandlestickChart }[];
const tabClass = ({ isActive }: { isActive: boolean }) =>
  'workspace-nav-link' + (isActive ? ' is-active' : '');

export function Topbar() {
  const user = useAuthStore(state => state.currentUser);
  const logout = useAuthStore(state => state.logout);
  const theme = useUIStore(state => state.theme);
  const toggleTheme = useUIStore(state => state.toggleTheme);
  const navigate = useNavigate();
  const admin = !!user?.adminAccess;
  const tier = admin ? 'Admin' : plans[user?.subscriptionTier ?? 'FREE'].name;
  const unread = useNotifications().data?.unreadCount ?? 0;
  const name = user?.name?.trim() || 'Your account';
  const initial = name.slice(0, 1).toUpperCase();

  return (
    <header className="workspace-topbar">
      <div className="workspace-topbar-inner mx-auto max-w-[1920px]">
        <Link to="/" aria-label="Snyprr home" className="workspace-brand">
          <Logo className="workspace-brand-mark" />
        </Link>
        <nav aria-label="Workspace" className="workspace-topbar-nav">
          {primaryLinks.map(({ label, compact, to, adminTo, icon: Icon }) => (
            <NavLink key={to} to={admin && adminTo ? adminTo : to} className={tabClass} aria-label={label}>
              <Icon aria-hidden="true" size={18} strokeWidth={1.7} />
              <span className="workspace-nav-label">{label}</span><span className="workspace-nav-compact-label" aria-hidden="true">{compact}</span>
            </NavLink>
          ))}
          {admin ? <NavLink to="/admin" end className={tabClass} aria-label="Admin dashboard">
            <ShieldCheck size={18} aria-hidden="true" strokeWidth={1.7} />
            <span className="workspace-nav-label">Dashboard</span><span className="workspace-nav-compact-label" aria-hidden="true">Admin</span>
          </NavLink> : user && <NavLink to="/consultations" end
            className={state => `${tabClass(state)} workspace-consultation-nav`}>
            <Video size={18} aria-hidden="true" strokeWidth={1.7} />
            <span>Consultation</span>
          </NavLink>}
        </nav>
        <div className="workspace-topbar-actions">
          <CopilotCreditsControl />
          <Button variant="ghost" size="icon" className="workspace-icon-action" aria-label={theme === 'neo-dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggleTheme}>
            {theme === 'neo-dark' ? <Sun size={18} strokeWidth={1.7} aria-hidden="true" /> : <Moon size={18} strokeWidth={1.7} aria-hidden="true" />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="workspace-account-trigger" aria-label="Account menu">
                <span aria-hidden="true" className="workspace-account-avatar">{initial}</span>
                <span className="workspace-account-tier">{tier}</span>
                <ChevronDown className="workspace-account-chevron" size={14} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={9} collisionPadding={12} className="workspace-menu workspace-account-menu">
              <DropdownMenuLabel className="workspace-account-heading">
                <span className="workspace-account-avatar" aria-hidden="true">{initial}</span>
                <span><strong>{name}</strong><small>{user?.email ?? tier}</small></span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {!admin && (
                <DropdownMenuItem asChild><NavLink to="/notifications" end><Bell size={17} strokeWidth={1.7} aria-hidden="true" />Notifications{unread > 0 && <small className="workspace-menu-meta workspace-menu-count">{unread > 99 ? '99+' : unread}<span className="sr-only"> unread</span></small>}</NavLink></DropdownMenuItem>
              )}
              <DropdownMenuItem asChild><NavLink to="/profile" end><Settings size={17} strokeWidth={1.7} aria-hidden="true" />Settings</NavLink></DropdownMenuItem>
              {!admin && <>
                <DropdownMenuItem asChild><NavLink to="/contact" end><LifeBuoy size={17} strokeWidth={1.7} aria-hidden="true" />Support</NavLink></DropdownMenuItem>
                {user?.subscriptionTier !== 'PREMIUM' && (
                  <DropdownMenuItem asChild><Link to="/#pricing"><ArrowUpRight size={17} strokeWidth={1.7} aria-hidden="true" />Upgrade your plan</Link></DropdownMenuItem>
                )}
              </>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { void logout().then(() => navigate('/login')); }}><LogOut size={17} strokeWidth={1.7} aria-hidden="true" />Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
