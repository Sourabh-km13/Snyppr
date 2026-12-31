import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading } from '@/components/workspace-ui/dialog';
import { Input } from '../../components/ui/Input';
import { loadAccount, useAuthStore } from '../../state/useAuthStore';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { accountFreshness, adminDate, listAccountActivity, listAccountSubscriptions, planLabels, revokeAdminSubscription,
  type AdminSubscription, type AdminUser } from './admin-accounts-api';

export function AdminAccountCard({ adminId, account, working, setWorking, onRevoked }: {
  adminId: string; account: AdminUser; working: boolean; setWorking: (working: boolean) => void; onRevoked: () => void;
}) {
  const client = useQueryClient();
  const submission = useRef(false);
  const reasonInput = useRef<HTMLInputElement>(null);
  const [subscriptionPage, setSubscriptionPage] = useState(1);
  const [activityPage, setActivityPage] = useState(1);
  const [revocation, setRevocation] = useState<{ target: AdminSubscription; step: 'reason' | 'confirm' }>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<Error>();
  const [revoked, setRevoked] = useState(false);
  const subscriptions = useQuery({ ...accountFreshness, queryKey: ['admin', adminId, 'subscriptions', account.id, subscriptionPage],
    queryFn: ({ signal }) => listAccountSubscriptions(account.id, subscriptionPage, signal) });
  const activity = useQuery({ ...accountFreshness, queryKey: ['admin', adminId, 'activity', account.id, activityPage],
    queryFn: ({ signal }) => listAccountActivity(account.id, activityPage, signal) });

  function startRevocation(target: AdminSubscription) {
    setReason('');
    setError(undefined);
    setRevocation({ target, step: 'reason' });
  }

  async function confirmRevocation() {
    if (revocation?.step !== 'confirm' || submission.current) return;
    submission.current = true;
    setWorking(true);
    setError(undefined);
    try {
      await revokeAdminSubscription(revocation.target.id, reason.trim());
      const currentAdmin = useAuthStore.getState().currentUser;
      if (currentAdmin?.id !== adminId || !currentAdmin.adminAccess) return;
      onRevoked();
      setActivityPage(1);
      await Promise.allSettled([client.invalidateQueries({ queryKey: ['admin', adminId] }), loadAccount()]);
      setRevoked(true);
      setRevocation(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error('Could not revoke the subscription.'));
    } finally {
      submission.current = false;
      setWorking(false);
    }
  }

  if (revocation?.step === 'reason') {
    function review(event: FormEvent) {
      event.preventDefault();
      if (!reason.trim()) {
        setError(new Error('Enter a revocation reason.'));
        reasonInput.current?.focus();
        return;
      }
      setError(undefined);
      setRevocation(current => current && { ...current, step: 'confirm' });
    }

    return <>
      <DialogHeading key="reason" focusOnMount title={`Revoke ${planLabels[revocation.target.plan]} subscription`}
        description={`${account.fullName} · ${account.email}`} />
      <form className="space-y-3" onSubmit={review}>
        <Input ref={reasonInput} label="Reason" value={reason} onChange={event => setReason(event.target.value)} required maxLength={240} />
        {error && <ConsultationError error={error} />}
        <div className="admin-account-actions">
          <Button type="button" className="min-h-11" variant="outline" onClick={() => setRevocation(undefined)}>Cancel</Button>
          <Button type="submit" className="min-h-11">Review revocation</Button>
        </div>
      </form>
    </>;
  }

  if (revocation?.step === 'confirm') {
    return <>
      <DialogHeading key="confirmation" focusOnMount title="Confirm revocation"
        description={`${account.fullName} will lose ${planLabels[revocation.target.plan]} access and return to Free immediately.`} busy={working} />
      <dl className="consult-detail-list"><div><dt>Account</dt><dd>{account.email}</dd></div><div><dt>Reason</dt><dd>{reason.trim()}</dd></div></dl>
      {error && <ConsultationError error={error} />}
      <div className="admin-account-actions" aria-busy={working}>
        <Button type="button" className="min-h-11" variant="outline" disabled={working}
          onClick={() => { setError(undefined); setRevocation({ ...revocation, step: 'reason' }); }}>Back</Button>
        <Button type="button" className="min-h-11" variant="destructive" loading={working} loadingText="Revoking…"
          onClick={() => { void confirmRevocation(); }}>Revoke subscription</Button>
      </div>
    </>;
  }

  return <>
    <DialogHeading key="account" focusOnMount title={account.fullName} description={account.email} />
    <p role="status" className={revoked ? 'text-sm' : 'sr-only'}>{revoked && 'Subscription revoked. The account is now on Free.'}</p>
    <dl className="consult-detail-list">
      <div><dt>Phone</dt><dd>{account.phone}</dd></div>
      <div><dt>Role</dt><dd>{account.role}</dd></div>
      <div><dt>Status</dt><dd>{account.status}</dd></div>
      <div><dt>Current plan</dt><dd>{planLabels[account.plan]}</dd></div>
      <div><dt>Joined</dt><dd>{adminDate(account.createdAt)}</dd></div>
    </dl>
    <section className="admin-account-history" aria-labelledby="admin-account-subscriptions">
      <h3 id="admin-account-subscriptions">Subscription history</h3>
      {subscriptions.isPending && <ConsultationSkeleton label="Loading subscription history" />}
      {subscriptions.isError && <ConsultationError error={subscriptions.error} retrying={subscriptions.isFetching} retry={() => { void subscriptions.refetch(); }} />}
      {subscriptions.isSuccess && subscriptions.data.items.length === 0 && <p className="admin-dashboard-empty">No subscriptions recorded.</p>}
      {subscriptions.isSuccess && subscriptions.data.items.length > 0 && <ul className="admin-account-history-list">
        {subscriptions.data.items.map(subscription => {
          const now = Date.now();
          const scheduled = Date.parse(subscription.startsAt) > now;
          const ended = subscription.endsAt !== null && Date.parse(subscription.endsAt) <= now;
          return <li key={subscription.id}>
            <div className="admin-account-history-heading">
              <strong>{planLabels[subscription.plan]}</strong><span>{scheduled ? 'Scheduled' : ended ? 'Ended' : 'Active'}</span>
              {subscription.plan !== 'FREE' && !scheduled && !ended && subscription.endsAt && <Button type="button" className="min-h-11 ml-auto" variant="outline"
                onClick={() => startRevocation(subscription)}>Revoke</Button>}
            </div>
            <dl className="consult-detail-list">
              <div><dt>Starts</dt><dd>{adminDate(subscription.startsAt)}</dd></div>
              <div><dt>Effective end</dt><dd>{adminDate(subscription.endsAt)}</dd></div>
              <div><dt>Scheduled end</dt><dd>{adminDate(subscription.scheduledEndsAt)}</dd></div>
              {subscription.terminationReason && <div><dt>Reason</dt><dd>{subscription.terminationReason}</dd></div>}
            </dl>
          </li>;
        })}
      </ul>}
      <ConsultationPagination page={subscriptionPage} hasMore={Boolean(subscriptions.data?.hasMore)} loading={subscriptions.isPending}
        onPage={setSubscriptionPage} label="Subscription history pages" />
    </section>
    <section className="admin-account-history" aria-labelledby="admin-account-activity">
      <h3 id="admin-account-activity">Activity</h3>
      {activity.isPending && <ConsultationSkeleton label="Loading account activity" />}
      {activity.isError && <ConsultationError error={activity.error} retrying={activity.isFetching} retry={() => { void activity.refetch(); }} />}
      {activity.isSuccess && activity.data.items.length === 0 && <p className="admin-dashboard-empty">No recent activity.</p>}
      {activity.isSuccess && activity.data.items.length > 0 && <ul className="admin-account-history-list">
        {activity.data.items.map(event => <li key={`${event.kind}:${event.id}`}>
          <div className="admin-account-history-heading">
            <strong>{event.kind.replaceAll('_', ' ').toLowerCase()}</strong><time dateTime={event.occurredAt}>{adminDate(event.occurredAt)}</time>
          </div>
          <dl className="consult-detail-list">
            {(event.actor || event.databaseActor) && <div><dt>Actor</dt><dd>{event.actor ? `${event.actor.fullName} (${event.actor.email})` : event.databaseActor}</dd></div>}
            {Object.entries(event.details).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>
        </li>)}
      </ul>}
      <ConsultationPagination page={activityPage} hasMore={Boolean(activity.data?.hasMore)} loading={activity.isPending}
        onPage={setActivityPage} label="Activity pages" />
    </section>
  </>;
}
