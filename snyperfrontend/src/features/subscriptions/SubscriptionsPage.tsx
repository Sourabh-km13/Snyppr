import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSubscriptionPlans } from '../../hooks/useSubscriptionsQuery';
import { loadAccount, useAuthStore } from '../../state/useAuthStore';

const plans = [
  { code: 'FREE', name: 'Free', previewId: null, description: 'The default plan for new accounts.',
    features: ['20 setup credits for the life of the account', 'Each setup check costs 3 credits', 'Browse closed setups and revisit the ones you unlocked'] },
  { code: 'STANDARD', name: 'Standard', previewId: 'plan_standard', description: 'For individual traders.',
    features: ['Full details for published setups', 'No credits spent on checks', 'Archived setups included'] },
  { code: 'PREMIUM', name: 'Premium', previewId: 'plan_premium', description: 'For advanced market analysis.',
    features: ['Everything in Standard', 'Private consultations'] },
] as const;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function SubscriptionsPage() {
  const plan = useAuthStore(state => state.currentUser?.subscriptionTier);
  const isAdmin = useAuthStore(state => state.currentUser?.role === 'ADMIN');
  const { data } = useSubscriptionPlans();
  const [error, setError] = useState('');
  useEffect(() => { void loadAccount().catch(error => setError(error.message)); }, []);
  return <section className="profile" aria-labelledby="plan-title">
    <header>
      <h1 id="plan-title" className="account-title">Subscriptions</h1>
      {!isAdmin && <p className="account-lede">Compare plans. Plan changes are managed by <Link to="/contact" className="account-inline-link">Snyper support</Link>.</p>}
    </header>
    {error && <p role="alert" className="profile-note profile-error">{error}</p>}
    {isAdmin ? (
      <div className="profile-panel profile-plan" role="group" aria-labelledby="plan-admin">
        <h2 id="plan-admin">Access</h2>
        <p className="profile-plan-name">Admin</p>
        <p>Your admin account has full platform access.</p>
      </div>
    ) : (
      <div className="plan-grid">
        {plans.map(({ code, name, previewId, description, features }) => {
          const preview = data?.data.find(item => item.id === previewId);
          const current = plan === code;
          return <article key={code} className="profile-panel plan-card" data-current={current} aria-labelledby={`plan-${code}`}>
            <div className="plan-head">
              <h2 id={`plan-${code}`}>{name}</h2>
              {current && <span className="plan-current"><Check size={14} strokeWidth={2.25} aria-hidden="true" />Current plan</span>}
            </div>
            <p className="plan-desc">{description}</p>
            {(code === 'FREE' || preview) && <div className="plan-price">
              <p><strong>{currency.format(preview?.priceMonthly ?? 0)}</strong> / month</p>
              {preview && <p>{currency.format(preview.priceYearly)} / year</p>}
            </div>}
            <ul role="list" className="plan-features">
              {features.map(feature => <li key={feature}><Check size={16} strokeWidth={2} aria-hidden="true" />{feature}</li>)}
            </ul>
          </article>;
        })}
      </div>
    )}
  </section>;
}
