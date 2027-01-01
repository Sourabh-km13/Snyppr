import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { notify } from '@/components/feedback/notify';
import { useAuthStore } from '../../state/useAuthStore';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { accountFreshness, adminDate } from './admin-accounts-api';
import { listAdminSessions, revokeAdminSessions, type AdminSession } from './admin-sessions-api';

type Target = { kind: 'current' | 'others' } | { kind: 'individual'; session: AdminSession };

export function AdminSessions({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Target>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const heading = useRef<HTMLHeadingElement>(null);
  const submitting = useRef(false);
  const client = useQueryClient();
  const logout = useAuthStore(state => state.logout);
  const query = useQuery({ ...accountFreshness, refetchOnWindowFocus: true, queryKey: ['admin', userId, 'sessions', page],
    queryFn: ({ signal }) => listAdminSessions(page, signal) });
  const otherSessions = query.data?.items.some(session => !session.current) || query.data?.hasMore || page > 1;

  function confirm(next: Target) {
    setTarget(next);
    setError(undefined);
    setOpen(true);
  }

  async function submit() {
    if (!target || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (target.kind === 'current') {
        await logout();
        return;
      }
      await revokeAdminSessions(target.kind === 'individual' ? target.session.id : undefined);
      if (target.kind === 'others' || query.data?.items.length === 1) setPage(1);
      await client.invalidateQueries({ queryKey: ['admin', userId] });
      setOpen(false);
      notify.success(target.kind === 'individual' ? 'Session revoked.' : 'Other sessions signed out.');
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error('The session could not be signed out.'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const title = target?.kind === 'others' ? 'Sign out all other sessions?'
    : target?.kind === 'current' ? 'Sign out this session?' : 'Revoke this session?';
  const description = target?.kind === 'others' ? 'This browser stays signed in.'
    : target?.kind === 'current' ? 'All tabs using this browser session will be signed out.'
      : target?.kind === 'individual' ? `${target.session.browser ?? 'Unknown browser'} · ${target.session.os ?? 'Unknown OS'}` : undefined;

  return <section className="admin-dashboard-panel" aria-labelledby="admin-sessions-heading">
    <header className="admin-dashboard-panel-header">
      <h2 id="admin-sessions-heading" ref={heading} tabIndex={-1}><Monitor size={18} aria-hidden="true" /> Sessions</h2>
      <Button variant="outline" className="min-h-11" disabled={!otherSessions || busy}
        onClick={() => confirm({ kind: 'others' })}>Sign out all other sessions</Button>
    </header>
    {query.isPending && <ConsultationSkeleton label="Loading sessions" />}
    {query.isError && <ConsultationError error={query.error} retrying={query.isFetching} retry={() => { void query.refetch(); }} />}
    {query.data && <>
      {query.data.items.length === 0 && <p>No active sessions on this page.</p>}
      <ul className="divide-y divide-border">
        {query.data.items.map(session => <li key={session.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{session.browser ?? 'Unknown browser'} · {session.os ?? 'Unknown OS'}</p>
            {session.current && <p className="text-sm font-medium">Current session</p>}
            {(session.region || session.country) && <p className="text-sm text-muted-foreground">
              {[session.region, session.country].filter(Boolean).join(', ')} (approximate)
            </p>}
            <p className="text-sm text-muted-foreground">Signed in <time dateTime={session.createdAt}>{adminDate(session.createdAt)}</time></p>
            <p className="text-sm text-muted-foreground">Last active <time dateTime={session.lastActiveAt}>{adminDate(session.lastActiveAt)}</time></p>
          </div>
          <Button variant="outline" className="min-h-11 self-start sm:self-auto" disabled={busy}
            aria-label={session.current ? 'Sign out current session' : `Revoke ${session.browser ?? 'unknown browser'} session signed in ${adminDate(session.createdAt)}`}
            onClick={() => confirm(session.current ? { kind: 'current' } : { kind: 'individual', session })}>
            {session.current ? 'Sign out' : 'Revoke'}
          </Button>
        </li>)}
      </ul>
      {(page > 1 || query.data.hasMore) && <ConsultationPagination page={page} hasMore={query.data.hasMore}
        onPage={setPage} label="Session pages" />}
    </>}
    <WorkspaceDialog open={open} onOpenChange={setOpen} busy={busy} fallbackFocus={() => heading.current}>
      <DialogHeading title={title} description={description} busy={busy} />
      {error && <ConsultationError error={error} />}
      <div className="admin-account-actions">
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => { void submit(); }}>
          {busy ? 'Signing out…' : target?.kind === 'individual' ? 'Revoke session' : 'Sign out'}
        </Button>
      </div>
    </WorkspaceDialog>
  </section>;
}
