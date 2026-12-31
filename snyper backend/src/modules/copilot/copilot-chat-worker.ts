import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotMessages } from '../../db/schemas/copilot-messages.schema.ts';
import { copilotTurns } from '../../db/schemas/copilot-turns.schema.ts';
import { copilotReports } from '../../db/schemas/copilot-reports.schema.ts';
import { copilotJournal } from '../../db/schemas/copilot-habits.schema.ts';
import type { Pool } from 'pg';
import { createCopilotCheckpointer } from './copilot-checkpoint.ts';
import type { EnabledCopilotConfig } from './copilot.config.ts';
import { createCopilotChatProvider, moderateChatTurn, type CopilotChatProvider } from './copilot-chat-engine.ts';
import { currentCopilotProfile, deleteConversation, finalizeTurn, markTurnWorking, notCareMessage, updateTurnPhase, type TurnPhase } from './copilot-chat.service.ts';
import { runNextCopilotJob } from './copilot-worker.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { copilotFeature } from './copilot.config.ts';
import { getLearning } from './copilot-habits.ts';
import { createSnapshotReader, latestSpotQuote } from './copilot-market.ts';
import { createFuturesReader } from './copilot-futures.ts';
import { pendingCareActive } from './copilot.safety.ts';
import { publicContext, type PublicDataFeeds } from './copilot-public-context.ts';
import { lockCreditAccount } from './copilot-credits.ts';
import { createKnowledgeRetriever, readLocalEmbeddings } from './copilot-semantic-knowledge.ts';
import { resolveReportedPosition } from './copilot-position.ts';

const contextBytes = 20_000;
const verbatimMessages = 12;

async function loadChatContext(db: Database, userId: string, chatId: string, provider: CopilotChatProvider, signal: AbortSignal, limit: number,
  onPhase: (phase: TurnPhase) => Promise<void>) {
  const [chat] = await db.select().from(copilotChats).where(and(eq(copilotChats.userId, userId), eq(copilotChats.id, chatId)));
  if (!chat) return;
  const recentMessages = (await db.select({ sequence: copilotMessages.sequence, role: copilotMessages.role,
    content: copilotMessages.content, createdAt: copilotMessages.createdAt })
    .from(copilotMessages).where(and(eq(copilotMessages.chatId, chatId), eq(copilotMessages.userId, userId), notCareMessage(db)))
    .orderBy(desc(copilotMessages.sequence)).limit(140))
    .reverse();
  const messages = recentMessages.filter(message => message.sequence > chat.summarizedThrough);
  if (pendingCareActive(chat.carePendingUntil)) {
    return { history: messages.slice(-1), summary: '', carriedFrom: chat.carriedFrom, carePending: true, reportedPosition: null };
  }
  const [lastMeasured] = await db.select({ tokens: copilotTurns.inputTokens }).from(copilotTurns)
    .where(and(eq(copilotTurns.chatId, chatId), eq(copilotTurns.userId, userId), isNotNull(copilotTurns.inputTokens)))
    .orderBy(desc(copilotTurns.createdAt)).limit(1);
  const bytes = Buffer.byteLength(JSON.stringify(messages), 'utf8');
  let summary = chat.summary ?? '';
  let history = messages;
  if (messages.length > verbatimMessages && ((lastMeasured?.tokens ?? 0) >= limit || bytes >= contextBytes)) {
    await onPhase('compacting');
    const older = messages.slice(0, -verbatimMessages);
    // Compact bounded sections so legacy conversations cannot submit a provider-sized transcript in one call.
    const compacted: typeof older = [];
    let chunkBytes = 0;
    for (const message of older) {
      chunkBytes += Buffer.byteLength(message.content, 'utf8');
      if (chunkBytes > contextBytes && compacted.length) break;
      compacted.push(message);
    }
    summary = await provider.summarize(compacted, summary, signal);
    const summarizedThrough = compacted.at(-1)!.sequence;
    await db.update(copilotChats).set({ summary, summarizedThrough }).where(and(eq(copilotChats.id, chatId), eq(copilotChats.userId, userId),
      eq(copilotChats.summarizedThrough, chat.summarizedThrough), sql`${copilotChats.carriedFrom} IS NOT DISTINCT FROM ${chat.carriedFrom}::uuid`));
    history = messages.filter(message => message.sequence > summarizedThrough);
  }
  if (Buffer.byteLength(JSON.stringify(history), 'utf8') > 36_000) throw new Error('Co-pilot context requires a new conversation');
  return { history, summary, carriedSummary: chat.carriedContext ?? undefined, carriedFrom: chat.carriedFrom, carePending: false,
    reportedPosition: resolveReportedPosition(recentMessages) };
}

export function startCopilotChatWorker(db: Database, pool: Pool, config: EnabledCopilotConfig, logger: Logger,
  provider = createCopilotChatProvider(config), feeds: PublicDataFeeds = { news: [], calendar: [] }, readQuote = latestSpotQuote) {
  const checkpointer = createCopilotCheckpointer(pool);
  const readMarket = createSnapshotReader();
  const readFutures = createFuturesReader();
  const retrieve = createKnowledgeRetriever(db, readLocalEmbeddings(process.env), () => logger.warn('Co-pilot local knowledge index unavailable'));
  const traceEnabled = process.env.NODE_ENV === 'development' && process.env.COPILOT_TRACE === 'true';
  let running: Promise<unknown> | undefined;
  const timer = setInterval(() => {
    if (running) return;
    running = runNextCopilotJob(db, async (job, signal) => {
      const turn = await markTurnWorking(db, job);
      if (!turn) return;
      try {
        if (job.leaseEpoch >= 3) {
          await finalizeTurn(db, job, turn.id, { state: 'failed', reason: 'WORKER_RETRY_LIMIT' });
          return;
        }
        const profile = await currentCopilotProfile(db, job.userId);
        if (!profile || !await findFeatureAccess(db, job.userId, copilotFeature)) {
          await finalizeTurn(db, job, turn.id, { state: 'stopped', reason: 'ACCESS_CHANGED' });
          return;
        }
        const cancellation = new AbortController();
        let checking = false;
        const probe = setInterval(async () => {
          if (checking) return;
          checking = true;
          try {
            const [current] = await db.select({ state: copilotTurns.state }).from(copilotTurns).where(eq(copilotTurns.id, turn.id));
            if (current?.state !== 'working') cancellation.abort();
          } catch { cancellation.abort(); }
          finally { checking = false; }
        }, 750);
        const activeSignal = AbortSignal.any([signal, cancellation.signal]);
        const onPhase = (phase: TurnPhase) => updateTurnPhase(db, job, phase);
        let result;
        let carriedFrom: string | null;
        try {
          const context = await loadChatContext(db, job.userId, job.chatId, provider, activeSignal, config.compactionTokens, onPhase);
          if (!context) return;
          carriedFrom = context.carriedFrom;
          const learning = config.learningEnabled ? await getLearning(db, job.userId) : null;
          result = await moderateChatTurn({ turnId: turn.id, chatId: job.chatId, provider, checkpointer, signal: activeSignal, retrieve, readQuote, readMarket, readFutures,
            reportedPosition: context.reportedPosition,
            onTrace: traceEnabled ? trace => logger.info({ trace }, 'Co-pilot graph trace') : undefined,
            readPublicData: (tool, text, asset) => publicContext(db, job.userId, feeds, tool, text, { asset }),
            context: { profile: profile.answers, history: context.history, summary: context.summary, carriedSummary: context.carriedSummary, carePending: context.carePending,
              learningEnabled: config.learningEnabled, preferences: learning?.preferences ?? [], onPhase },
          });
        } finally { clearInterval(probe); }
        await finalizeTurn(db, job, turn.id, result, { profileRevision: profile.revision, carriedFrom });
        logger.info({ state: result.state, reason: result.reason, durationMs: result.durationMs, firstTokenMs: result.firstTokenMs,
          model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, execution: result.execution }, 'Co-pilot turn processed');
        const [activeChat] = await db.select({ id: copilotChats.id }).from(copilotChats).where(eq(copilotChats.id, job.chatId));
        if (!activeChat) await checkpointer.deleteThread(job.chatId);
      } catch (error) {
        const cause = error instanceof Error ? error.cause : undefined;
        const status = error && typeof error === 'object' && 'status' in error ? error.status
          : cause && typeof cause === 'object' && 'status' in cause ? cause.status : undefined;
        const reason = status === 429 ? 'PROVIDER_RATE_LIMIT' : 'TEMPORARILY_UNAVAILABLE';
        logger.warn({ turnId: turn.id, status, errorName: error instanceof Error ? error.name : typeof error, reason }, 'Co-pilot turn failed unexpectedly');
        await finalizeTurn(db, job, turn.id, { state: 'failed', reason });
      }
    }).catch(() => logger.warn('Co-pilot worker iteration failed')).finally(() => { running = undefined; });
  }, 500);
  timer.unref();
  let purging: Promise<void> | undefined;
  const retention = setInterval(() => {
    if (purging) return;
    purging = (async () => {
      const cutoff = sql`statement_timestamp() - interval '90 days'`;
      const ids = await db.select({ id: copilotChats.id, userId: copilotChats.userId }).from(copilotChats)
        .where(lt(copilotChats.updatedAt, cutoff)).limit(50);
      for (const chat of ids) {
        const removed = await db.transaction(async tx => {
          await lockCreditAccount(tx, chat.userId);
          const [due] = await tx.select({ id: copilotChats.id }).from(copilotChats)
            .where(and(eq(copilotChats.id, chat.id), lt(copilotChats.updatedAt, cutoff)));
          if (due) await deleteConversation(tx, chat.userId, chat.id);
          return Boolean(due);
        });
        if (removed) await checkpointer.deleteThread(chat.id);
      }
      await db.delete(copilotReports).where(lt(copilotReports.createdAt, sql`statement_timestamp() - interval '7 days'`));
      await db.update(copilotChats).set({ carePendingUntil: null }).where(lt(copilotChats.carePendingUntil, sql`statement_timestamp()`));
      await db.delete(copilotJournal).where(lt(copilotJournal.occurredAt, cutoff));
    })().catch(() => logger.warn('Co-pilot retention maintenance failed')).finally(() => { purging = undefined; });
  }, 60_000);
  retention.unref();
  return async () => { clearInterval(timer); clearInterval(retention); await Promise.all([running, purging]); };
}
