import { validDate } from '../calendar/dates.ts';
import { UpstreamError } from '../calendar/reader.ts';
import { feedDetails, newsSources, type NewsCategory, type NewsFeed, type NewsSource } from './news.catalogue.ts';

export type NewsItem = {
  feed: NewsFeed;
  source: NewsSource;
  category: NewsCategory;
  currency: string;
  guid: string;
  url: string;
  title: string;
  publishedAt: Date;
};

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as const;

function text(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (entity, code: string) => {
      if (Object.hasOwn(entities, code)) return entities[code as keyof typeof entities];
      const point = code.startsWith('#x') ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : entity;
    })
    .replace(/<\/?[a-zA-Z][^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function field(item: string, tag: string) {
  const opening = new RegExp('<' + tag + '\\b[^>]*>');
  const match = opening.exec(item);
  if (!match) return '';
  const tail = item.slice(match.index + match[0].length);
  const value = tail.match(new RegExp('^([\\s\\S]*?)</' + tag + '\\s*>'));
  return value ? text(value[1]!) : '';
}

function atomLink(entry: string) {
  for (const match of entry.matchAll(/<link\b([^>]*)>/g)) {
    const attributes = match[1]!;
    const rel = /\brel\s*=\s*(['"])(.*?)\1/.exec(attributes)?.[2];
    const href = /\bhref\s*=\s*(['"])(.*?)\1/.exec(attributes)?.[2];
    if ((!rel || rel === 'alternate') && href) return text(href);
  }
  return '';
}

export function parseFeed(feed: NewsFeed, xml: string, now: Date): NewsItem[] {
  const body = xml.replace(/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)+/, '').trimEnd();
  const rss = /^<rss\b[^>]*\bversion\s*=\s*(['"])2\.0\1[^>]*>\s*<channel\b[^>]*>([\s\S]*)<\/channel\s*>\s*<\/rss\s*>$/.exec(body);
  const rdf = /^<rdf:RDF\b[^>]*>([\s\S]*)<\/rdf:RDF\s*>$/.exec(body);
  const atom = /^<feed\b[^>]*\bxmlns\s*=\s*(['"])http:\/\/www\.w3\.org\/2005\/Atom\1[^>]*>([\s\S]*)<\/feed\s*>$/.exec(body);
  const items = rss?.[2] ?? rdf?.[1] ?? atom?.[2];
  if (items === undefined) throw new UpstreamError('format');

  const details = feedDetails(feed);
  const { source, category } = details;
  const { currency } = newsSources[source];
  const hosts: readonly string[] = newsSources[source].hosts;
  const rows: NewsItem[] = [];
  let examined = 0;
  const entries = atom ? /<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/g : /<item\b[^>]*>([\s\S]*?)<\/item\s*>/g;
  for (const item of items.matchAll(entries)) {
    const value = item[1]!;
    examined++;
    const title = field(value, 'title');
    const link = atom ? atomLink(value) : field(value, 'link');
    const identity = field(value, atom ? 'id' : 'guid') || link;
    const date = atom ? field(value, 'published') || field(value, 'updated') : field(value, rss ? 'pubDate' : 'dc:date');
    const publishedAt = new Date(date);
    const url = link ? URL.parse(link, details.relativeLinks && link.startsWith('/') && !link.startsWith('//') ? details.url : undefined) : null;
    if (url?.protocol === 'http:' && details.upgradeHttp && hosts.includes(url.host)) url.protocol = 'https:';
    const guid = details.recurring && Number.isFinite(+publishedAt) ? `${identity}|${publishedAt.toISOString()}` : identity;
    if (title && title.length <= 500 && identity && guid.length <= 512 && link.length <= 1024 && url
      && url.href.length <= 1024 && url.protocol === 'https:' && hosts.includes(url.host)
      && !url.username && !url.password && Number.isFinite(+publishedAt)
      && (rss || (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(date) && validDate(date.slice(0, 10))))
      && +publishedAt <= +now + 86400000) {
      rows.push({ feed, source, category, currency, guid, url: url.href, title, publishedAt });
    }
    if (examined === 200) break;
  }
  if ((!examined && (atom ? /<entry\b/ : /<item\b/).test(items)) || rows.length * 2 < examined) throw new UpstreamError('format');
  // The ONS GOV.UK finder includes other statistical topics and companion datasets. Keep economic publications.
  if (feed === 'ons-statistics') return rows.filter(row => {
    const path = new URL(row.url).pathname;
    return path.startsWith('/government/statistics/') && !path.startsWith('/government/statistics/announcements/')
      && !/\btime series\s*$/i.test(row.title)
      && /\b(?:GDP|inflation|prices?|labour|employment|unemployment|earnings|wages|trade|retail sales|economic|economy|productivity|balance sheet|business|construction|dwelling|housing|investment|output|income|spending|manufacturing|production)\b/i.test(row.title);
  });
  return rows;
}
