import { useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { Input } from '../../components/ui/Input';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { AdminAccountCard } from './AdminAccountCard';
import { accountFreshness, adminDate, listAdminUsers, planLabels, type AdminUser } from './admin-accounts-api';

const columns = ['Account', 'Role', 'Status', 'Plan', 'Joined'];
const plans = [{ value: '', label: 'All plans' }, ...Object.entries(planLabels).map(([value, label]) => ({ value, label }))];

export function AdminAccounts({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('');
  const [selected, setSelected] = useState<AdminUser>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const planLabel = plans.find(option => option.value === plan)?.label ?? 'All plans';
  const list = useQuery({ ...accountFreshness, queryKey: ['admin', userId, 'users', page, search, plan],
    queryFn: ({ signal }) => listAdminUsers(page, search, plan, signal) });

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setSearch(draft.trim());
    setPage(1);
  }

  function openAccount(account: AdminUser, trigger: HTMLButtonElement) {
    returnFocus.current = trigger;
    setSelected(account);
    setDialogOpen(true);
  }

  return <section className="admin-dashboard-panel admin-dashboard-accounts" aria-labelledby="admin-records-heading">
    <header className="admin-dashboard-panel-header"><h2 id="admin-records-heading" tabIndex={-1}>Account records</h2></header>
    <form className="admin-account-filters" aria-label="Find users" onSubmit={submitSearch}>
      <div className="admin-account-search">
        <Input type="search" label="Name or email" name="search" autoComplete="off" maxLength={254} value={draft}
          onChange={event => {
            setDraft(event.target.value);
            if (!event.target.value && search) { setSearch(''); setPage(1); }
          }} leftIcon={<Search size={16} aria-hidden="true" />} className="min-h-11" />
        <Button type="submit" variant="outline" className="min-h-11">Search</Button>
      </div>
      <div className="admin-account-plan">
        <span>Plan</span>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="consult-field-trigger" aria-label={`Plan, ${planLabel}`}>
              <span>{planLabel}</span><ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="consult-sort-menu" sideOffset={6} collisionPadding={8}>
            <DropdownMenuRadioGroup value={plan} onValueChange={value => { setPlan(value); setPage(1); }}>
              {plans.map(option => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </form>
    <AnimatedContent className="admin-dashboard-records" transitionKey={`${page}:${search}:${plan}`} mode="fade" ready={!list.isPending}>
      {list.isPending && <ConsultationSkeleton label="Loading users" />}
      {list.isError && <ConsultationError error={list.error} retrying={list.isFetching} retry={() => { void list.refetch(); }} />}
      {list.isSuccess && (list.data.items.length === 0
        ? <p className="admin-dashboard-empty" role="status">{search || plan ? 'No users match these filters.' : 'No users on this page.'}</p>
        : <div className="admin-dashboard-scroll" role="region" aria-label="Users" tabIndex={0}>
          <table className="admin-dashboard-table">
            <caption className="sr-only">Users</caption>
            <thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
            <tbody>{list.data.items.map(account => <tr key={account.id}>
              <td><button type="button" className="admin-dashboard-user-link admin-dashboard-contact" aria-haspopup="dialog"
                onClick={event => openAccount(account, event.currentTarget)}>
                <strong>{account.fullName}</strong><span>{account.email}</span><span className="tabular-nums">{account.phone}</span>
              </button></td>
              <td>{account.role}</td><td>{account.status}</td><td>{planLabels[account.plan]}</td><td>{adminDate(account.createdAt)}</td>
            </tr>)}</tbody>
          </table>
        </div>)}
      <ConsultationPagination page={page} hasMore={Boolean(list.data?.hasMore)} loading={list.isPending} onPage={setPage} label="Account pages" />
    </AnimatedContent>
    <WorkspaceDialog open={dialogOpen} onOpenChange={setDialogOpen} busy={working} returnFocus={returnFocus}
      className="admin-account-card" fallbackFocus={() => document.getElementById('admin-records-heading')}>
      {selected && <AdminAccountCard key={selected.id}
        adminId={userId} account={(list.isSuccess && list.data.items.find(row => row.id === selected.id)) || selected}
        setWorking={setWorking} working={working} onRevoked={() => setSelected({ ...selected, plan: 'FREE' })} />}
    </WorkspaceDialog>
  </section>;
}
