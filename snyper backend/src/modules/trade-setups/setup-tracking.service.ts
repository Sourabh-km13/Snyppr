import { eq } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { tradeSetups, type SetupEvent } from '../../db/schemas/trade-setups.schema.ts';
import { openSetup, openStates } from './setup.service.ts';
import { symbols, units } from './setup-terms.ts';

type Setup = typeof tradeSetups.$inferSelect;
type BinanceTrade = { a: number; p: string; T: number };

export function updateFromTrades(setup: Setup, trades: BinanceTrade[], caughtUp: boolean) {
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
    if (trade.T < +setup.publishedAt) continue;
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
  const url = new URL('https://data-api.binance.vision/api/v3/aggTrades');
  url.searchParams.set('symbol', setup.symbol);
  url.searchParams.set('limit', '1000');
  if (setup.lastTradeId === null) url.searchParams.set('startTime', String(+setup.publishedAt));
  else url.searchParams.set('fromId', String(setup.lastTradeId + 1));
  const response = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!response.ok) throw new Error('Binance is unavailable');
  const data: unknown = await response.json();
  if (!Array.isArray(data) || data.some(trade => !Number.isSafeInteger(trade?.a) || !Number.isSafeInteger(trade?.T) || typeof trade?.p !== 'string' || !/^\d+(\.\d{1,8})?$/.test(trade.p))) {
    throw new Error('Unexpected Binance trade format');
  }
  return (data as BinanceTrade[]).sort((left, right) => left.a - right.a);
}

async function reconcile(db: Database, setup: Setup, live: BinanceTrade[]): Promise<Setup | null> {
  const after = setup.lastTradeId;
  const newer = after === null ? [] : live.filter(trade => trade.a > after);
  const contiguous = after !== null && newer.length > 0 && newer.every((trade, index) => trade.a === after + index + 1);
  const trades = contiguous ? newer : await backfill(setup);
  let remaining: Setup | null = null;
  await db.transaction(async tx => {
    const [current] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, setup.id)).for('update');
    if (!current || !openStates.some(state => state === current.state) || current.lastTradeId !== setup.lastTradeId) return;
    const next = updateFromTrades(current, trades, !contiguous && trades.length < 1000);
    if (next.lastTradeId !== current.lastTradeId || next.state !== current.state) {
      await tx.update(tradeSetups).set(next).where(eq(tradeSetups.id, current.id));
      if (!contiguous && trades.length === 1000 && openStates.some(state => state === next.state)) remaining = { ...current, ...next };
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
        if (typeof symbol !== 'string' || !symbols.some(known => known === symbol) || !Number.isSafeInteger(trade.a)
          || !Number.isSafeInteger(trade.T) || typeof trade.p !== 'string' || !/^\d+(\.\d{1,8})?$/.test(trade.p)) return;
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
