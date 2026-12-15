import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Bookmark, CalendarDays, ChartNoAxesCombined, CandlestickChart, ChevronDown, CreditCard, Ellipsis, LifeBuoy, LogOut, MessagesSquare, Moon, Newspaper, Search, Send, Settings2, ShieldCheck, Sun, UserRound, UsersRound } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { useAuthStore } from '../state/useAuthStore';
import { useUIStore } from '../state/useUIStore';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';

const primaryLinks = [
  { label: 'Charts', compact: 'Charts', to: '/dashboard', icon: CandlestickChart },
  { label: 'Performance', compact: 'Stats', to: '/performance', icon: ChartNoAxesCombined },
  { label: 'AI Copilot', compact: 'Copilot', to: '/ai-copilot', icon: MessagesSquare },
  { label: 'News', compact: 'News', to: '/news', icon: Newspaper },
  { label: 'Calendar', compact: 'Calendar', to: '/calendar', icon: CalendarDays },
] as const;
const marketLinks = [
  { label: 'Watchlist', to: '/watchlist', icon: Bookmark },
  { label: 'Traders', to: '/traders', icon: UsersRound },
] as const;
const accountLinks = [
  { label: 'Profile', to: '/profile', icon: UserRound },
  { label: 'Settings', to: '/settings', icon: Settings2 },
  { label: 'Notifications', to: '/notifications', icon: Bell },
  { label: 'Subscription', to: '/subscriptions', icon: CreditCard },
  { label: 'Telegram alerts', to: '/settings/telegram', icon: Send },
  { label: 'Support', to: '/contact', icon: LifeBuoy },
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
  const admin = !!user?.adminAccess;
  const adminWorkspace = admin && (pathname === '/admin' || pathname.startsWith('/admin/'));
  const tier = admin ? 'Admin' : (user?.subscriptionTier ?? 'FREE').toLowerCase().replace(/^./, letter => letter.toUpperCase());
  const name = user?.name?.trim() || 'Your account';
  const initial = name.slice(0, 1).toUpperCase();
  const moreActive = marketLinks.some(({ to }) => pathname === to || pathname.startsWith(to + '/'));
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1199px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1199px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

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
          {adminWorkspace && !compact && <NavLink to="/admin" end className={state => `${tabClass(state)} workspace-admin-nav`}><ShieldCheck size={18} aria-hidden="true" strokeWidth={1.7} />Dashboard</NavLink>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" className="workspace-nav-more" data-route-active={moreActive || (adminWorkspace && pathname === '/admin')}><Ellipsis className="workspace-more-icon" size={20} strokeWidth={1.7} aria-hidden="true" /><span>More</span><ChevronDown className="workspace-more-chevron" aria-hidden="true" size={14} /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={9} collisionPadding={12} className="workspace-menu workspace-more-menu">
              <DropdownMenuLabel className="workspace-menu-label">Explore markets</DropdownMenuLabel>
              {marketLinks.map(({ label, to, icon: Icon }) => <DropdownMenuItem asChild key={to}><NavLink to={to}><Icon size={17} strokeWidth={1.7} aria-hidden="true" />{label}</NavLink></DropdownMenuItem>)}
              {adminWorkspace && compact && <DropdownMenuItem asChild><NavLink to="/admin" end><ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />Dashboard</NavLink></DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        <div className="workspace-topbar-actions">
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
              <DropdownMenuLabel className="workspace-account-heading"><span className="workspace-account-avatar" aria-hidden="true">{initial}</span><span><strong>{name}</strong><small>{tier}{admin ? ' access' : ' plan'}</small></span></DropdownMenuLabel>
              <DropdownMenuSeparator />
              {accountLinks.map(({ label, to, icon: Icon }) => <DropdownMenuItem asChild key={to}><NavLink to={to} end><Icon size={17} strokeWidth={1.7} aria-hidden="true" />{label}</NavLink></DropdownMenuItem>)}
              {admin && <DropdownMenuItem asChild><NavLink to="/admin" end><ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />Administration</NavLink></DropdownMenuItem>}
              {user?.developmentAdmin && <DropdownMenuItem asChild><NavLink to="/admin/development"><ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />Development administration</NavLink></DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { void logout().then(() => navigate('/login')); }}><LogOut size={17} strokeWidth={1.7} aria-hidden="true" />Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
