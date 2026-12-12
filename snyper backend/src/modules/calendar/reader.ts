import { measures, publishers, type Measure, type Source } from './catalogue.ts';

export class UpstreamError extends Error {
  retryMs: number;
  constructor(code: string, retryMs = 0) {
    super(code);
    this.retryMs = retryMs;
  }
}

export type Reader = (stream: Source | Measure, signal: AbortSignal) => Promise<string>;

export function calendarReader(agent: string): Reader {
  return async (stream, signal) => {
    const schedule = Object.hasOwn(publishers, stream);
    const url = schedule ? publishers[stream as Source].feed : measures[stream as Measure].url;
    const response = await fetch(url, {
      headers: { 'User-Agent': agent }, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    const allowed = stream === 'D7G7' ? ['application/octet-stream', 'text/csv']
      : !schedule || stream === 'fed' ? ['application/json']
      : ['bea', 'ons', 'eurostat'].includes(stream) ? ['text/calendar', 'text/plain'] : ['text/html'];
    if (!response.ok || !type || !allowed.includes(type) || !response.body) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after') ?? '';
      const wait = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
      throw new UpstreamError(response.ok ? 'format' : 'http_' + response.status,
        Number.isFinite(wait) ? Math.max(0, wait) : 0);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 1_048_576) throw new UpstreamError('oversized');
      chunks.push(chunk);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  };
}
