import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { createExplanationGraph, groqExplanationModel, prepareSetupContext, validateSetupExplanation } from '../src/modules/trade-setups/setup-analysis.graph.ts';
import { readLatestMarketTrade, readMarketTick } from '../src/modules/trade-setups/setup-market.service.ts';

const hour = 3_600_000;
const time = Date.UTC(2026, 11, 1, 11, 10);
const setup = {
  publishedAt: new Date(time), symbol: 'BTCUSDT', venue: 'BINANCE', marketType: 'SPOT', direction: 'LONG',
  entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
  adminAnalysis: 'I’m watching for a pullback into the entry zone after a steady rise.',
} as typeof tradeSetups.$inferSelect;
const start = Math.floor(time / hour) * hour;
const rows = Array.from({ length: 121 }, (_, index) => {
  const at = start - (120 - index) * hour;
  return [at, '100', '105', '99', '103', '12', at + hour - 1];
});
const context = prepareSetupContext(setup, rows);
const valid = {
  summary: 'Support in the entry zone would make a pullback worth watching.',
  analysis: 'The hourly trend measures are close, which gives limited support for a directional move.',
  evidenceIds: ['trend'],
};

test('metal setup prices use Futures metadata and aggregate trades', async t => {
  const trade = { a: 50, p: '41.9700', T: Date.now() };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    calls.push(input.href);
    if (input.pathname.endsWith('/exchangeInfo')) return Response.json({ symbols: [
      { symbol: 'BTCUSDT', status: 'TRADING' },
      { symbol: 'XAGUSDT', status: 'TRADING', contractType: 'TRADIFI_PERPETUAL', marginAsset: 'USDT', quoteAsset: 'USDT',
        filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.0100' }] },
    ] });
    return Response.json([trade]);
  });
  assert.equal(await readMarketTick('XAGUSDT'), '0.0100');
  assert.deepEqual(await readLatestMarketTrade('XAGUSDT'), trade);
  assert.deepEqual(calls, [
    'https://fapi.binance.com/fapi/v1/exchangeInfo',
    'https://fapi.binance.com/fapi/v1/aggTrades?symbol=XAGUSDT&limit=1',
  ]);
});

test('explanations use closed contiguous evidence and reject unknown claims and invented numbers', () => {
  assert.equal(context.note, setup.adminAnalysis);
  assert.throws(() => prepareSetupContext(setup, rows.filter((_, index) => index !== 90)));
  assert.throws(() => prepareSetupContext(setup, rows.slice(0, -2)));
  assert.equal(validateSetupExplanation(context, { ...valid, evidenceIds: ['unobserved'] }), null);
  assert.equal(validateSetupExplanation(context, { ...valid, summary: 'Price reached 300 yesterday.' }), null);
  assert.equal(validateSetupExplanation(context, { ...valid, analysis: 'Price reached 300 yesterday.' }), null);
  assert.equal(validateSetupExplanation(context, { ...valid, summary: context.note }), null);
  assert.equal(validateSetupExplanation(context, { ...valid, evidenceIds: [] }), null);
  assert.equal(validateSetupExplanation(context, { ...valid, evidenceIds: [], analysis: '' })?.analysis, undefined);
  assert.equal(validateSetupExplanation(context, valid)?.analysis, valid.analysis);
  assert.equal(validateSetupExplanation(context, valid)?.evidence, context.observations[0]?.text);
  const hourly = validateSetupExplanation(context, valid)?.hourly;
  assert.equal(hourly?.closedAt, new Date(start).toISOString());
  assert.equal(hourly?.trend?.ema20, 103);
  assert.equal(hourly?.trend?.ema50, 103);
  assert.equal(hourly?.volume, undefined);
  const volumeOnly = validateSetupExplanation(context, { ...valid, analysis: 'Volume offers limited confirmation.', evidenceIds: ['volume'] })?.hourly;
  assert.equal(volumeOnly?.volume?.relative, 1);
  assert.equal(volumeOnly?.trend, undefined);
  const { measurements, ...legacy } = context;
  assert.equal(validateSetupExplanation(legacy, valid)?.hourly, undefined);
});

test('the graph uses the same evidence for both models and can recover without inventing an explanation', async () => {
  let unavailable = false;
  let invocations = 0;
  const graph = createExplanationGraph({
    primary: 'primary', fallback: 'fallback',
    loadContext: async () => {
      if (unavailable) throw new Error('fixture gap');
      return context;
    },
    invokeModel: async (model, observed) => {
      invocations++;
      assert.deepEqual(observed, context);
      if (model === 'primary') return { parsed: { invented: true } };
      return { parsed: valid };
    },
  });
  const initial = { setup, explanation: null, context: null, attempts: [], outcome: 'PENDING', retryAfterMs: 0 };
  const complete = await graph.invoke(initial);
  assert.equal(complete.explanation?.thesis, valid.summary);
  assert.deepEqual(complete.attempts.map(attempt => attempt.outcome), ['INVALID_OUTPUT', 'READY']);
  unavailable = true;
  const deferred = await graph.invoke(initial);
  assert.equal(deferred.explanation, null);
  assert.equal(deferred.outcome, 'MARKET_CONTEXT_UNAVAILABLE');
  assert.equal(invocations, 2);
});

test('a failed structured draft can recover with a validated thesis in the same run', async () => {
  const calls: string[] = [];
  let recoveredSummary = valid.summary;
  const graph = createExplanationGraph({
    primary: 'primary', fallback: 'fallback', loadContext: async () => context,
    invokeModel: async (model, _context, mode) => {
      calls.push(`${model}:${mode}`);
      if (mode === 'summary') return { parsed: { summary: recoveredSummary } };
      if (model === 'fallback') throw Object.assign(new Error('fixture outage'), { status: 503 });
      return { parsed: { ...valid, analysis: 'The market reached 300 yesterday.' } };
    },
  });
  const run = { setup, context, explanation: null, attempts: [], outcome: 'PENDING', retryAfterMs: 0 };
  const result = await graph.invoke(run);
  assert.deepEqual(calls, ['primary:full', 'fallback:repair', 'primary:summary']);
  assert.deepEqual(result.attempts.map(attempt => attempt.outcome), ['INVALID_OUTPUT', 'MODEL_UNAVAILABLE', 'READY']);
  assert.equal(result.explanation?.thesis, valid.summary);
  assert.equal(result.explanation?.analysis, undefined);
  assert.equal(result.explanation?.hourly, undefined);
  assert.equal(result.explanation?.evidence, 'Market evidence is omitted from this summary.');

  recoveredSummary = context.note!;
  const unsafe = await graph.invoke(run);
  assert.equal(unsafe.outcome, 'INVALID_OUTPUT');
  assert.equal(unsafe.explanation, null);
});

test('the LangChain adapter sends strict JSON schema without tools to both Groq models', async () => {
  const numberedNote = 'A break above 102 could revisit $110.00. Watch 0.105k and the stop at 95.';
  for (const model of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
    let observed: Record<string, unknown> | undefined;
    const invoke = groqExplanationModel('test-only', model, async (_url, request) => {
      observed = JSON.parse(String(request?.body));
      return Response.json({
        id: 'mock-completion', created: 0, object: 'chat.completion', model,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(valid) } }],
        usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
      });
    });
    const result = await invoke({ ...context, note: numberedNote });
    assert.deepEqual(result.parsed, valid);
    assert.ok(observed);
    assert.equal(observed.model, model);
    const format = observed.response_format as { type: string; json_schema: { strict: boolean } };
    assert.equal(format.type, 'json_schema');
    assert.equal(format.json_schema.strict, true);
    assert.equal(observed.tools, undefined);
    const messages = observed.messages as { role: string; content: string }[];
    const systemPrompt = messages.find(message => message.role === 'system')!.content;
    assert.match(systemPrompt, /in favor of the published/i);
    assert.match(systemPrompt, /without arguing against the setup/i);
    const modelInput = JSON.parse(messages.find(message => message.role === 'user')!.content);
    assert.deepEqual(modelInput, {
      direction: context.direction,
      note: 'A break above the published entry zone could revisit the second target. Watch the first target and the stop at the published stop-loss.',
      observations: context.observations,
    });
  }
});

test('analysis respects provider rate limits and postpones the fallback', async () => {
  const attempted: string[] = [];
  const graph = createExplanationGraph({
    primary: 'primary', fallback: 'fallback',
    loadContext: async () => context,
    invokeModel: async model => {
      attempted.push(model);
      throw Object.assign(new Error('fixture throttle'), { status: 429, headers: { 'retry-after': '90' } });
    },
  });
  const result = await graph.invoke({ setup, context, explanation: null, attempts: [], outcome: 'PENDING', retryAfterMs: 0 });
  assert.deepEqual(attempted, ['primary']);
  assert.equal(result.outcome, 'THROTTLED');
  assert.equal(result.retryAfterMs, 90_000);
});

test('a rate-limited fallback stops the run before summary recovery', async () => {
  const calls: string[] = [];
  const graph = createExplanationGraph({
    primary: 'primary', fallback: 'fallback', loadContext: async () => context,
    invokeModel: async (model, _context, mode) => {
      calls.push(`${model}:${mode}`);
      if (model === 'fallback') throw Object.assign(new Error('fixture throttle'), { status: 429 });
      return { parsed: null };
    },
  });
  const result = await graph.invoke({ setup, context, explanation: null, attempts: [], outcome: 'PENDING', retryAfterMs: 0 });
  assert.deepEqual(calls, ['primary:full', 'fallback:repair']);
  assert.equal(result.outcome, 'THROTTLED');
});
