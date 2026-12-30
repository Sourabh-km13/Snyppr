import { ArrowUpRight, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';

const plans = {
  FREE: { name: 'Free', note: 'Starter access with 20 credits valid for 7 days.', action: 'Compare plans' },
  STANDARD: { name: 'Standard', note: '500 credits monthly for Find Setup checks and Co-pilot replies.', action: 'View plan details' },
  PREMIUM: { name: 'Premium', note: '1,500 credits monthly plus private consultations (100 credits each, up to 2/month).', action: 'View plan details' },
} as const;

// Signup only accepts 10-digit Indian mobile numbers; anything else is shown as stored.
const formatPhone = (phone: string) => /^\d{10}$/.test(phone) ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : phone;

export default function ProfilePage() {
  const user = useAuthStore(state => state.currentUser);
  if (!user) return null;
  const admin = user.role === 'ADMIN';
  const plan = plans[user.subscriptionTier];

  return <section className="profile" aria-labelledby="profile-name">
    <header className="profile-identity">
      <span className="profile-avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span>
      <div>
        <h1 id="profile-name">{user.name}</h1>
        <p>{user.email}</p>
      </div>
    </header>

    <div className="profile-grid">
      <section className="profile-panel" aria-labelledby="profile-details">
        <h2 id="profile-details">Personal details</h2>
        <dl>
          <div><dt>Full name</dt><dd>{user.name}</dd></div>
          <div><dt>Email address</dt><dd>{user.email}<span className="profile-verified"><Check size={14} strokeWidth={2.25} aria-hidden="true" />Verified</span></dd></div>
          <div><dt>Mobile number</dt><dd className="profile-figure">{formatPhone(user.phone)}</dd></div>
        </dl>
      </section>

      <aside className="profile-panel profile-plan" aria-labelledby="profile-plan">
        <h2 id="profile-plan">{admin ? 'Access' : 'Current plan'}</h2>
        <p className="profile-plan-name">{admin ? 'Admin' : plan.name}</p>
        <p>{admin ? 'Your admin account has full platform access.' : plan.note}</p>
        {!admin && <Link to="/subscriptions" className="profile-link">{plan.action}<ArrowUpRight size={16} aria-hidden="true" /></Link>}
      </aside>
    </div>

    <p className="profile-help">Need to correct a detail? <Link to="/contact">Contact support</Link>.</p>
  </section>;
}
