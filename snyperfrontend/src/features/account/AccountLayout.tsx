import { CreditCard, Send, Shield, UserRound } from 'lucide-react';
import { Outlet, useLocation } from 'react-router-dom';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import './account.css';

const sections = [
  { value: '/profile', to: '/profile', label: 'Profile', icon: <UserRound size={16} aria-hidden="true" /> },
  { value: '/subscriptions', to: '/subscriptions', label: 'Plan', icon: <CreditCard size={16} aria-hidden="true" /> },
  { value: '/settings/telegram', to: '/settings/telegram', label: 'Telegram', icon: <Send size={16} aria-hidden="true" /> },
  { value: '/settings', to: '/settings', label: 'Security', icon: <Shield size={16} aria-hidden="true" /> },
];

// One home for everything behind the avatar menu: the pages keep their routes, the tabs tie them together.
export function AccountLayout() {
  const { pathname } = useLocation();
  const current = sections.find(section => section.to === pathname)?.value ?? sections[0].value;
  return <div className="mx-auto w-full max-w-5xl space-y-6">
    <AnimatedTabs kind="navigation" label="Account sections" variant="underline" className="account-tabs" value={current} items={sections} />
    <Outlet />
  </div>;
}
