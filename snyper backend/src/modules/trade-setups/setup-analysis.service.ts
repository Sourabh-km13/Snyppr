import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { tradeSetups } from '../../db/schemas/trade-setups.schema.ts';

const sections = ['thesis', 'evidence', 'entry', 'invalidation'] as const;
type Analysis = Record<(typeof sections)[number], string>;
type Setup = typeof tradeSetups.$inferSelect;

async function observations(setup: Setup) {
  const url = new URL('https://data-api.binance.vision/api/v3/klines');
  url.search = new URLSearchParams({ symbol: setup.symbol, interval: '1h', endTime: String(+setup.publishedAt), limit: '37' }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Market context unavailable');
  const raw: unknown = await response.json();
  if (!Array.isArray(raw)) throw new Error('Market context unavailable');
  const closed = raw.filter(row => Array.isArray(row) && Number.isSafeInteger(row[6]) && row[6] < +setup.publishedAt);
  if (closed.length < 2) throw new Error('Market context incomplete');
  return closed.map(row => ({ time: new Date(row[0]).toISOString(), open: row[1], high: row[2], low: row[3], close: row[4], volume: row[5] }));
}

async function askModel(key: string, model: string, context: object): Promise<Analysis> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(14_000),
    body: JSON.stringify({
      model, store: false,
      max_completion_tokens: 900,
      messages: [
        { role: 'system', content: 'Explain the historical rationale of one already-published educational setup in four short sections. Use only the supplied observations. Do not say that an opportunity was discovered or recommend execution, future returns, risk size or leverage. Refer to entry zone, targets and stop by name. Do not repeat or introduce numbers in text. If historical observations do not support the setup, say that plainly. Discuss conditional entry and invalidation without asserting any live milestone.' },
        { role: 'user', content: JSON.stringify(context) },
      ],
      response_format: {
        type: 'json_schema', json_schema: { name: 'published_setup_explanation', strict: true, schema: {
          type: 'object', properties: Object.fromEntries(sections.map(section => [section, { type: 'string' }])),
          required: sections, additionalProperties: false,
        } },
      },
    }),
  });
  if (!response.ok) throw new Error('Analysis model unavailable');
  const { choices } = await response.json();
  const text: unknown = choices?.[0]?.message?.content;
  if (typeof text !== 'string' || text.length > 5000) throw new Error('Analysis was not usable');
  const result = JSON.parse(text) as Partial<Analysis> | null;
  if (!result || sections.some(section => {
    const value = result[section];
    return typeof value !== 'string' || !value.trim() || value.length > 1000 || /\p{N}/u.test(value);
  })) throw new Error('Analysis did not match the format or repeated numerical terms');
  return Object.fromEntries(sections.map(section => [section, result[section]!.trim()])) as Analysis;
}

export function startSetupAnalysis(db: Database, logger: Logger, env: NodeJS.ProcessEnv) {
  const key = env.AI_SETUP_OPENAI_API_KEY?.trim();
  const models = [...new Set([env.AI_SETUP_PRIMARY_MODEL?.trim(), env.AI_SETUP_FALLBACK_MODEL?.trim()].filter((model): model is string => !!model))];
  if (!key || !models.length) return async () => {};
  let stopped = false;
  let running = false;
  let task = Promise.resolve();
  const processOne = async () => {
    const setup = await db.transaction(async tx => {
      const [candidate] = await tx.select().from(tradeSetups)
        .where(and(isNull(tradeSetups.explanation), lte(tradeSetups.nextAnalysisAt, new Date())))
        .orderBy(asc(tradeSetups.nextAnalysisAt)).limit(1).for('update', { skipLocked: true });
      if (!candidate) return null;
      const attempts = candidate.analysisAttempts + 1;
      await tx.update(tradeSetups).set({
        analysisAttempts: attempts,
        nextAnalysisAt: new Date(Date.now() + Math.min(3_600_000, 45_000 * 2 ** Math.min(attempts, 7))),
      }).where(eq(tradeSetups.id, candidate.id));
      return candidate;
    });
    if (!setup) return;
    const { symbol, direction, publishedAt, entryLow, entryHigh, targetOne, targetTwo, stop } = setup;
    const context = {
      venue: 'Binance Spot', symbol, direction, publishedAt,
      terms: { entryLow, entryHigh, targetOne, targetTwo, stop },
      hourlyCandlesBeforePublication: await observations(setup),
    };
    for (const model of models) {
      if (stopped) return;
      const explanation = await askModel(key, model, context).catch(() => null);
      if (!explanation) continue;
      await db.update(tradeSetups).set({ explanation }).where(and(eq(tradeSetups.id, setup.id), isNull(tradeSetups.explanation)));
      return;
    }
    logger.warn('Setup explanation remains pending after model attempts');
  };
  const tick = () => {
    if (stopped || running) return;
    running = true;
    task = processOne().catch(() => logger.warn('Setup explanation attempt was deferred')).finally(() => { running = false; });
  };
  const timer = setInterval(tick, 3000);
  tick();
  return async () => { stopped = true; clearInterval(timer); await task; };
}
