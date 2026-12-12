import { useEffect } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { CalendarDays, ChartNoAxesCombined, CandlestickChart, ChevronDown, MessagesSquare, Moon, Newspaper, Search, Sun } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { useAuthStore } from '../state/useAuthStore';
import { useUIStore } from '../state/useUIStore';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';

const primaryLinks = [
  { label: 'Charts', to: '/dashboard', icon: CandlestickChart },
  { label: 'Performance', to: '/performance', icon: ChartNoAxesCombined },
  { label: 'AI Copilot', to: '/ai-copilot', icon: MessagesSquare },
  { label: 'News', to: '/news', icon: Newspaper },
  { label: 'Calendar', to: '/calendar', icon: CalendarDays },
] as const;
const marketLinks = [
  ['Watchlist', '/watchlist'], ['Traders', '/traders'],
] as const;
const accountLinks = [
  ['Profile', '/profile'], ['Settings', '/settings'], ['Notifications', '/notifications'],
  ['Subscription', '/subscriptions'], ['Telegram alerts', '/settings/telegram'], ['Support', '/contact'],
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
    <header className="border-b border-border bg-popover">
      <div className="mx-auto flex min-h-15 max-w-[1920px] flex-wrap items-center gap-x-4 px-3 sm:px-5">
        <Link to="/dashboard" aria-label="Snyprr home" className="inline-flex min-h-11 shrink-0 items-center md:me-4">
          <Logo className="h-8 w-24 object-contain" />
        </Link>
        <nav aria-label="Workspace" className="order-last grid w-full grid-cols-3 items-center border-t border-border sm:flex sm:gap-1 xl:order-0 xl:w-auto xl:border-0">
          {primaryLinks.map(({ label, to, icon: Icon }) => (
            <NavLink key={to} to={to} className={tabClass}>
              <Icon aria-hidden="true" size={16} className="hidden sm:block" />{label}
            </NavLink>
          ))}
          {user?.role === 'ADMIN' && <NavLink to="/admin/setups" className={tabClass}>Setups</NavLink>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" className="min-h-11 justify-start gap-1.5 px-3 text-muted-foreground">More <ChevronDown aria-hidden="true" size={13} /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-42">
              {marketLinks.map(([label, path]) => <DropdownMenuItem asChild key={path}><Link to={path}>{label}</Link></DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        <div className="ms-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Button variant="ghost" size="icon" className="size-11" aria-label="Search workspace" onClick={() => openSearch(true)}><Search size={17} aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" className="size-11" aria-label={theme === 'neo-dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggleTheme}>
            {theme === 'neo-dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="min-h-11 gap-2 px-2.5" aria-label="Account menu">
                <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-border bg-muted text-xs font-semibold">{user?.name?.trim().slice(0, 1).toUpperCase() || 'U'}</span>
                <span className="hidden text-xs sm:inline">{user?.role === 'ADMIN' ? 'Admin' : (user?.subscriptionTier ?? 'FREE').toLowerCase()}</span>
                <ChevronDown size={13} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              {accountLinks.map(([label, path]) => <DropdownMenuItem asChild key={path}><Link to={path}>{label}</Link></DropdownMenuItem>)}
              {user?.role === 'ADMIN' && <DropdownMenuItem asChild><Link to="/admin">Administration</Link></DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { void logout().then(() => navigate('/login')); }}>Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
