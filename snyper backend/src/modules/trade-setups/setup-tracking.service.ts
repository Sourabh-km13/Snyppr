import { and, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { tradeSetups, type SetupEvent } from '../../db/schemas/trade-setups.schema.ts';
import { openSetup, openStates } from './setup.service.ts';
import { fetchSetupMarket, freshTrade, readLatestMarketTrade, trackingFreshnessMs, validTrade,
  type BinanceTrade, type MarketFetcher } from './setup-market.service.ts';
import { entryReached, futuresSymbols, isFuturesSymbol, spotSymbols, units } from './setup-terms.ts';
import { notifySetupPair } from './setup-wait.service.ts';

type Setup = typeof tradeSetups.$inferSelect;
const acceptanceFreshnessMs = 10_000;

export function updateFromTrades(setup: Setup, trades: BinanceTrade[], caughtUp: boolean, anchorTradeId?: number, nowMs = Date.now()) {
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
    const anchor = trade.a === anchorTradeId;
    const revisit = anchor && state === 'WAITING' && trade.a === lastTradeId;
    if (!revisit && lastTradeId !== null && trade.a <= lastTradeId) continue;
    lastTradeId = trade.a;
    if (trade.T < +setup.publishedAt && !anchor) continue;
    if (state === 'WAITING' && setup.deadline && (revisit ? nowMs : trade.T) >= +setup.deadline) { expire(); break; }
    const price = units(trade.p);
    const record = (kind: SetupEvent['kind']) => events.push({
      kind, time: new Date(Math.max(revisit ? nowMs : trade.T, +(setup.releasedAt ?? setup.publishedAt))).toISOString(), price: trade.p, tradeId: trade.a,
    });
    if (state === 'WAITING') {
      if (anchor ? entryReached(setup, price) : price >= low && price <= high) { record('ENTRY'); state = 'ACTIVE'; }
      continue;
    }
    if (!reachedFirst && hitTarget(price, first)) { record('TP1'); reachedFirst = true; }
    if (hitTarget(price, final)) { record('TP2'); state = 'TP2'; }
    else if (hitStop(price)) { record('STOP'); state = reachedFirst ? 'TP1_STOP' : 'STOP'; }
    if (state !== 'ACTIVE') { closedAt = new Date(trade.T); break; }
  }
  if (caughtUp && state === 'WAITING' && setup.deadline && +setup.deadline < nowMs - 5_000) expire();
  return { state, closedAt, lastTradeId, events };
}

async function fetchTrades(params: Record<string, string>, market: MarketFetcher, nowMs: number): Promise<BinanceTrade[]> {
  const data = await market('aggTrades', params);
  if (!Array.isArray(data) || !data.every(trade => validTrade(trade, nowMs))) {
    throw new Error('Unexpected Binance trade format');
  }
  return data.sort((left, right) => left.a - right.a);
}

async function backfill(setup: Setup, market: MarketFetcher, nowMs: number) {
  const start: Record<string, string> = setup.lastTradeId === null ? { startTime: String(+setup.publishedAt - acceptanceFreshnessMs) }
    : { fromId: String(setup.lastTradeId + 1) };
  return fetchTrades({ symbol: setup.symbol, limit: '1000', ...start }, market, nowMs);
}

async function latestTrade(symbol: string, live: BinanceTrade[], after: number | null, now: () => number, market: MarketFetcher): Promise<BinanceTrade> {
  const streamed = live.at(-1);
  if (streamed && freshTrade(streamed, now()) && (after === null || streamed.a > after)) {
    return streamed;
  }
  const trade = await readLatestMarketTrade(symbol, market, now);
  if (after !== null && trade.a < after) throw new Error('Binance latest trade predates the saved checkpoint');
  return trade;
}

function contiguous(trades: BinanceTrade[], after: number | null) {
  return trades.every((trade, index) => trade.a === (after ?? trades[0]!.a - 1) + index + 1);
}

async function recordUnavailable(db: Database, setup: Setup) {
  if (setup.trackingIssue) return;
  await db.update(tradeSetups).set({ trackingIssue: 'UNAVAILABLE' }).where(and(
    eq(tradeSetups.id, setup.id), eq(tradeSetups.version, setup.version), openSetup,
    setup.lastTradeId === null ? isNull(tradeSetups.lastTradeId) : eq(tradeSetups.lastTradeId, setup.lastTradeId),
  ));
}

export async function reconcileSetup(
  db: Database,
  setup: Setup,
  live: BinanceTrade[],
  options: { market?: MarketFetcher; now?: () => number; liveConnected?: boolean; resumeSince?: number } = {},
): Promise<void> {
  const market = options.market ?? fetchSetupMarket;
  const now = options.now ?? Date.now;
  const nowMs = now();
  const after = setup.lastTradeId;
  const lastTrackedAt = +(setup.trackedThroughAt ?? setup.publishedAt);
  const needsSnapshot = setup.trackingIssue !== null || lastTrackedAt < (options.resumeSince ?? 0);
  const behind = needsSnapshot || nowMs - lastTrackedAt > trackingFreshnessMs;
  const newer = after === null ? [] : live.filter(trade => trade.a > after);
  const fromLive = !needsSnapshot && after !== null && newer.length > 0 && contiguous(newer, after);
  if (!behind && !fromLive && newer.length === 0 && options.liveConnected
    && setup.trackingReadyAt && nowMs - lastTrackedAt <= trackingFreshnessMs / 2) {
    return;
  }

  let trades: BinanceTrade[];
  let directLatest = false;
  try {
    if (fromLive) {
      trades = newer;
    } else if (behind) {
      trades = [await latestTrade(setup.symbol, live, after, now, market)];
      directLatest = true;
    } else {
      trades = await backfill(setup, market, nowMs);
      if (!contiguous(trades, after) || trades.length >= 1000 || (trades.length === 0 && (after === null || newer.length > 0))) {
        trades = [await latestTrade(setup.symbol, live, after, now, market)];
        directLatest = true;
      }
    }
  } catch (error) {
    await recordUnavailable(db, setup);
    throw error;
  }

  const latest = trades.at(-1);
  const providerTime = latest ? new Date(latest.T) : setup.trackedThroughAt;
  const caughtUp = directLatest
    || (trades.length === 0 && after !== null)
    || (!!providerTime && nowMs - +providerTime <= trackingFreshnessMs
      && (fromLive || (trades.length < 1000 && (live.at(-1)?.a ?? 0) <= (latest?.a ?? after ?? 0))));
  const acceptance = !directLatest && after === null && latest && latest.T >= +setup.publishedAt
    ? trades.findLast(trade => trade.T < +setup.publishedAt && trade.T >= +setup.publishedAt - acceptanceFreshnessMs)
    : undefined;
  // Preserve the last eligible pre-acceptance observation until its following trade is known.
  if (!directLatest && after === null && !acceptance && latest && latest.T < +setup.publishedAt) {
    if (caughtUp) {
      // A healthy frontier and no newer trade make this the contemporaneous acceptance quote.
      trades = [latest];
    } else {
      return;
    }
  }
  let anchorId = directLatest ? latest?.a : acceptance?.a;
  if (anchorId === undefined && after === null && caughtUp && latest && latest.T < +setup.publishedAt) anchorId = latest.a;

  await db.transaction(async tx => {
    const [current] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, setup.id)).for('update');
    if (!current || !openStates.some(state => state === current.state) || current.lastTradeId !== setup.lastTradeId
      || current.version !== setup.version || +(current.trackedThroughAt ?? 0) !== +(setup.trackedThroughAt ?? 0)) return;
    const observedAt = now();
    const next = updateFromTrades(current, trades, caughtUp, anchorId, observedAt);
    const trackingReadyAt = current.trackingReadyAt ?? (caughtUp ? new Date(nowMs) : null);
    const trackingIssue = caughtUp ? null : current.trackingIssue;
    const applied = trades.findLast(trade => trade.a === next.lastTradeId);
    const candidateTime = directLatest || (caughtUp && trades.length === 0)
      ? Math.max(applied?.T ?? 0, observedAt)
      : (applied?.T ?? 0);
    const trackedThroughAt = candidateTime > +(current.trackedThroughAt ?? 0)
      ? new Date(candidateTime)
      : current.trackedThroughAt;
    const changed = next.events.length !== current.events.length || trackingReadyAt !== current.trackingReadyAt || trackingIssue !== current.trackingIssue;
    const refreshed = !!trackedThroughAt && +trackedThroughAt !== +(current.trackedThroughAt ?? 0);
    if (next.lastTradeId !== current.lastTradeId || changed || refreshed) {
      const snapshot = { ...next, trackingReadyAt, trackingIssue, trackedThroughAt,
        version: current.version + (next.events.length !== current.events.length ? 1 : 0) };
      await tx.update(tradeSetups).set(snapshot).where(eq(tradeSetups.id, current.id));
      if (current.releasedAt && (next.state !== current.state || next.events.length !== current.events.length)) {
        await notifySetupPair(tx, current.symbol);
      }
    }
  });
}

function trackMarketStream(endpoint: string, symbols: readonly string[]) {
  const ring = new Map<string, BinanceTrade[]>();
  const latest = new Map<string, BinanceTrade>();
  const streams = symbols.map(symbol => symbol.toLowerCase() + '@aggTrade').join('/');
  let socket: WebSocket | undefined;
  let liveConnected = false;
  let resumeSince = Date.now();
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let stopped = false;
  const connect = () => {
    if (stopped) return;
    const live = new WebSocket(endpoint + streams);
    socket = live;
    live.addEventListener('open', () => {
      if (stopped || socket !== live) return;
      liveConnected = true;
      delay = 1000;
    });
    live.addEventListener('message', event => {
      if (stopped || socket !== live) return;
      try {
        const trade = JSON.parse(String(event.data)).data;
        const symbol = trade?.s;
        if (typeof symbol !== 'string' || !symbols.includes(symbol) || !validTrade(trade)) return;
        liveConnected = true;
        delay = 1000;
        const tradeRecord = { a: trade.a, T: trade.T, p: trade.p };
        const previous = latest.get(symbol);
        if (!previous || (trade.a > previous.a && trade.T >= previous.T)) latest.set(symbol, tradeRecord);
        const pending = ring.get(symbol) ?? [];
        if (pending.at(-1)?.a !== trade.a) pending.push(tradeRecord);
        if (pending.length > 3000) pending.splice(0, 1000);
        ring.set(symbol, pending);
      } catch { /* Ignore malformed feed payloads. */ }
    });
    live.addEventListener('error', () => live.close());
    live.addEventListener('close', () => {
      if (stopped || socket !== live) return;
      liveConnected = false;
      resumeSince = Date.now();
      ring.clear();
      latest.clear();
      reconnect = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    });
  };
  connect();
  return {
    trades(symbol: string) { return ring.get(symbol) ?? []; },
    recoveryState() { return { liveConnected, resumeSince }; },
    readLatestTrade(symbol: string): Readonly<BinanceTrade> | undefined {
      return liveConnected && !stopped ? latest.get(symbol) : undefined;
    },
    stop() {
      stopped = true;
      liveConnected = false;
      latest.clear();
      clearTimeout(reconnect);
      socket?.close();
    },
  };
}

export function startSetupTracking(db: Database, logger: Logger) {
  const spot = trackMarketStream('wss://data-stream.binance.vision/stream?streams=', spotSymbols);
  const futures = trackMarketStream('wss://fstream.binance.com/market/stream?streams=', futuresSymbols);
  const streamFor = (symbol: string) => isFuturesSymbol(symbol) ? futures : spot;
  let stopped = false;
  let running = false;
  let task = Promise.resolve();
  const tick = () => {
    if (stopped || running) return;
    running = true;
    task = (async () => {
      const open = await db.select().from(tradeSetups).where(openSetup);
      const results = await Promise.allSettled(open.map(setup => {
        const stream = streamFor(setup.symbol);
        return reconcileSetup(db, setup, stream.trades(setup.symbol), stream.recoveryState());
      }));
      if (results.some(result => result.status === 'rejected')) logger.warn('Could not confirm current prices for some trade setups. Will retry.');
    })().catch(() => logger.error('Could not load open trade setups for tracking'))
      .finally(() => { running = false; });
  };
  const timer = setInterval(tick, 3000);
  tick();
  return {
    readLatestTrade(symbol: string): Readonly<BinanceTrade> | undefined {
      return streamFor(symbol).readLatestTrade(symbol);
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      spot.stop();
      futures.stop();
      await task;
    },
  };
}
