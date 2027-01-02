import { EventEmitter } from 'node:events';
import { sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import type { WaitZone } from '../../db/schemas/setup-wait-calls.schema.ts';

export async function readSetupStatus(db: Database | Transaction, symbol: string) {
  const result = await db.execute<{
    id: string | null; version: number | null; direction: 'LONG' | 'SHORT' | null; state: 'WAITING' | 'ACTIVE' | null;
    wait_id: string | null; summary: string | null; zones: WaitZone[] | null; published_at: string | null;
  }>(sql`
    select trade.id, trade.version, trade.direction, trade.state,
      watch.published->>'id' as wait_id, watch.published->>'summary' as summary,
      watch.published->'zones' as zones, watch.published->>'publishedAt' as published_at
    from (values (${symbol}::text)) as pair(symbol)
    left join trade_setups trade on trade.symbol = pair.symbol and trade.released_at is not null and trade.state in ('WAITING', 'ACTIVE')
    left join setup_wait_calls watch on watch.symbol = pair.symbol
  `);
  const row = result.rows[0]!;
  if (row.id) return { kind: 'SETUP' as const, revision: `${row.id}:${row.version}`, id: row.id, direction: row.direction!, state: row.state! };
  if (row.wait_id) return { kind: 'WAIT' as const, revision: row.wait_id, summary: row.summary!, zones: row.zones!, publishedAt: row.published_at! };
  return { kind: 'NONE' as const, revision: 'none' };
}

export async function readPerformanceRevision(db: Database | Transaction, adminAccess = false) {
  const scope = adminAccess ? sql`true` : sql`released_at is not null`;
  const result = await db.execute<{ revision: string }>(sql`
    select concat_ws(':',
      count(*)::text,
      coalesce(sum(version)::text, '0'),
      coalesce(extract(epoch from max(closed_at))::text, '0'),
      coalesce(extract(epoch from max(released_at))::text, '0')
    ) as revision
    from trade_setups
    where ${scope} and (closed_at is not null or (state = 'ACTIVE' and events @> '[{"kind":"TP1"}]'::jsonb))
  `);
  return result.rows[0]?.revision ?? '0:0:0:0';
}

export function createSetupStatusFeed(db: Database, onError: () => void) {
  const events = new EventEmitter().setMaxListeners(0);
  const performanceEvents = new EventEmitter().setMaxListeners(0);
  let stopped = false;
  let disconnect: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let connecting: Promise<void> | undefined;

  function start() {
    if (stopped || disconnect) return;
    if (connecting) return connecting;
    connecting = db.$client.connect().then(async client => {
      if (stopped) { client.release(); return; }
      const message = (notification: { channel: string; payload?: string }) => {
        if (notification.channel === 'setup_status' && notification.payload) {
          events.emit(notification.payload);
          performanceEvents.emit('change');
        }
      };
      const lost = () => {
        if (!close()) return;
        onError();
        if (!stopped) retry = setTimeout(start, 3000);
      };
      const close = () => {
        if (!disconnect) return false;
        disconnect = undefined;
        client.off('notification', message).off('error', lost).off('end', lost);
        client.release(true);
        return true;
      };
      disconnect = close;
      client.on('notification', message).once('error', lost).once('end', lost);
      try { await client.query('LISTEN setup_status'); } catch { lost(); }
    }).catch(() => {
      onError();
      if (!stopped) retry = setTimeout(start, 3000);
    }).finally(() => { connecting = undefined; });
    return connecting;
  }

  async function wait(symbol: string, after: string, signal: AbortSignal) {
    const controller = new AbortController();
    const waiting = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(20_000)]);
    let unsubscribe = () => {};
    try {
      const changed = new Promise<void>(resolve => {
        const wake = () => resolve();
        unsubscribe = () => { events.off(symbol, wake); waiting.removeEventListener('abort', wake); };
        events.once(symbol, wake);
        if (waiting.aborted) resolve();
        else waiting.addEventListener('abort', wake, { once: true });
      });
      const current = await readSetupStatus(db, symbol);
      if (current.revision !== after || waiting.aborted) return current;
      await changed;
      return readSetupStatus(db, symbol);
    } finally {
      unsubscribe();
      controller.abort();
    }
  }

  async function waitPerformance(after: string, adminAccess: boolean, signal: AbortSignal) {
    const controller = new AbortController();
    const waiting = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(20_000)]);
    let unsubscribe = () => {};
    try {
      const changed = new Promise<void>(resolve => {
        const wake = () => resolve();
        unsubscribe = () => { performanceEvents.off('change', wake); waiting.removeEventListener('abort', wake); };
        performanceEvents.once('change', wake);
        if (waiting.aborted) resolve();
        else waiting.addEventListener('abort', wake, { once: true });
      });
      const current = await readPerformanceRevision(db, adminAccess);
      if (current !== after || waiting.aborted) return { revision: current };
      await changed;
      return { revision: await readPerformanceRevision(db, adminAccess) };
    } finally {
      unsubscribe();
      controller.abort();
    }
  }

  function stop() {
    stopped = true;
    clearTimeout(retry);
    disconnect?.();
    for (const symbol of events.eventNames()) events.emit(symbol);
    performanceEvents.emit('change');
  }

  return { start, stop, wait, waitPerformance };
}
