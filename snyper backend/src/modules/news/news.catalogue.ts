type SourceDetails = {
  institution: string;
  currency: string;
  hosts: readonly string[];
  url: string;
  licence: string;
  notice: string;
};

export const newsSources = {
  fed: {
    institution: 'Federal Reserve Board', currency: 'USD', hosts: ['www.federalreserve.gov'],
    url: 'https://www.federalreserve.gov/newsevents.htm', licence: 'https://www.federalreserve.gov/disclaimer.htm',
    notice: 'Source: Board of Governors of the Federal Reserve System.',
  },
  // shortcut: ECB reuse terms have not been reviewed, show headlines and links only and review before production.
  ecb: {
    institution: 'European Central Bank', currency: 'EUR', hosts: ['www.ecb.europa.eu'],
    url: 'https://www.ecb.europa.eu/press/html/index.en.html',
    licence: 'https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html',
    notice: 'Source: European Central Bank.',
  },
  boc: {
    institution: 'Bank of Canada', currency: 'CAD', hosts: ['www.bankofcanada.ca'],
    url: 'https://www.bankofcanada.ca/press/', licence: 'https://www.bankofcanada.ca/terms/',
    notice: 'Source: Bank of Canada.',
  },
} as const satisfies Record<string, SourceDetails>;

export type NewsSource = keyof typeof newsSources;
export type NewsCategory = 'policy' | 'speech' | 'press';

export const newsFeeds = {
  'fed-policy': { source: 'fed', category: 'policy', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml' },
  'fed-speeches': { source: 'fed', category: 'speech', url: 'https://www.federalreserve.gov/feeds/speeches_and_testimony.xml' },
  'ecb-press': { source: 'ecb', category: 'press', url: 'https://www.ecb.europa.eu/rss/press.html' },
  'boc-press': { source: 'boc', category: 'press', url: 'https://www.bankofcanada.ca/content_type/press-releases/feed/' },
  'boc-speeches': { source: 'boc', category: 'speech', url: 'https://www.bankofcanada.ca/content_type/speeches/feed/' },
} as const satisfies Record<string, { source: NewsSource; category: NewsCategory; url: string }>;

export type NewsFeed = keyof typeof newsFeeds;
