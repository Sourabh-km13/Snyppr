import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { tradeSetups, type SetupEvent } from '../../db/schemas/trade-setups.schema.ts';
import { openSetup, openStates } from './setup.service.ts';
import { trackingFreshnessMs } from './setup-freshness.ts';
import { fetchBinance } from './setup-market.service.ts';
import { symbols, units } from './setup-terms.ts';

type Setup = typeof tradeSetups.$inferSelect;
type BinanceTrade = { a: number; p: string; T: number };
const acceptanceFreshnessMs = 10_000;

function validTrade(value: unknown): value is BinanceTrade {
  const trade = value as BinanceTrade | null;
  return !!trade && Number.isSafeInteger(trade.a) && trade.a >= 0 && Number.isSafeInteger(trade.T)
    && trade.T > 0 && trade.T <= Date.now() + 5000 && typeof trade.p === 'string'
    && /^\d+(\.\d{1,8})?$/.test(trade.p) && units(trade.p) > 0n;
}

export function updateFromTrades(setup: Setup, trades: BinanceTrade[], caughtUp: boolean, acceptanceTradeId?: number) {
  let { state, closedAt, lastTradeId } = setup;
  const events = [...setup.events];
  const [low, high, first, final, stop] = [setup.entryLow, setup.entryHigh, setup.targetOne, setup.targetTwo, setup.stop].map(units) as [bigint, bigint, bigint, bigint, bigint];
  let reachedFirst = events.some(event => event.kind === 'TP1');
  const hitTarget = (price: bigint, target: bigint) => setup.direction === 'LONG' ? price >= target : price <= target;
  const hitStop = (price: bigint) => setup.direction === 'LONG' ? price <= stop : price >= stop;
  function expire() {
    state = 'EXPIRED';
    closedAt = setup.deadline;
    events.push({ kind: 'EXPIRED', time: setup.deadline!.toISOString() });
  }
  for (const trade of trades) {
    if (lastTradeId !== null && trade.a <= lastTradeId) continue;
    lastTradeId = trade.a;
    if (trade.T < +setup.publishedAt && trade.a !== acceptanceTradeId) continue;
    if (state === 'WAITING' && setup.deadline && trade.T >= +setup.deadline) { expire(); break; }
    const price = units(trade.p);
    const record = (kind: SetupEvent['kind']) => events.push({ kind, time: new Date(trade.T).toISOString(), price: trade.p, tradeId: trade.a });
    if (state === 'WAITING') {
      if (price >= low && price <= high) { record('ENTRY'); state = 'ACTIVE'; }
      continue;
    }
    if (!reachedFirst && hitTarget(price, first)) { record('TP1'); reachedFirst = true; }
    if (hitTarget(price, final)) { record('TP2'); state = 'TP2'; }
    else if (hitStop(price)) { record('STOP'); state = reachedFirst ? 'TP1_STOP' : 'STOP'; }
    if (state !== 'ACTIVE') { closedAt = new Date(trade.T); break; }
  }
  if (caughtUp && state === 'WAITING' && setup.deadline && +setup.deadline < Date.now() - 5_000) expire();
  return { state, closedAt, lastTradeId, events };
}

async function backfill(setup: Setup) {
  const start: Record<string, string> = setup.lastTradeId === null ? { startTime: String(+setup.publishedAt - acceptanceFreshnessMs) }
    : { fromId: String(setup.lastTradeId + 1) };
  const data = await fetchBinance('aggTrades', { symbol: setup.symbol, limit: '1000', ...start });
  if (!Array.isArray(data) || !data.every(validTrade)) {
    throw new Error('Unexpected Binance trade format');
  }
  return data.sort((left, right) => left.a - right.a);
}

function contiguous(trades: BinanceTrade[], after: number | null) {
  return trades.every((trade, index) => trade.a === (after ?? trades[0]!.a - 1) + index + 1);
}

async function recordIssue(db: Database, setup: Setup, issue: 'GAP' | 'UNAVAILABLE') {
  if (setup.trackingIssue === issue || (setup.trackingIssue === 'GAP' && issue === 'UNAVAILABLE')) return;
  await db.update(tradeSetups).set({ trackingIssue: issue, version: sql`${tradeSetups.version} + 1` }).where(and(
    eq(tradeSetups.id, setup.id), openSetup, setup.lastTradeId === null ? isNull(tradeSetups.lastTradeId) : eq(tradeSetups.lastTradeId, setup.lastTradeId),
  ));
}

async function reconcile(db: Database, setup: Setup, live: BinanceTrade[]): Promise<Setup | null> {
  const after = setup.lastTradeId;
  const newer = after === null ? [] : live.filter(trade => trade.a > after);
  const fromLive = after !== null && newer.length > 0 && contiguous(newer, after);
  let trades: BinanceTrade[];
  try {
    trades = fromLive ? newer : await backfill(setup);
  } catch (error) {
    await recordIssue(db, setup, 'UNAVAILABLE');
    throw error;
  }
  if (!contiguous(trades, after)) {
    await recordIssue(db, setup, 'GAP');
    return null;
  }
  const latest = trades.at(-1);
  const providerTime = latest ? new Date(latest.T) : setup.trackedThroughAt;
  const caughtUp = !!providerTime && Date.now() - +providerTime <= trackingFreshnessMs
    && (fromLive || (trades.length < 1000 && (live.at(-1)?.a ?? 0) <= (latest?.a ?? after ?? 0)));
  const acceptance = after === null && latest && latest.T >= +setup.publishedAt
    ? trades.findLast(trade => trade.T < +setup.publishedAt && trade.T >= +setup.publishedAt - acceptanceFreshnessMs)
    : undefined;
  // Preserve the last eligible pre-acceptance observation until its following trade is known.
  if (after === null && !acceptance && latest && latest.T < +setup.publishedAt) {
    if (caughtUp) {
      // A healthy frontier and no newer trade make this the contemporaneous acceptance quote.
      trades = [latest];
    } else if (trades.length < 1000) {
      return null;
    } else {
      trades = trades.slice(0, -1);
    }
  }
  let anchorId = acceptance?.a;
  if (anchorId === undefined && after === null && caughtUp && latest && latest.T < +setup.publishedAt) anchorId = latest.a;
  let remaining: Setup | null = null;
  await db.transaction(async tx => {
    const [current] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, setup.id)).for('update');
    if (!current || !openStates.some(state => state === current.state) || current.lastTradeId !== setup.lastTradeId) return;
    const next = updateFromTrades(current, trades, caughtUp, anchorId);
    const trackingReadyAt = current.trackingReadyAt ?? (caughtUp ? new Date() : null);
    const trackingIssue = caughtUp ? null : current.trackingIssue;
    const applied = trades.findLast(trade => trade.a === next.lastTradeId);
    const trackedThroughAt = applied && applied.T > +(current.trackedThroughAt ?? 0) ? new Date(applied.T) : current.trackedThroughAt;
    const changed = next.events.length !== current.events.length || trackingReadyAt !== current.trackingReadyAt || trackingIssue !== current.trackingIssue;
    if (next.lastTradeId !== current.lastTradeId || changed) {
      const snapshot = { ...next, trackingReadyAt, trackingIssue, trackedThroughAt, version: current.version + (changed ? 1 : 0) };
      await tx.update(tradeSetups).set(snapshot).where(eq(tradeSetups.id, current.id));
      if (!fromLive && trades.length >= 999 && openStates.some(state => state === next.state)) remaining = { ...current, ...snapshot };
    }
  });
  return remaining;
}

export function startSetupTracking(db: Database, logger: Logger) {
  const ring = new Map<string, BinanceTrade[]>();
  const streams = symbols.map(symbol => symbol.toLowerCase() + '@aggTrade').join('/');
  let socket: WebSocket | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let stopped = false;
  let running = false;
  let task = Promise.resolve();
  const connect = () => {
    if (stopped) return;
    const live = new WebSocket('wss://data-stream.binance.vision/stream?streams=' + streams);
    socket = live;
    live.addEventListener('message', event => {
      if (stopped || socket !== live) return;
      try {
        const trade = JSON.parse(String(event.data)).data;
        const symbol = trade?.s;
        if (typeof symbol !== 'string' || !symbols.some(known => known === symbol) || !validTrade(trade)) return;
        delay = 1000;
        const pending = ring.get(symbol) ?? [];
        if (pending.at(-1)?.a !== trade.a) pending.push({ a: trade.a, T: trade.T, p: trade.p });
        if (pending.length > 3000) pending.splice(0, 1000);
        ring.set(symbol, pending);
      } catch { /* Ignore malformed feed payloads. */ }
    });
    live.addEventListener('error', () => live.close());
    live.addEventListener('close', () => {
      if (stopped || socket !== live) return;
      ring.clear();
      reconnect = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    });
  };
  const tick = () => {
    if (stopped || running) return;
    running = true;
    task = (async () => {
      const open = await db.select().from(tradeSetups).where(openSetup);
      const results = await Promise.allSettled(open.map(async setup => {
        let next: Setup | null = setup;
        for (let page = 0; next && page < 5 && !stopped; page++) next = await reconcile(db, next, ring.get(setup.symbol) ?? []);
      }));
      if (results.some(result => result.status === 'rejected')) logger.warn('Could not catch up some trade setups. Retrying from the last checkpoint.');
    })().catch(() => logger.error('Could not load open trade setups for tracking'))
      .finally(() => { running = false; });
  };
  const timer = setInterval(tick, 3000);
  connect();
  tick();
  return async () => { stopped = true; clearInterval(timer); clearTimeout(reconnect); socket?.close(); await task; };
}
