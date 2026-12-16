import { validDate } from '../calendar/dates.ts';
import { UpstreamError } from '../calendar/reader.ts';
import { newsFeeds, newsSources, type NewsCategory, type NewsFeed, type NewsSource } from './news.catalogue.ts';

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

export function parseFeed(feed: NewsFeed, xml: string, now: Date): NewsItem[] {
  const body = xml.replace(/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)+/, '').trimEnd();
  const rss = /^<rss\b[^>]*\bversion\s*=\s*(['"])2\.0\1[^>]*>\s*<channel\b[^>]*>([\s\S]*)<\/channel\s*>\s*<\/rss\s*>$/.exec(body);
  const rdf = /^<rdf:RDF\b[^>]*>([\s\S]*)<\/rdf:RDF\s*>$/.exec(body);
  const items = rss?.[2] ?? rdf?.[1];
  if (items === undefined) throw new UpstreamError('format');

  const { source, category } = newsFeeds[feed];
  const { currency } = newsSources[source];
  const hosts: readonly string[] = newsSources[source].hosts;
  const rows: NewsItem[] = [];
  let examined = 0;
  for (const item of items.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/g)) {
    const value = item[1]!;
    examined++;
    const title = field(value, 'title');
    const link = field(value, 'link');
    const guid = field(value, 'guid') || link;
    const date = field(value, rss ? 'pubDate' : 'dc:date');
    const publishedAt = new Date(date);
    const url = URL.parse(link);
    if (title && title.length <= 500 && guid.length <= 512 && link.length <= 1024 && url
      && url.href.length <= 1024 && url.protocol === 'https:' && hosts.includes(url.host)
      && !url.username && !url.password && Number.isFinite(+publishedAt)
      && (rss || (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(date) && validDate(date.slice(0, 10))))
      && +publishedAt <= +now + 86400000) {
      rows.push({ feed, source, category, currency, guid, url: url.href, title, publishedAt });
    }
    if (examined === 200) break;
  }
  if ((!examined && /<item\b/.test(items)) || rows.length * 2 < examined) throw new UpstreamError('format');
  return rows;
}
