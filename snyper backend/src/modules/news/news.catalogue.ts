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
  bls: {
    institution: 'U.S. Bureau of Labor Statistics', currency: 'USD', hosts: ['www.bls.gov'],
    url: 'https://www.bls.gov/newsroom/', licence: 'https://www.bls.gov/opub/copyright-information.htm',
    notice: 'Source: U.S. Bureau of Labor Statistics.',
  },
  bea: {
    institution: 'U.S. Bureau of Economic Analysis', currency: 'USD', hosts: ['www.bea.gov', 'bea.gov', 'apps.bea.gov'],
    url: 'https://www.bea.gov/news', licence: 'https://www.bea.gov/help/faq/147',
    notice: 'Source: U.S. Bureau of Economic Analysis.',
  },
  census: {
    institution: 'U.S. Census Bureau', currency: 'USD', hosts: ['www.census.gov'],
    url: 'https://www.census.gov/economic-indicators/', licence: 'https://www.census.gov/about/policies/citation.html',
    notice: 'Source: U.S. Census Bureau.',
  },
  eia: {
    institution: 'U.S. Energy Information Administration', currency: 'USD', hosts: ['www.eia.gov'],
    url: 'https://www.eia.gov/todayinenergy/', licence: 'https://www.eia.gov/about/copyrights_reuse.php',
    notice: 'Source: U.S. Energy Information Administration.',
  },
  statcan: {
    institution: 'Statistics Canada', currency: 'CAD', hosts: ['www.statcan.gc.ca', 'www150.statcan.gc.ca'],
    url: 'https://www150.statcan.gc.ca/n1/dai-quo/index-eng.htm', licence: 'https://www.statcan.gc.ca/en/terms-conditions/open-licence',
    notice: 'Source: Statistics Canada. Used under the Statistics Canada Open Licence.',
  },
  rbnz: {
    institution: 'Reserve Bank of New Zealand', currency: 'NZD', hosts: ['www.rbnz.govt.nz'],
    url: 'https://www.rbnz.govt.nz/news-and-events', licence: 'https://www.rbnz.govt.nz/en/about-our-site/terms-of-use',
    notice: 'Source and copyright owner: Reserve Bank of New Zealand.',
  },
  ons: {
    institution: 'Office for National Statistics', currency: 'GBP', hosts: ['www.gov.uk'],
    url: 'https://www.gov.uk/government/organisations/office-for-national-statistics', licence: 'https://www.gov.uk/help/terms-conditions',
    notice: 'Source: Office for National Statistics. Contains public sector information licensed under the Open Government Licence v3.0.',
  },
  hmt: {
    institution: 'HM Treasury', currency: 'GBP', hosts: ['www.gov.uk'],
    url: 'https://www.gov.uk/government/organisations/hm-treasury', licence: 'https://www.gov.uk/help/terms-conditions',
    notice: 'Source: HM Treasury. Contains public sector information licensed under the Open Government Licence v3.0.',
  },
} as const satisfies Record<string, SourceDetails>;

export type NewsSource = keyof typeof newsSources;
export type NewsCategory = 'policy' | 'speech' | 'press';

type FeedDetails = { source: NewsSource; category: NewsCategory; url: string; recurring?: boolean; relativeLinks?: boolean; upgradeHttp?: boolean; encoding?: 'iso-8859-1' };

export const newsFeeds = {
  'fed-policy': { source: 'fed', category: 'policy', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml' },
  'fed-speeches': { source: 'fed', category: 'speech', url: 'https://www.federalreserve.gov/feeds/speeches_and_testimony.xml' },
  'ecb-press': { source: 'ecb', category: 'press', url: 'https://www.ecb.europa.eu/rss/press.html' },
  'boc-press': { source: 'boc', category: 'press', url: 'https://www.bankofcanada.ca/content_type/press-releases/feed/' },
  'boc-speeches': { source: 'boc', category: 'speech', url: 'https://www.bankofcanada.ca/content_type/speeches/feed/' },
  'fed-banking': { source: 'fed', category: 'press', url: 'https://www.federalreserve.gov/feeds/press_bcreg.xml' },
  'fed-other': { source: 'fed', category: 'press', url: 'https://www.federalreserve.gov/feeds/press_other.xml' },
  'fed-production': { source: 'fed', category: 'press', url: 'https://www.federalreserve.gov/feeds/g17.xml', upgradeHttp: true },
  'ecb-statistics': { source: 'ecb', category: 'press', url: 'https://www.ecb.europa.eu/rss/statpress.html' },
  'bls-jobs': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/empsit.rss' },
  'bls-cpi': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/cpi.rss' },
  'bls-ppi': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/ppi.rss' },
  'bls-jolts': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/jolts.rss' },
  'bls-trade-prices': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/ximpim.rss' },
  'bls-employment-cost': { source: 'bls', category: 'press', url: 'https://www.bls.gov/feed/eci.rss' },
  'bea-releases': { source: 'bea', category: 'press', url: 'https://apps.bea.gov/rss/rss.xml' },
  'census-indicators': { source: 'census', category: 'press', url: 'https://www.census.gov/economic-indicators/indicator.xml', recurring: true },
  'eia-energy': { source: 'eia', category: 'press', url: 'https://www.eia.gov/rss/todayinenergy.xml', encoding: 'iso-8859-1' },
  'eia-press': { source: 'eia', category: 'press', url: 'https://www.eia.gov/rss/press_rss.xml', relativeLinks: true, encoding: 'iso-8859-1' },
  'statcan-economy': { source: 'statcan', category: 'press', url: 'https://www150.statcan.gc.ca/n1/rss/dai-quo/36-eng.atom' },
  'statcan-labour': { source: 'statcan', category: 'press', url: 'https://www150.statcan.gc.ca/n1/rss/dai-quo/14-eng.atom' },
  'statcan-prices': { source: 'statcan', category: 'press', url: 'https://www150.statcan.gc.ca/n1/rss/dai-quo/18-eng.atom' },
  'statcan-trade': { source: 'statcan', category: 'press', url: 'https://www150.statcan.gc.ca/n1/rss/dai-quo/12-eng.atom' },
  'statcan-retail': { source: 'statcan', category: 'press', url: 'https://www150.statcan.gc.ca/n1/rss/dai-quo/20-eng.atom' },
  'rbnz-news': { source: 'rbnz', category: 'press', url: 'https://www.rbnz.govt.nz/feeds/news' },
  'rbnz-statistics': { source: 'rbnz', category: 'press', url: 'https://www.rbnz.govt.nz/feeds/stats-alerts' },
  'ons-statistics': { source: 'ons', category: 'press', url: 'https://www.gov.uk/search/research-and-statistics.atom?organisations%5B%5D=office-for-national-statistics' },
  'hmt-news': { source: 'hmt', category: 'press', url: 'https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=hm-treasury' },
} as const satisfies Record<string, FeedDetails>;

export type NewsFeed = keyof typeof newsFeeds;
export function feedDetails(feed: NewsFeed): FeedDetails { return newsFeeds[feed]; }
