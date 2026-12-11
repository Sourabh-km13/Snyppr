export interface NewsArticle {
  id: string;
  title: string;
  description: string;
  url: string;
  imageUrl: string | null;
  publishedAt: string;
  source: string;
  category: NewsCategory;
  timeAgo: string;
  credibility: number; // 0–1
}

export type NewsCategory =
  | 'all'
  | 'crypto'
  | 'bitcoin'
  | 'ethereum'
  | 'forex-macro'
  | 'regulation'
  | 'breaking';

const headlines: [NewsCategory, string, string][] = [
  ['bitcoin', 'Bitcoin steadies near its weekly range', 'Sample coverage of a session with tighter ranges and subdued volume.'],
  ['ethereum', 'Ethereum traders watch the next range breakout', 'A sample headline for the asset-specific news tab.'],
  ['crypto', 'Altcoin volume shifts across major pairs', 'A sample report on market breadth and trading activity.'],
  ['forex-macro', 'Dollar and gold move ahead of inflation data', 'Sample macro coverage for the calendar and news layouts.'],
  ['regulation', 'Digital asset rules draw industry comments', 'A sample policy headline for the regulation tab.'],
  ['breaking', 'Markets turn to the next rate decision', 'An illustrative headline for the breaking news tab.'],
];

export async function fetchNewsCategory(category: NewsCategory, limit = 12): Promise<NewsArticle[]> {
  return headlines.map(([section, title, description], index) => ({
    id: 'sample-news-' + index, title, description, url: '/news#sample-news-' + index, imageUrl: null,
    publishedAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(), source: 'Sample news',
    category: section, timeAgo: (index + 1) + 'h ago', credibility: 0.9,
  })).filter((article) => category === 'all' || article.category === category || (category === 'crypto' && ['bitcoin', 'ethereum'].includes(article.category))).slice(0, limit);
}

export function clearNewsCache(_category?: NewsCategory) {}
