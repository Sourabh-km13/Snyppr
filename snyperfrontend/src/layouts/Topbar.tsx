import { useEffect } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, CalendarDays, ChartNoAxesCombined, CandlestickChart, ChevronDown, CreditCard, LifeBuoy, LogOut, MessagesSquare, Moon, Newspaper, Search, ShieldCheck, Sun, Video } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { useAuthStore } from '../state/useAuthStore';
import { useUIStore } from '../state/useUIStore';
import { useNotifications } from '../hooks/useNotificationsQuery';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';

const primaryLinks = [
  { label: 'Charts', compact: 'Charts', to: '/dashboard', icon: CandlestickChart },
  { label: 'Performance', compact: 'Stats', to: '/performance', icon: ChartNoAxesCombined },
  { label: 'AI Copilot', compact: 'Copilot', to: '/ai-copilot', icon: MessagesSquare },
  { label: 'News', compact: 'News', to: '/news', icon: Newspaper },
  { label: 'Calendar', compact: 'Calendar', to: '/calendar', icon: CalendarDays },
] as const;
const tabClass = ({ isActive }: { isActive: boolean }) =>
  'workspace-nav-link' + (isActive ? ' is-active' : '');

export function Topbar() {
  const user = useAuthStore(state => state.currentUser);
  const logout = useAuthStore(state => state.logout);
  const theme = useUIStore(state => state.theme);
  const toggleTheme = useUIStore(state => state.toggleTheme);
  const openSearch = useUIStore(state => state.setGlobalSearchOpen);
  const navigate = useNavigate();
  const pathname = useLocation().pathname;
  const copilot = /^\/ai-copilot\/?$/.test(pathname);
  const admin = !!user?.adminAccess;
  const adminWorkspace = admin && (pathname === '/admin' || pathname.startsWith('/admin/'));
  const tier = admin ? 'Admin' : (user?.subscriptionTier ?? 'FREE').toLowerCase().replace(/^./, letter => letter.toUpperCase());
  const unread = useNotifications().data?.unreadCount ?? 0;
  const name = user?.name?.trim() || 'Your account';
  const initial = name.slice(0, 1).toUpperCase();

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch(true);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [openSearch]);

  return (
    <header className="workspace-topbar">
      <div className="workspace-topbar-inner mx-auto max-w-[1920px]">
        <Link to={adminWorkspace ? '/admin' : '/dashboard'} aria-label="Snyprr home" className="workspace-brand">
          <Logo className="workspace-brand-mark" />
        </Link>
        <nav aria-label="Workspace" className="workspace-topbar-nav">
          {primaryLinks.map(({ label, compact, to, icon: Icon }) => (
            <NavLink key={to} to={admin && to === '/dashboard' ? '/admin/charts' : adminWorkspace ? '/admin' + to : to} className={tabClass} aria-label={label}>
              <Icon aria-hidden="true" size={18} strokeWidth={1.7} />
              <span className="workspace-nav-label">{label}</span><span className="workspace-nav-compact-label" aria-hidden="true">{compact}</span>
            </NavLink>
          ))}
          {adminWorkspace ? <NavLink to="/admin" end className={tabClass} aria-label="Admin dashboard">
            <ShieldCheck size={18} aria-hidden="true" strokeWidth={1.7} />
            <span className="workspace-nav-label">Dashboard</span><span className="workspace-nav-compact-label" aria-hidden="true">Admin</span>
          </NavLink> : user && <NavLink to="/consultations" end
            className={state => `${tabClass(state)} workspace-consultation-nav`}>
            <Video size={18} aria-hidden="true" strokeWidth={1.7} />
            <span>Consultation</span>
          </NavLink>}
        </nav>
        <div className="workspace-topbar-actions">
          {copilot && <div id="workspace-copilot-wallet" />}
          <Button variant="ghost" className="workspace-search-trigger" aria-label="Search workspace" aria-keyshortcuts="Control+K Meta+K" onClick={() => openSearch(true)}><Search size={18} strokeWidth={1.8} aria-hidden="true" /><span>Search</span><kbd aria-hidden="true">Ctrl K</kbd></Button>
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
              <DropdownMenuItem asChild className="workspace-account-heading"><NavLink to="/profile" end aria-label={`Your account, ${name}`}><span className="workspace-account-avatar" aria-hidden="true">{initial}</span><span><strong>{name}</strong><small>{user?.email ?? tier}</small></span></NavLink></DropdownMenuItem>
              <DropdownMenuSeparator />
              {copilot && <DropdownMenuItem asChild><NavLink to="/ai-copilot?view=profile"><MessagesSquare size={17} aria-hidden="true" />Trading profile</NavLink></DropdownMenuItem>}
              {copilot && <DropdownMenuItem onSelect={toggleTheme}>
                {theme === 'neo-dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
                {theme === 'neo-dark' ? 'Light theme' : 'Dark theme'}
              </DropdownMenuItem>}
              {!admin && <DropdownMenuItem asChild><NavLink to="/subscriptions" end><CreditCard size={17} strokeWidth={1.7} aria-hidden="true" />Subscription<small className="workspace-menu-meta">{tier}</small></NavLink></DropdownMenuItem>}
              <DropdownMenuItem asChild><NavLink to="/notifications" end><Bell size={17} strokeWidth={1.7} aria-hidden="true" />Notifications{unread > 0 && <small className="workspace-menu-meta workspace-menu-count">{unread > 99 ? '99+' : unread}<span className="sr-only"> unread</span></small>}</NavLink></DropdownMenuItem>
              <DropdownMenuItem asChild><NavLink to="/contact" end><LifeBuoy size={17} strokeWidth={1.7} aria-hidden="true" />Support</NavLink></DropdownMenuItem>
              {admin && <DropdownMenuItem asChild><NavLink to="/admin" end><ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />Administration</NavLink></DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { void logout().then(() => navigate('/login')); }}><LogOut size={17} strokeWidth={1.7} aria-hidden="true" />Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
