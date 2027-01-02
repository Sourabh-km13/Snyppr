// Display names are independent of the plan codes returned by the API.
export const plans = {
  FREE: {
    name: 'Explorer',
    description: 'Discover smarter trading',
    price: '₹0',
    period: 'for 7 days',
    credits: '20 credits valid for 7 days',
    features: ['Entry, target and stop-loss insights', 'Global market news and calendar', 'AI Copilot'],
  },
  STANDARD: {
    name: 'Edge',
    description: 'Built for active traders',
    price: '₹999',
    period: '/ month',
    credits: '500 monthly credits',
    features: ['160+ market analyses for entries, targets and stop-loss levels', 'AI Copilot', 'Global market news and calendar', 'Sign in on two devices at once'],
  },
  PREMIUM: {
    name: 'Elite',
    description: 'Trade with advanced intelligence',
    price: '₹1,499',
    period: '/ month',
    credits: '1,500 monthly credits',
    features: ['500+ market analyses for entries, targets and stop-loss levels', 'AI Copilot', 'Global market news and calendar', 'Telegram alerts for expert setups', 'One-on-one consultations', 'Sign in on two devices at once'],
  },
} as const;

export const explorerTrial = 'New accounts get one free seven-day Explorer trial with 20 credits. Edge and Elite are paid monthly plans.';

export function getPlanInquirySubject(plan: string | null) {
  const paidPlan = [plans.STANDARD, plans.PREMIUM].find(option => option.name.toLowerCase() === plan);
  return paidPlan ? `Question about ${paidPlan.name}` : '';
}
