import { createHash } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { setupChecks } from '../../db/schemas/setup-checks.schema.ts';
import { setupActions } from '../../db/schemas/setup-actions.schema.ts';
import { setupAnalysisJobs } from '../../db/schemas/setup-analysis.schema.ts';
import { setupUnlocks } from '../../db/schemas/setup-unlocks.schema.ts';
import { tradeSetups, type SetupEvent } from '../../db/schemas/trade-setups.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import { entryReached, fail, fixtureTick, isFuturesSymbol, readDeadline, readPublication, setupPriceFields, units, validateSetupTick } from './setup-terms.ts';
import { freshTrade, trackingFreshnessMs, type BinanceTrade } from './setup-market.service.ts';

import { queueSetupAlert } from './setup-telegram-delivery.ts';
import { analysisPromptVersion } from './setup-analysis.graph.ts';
import { analysisOverdueBefore, isLegacyScheduledAnalysis, readLastAnalysisFailure } from './setup-analysis.service.ts';
import { lockSetupPair, notifySetupPair, removeWaitForRelease } from './setup-wait.service.ts';
import { readSetupStatus } from './setup-status.ts';

import type { TransactionGuard } from '../auth/services/session.service.ts';
import { findSetupCost, lockCreditAccount, readCredits, readCreditsInTx, spendCredits } from '../credits/credit.service.ts';

export const openStates = ['WAITING', 'ACTIVE'] as const;
export const openSetup = inArray(tradeSetups.state, [...openStates]);
type Setup = typeof tradeSetups.$inferSelect;
const payloadHash = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const releasedSetup = isNotNull(tradeSetups.releasedAt);
const entryEvent = sql`${tradeSetups.events} @> '[{"kind":"ENTRY"}]'::jsonb`;
const tp1Event = sql`${tradeSetups.events} @> '[{"kind":"TP1"}]'::jsonb`;
const tp2Event = sql`${tradeSetups.events} @> '[{"kind":"TP2"}]'::jsonb`;
const stopEvent = sql`${tradeSetups.events} @> '[{"kind":"STOP"}]'::jsonb`;
const performanceVisible = or(isNotNull(tradeSetups.closedAt), and(eq(tradeSetups.state, 'ACTIVE'), tp1Event));
const performanceTimestamp = sql<Date>`coalesce(
  ${tradeSetups.closedAt},
  (select min((event->>'time')::timestamptz) from jsonb_array_elements(${tradeSetups.events}) as event where event->>'kind' = 'TP1'),
  ${tradeSetups.releasedAt},
  ${tradeSetups.publishedAt}
)`;

function requireSharedAnalysis(setup: Setup, checking = false) {
  if (!setup.explanation) throw fail(503, 'SETUP_ANALYSIS_UNAVAILABLE',
    'The setup analysis is unavailable right now.' + (checking ? ' Your credits were not used.' : ''));
  if (!setup.releasedAt) throw fail(503, 'SETUP_AWAITING_APPROVAL',
    'This setup is awaiting approval.' + (checking ? ' Your credits were not used.' : ''));
}

async function access(db: Database | Transaction, userId: string, adminAccess: boolean) {
  const [account] = await db.select({ plan: effectivePlanCode })
    .from(users).leftJoin(subscriptions, effectiveSubscriptionJoin)
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE')));
  if (!account) throw fail(401, 'INVALID_SESSION', 'Sign in to continue.');
  // Developer fixtures and future verified billing events both create effective subscription terms.
  return adminAccess || account.plan !== 'FREE';
}

const summary = (setup: Setup) => ({
  id: setup.id, symbol: setup.symbol, direction: setup.direction, state: setup.state,
  publishedAt: setup.releasedAt ?? setup.publishedAt, releasedAt: setup.releasedAt, closedAt: setup.closedAt,
  events: setup.events.map(({ kind, time, reason }) => ({ kind, time, reason })),
});
function trackingState(setup: Setup) {
  if (setup.closedAt) return 'CLOSED';
  if (setup.trackingIssue === 'GAP') return 'REVIEW';
  if (!setup.trackingReadyAt) return 'RECONCILING';
  if (!setup.trackedThroughAt || Date.now() - +setup.trackedThroughAt > trackingFreshnessMs || setup.trackingIssue) return 'STALE';
  return 'CURRENT';
}

export const detail = (setup: Setup, includePrivate = true) => ({
  ...summary(setup), deadline: setup.deadline, entryLow: setup.entryLow, entryHigh: setup.entryHigh,
  reference: setup.direction === 'LONG' ? setup.entryLow : setup.entryHigh,
  targetOne: setup.targetOne, targetTwo: setup.targetTwo, stop: setup.stop,
  venue: setup.venue, marketType: setup.marketType, tickSize: setup.tickSize, termsRevision: 1, version: setup.version,
  trackingState: trackingState(setup), trackedThroughAt: setup.trackedThroughAt,
  events: setup.events.map(({ actor: _actor, ...event }, index) => ({ ...event, sequence: index + 1 })),
  explanation: setup.explanation, analysisInterval: setup.analysisInterval,
  ...(includePrivate ? { adminAnalysis: setup.adminAnalysis, invalidationNote: setup.invalidationNote } : {}),
});

type ManagementResult = ReturnType<typeof detail> & {
  analysisStatus?: 'PENDING' | 'READY';
  analysisAttempts?: number;
};

function priceCheckpoint(terms: Pick<Setup, 'direction' | 'entryLow' | 'entryHigh'>, trade: BinanceTrade, time: Date) {
  const active = entryReached(terms, units(trade.p));
  const events: SetupEvent[] = active ? [{ kind: 'ENTRY', time: time.toISOString(), price: trade.p, tradeId: trade.a }] : [];
  return { state: active ? 'ACTIVE' as const : 'WAITING' as const, events, lastTradeId: trade.a,
    trackingReadyAt: time, trackedThroughAt: time, trackingIssue: null };
}

export function createSetupService(db: Database, marketTick: (symbol: ReturnType<typeof readPublication>['symbol']) => Promise<string> = async symbol => fixtureTick(symbol),
  marketTrade?: (symbol: string) => Promise<BinanceTrade>, telegramBotId?: number) {
  async function readAccess(userId: string, symbol?: string, adminAccess = false) {
    const [unlocked, included, balance] = await Promise.all([
      symbol ? db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
        .innerJoin(tradeSetups, eq(tradeSetups.id, setupUnlocks.setupId))
        .where(and(eq(setupUnlocks.userId, userId), eq(tradeSetups.symbol, symbol), openSetup, adminAccess ? undefined : releasedSetup))
        .then(rows => rows[0]) : Promise.resolve(undefined),
      access(db, userId, adminAccess),
      readCredits(db, userId).then(result => result.available),
    ]);
    return { included, balance, unlockedSetupId: unlocked?.id };
  }

  async function hasUnlock(db: Database | Transaction, userId: string, id: string) {
    const [unlock] = await db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
      .where(and(eq(setupUnlocks.userId, userId), eq(setupUnlocks.setupId, id)));
    return !!unlock;
  }

  async function hasWaitUnlock(db: Database | Transaction, userId: string, waitId: string) {
    const [unlock] = await db.select({ id: setupChecks.waitId }).from(setupChecks)
      .where(and(eq(setupChecks.userId, userId), eq(setupChecks.waitId, waitId))).limit(1);
    return !!unlock;
  }

  async function signalStatus(userId: string, status: Awaited<ReturnType<typeof readSetupStatus>>) {
    if (status.kind === 'NONE') return status;
    const signalId = status.kind === 'WAIT' ? status.revision : status.id;
    const unlocked = status.kind === 'WAIT' ? await hasWaitUnlock(db, userId, signalId) : await hasUnlock(db, userId, signalId);
    return unlocked ? status : { kind: 'LOCKED' as const, signalId, revision: status.revision };
  }

  async function check(userId: string, symbol: string, requestId: string, adminAccess = false, expectedSignal?: string | null, guard?: TransactionGuard) {
    return db.transaction(async tx => {
      await lockCreditAccount(tx, userId);
      await guard?.(tx);
      const [receipt] = await tx.select().from(setupChecks).where(and(eq(setupChecks.userId, userId), eq(setupChecks.requestId, requestId)));
      const included = await access(tx, userId, adminAccess);
      if (receipt) {
        if (receipt.symbol !== symbol) throw fail(409, 'CHECK_MISMATCH', 'That check belongs to a different pair.');
        if (receipt.setupId && !included && !await hasUnlock(tx, userId, receipt.setupId)) {
          throw fail(403, 'SETUP_LOCKED', 'This previous check requires your paid access.');
        }
        if (receipt.setupId && !adminAccess) {
          const [setup] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, receipt.setupId));
          if (setup) requireSharedAnalysis(setup);
        }
        return { setupId: receipt.setupId, ...(receipt.waitId ? { waitId: receipt.waitId } : {}), balance: receipt.balance, debit: receipt.debit };
      }
      await lockSetupPair(tx, symbol);
      const [setup] = await tx.select().from(tradeSetups)
        .where(and(eq(tradeSetups.symbol, symbol), openSetup, adminAccess ? undefined : releasedSetup));
      const status = setup ? undefined : await readSetupStatus(tx, symbol);
      const waitId = status?.kind === 'WAIT' ? status.revision : null;
      const setupId = setup?.id ?? null;
      const signalId = setupId ?? waitId;
      if (expectedSignal !== undefined && expectedSignal !== signalId) {
        throw fail(409, 'SIGNAL_CHANGED', 'The signal changed. Check the latest status before unlocking. No credits were used.');
      }
      if (setup && !adminAccess) requireSharedAnalysis(setup, true);
      const unlocked = setupId ? await hasUnlock(tx, userId, setupId) : waitId ? await hasWaitUnlock(tx, userId, waitId) : false;
      const shouldCharge = !adminAccess && !unlocked;
      const result = shouldCharge
        ? await spendCredits(tx, userId, findSetupCost, `setup:${requestId}`, `You need ${findSetupCost} credits to run Find Setup.`)
        : { debit: 0, balance: (await readCreditsInTx(tx, userId)).available };
      if (setupId && !unlocked) await tx.insert(setupUnlocks).values({ userId, setupId }).onConflictDoNothing();
      await tx.insert(setupChecks).values({ userId, requestId, symbol, setupId, waitId, debit: result.debit, balance: result.balance });
      return { setupId, ...(waitId ? { waitId } : {}), balance: result.balance, debit: result.debit };
    });
  }

  async function open(userId: string, id: string, adminAccess = false) {
    const included = await access(db, userId, adminAccess);
    const unlocked = await hasUnlock(db, userId, id);
    if (!included && !unlocked) {
      throw fail(403, 'SETUP_LOCKED', 'Full details require a subscription or a previous unlock.');
    }
    const [record] = await db.select({ setup: tradeSetups, analysis: setupAnalysisJobs.state }).from(tradeSetups)
      .leftJoin(setupAnalysisJobs, eq(setupAnalysisJobs.setupId, tradeSetups.id)).where(eq(tradeSetups.id, id));
    if (!record) throw fail(404, 'SETUP_NOT_FOUND', 'This setup could not be found.');
    const { setup, analysis } = record;
    if (!adminAccess) {
      requireSharedAnalysis(setup);
      if (!setup.closedAt && !unlocked) throw fail(403, 'SETUP_LOCKED', 'Unlock this signal from the pair’s setup panel.');
    }
    return { ...detail(setup, adminAccess), analysisStatus: setup.explanation ? 'READY' : analysis ?? 'PENDING' };
  }

  async function analytics(period: '30d' | '90d' | 'all', adminAccess = false) {
    const cutoff = period === 'all' ? undefined : new Date(Date.now() - (period === '30d' ? 30 : 90) * 86_400_000);
    return db.select({
      symbol: tradeSetups.symbol,
      direction: tradeSetups.direction,
      closed: sql<number>`count(*) filter (where ${tradeSetups.closedAt} is not null)::int`,
      running: sql<number>`count(*) filter (where ${tradeSetups.closedAt} is null)::int`,
      entered: sql<number>`count(*) filter (where ${entryEvent})::int`,
      targetHits: sql<number>`count(*) filter (where ${tp1Event})::int`,
      tp2Hits: sql<number>`count(*) filter (where ${tp2Event})::int`,
      stopped: sql<number>`count(*) filter (where ${stopEvent} and not (${tp1Event}))::int`,
    }).from(tradeSetups).where(and(performanceVisible, cutoff && gte(performanceTimestamp, cutoff),
      adminAccess ? undefined : releasedSetup))
      .groupBy(tradeSetups.symbol, tradeSetups.direction).orderBy(tradeSetups.symbol, tradeSetups.direction);
  }

  async function archive(userId: string, page: number, adminAccess = false) {
    const included = await access(db, userId, adminAccess);
    const rows = await db.select().from(tradeSetups).where(and(performanceVisible, adminAccess ? undefined : releasedSetup))
      .orderBy(sql`${performanceTimestamp} desc`, desc(tradeSetups.id)).limit(26).offset(page * 25);
    const ids = rows.slice(0, 25).map(setup => setup.id);
    const unlocks = !ids.length ? [] : await db.select({ id: setupUnlocks.setupId }).from(setupUnlocks)
      .where(and(eq(setupUnlocks.userId, userId), inArray(setupUnlocks.setupId, ids)));
    return {
      items: rows.slice(0, 25).map(setup => {
        const unlocked = unlocks.some(unlock => unlock.id === setup.id);
        const canOpen = adminAccess || (setup.closedAt ? included || unlocked : unlocked);
        const base = summary(setup);
        const events = !adminAccess && setup.state === 'TP1_STOP'
          ? base.events.filter(event => event.kind !== 'STOP')
          : base.events;
        return { ...base, events, canOpen };
      }),
      hasMore: rows.length > 25,
    };
  }

  async function publish(userId: string, body: Record<string, unknown>, guard?: TransactionGuard) {
    const input = readPublication(body);
    const { id, direction, symbol, deadline, adminAnalysis, analysisInterval, invalidationNote } = input;
    const hash = payloadHash({ direction, symbol, deadline, adminAnalysis, levels: setupPriceFields.map(field => units(input[field]).toString()),
      ...(analysisInterval ? { analysisInterval } : {}), ...(invalidationNote ? { invalidationNote } : {}) });
    const replay = (existing: Setup) => {
      if (existing.publisherId !== userId || (existing.publicationHash && existing.publicationHash !== hash)) {
        throw fail(409, 'REQUEST_CONFLICT', 'This publication request was already used with different terms.');
      }
      return detail(existing);
    };
    const [previous] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, id));
    if (previous) return replay(previous);
    const [tickSize, trade] = await Promise.all([marketTick(symbol), marketTrade?.(symbol)]);
    validateSetupTick(input, tickSize);
    return db.transaction(async tx => {
      await guard?.(tx);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      const [existing] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, id));
      if (existing) return replay(existing);
      const publishedAt = new Date();
      if (deadline && deadline <= publishedAt) throw fail(400, 'deadline', 'Choose an entry deadline in the future.');
      if (trade && !freshTrade(trade, +publishedAt)) throw fail(503, 'MARKET_UNAVAILABLE', 'The market price expired. Try again.');
      const checkpoint = trade ? priceCheckpoint(input, trade, publishedAt) : undefined;
      const [setup] = await tx.insert(tradeSetups).values({ ...input, ...checkpoint, tickSize, publishedAt,
        marketType: isFuturesSymbol(input.symbol) ? 'FUTURES' : 'SPOT',
        publisherId: userId, publicationHash: hash }).onConflictDoNothing().returning();
      if (!setup) throw fail(409, 'PAIR_OCCUPIED', 'This pair already has a waiting or active setup.');
      await tx.insert(setupAnalysisJobs).values({ setupId: setup.id, promptVersion: analysisPromptVersion });
      return detail(setup);
    });
  }

  async function adminList(symbol: string) {
    const [record] = await db.select({
      setup: tradeSetups,
      job: {
        state: setupAnalysisJobs.state, attemptCount: setupAnalysisJobs.attemptCount,
        nextAttemptAt: setupAnalysisJobs.nextAttemptAt, leaseId: setupAnalysisJobs.leaseId,
      },
    }).from(tradeSetups)
      .leftJoin(setupAnalysisJobs, eq(setupAnalysisJobs.setupId, tradeSetups.id))
      .where(and(eq(tradeSetups.symbol, symbol), openSetup));
    if (!record) return null;
    const { job } = record;
    const now = new Date();
    const paused = job && (job.state === 'EXHAUSTED' || isLegacyScheduledAnalysis(job));
    const lastFailure = paused ? await readLastAnalysisFailure(db, record.setup.id) : undefined;
    const analysisDelayed = !record.setup.explanation && !paused && (!job || (job.state === 'PENDING'
      && job.nextAttemptAt <= analysisOverdueBefore(now)));
    return {
      ...detail(record.setup),
      analysisStatus: record.setup.explanation ? 'READY' : paused ? 'EXHAUSTED' : job?.state ?? 'PENDING',
      analysisAttempts: job?.attemptCount ?? 0,
      analysisDelayed,
      analysisRetryAvailableAt: job && lastFailure?.throttled && job.nextAttemptAt > now ? job.nextAttemptAt : null,
      analysisConfigurationIssue: lastFailure?.configurationIssue ?? false,
    };
  }

  async function manage(userId: string, id: string, action: unknown, value: unknown, requestId: string, expectedVersion: number, guard?: TransactionGuard): Promise<ManagementResult> {
    if (action !== 'deadline' && action !== 'cancel' && action !== 'close' && action !== 'release' && action !== 'retry_analysis') {
      throw fail(400, 'ACTION', 'Choose a supported setup action.');
    }
    const reason = typeof value === 'string' ? value.trim() : '';
    const deadline = action === 'deadline' ? readDeadline(value, false) : null;
    if (action === 'close' && (!reason || reason.length > 500)) {
      throw fail(400, 'reason', 'Enter a closure reason of up to 500 characters.');
    }
    const hash = payloadHash({ id, action, reason: action === 'close' ? reason : null, deadline, expectedVersion });
    return db.transaction(async tx => {
      await guard?.(tx);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${requestId}))`);
      const [receipt] = await tx.select().from(setupActions).where(eq(setupActions.id, requestId));
      if (receipt) {
        if (receipt.actorId !== userId || receipt.requestHash !== hash) throw fail(409, 'REQUEST_CONFLICT', 'This management request was already used.');
        return receipt.result as ManagementResult;
      }
      const [row] = await tx.select().from(tradeSetups).where(eq(tradeSetups.id, id)).for('update');
      if (!row) throw fail(404, 'SETUP_NOT_FOUND', 'This setup could not be found.');
      if (row.version !== expectedVersion) throw fail(409, 'SETUP_CHANGED', 'The setup changed. Review its latest status before trying again.');
      const now = new Date();
      const version = row.version + 1;
      const discardDraft = action === 'cancel' && !row.releasedAt && !row.closedAt
        && openStates.some(state => state === row.state);
      const kind = action === 'cancel' && row.state === 'WAITING' ? 'CANCELLED'
        : row.state === 'ACTIVE' && (action === 'close' || discardDraft) ? 'MANUALLY_CLOSED' : null;
      let values: Partial<Setup>;
      if (action === 'release' || action === 'retry_analysis') {
        if (row.releasedAt || !openStates.some(state => state === row.state) || row.closedAt
          || (row.state === 'WAITING' && row.deadline && row.deadline <= now)) {
          throw fail(409, 'SETUP_CHANGED', 'This setup can no longer be sent for review or released.');
        }
        if (action === 'release') {
          if (!row.explanation) throw fail(409, 'ANALYSIS_NOT_READY', 'Wait for a valid AI draft before approving this setup.');
          const trade = await marketTrade?.(row.symbol);
          const releasedAt = trade ? new Date() : now;
          if (row.deadline && row.deadline <= releasedAt && (row.state === 'WAITING' || (trade && !entryReached(row, units(trade.p))))) {
            throw fail(409, 'SETUP_CHANGED', 'The entry deadline passed before publication.');
          }
          if (trade ? !freshTrade(trade, +releasedAt) || (row.lastTradeId !== null && trade.a < row.lastTradeId)
            : trackingState(row) !== 'CURRENT') {
            throw fail(503, 'SETUP_TRACKING_UNAVAILABLE', 'A current price is unavailable for this pair. Try publishing again shortly.');
          }
          values = { ...(trade && priceCheckpoint(row, trade, releasedAt)), releasedAt, version };
        } else {
          if (row.explanation) throw fail(409, 'ANALYSIS_NOT_RETRYABLE', 'The AI draft is ready for review.');
          const [job] = await tx.select().from(setupAnalysisJobs).where(eq(setupAnalysisJobs.setupId, id)).for('update');
          if (job && job.state !== 'EXHAUSTED' && !isLegacyScheduledAnalysis(job)
            && !(job.state === 'PENDING' && job.nextAttemptAt <= analysisOverdueBefore(now))) {
            throw fail(409, 'ANALYSIS_NOT_RETRYABLE', 'The AI workflow has already been queued.');
          }
          if (job && job.nextAttemptAt > now && (await readLastAnalysisFailure(tx, id)).throttled) {
            throw fail(409, 'ANALYSIS_COOLDOWN', 'Groq is rate-limiting requests. Wait until the displayed time before retrying.');
          }
          await tx.insert(setupAnalysisJobs).values({ setupId: id, promptVersion: analysisPromptVersion, nextAttemptAt: now })
            .onConflictDoUpdate({
              target: setupAnalysisJobs.setupId,
              set: { state: 'PENDING', attemptCount: 0, leaseId: null, nextAttemptAt: now, completedAt: null, promptVersion: analysisPromptVersion },
            });
          values = { version };
        }
      } else if (kind) {
        const event: SetupEvent = { kind, time: now.toISOString(), actor: userId,
          reason: discardDraft ? 'Unpublished draft discarded.' : kind === 'MANUALLY_CLOSED' ? reason : undefined };
        values = { state: kind, events: [...row.events, event], closedAt: now, version };
        if (discardDraft) {
          await tx.update(setupAnalysisJobs).set({ state: 'EXHAUSTED', leaseId: null, completedAt: now })
            .where(and(eq(setupAnalysisJobs.setupId, id), eq(setupAnalysisJobs.state, 'PENDING')));
        }
      } else if (deadline && row.state === 'WAITING') {
        if (deadline <= now) throw fail(400, 'deadline', 'Choose an entry deadline in the future.');
        values = { deadline, version };
      } else {
        throw fail(409, 'SETUP_CHANGED', 'The setup changed. Reload its current status before trying again.');
      }
      const [updated] = await tx.update(tradeSetups).set(values).where(eq(tradeSetups.id, id)).returning();
      if (action === 'release') {
        await removeWaitForRelease(tx, row.symbol);
        if (telegramBotId !== undefined) await queueSetupAlert(tx, id, telegramBotId);
      }
      if (updated!.releasedAt) await notifySetupPair(tx, row.symbol);
      const result: ManagementResult = {
        ...detail(updated!),
        analysisStatus: action === 'retry_analysis' ? 'PENDING' : updated!.explanation ? 'READY' : undefined,
        ...(action === 'retry_analysis' ? { analysisAttempts: 0 } : {}),
      };
      await tx.insert(setupActions).values({ id: requestId, setupId: id, actorId: userId, action, requestHash: hash, previousVersion: expectedVersion, result });
      return result;
    });
  }
  return { readAccess, check, signalStatus, open, archive, analytics, publish, adminList, manage };
}
