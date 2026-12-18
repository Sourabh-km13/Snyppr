import { retryAfterMs, UpstreamError } from '../calendar/reader.ts';
import { feedDetails, type NewsFeed } from './news.catalogue.ts';

export type NewsValidators = { etag: string | null; lastModified: string | null };

type NewsResponse = { status: 'unchanged' } | ({ status: 'ok'; body: string } & NewsValidators);
export type NewsReader = (feed: NewsFeed, validators: NewsValidators, signal: AbortSignal) => Promise<NewsResponse>;

const mediaTypes = ['application/rss+xml', 'application/atom+xml', 'application/xml', 'text/xml'];

export function newsReader(agent: string): NewsReader {
  return async (feed, validators, signal) => {
    const details = feedDetails(feed);
    const headers = new Headers({ 'User-Agent': details.source === 'rbnz' ? 'RBNZ-Automated-Agent/Snyppr/NewsCollector' : agent });
    if (validators.etag) headers.set('If-None-Match', validators.etag);
    if (validators.lastModified) headers.set('If-Modified-Since', validators.lastModified);
    const response = await fetch(details.url, {
      headers, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (response.status === 304) return { status: 'unchanged' };
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (!response.ok || !type || !mediaTypes.includes(type) || !response.body) {
      await response.body?.cancel();
      throw new UpstreamError(response.ok ? 'format' : 'http_' + response.status, retryAfterMs(response.headers));
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 1_048_576) throw new UpstreamError('oversized');
      chunks.push(chunk);
    }
    let body: string;
    try {
      const bytes = Buffer.concat(chunks);
      const encoding = details.encoding && /encoding\s*=\s*['"]ISO-8859-1['"]/i.test(bytes.subarray(0, 160).toString('ascii')) ? details.encoding : 'utf-8';
      body = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      throw new UpstreamError('format');
    }
    const etag = response.headers.get('etag');
    const lastModified = response.headers.get('last-modified');
    return {
      status: 'ok', body,
      etag: etag && etag.length <= 256 ? etag : null,
      lastModified: lastModified && lastModified.length <= 64 ? lastModified : null,
    };
  };
}
