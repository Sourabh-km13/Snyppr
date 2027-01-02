import { and, desc, eq, lt, sql } from 'drizzle-orm';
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
import { sendCopilotTrace } from './copilot-langsmith.ts';
import { createCopilotChatProvider, moderateChatTurn, type CopilotChatProvider, type CopilotTurnTrace } from './copilot-chat-engine.ts';
import { currentCopilotProfile, deleteConversation, finalizeTurn, markTurnWorking, notCareMessage, updateTurnPhase, type TurnPhase, type StageUsage } from './copilot-chat.service.ts';
import { runNextCopilotJob } from './copilot-worker.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { copilotFeature } from './copilot.config.ts';
import { createSnapshotReader, latestSpotQuote } from './copilot-market.ts';
import { createFuturesReader } from './copilot-futures.ts';
import { pendingCareActive } from './copilot.safety.ts';
import { publicContext, type PublicDataFeeds } from './copilot-public-context.ts';
import { lockCreditAccount } from './copilot-credits.ts';
import { createKnowledgeRetriever, readLocalEmbeddings } from './copilot-semantic-knowledge.ts';
import { recallsReportedPosition, resolveReportedPosition } from './copilot-position.ts';
import { isRewardRiskContinuation, isRewardRiskSelection } from './copilot-reward-risk.ts';
import { isFinancialHistoryRequest } from './copilot-financial-history.ts';
import { isPartialExitHistoryRequest } from './copilot-partial-exit-history.ts';
import { mixedRiskQuestion } from './copilot-reply-behavior.ts';
import { planQuestions } from './copilot-question-plan.ts';

const contextBytes = 20_000;
const maxHistoryBytes = 36_000;
const verbatimMessages = 12;

async function loadChatContext(db: Database, userId: string, chatId: string, provider: CopilotChatProvider, signal: AbortSignal, limit: number,
  onPhase: (phase: TurnPhase) => Promise<void>, logger: Logger, stages: StageUsage[]) {
  const [chat] = await db.select().from(copilotChats).where(and(eq(copilotChats.userId, userId), eq(copilotChats.id, chatId)));
  if (!chat) return;
  const recentMessages = (await db.select({ sequence: copilotMessages.sequence, role: copilotMessages.role,
    content: copilotMessages.content, createdAt: copilotMessages.createdAt })
    .from(copilotMessages).where(and(eq(copilotMessages.chatId, chatId), eq(copilotMessages.userId, userId), notCareMessage(db)))
    .orderBy(desc(copilotMessages.sequence)).limit(140))
    .reverse();
  const messages = recentMessages.filter(message => message.sequence > chat.summarizedThrough);
  // Legacy summaries may have been written while carryover was active.
  const ownedSummary = chat.carriedFrom || chat.carriedContext ? '' : chat.summary ?? '';
  if (pendingCareActive(chat.carePendingUntil)) {
    return { history: messages.slice(-1), summary: '', carriedFrom: chat.carriedFrom, carePending: true, reportedPosition: null };
  }
  const latest = messages.at(-1);
  const previousUserText = messages.filter(message => message.role === 'user').at(-2)?.content;
  const readsFinancialHistory = (text: string) => isRewardRiskContinuation(text) || isRewardRiskSelection(text, previousUserText)
    || isFinancialHistoryRequest(text) || isPartialExitHistoryRequest(text) || mixedRiskQuestion(text) || recallsReportedPosition(text);
  if (latest?.role === 'user' && (readsFinancialHistory(latest.content) || planQuestions(latest.content)?.questions.some(readsFinancialHistory))) {
    return { history: messages.slice(-verbatimMessages), summary: ownedSummary,
      carriedFrom: chat.carriedFrom, carePending: false, reportedPosition: resolveReportedPosition(recentMessages),
      readFinancialHistory: async () => (await db.select({ role: copilotMessages.role, content: copilotMessages.content })
        .from(copilotMessages).where(and(eq(copilotMessages.chatId, chatId), eq(copilotMessages.userId, userId),
          eq(copilotMessages.role, 'user'), sql`${copilotMessages.sequence} <= ${latest.sequence}`, notCareMessage(db)))
        .orderBy(desc(copilotMessages.sequence)).limit(500)).reverse() };
  }
  // Total provider spend now includes retries and review. Estimate only the current history for compaction.
  const bytes = Buffer.byteLength(JSON.stringify(messages), 'utf8');
  let summary = ownedSummary;
  let history = messages;
  if (messages.length > verbatimMessages && bytes >= Math.min(contextBytes, limit * 4)) {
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
    const nextSummary = await provider.summarize(compacted, summary, signal, stage => stages.push(stage)).catch((error: unknown) => {
      signal.throwIfAborted();
      logger.warn({ errorName: error instanceof Error ? error.name : typeof error }, 'Co-pilot compaction failed; using recent messages');
      return undefined;
    });
    signal.throwIfAborted();
    if (nextSummary === undefined) {
      history = messages.slice(-verbatimMessages);
      while (history.length > 1 && Buffer.byteLength(JSON.stringify(history), 'utf8') > maxHistoryBytes) {
        history = history.slice(1);
      }
    } else {
      summary = nextSummary;
      const summarizedThrough = compacted.at(-1)!.sequence;
      await db.update(copilotChats).set({ summary, summarizedThrough }).where(and(eq(copilotChats.id, chatId), eq(copilotChats.userId, userId),
        eq(copilotChats.summarizedThrough, chat.summarizedThrough), sql`${copilotChats.carriedFrom} IS NOT DISTINCT FROM ${chat.carriedFrom}::uuid`));
      history = messages.filter(message => message.sequence > summarizedThrough);
    }
  }
  if (Buffer.byteLength(JSON.stringify(history), 'utf8') > maxHistoryBytes) throw new Error('Co-pilot context requires a new conversation');
  return { history, summary, carriedFrom: chat.carriedFrom, carePending: false,
    reportedPosition: resolveReportedPosition(recentMessages) };
}

export function startCopilotChatWorker(db: Database, pool: Pool, config: EnabledCopilotConfig, logger: Logger,
  provider = createCopilotChatProvider(config, {
    onRotate: event => logger.info({ groqRotation: event }, 'Co-pilot rotated Groq API key'),
  }), feeds: PublicDataFeeds = { news: [], calendar: [] }, readQuote = latestSpotQuote) {
  const checkpointer = createCopilotCheckpointer(pool);
  const readMarket = createSnapshotReader();
  const readFutures = createFuturesReader();
  const retrieve = createKnowledgeRetriever(db, readLocalEmbeddings(process.env), () => logger.warn('Co-pilot local knowledge index unavailable'));
  const traceEnabled = process.env.NODE_ENV === 'development' && process.env.COPILOT_TRACE === 'true';
  const traces = new Set<Promise<void>>();
  const inFlight = new Set<Promise<unknown>>();
  const timer = setInterval(() => {
    if (inFlight.size >= config.workerConcurrency) return;
    const jobPromise = runNextCopilotJob(db, async (job, signal) => {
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
        const started = new Date();
        let trace: CopilotTurnTrace | undefined;
        let result;
        let carriedFrom: string | null;
        try {
          const priorStages: StageUsage[] = [];
          const context = await loadChatContext(db, job.userId, job.chatId, provider, activeSignal, config.compactionTokens, onPhase, logger, priorStages);
          if (!context) return;
          carriedFrom = context.carriedFrom;
          result = await moderateChatTurn({ turnId: turn.id, chatId: job.chatId, provider, checkpointer, signal: activeSignal, retrieve, readQuote, readMarket, readFutures,
            priorStages, reportedPosition: context.reportedPosition,
            readFinancialHistory: context.readFinancialHistory,
            onTrace: traceEnabled || config.langsmith ? value => {
              trace = value;
              if (traceEnabled) logger.info({ trace: value }, 'Co-pilot graph trace');
            } : undefined,
            readPublicData: (tool, text, asset) => publicContext(db, job.userId, feeds, tool, text, { asset }),
            context: { profile: profile.answers, history: context.history, summary: context.summary, carePending: context.carePending,
              moodLayerEnabled: config.moodLayerEnabled, onPhase },
          });
        } finally { clearInterval(probe); }
        await finalizeTurn(db, job, turn.id, result, { profileRevision: profile.revision, carriedFrom });
        if (config.langsmith && trace) {
          const pending = sendCopilotTrace(config.langsmith, job.chatId, trace, result, started)
            .catch(() => { logger.warn('Co-pilot LangSmith export failed'); })
            .finally(() => traces.delete(pending));
          traces.add(pending);
        }
        // The provider can include user text in free-form review fields.
        const metrics = result.execution?.reviewReason
          ? { ...result.execution, reviewReason: undefined, reviewRule: 'provider_veto', outputReview: 'provider_veto' }
          : result.execution;
        logger.info({ state: result.state, reason: result.reason, durationMs: result.durationMs, firstTokenMs: result.firstTokenMs,
          model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
          totalInputTokens: result.execution?.totalInputTokens, totalOutputTokens: result.execution?.totalOutputTokens,
          fallbackUsed: result.execution?.fallbackUsed, reviewRule: metrics?.reviewRule,
          responseMode: result.execution?.responseMode, userState: result.execution?.userState,
          execution: metrics }, 'Co-pilot turn processed');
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
    }).catch(() => logger.warn('Co-pilot worker iteration failed')).finally(() => { inFlight.delete(jobPromise); });
    inFlight.add(jobPromise);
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
  return async () => { clearInterval(timer); clearInterval(retention); await Promise.all([...inFlight, purging]); await Promise.all(traces); };
}
