import { cpiBatchIds, fredReleaseIds, measures, onsFigureTitles, publishers, type Measure, type Source } from './catalogue.ts';
import { scheduleWindow } from './dates.ts';
import { forexFactory } from './forexfactory.ts';

export class UpstreamError extends Error {
  retryMs: number;
  detail: string | undefined;
  constructor(code: string, retryMs = 0, detail?: string) {
    super(code);
    this.retryMs = retryMs;
    this.detail = detail;
  }
}

// Names a transport failure without echoing its message, which can carry request details such as an API key.
export function transportDetail(error: unknown) {
  const { name, cause } = (error ?? {}) as { name?: unknown; cause?: { code?: unknown; message?: unknown; errors?: { code?: unknown }[] } };
  const code = cause?.code ?? cause?.errors?.[0]?.code;
  const value = cause?.message === 'unexpected redirect' ? 'redirect' : typeof code === 'string' ? code : typeof name === 'string' ? name : '';
  return /^[A-Za-z0-9_]{1,24}$/.test(value) ? value : 'unknown';
}

export type FredResponses = Record<keyof typeof fredReleaseIds, string>;
export type Reader = (stream: Source | Measure | typeof forexFactory.stream, signal: AbortSignal) => Promise<string | FredResponses>;

export function retryAfterMs(headers: Headers) {
  const retry = headers.get('retry-after') ?? '';
  const wait = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
  return Number.isFinite(wait) ? Math.max(0, wait) : 0;
}

export function calendarReader(agent: string, fredApiKey?: string): Reader {
  async function readText(url: string | URL, allowed: string[], signal: AbortSignal, jsonBody?: string) {
    const response = await fetch(url, {
      headers: { 'User-Agent': agent, ...(jsonBody ? { 'Content-Type': 'application/json' } : {}) }, redirect: 'error',
      ...(jsonBody ? { method: 'POST', body: jsonBody } : {}),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (!response.ok || !type || !allowed.includes(type) || !response.body) {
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
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  }

  async function readFredRelease(id: number, from: string, key: string, signal: AbortSignal) {
    const url = new URL(publishers.fred.feed);
    url.search = new URLSearchParams({
      release_id: String(id), include_release_dates_with_no_data: 'true',
      realtime_start: from, sort_order: 'asc', file_type: 'json', api_key: key,
    }).toString();
    try {
      return await readText(url, ['application/json'], signal);
    } catch (error) {
      // Transport and decoding errors may contain the request or response.
      if (error instanceof UpstreamError) throw error;
      throw new UpstreamError('fred_request_failed', 0, transportDetail(error));
    }
  }

  return async (stream, signal) => {
    if (stream === 'fred') {
      if (!fredApiKey) throw new UpstreamError('fred_key_required');
      const { from } = scheduleWindow(new Date());
      const usCpi = await readFredRelease(fredReleaseIds.usCpi, from, fredApiKey, signal);
      const jobs = await readFredRelease(fredReleaseIds.jobs, from, fredApiKey, signal);
      return { usCpi, jobs };
    }
    if (stream === forexFactory.stream) return readText(forexFactory.feed, ['application/json'], signal);
    if (stream === 'CUUR0000SA0') return readText('https://api.bls.gov/publicAPI/v1/timeseries/data/', ['application/json'], signal,
      JSON.stringify({ seriesid: cpiBatchIds }));
    const schedule = Object.hasOwn(publishers, stream);
    const url = schedule ? publishers[stream as Source].feed : measures[stream as Measure].url;
    if (url === null) throw new Error('Reviewed schedules have no feed');
    const allowed = Object.hasOwn(onsFigureTitles, stream) ? ['application/octet-stream', 'text/csv']
      : !schedule || stream === 'fed' ? ['application/json']
      : ['bea', 'ons', 'eurostat'].includes(stream) ? ['text/calendar', 'text/plain'] : ['text/html'];
    return readText(url, allowed, signal);
  };
}
