import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { GlassCard } from '../../components/ui/GlassCard';
import { SubscriptionTierBadge } from '../../components/ui/SubscriptionTierBadge';
import { useSubscriptionPlans } from '../../hooks/useSubscriptionsQuery';
import { loadAccount, useAuthStore } from '../../state/useAuthStore';

const plans = [
  { code: 'FREE', previewId: null, description: 'The default plan for new accounts.' },
  { code: 'STANDARD', previewId: 'plan_standard', description: 'For individual traders.' },
  { code: 'PREMIUM', previewId: 'plan_premium', description: 'For advanced market analysis.' },
] as const;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function SubscriptionsPage() {
  const plan = useAuthStore(state => state.currentUser?.subscriptionTier);
  const isAdmin = useAuthStore(state => state.currentUser?.role === 'ADMIN');
  const { data } = useSubscriptionPlans();
  const [error, setError] = useState('');
  useEffect(() => { void loadAccount().catch(error => setError(error.message)); }, []);
  return <section className="mx-auto max-w-5xl space-y-5">
    <h1 className="text-2xl font-bold">Subscriptions</h1>
    {error && <p role="alert">{error}</p>}
    {isAdmin ? (
      <GlassCard className="max-w-xl p-6 space-y-2" hoverEffect={false}>
        <h2 className="font-semibold">Admin access</h2>
        <p className="text-sm text-[var(--text-muted)]">Your admin account has full platform access.</p>
      </GlassCard>
    ) : (
      <>
        <p className="text-sm text-[var(--text-muted)]">Compare plans. Plan changes are managed by Snyper support.</p>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {plans.map(({ code, previewId, description }) => {
            const preview = data?.data.find(item => item.id === previewId);
            const current = plan === code;
            return <GlassCard key={code} hoverEffect={false} className={`flex min-w-0 flex-col gap-4 p-5 ${current ? 'ring-2 ring-[var(--brand-primary)]' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2><SubscriptionTierBadge tier={code} size="lg" /></h2>
                {current && <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary)]"><Check aria-hidden="true" className="h-4 w-4" />Current plan</span>}
              </div>
              <p className="text-sm text-[var(--text-muted)]">{description}</p>
              {(code === 'FREE' || preview) && <div>
                <p className="text-2xl font-bold">{currency.format(preview?.priceMonthly ?? 0)} <span className="text-sm font-normal text-[var(--text-muted)]">/ month</span></p>
                {preview && <p className="text-sm text-[var(--text-muted)]">{currency.format(preview.priceYearly)} / year</p>}
              </div>}
            </GlassCard>;
          })}
        </div>
      </>
    )}
  </section>;
}
