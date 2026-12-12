const pages = [
  { label: 'Home', path: '/', keywords: 'landing' },
  { label: 'Charts', path: '/dashboard', keywords: 'dashboard market prices' },
  { label: 'AI Copilot', path: '/ai-copilot', keywords: 'assistant chat' },
  { label: 'News', path: '/news', keywords: 'headlines' },
  { label: 'Subscriptions', path: '/subscriptions', keywords: 'membership plans' },
  { label: 'Traders', path: '/traders', keywords: 'analysts directory' },
  { label: 'Watchlist', path: '/watchlist', keywords: 'bookmarks saved setups' },
  { label: 'Market Calendar', path: '/calendar', keywords: 'economic events' },
  { label: 'Performance', path: '/performance', keywords: 'analytics statistics track record' },
  { label: 'Profile', path: '/profile', keywords: 'account' },
  { label: 'Settings', path: '/settings', keywords: 'preferences theme password' },
  { label: 'Notifications', path: '/notifications', keywords: 'alerts' },
  { label: 'Contact Support', path: '/contact', keywords: 'help' },
];

export function searchPages(query: string) {
  const term = query.trim().toLowerCase();
  if (term.length < 2) return [];
  return pages.filter(({ label, keywords }) => (label + ' ' + keywords).toLowerCase().includes(term)).slice(0, 6);
}

export function quickSearchPages() {
  const paths = ['/dashboard', '/performance', '/ai-copilot', '/watchlist', '/calendar'];
  return paths.flatMap(path => pages.filter(page => page.path === path));
}
