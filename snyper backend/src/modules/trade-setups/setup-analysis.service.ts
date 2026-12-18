import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database, Transaction } from '../../db/client.ts';
import { setupAnalysisAttempts, setupAnalysisJobs } from '../../db/schemas/setup-analysis.schema.ts';
import { tradeSetups } from '../../db/schemas/trade-setups.schema.ts';
import {
  analysisPromptVersion, createExplanationGraph, groqExplanationModel, readExplanationContext, type ModelAttempt,
} from './setup-analysis.graph.ts';

export { analysisPromptVersion };

const leaseMs = 45_000;
const analysisDelayGraceMs = 15_000;
const defaultRateLimitCooldownMs = 30_000;
type AnalysisSchedule = Pick<typeof setupAnalysisJobs.$inferSelect, 'state' | 'attemptCount' | 'leaseId'>;
type Explanation = NonNullable<typeof tradeSetups.$inferSelect.explanation>;
type AnalysisResult = { explanation: Explanation | null; outcome: string; attempts: ModelAttempt[]; retryAfterMs: number };

const failure = (outcome: string): AnalysisResult => ({
  explanation: null, outcome, retryAfterMs: 0, attempts: [{ model: null, outcome }],
});

export const analysisOverdueBefore = (now: Date) => new Date(+now - analysisDelayGraceMs);

export function isLegacyScheduledAnalysis(job: AnalysisSchedule) {
  return job.state === 'PENDING' && job.attemptCount > 0 && job.leaseId === null;
}

export async function readLastAnalysisFailure(db: Database | Transaction, setupId: string) {
  const forSetup = eq(setupAnalysisAttempts.setupId, setupId);
  const latestRun = db.select({ runId: setupAnalysisAttempts.runId }).from(setupAnalysisAttempts)
    .where(forSetup).orderBy(desc(setupAnalysisAttempts.createdAt)).limit(1);
  const outcomes = await db.select({ outcome: setupAnalysisAttempts.outcome }).from(setupAnalysisAttempts)
    .where(and(forSetup, inArray(setupAnalysisAttempts.runId, latestRun)));
  return {
    configurationIssue: outcomes.some(attempt => attempt.outcome === 'PROVIDER_CONFIGURATION'),
    throttled: outcomes.some(attempt => attempt.outcome === 'THROTTLED'),
  };
}

export async function purgeSetupAnalysisDiagnostics(db: Database, now: Date) {
  const cutoff = new Date(+now - 90 * 24 * 60 * 60_000);
  // Keep the successful model and evidence provenance with the published record.
  await db.delete(setupAnalysisAttempts).where(and(lt(setupAnalysisAttempts.createdAt, cutoff), ne(setupAnalysisAttempts.outcome, 'READY')));
}

export function startSetupAnalysis(db: Database, logger: Logger, env: NodeJS.ProcessEnv, dependencies: {
  loadContext?: typeof readExplanationContext; modelTransport?: typeof fetch;
} = {}) {
  const key = env.GROQ_API_KEY?.trim();
  const models = new Map<string, ReturnType<typeof groqExplanationModel>>();
  if (key) {
    const configured = new Set([
      env.AI_SETUP_PRIMARY_MODEL?.trim() || 'openai/gpt-oss-120b',
      env.AI_SETUP_FALLBACK_MODEL?.trim() || 'openai/gpt-oss-20b',
    ]);
    for (const model of configured) {
      try { models.set(model, groqExplanationModel(key, model, dependencies.modelTransport)); }
      catch { logger.warn('A configured setup analysis model could not be initialized'); }
    }
  }
  const [primary, fallback = primary] = models.keys();
  if (!primary) logger.warn('Setup analysis needs a configured Groq model');

  async function processOne() {
    const leaseId = randomUUID();
    const job = await db.transaction(async tx => {
      const now = new Date();
      const [candidate] = await tx.select().from(setupAnalysisJobs)
        .where(and(eq(setupAnalysisJobs.state, 'PENDING'), or(lte(setupAnalysisJobs.nextAttemptAt, now),
          and(gt(setupAnalysisJobs.attemptCount, 0), isNull(setupAnalysisJobs.leaseId)))))
        .orderBy(asc(setupAnalysisJobs.nextAttemptAt)).limit(1).for('update', { skipLocked: true });
      if (!candidate) return null;
      const supportedPrompt = [analysisPromptVersion, 'setup-evidence-analysis-v3', 'setup-evidence-analysis-v2', 'short-admin-analysis-v1'].includes(candidate.promptVersion);
      if (isLegacyScheduledAnalysis(candidate) || !supportedPrompt) {
        // Stop retries left over from the automatic retry policy, keeping any provider cooldown.
        const failure = await readLastAnalysisFailure(tx, candidate.setupId);
        await tx.update(setupAnalysisJobs).set({ state: 'EXHAUSTED', completedAt: now, leaseId: null,
          nextAttemptAt: failure.throttled ? candidate.nextAttemptAt : now })
          .where(eq(setupAnalysisJobs.setupId, candidate.setupId));
        return null;
      }
      const [claimed] = await tx.update(setupAnalysisJobs).set({
        leaseId, nextAttemptAt: new Date(+now + leaseMs),
        promptVersion: analysisPromptVersion,
      }).where(eq(setupAnalysisJobs.setupId, candidate.setupId)).returning();
      return claimed;
    });
    if (!job) return;
    // A worker restart can reclaim the same requested run. Count it when its result is saved.
    const attemptCount = job.attemptCount + 1;
    const owned = and(eq(setupAnalysisJobs.setupId, job.setupId), eq(setupAnalysisJobs.leaseId, leaseId));
    const [setup] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, job.setupId));
    if (!setup) return;
    let result: AnalysisResult;
    if (setup.closedAt) result = failure('SETUP_CLOSED');
    else if (!primary || !fallback) result = failure('PROVIDER_CONFIGURATION');
    else {
      const signal = AbortSignal.timeout(30_000);
      try {
        const graph = createExplanationGraph({
          primary, fallback,
          loadContext: async publication => {
            const context = await (dependencies.loadContext ?? readExplanationContext)(publication);
            const [saved] = await db.update(setupAnalysisJobs).set({
              context, contextHash: createHash('sha256').update(JSON.stringify(context)).digest('hex'),
            }).where(owned).returning({ id: setupAnalysisJobs.setupId });
            if (!saved) throw new Error('The analysis job moved to another worker');
            return context;
          },
          invokeModel: (model, context, mode) => models.get(model)!(context, mode),
        });
        result = await graph.invoke({
          setup, context: job.context as Awaited<ReturnType<typeof readExplanationContext>> | null,
          attempts: [], outcome: 'PENDING', retryAfterMs: 0, explanation: null,
        }, { signal });
      } catch {
        result = failure(signal.aborted ? 'WORKFLOW_TIMEOUT' : 'WORKFLOW_ERROR');
      }
    }
    const status = result.explanation ? 'READY' : 'EXHAUSTED';
    await db.transaction(async tx => {
      // Use the same setup-then-job lock order as admin review and retry.
      await tx.select({ id: tradeSetups.id }).from(tradeSetups).where(eq(tradeSetups.id, setup.id)).for('update');
      const [held] = await tx.select({ id: setupAnalysisJobs.setupId }).from(setupAnalysisJobs).where(owned).for('update');
      if (!held) return;
      if (result.attempts.length) {
        await tx.insert(setupAnalysisAttempts).values(result.attempts.map(attempt => ({ ...attempt, setupId: job.setupId, runId: leaseId })));
      }
      if (result.explanation) {
        await tx.update(tradeSetups).set({ explanation: result.explanation, version: sql`${tradeSetups.version} + 1` })
          .where(and(eq(tradeSetups.id, setup.id), isNull(tradeSetups.explanation)));
      }
      const completedAt = new Date();
      const cooldown = result.outcome === 'THROTTLED' ? result.retryAfterMs || defaultRateLimitCooldownMs : 0;
      await tx.update(setupAnalysisJobs).set({
        state: status, attemptCount, leaseId: null, completedAt, nextAttemptAt: new Date(+completedAt + cooldown),
      }).where(owned);
    });
    if (status === 'EXHAUSTED' && result.outcome !== 'SETUP_CLOSED') {
      logger.warn({ setupId: setup.id, outcome: result.outcome }, 'Setup analysis needs operator attention');
    }
  }

  let running = false;
  let task = Promise.resolve();
  const tick = () => {
    if (running) return;
    running = true;
    task = processOne().catch(() => logger.warn('Setup analysis could not save progress. An unfinished run can resume after its lease.'))
      .finally(() => { running = false; });
  };
  const timer = setInterval(tick, 3000);
  tick();
  return async () => { clearInterval(timer); await task; };
}
