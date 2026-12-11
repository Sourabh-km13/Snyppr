import { Link } from 'react-router-dom';
import { GlassCard } from '../../components/ui/GlassCard';
import { SubscriptionTierBadge } from '../../components/ui/SubscriptionTierBadge';
import { useAuthStore } from '../../state/useAuthStore';

export default function ProfilePage() {
  const user = useAuthStore(state => state.currentUser);
  if (!user) return null;
  return <section className="max-w-2xl space-y-4">
    <h1 className="text-2xl font-bold">Profile</h1>
    <GlassCard className="p-6 space-y-5" hoverEffect={false}>
      <dl className="grid gap-4 sm:grid-cols-2">
        <div><dt className="text-sm text-[var(--text-muted)]">Full name</dt><dd>{user.name}</dd></div>
        <div><dt className="text-sm text-[var(--text-muted)]">Email address</dt><dd>{user.email}</dd></div>
        <div><dt className="text-sm text-[var(--text-muted)]">Mobile number</dt><dd>{user.phone}</dd></div>
        <div><dt className="text-sm text-[var(--text-muted)]">{user.role === 'ADMIN' ? 'Platform access' : 'Current plan'}</dt><dd>{user.role === 'ADMIN' ? 'Admin · Full access' : <SubscriptionTierBadge tier={user.subscriptionTier} />}</dd></div>
      </dl>
      <Link className="underline" to="/settings">Account security</Link>
    </GlassCard>
  </section>;
}
