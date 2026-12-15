import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { setupAnalysisAttempts, setupAnalysisJobs } from '../../db/schemas/setup-analysis.schema.ts';
import { tradeSetups } from '../../db/schemas/trade-setups.schema.ts';
import {
  analysisPromptVersion, createExplanationGraph, groqExplanationModel, readExplanationContext, type ModelAttempt,
} from './setup-analysis.graph.ts';

export { analysisPromptVersion };

const delays = [10_000, 30_000, 120_000, 300_000];
const maxRuns = delays.length + 1;
const leaseMs = 45_000;
type Explanation = NonNullable<typeof tradeSetups.$inferSelect.explanation>;
type AnalysisResult = { explanation: Explanation | null; outcome: string; attempts: ModelAttempt[]; retryAfterMs: number };

const failure = (outcome: string): AnalysisResult => ({
  explanation: null, outcome, retryAfterMs: 0, attempts: [{ model: null, outcome }],
});

export async function purgeSetupAnalysisDiagnostics(db: Database, now: Date) {
  const cutoff = new Date(+now - 90 * 24 * 60 * 60_000);
  // Keep the successful model and evidence provenance with the published record.
  await db.delete(setupAnalysisAttempts).where(and(lt(setupAnalysisAttempts.createdAt, cutoff), ne(setupAnalysisAttempts.outcome, 'READY')));
}

export function startSetupAnalysis(db: Database, logger: Logger, env: NodeJS.ProcessEnv) {
  const key = env.GROQ_API_KEY?.trim();
  const models = new Map<string, ReturnType<typeof groqExplanationModel>>();
  if (key) {
    const configured = new Set([
      env.AI_SETUP_PRIMARY_MODEL?.trim() || 'openai/gpt-oss-120b',
      env.AI_SETUP_FALLBACK_MODEL?.trim() || 'openai/gpt-oss-20b',
    ]);
    for (const model of configured) {
      try { models.set(model, groqExplanationModel(key, model)); }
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
        .where(and(eq(setupAnalysisJobs.state, 'PENDING'), lte(setupAnalysisJobs.nextAttemptAt, now)))
        .orderBy(asc(setupAnalysisJobs.nextAttemptAt)).limit(1).for('update', { skipLocked: true });
      if (!candidate) return null;
      const supportedPrompt = candidate.promptVersion === analysisPromptVersion || candidate.promptVersion === 'short-admin-analysis-v1';
      if (candidate.attemptCount >= maxRuns || !supportedPrompt) {
        await tx.update(setupAnalysisJobs).set({ state: 'EXHAUSTED', completedAt: now, leaseId: null })
          .where(eq(setupAnalysisJobs.setupId, candidate.setupId));
        return null;
      }
      const [claimed] = await tx.update(setupAnalysisJobs).set({
        leaseId, attemptCount: candidate.attemptCount + 1, nextAttemptAt: new Date(+now + leaseMs),
        promptVersion: analysisPromptVersion,
      }).where(eq(setupAnalysisJobs.setupId, candidate.setupId)).returning();
      return claimed;
    });
    if (!job) return;
    const owned = and(eq(setupAnalysisJobs.setupId, job.setupId), eq(setupAnalysisJobs.leaseId, leaseId));
    const [setup] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, job.setupId));
    if (!setup) return;
    let result: AnalysisResult;
    if (setup.closedAt) result = failure('SETUP_CLOSED');
    else if (!primary || !fallback) result = failure('PROVIDER_CONFIGURATION');
    else {
      const signal = AbortSignal.timeout(22_000);
      try {
        const graph = createExplanationGraph({
          primary, fallback,
          loadContext: async publication => {
            const context = await readExplanationContext(publication);
            const [saved] = await db.update(setupAnalysisJobs).set({
              context, contextHash: createHash('sha256').update(JSON.stringify(context)).digest('hex'),
            }).where(owned).returning({ id: setupAnalysisJobs.setupId });
            if (!saved) throw new Error('The analysis job moved to another worker');
            return context;
          },
          invokeModel: (model, context) => models.get(model)!(context),
        });
        result = await graph.invoke({
          setup, context: job.context as Awaited<ReturnType<typeof readExplanationContext>> | null,
          attempts: [], outcome: 'PENDING', retryAfterMs: 0, explanation: null,
        }, { signal });
      } catch {
        result = failure(signal.aborted ? 'WORKFLOW_TIMEOUT' : 'WORKFLOW_ERROR');
      }
    }
    const exhausted = job.attemptCount >= maxRuns || ['PROVIDER_CONFIGURATION', 'SETUP_CLOSED'].includes(result.outcome);
    const status = result.explanation ? 'READY' : exhausted ? 'EXHAUSTED' : 'PENDING';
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
      const delay = Math.max(result.retryAfterMs, delays[Math.min(job.attemptCount - 1, delays.length - 1)] ?? leaseMs);
      await tx.update(setupAnalysisJobs).set({
        state: status, leaseId: null, completedAt: status === 'PENDING' ? null : new Date(),
        nextAttemptAt: status === 'PENDING' ? new Date(Date.now() + delay + Math.floor(Math.random() * 3000)) : new Date(),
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
    task = processOne().catch(() => logger.warn('Setup analysis will retry after its lease')).finally(() => { running = false; });
  };
  const timer = setInterval(tick, 3000);
  tick();
  return async () => { clearInterval(timer); await task; };
}
