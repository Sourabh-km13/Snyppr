import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCopilotApiKeys, readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import {
  createCopilotGroqPool,
  parseGroqDurationMs,
  parseRateLimitCooldownMs,
  type CopilotGroqRotationEvent,
} from '../src/modules/copilot/copilot-groq-pool.ts';
import { sendCopilotTrace } from '../src/modules/copilot/copilot-langsmith.ts';
import { createCopilotChatProvider, type CopilotTurnTrace } from '../src/modules/copilot/copilot-chat-engine.ts';

function jsonCompletion(model: string, content: string, totalTokens = 20) {
  return Response.json({
    id: 'cmpl-test',
    object: 'chat.completion',
    created: 1,
    model,
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 10, completion_tokens: totalTokens - 10, total_tokens: totalTokens },
  });
}

function sseCompletion(model: string, content: string) {
  const chunks = [
    { id: 'cmpl-stream', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] },
    { id: 'cmpl-stream', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } },
  ];
  const payload = chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(payload, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

test('streamed replies mark missing usage and discard an incomplete Hindi draft', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture' });
  assert.ok(config.enabled);
  let calls = 0;
  const model = 'openai/gpt-oss-120b';
  const stages: { missingUsage?: boolean; outputTokens?: number }[] = [];
  const provider = createCopilotChatProvider(config, { transport: async () => {
    const incomplete = ++calls === 2;
    const chunks = [
      { id: 'draft', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta: { content: 'लिमिट ऑर्डर का भाव फ़िल की सीमा तय करता है।' }, finish_reason: null }] },
      { id: 'draft', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta: {}, finish_reason: incomplete ? 'length' : 'stop' }],
        ...(incomplete ? { usage: { prompt_tokens: 30, completion_tokens: 120, total_tokens: 150 } } : {}) },
    ];
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  } });
  const input = { profile: {}, history: [{ role: 'user' as const, content: 'लिमिट ऑर्डर कैसे काम करता है?' }],
    onStageUsage: (stage: typeof stages[number]) => stages.push(stage) };
  const complete = await provider.generate(input, AbortSignal.timeout(5000));
  const incomplete = await provider.generate(input, AbortSignal.timeout(5000));
  assert.match(complete.text, /सीमा तय/);
  assert.equal(stages[0]?.missingUsage, true);
  assert.equal(incomplete.text, '');
  assert.equal(stages[1]?.outputTokens, 120);
});

test('readCopilotConfig loads GROQ_COPILOT_API_KEY_1..4, deduplicates, and validates routing mode', () => {
  const env = {
    COPILOT_ENABLED: 'true',
    GROQ_COPILOT_API_KEY_1: 'key-one',
    GROQ_COPILOT_API_KEY_2: 'key-two',
    GROQ_COPILOT_API_KEY_3: 'key-one',
    GROQ_COPILOT_API_KEY_4: 'key-four',
    GROQ_MODEL_MAIN: 'openai/gpt-oss-120b',
    GROQ_MODEL_FAST: 'openai/gpt-oss-20b',
  };
  const keys = readCopilotApiKeys(env);
  assert.deepEqual(keys.apiKeys, ['key-one', 'key-two', 'key-four']);
  assert.deepEqual(keys.apiKeyIds, ['GROQ_COPILOT_API_KEY_1', 'GROQ_COPILOT_API_KEY_2', 'GROQ_COPILOT_API_KEY_4']);

  const config = readCopilotConfig(env);
  assert.ok(config.enabled);
  assert.equal(config.apiKey, 'key-one');
  assert.deepEqual(config.apiKeys, ['key-one', 'key-two', 'key-four']);
  assert.equal(config.groqRoutingMode, 'round_robin');

  const failover = readCopilotConfig({ ...env, COPILOT_GROQ_ROUTING_MODE: 'failover' });
  assert.ok(failover.enabled);
  assert.equal(failover.groqRoutingMode, 'failover');

  assert.throws(
    () => readCopilotConfig({ ...env, COPILOT_GROQ_ROUTING_MODE: 'random' }),
    /COPILOT_GROQ_ROUTING_MODE/,
  );
  assert.throws(
    () => readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_API_KEY: 'other', GROQ_MODEL_MAIN: 'm', GROQ_MODEL_FAST: 'f' }),
    /requires GROQ_COPILOT_API_KEY_1\.\.4/,
  );
});

test('rate-limit duration parser handles numeric, compound Groq durations, headers, and body text', () => {
  assert.equal(parseGroqDurationMs('0'), 0);
  assert.equal(parseGroqDurationMs('1.5'), 1_500);
  assert.equal(parseGroqDurationMs('500ms'), 500);
  assert.equal(parseGroqDurationMs('7.66s'), 7_660);
  assert.equal(parseGroqDurationMs('1m23.4s'), 83_400);
  assert.equal(parseGroqDurationMs('1h2m3s'), 3_723_000);
  assert.equal(parseGroqDurationMs('invalid'), undefined);

  assert.equal(parseRateLimitCooldownMs(new Headers({ 'retry-after': '12' })), 12_000);
  assert.equal(parseRateLimitCooldownMs(new Headers({ 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '4.2s' })), 4_200);
  assert.equal(parseRateLimitCooldownMs(new Headers(), 'Rate limit reached. Please try again in 2m5.5s.'), 125_500);
  assert.equal(parseRateLimitCooldownMs(new Headers()), 5_000);
});

test('a successful response can exhaust that slot until its reported request reset', async () => {
  let now = 10_000;
  const seen: string[] = [];
  const pool = createCopilotGroqPool({ apiKeys: ['k1', 'k2'], routingMode: 'failover', now: () => now,
    transport: async (_input, init) => {
      seen.push(new Headers(init?.headers).get('authorization') ?? '');
      const response = jsonCompletion('openai/gpt-oss-120b', 'ok');
      if (seen.length === 1) {
        response.headers.set('x-ratelimit-remaining-requests', '0');
        response.headers.set('x-ratelimit-reset-requests', '1h');
      }
      return response;
    },
  });
  const request = () => pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST', body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal((await request()).status, 200);
  assert.equal((await request()).status, 200);
  now += 3_600_001;
  assert.equal((await request()).status, 200);
  assert.deepEqual(seen, ['Bearer k1', 'Bearer k2', 'Bearer k1']);
});

test('round-robin spreads calls across all 4 keys and failover pins to key 1 when healthy', async () => {
  const seenRR: string[] = [];
  const poolRR = createCopilotGroqPool({
    apiKeys: ['k1', 'k2', 'k3', 'k4'],
    keyIds: ['KEY_1', 'KEY_2', 'KEY_3', 'KEY_4'],
    routingMode: 'round_robin',
    transport: async (_input, init) => {
      seenRR.push(new Headers(init?.headers).get('authorization') ?? '');
      return jsonCompletion('openai/gpt-oss-120b', 'ok');
    },
  });
  for (let i = 0; i < 5; i++) {
    await poolRR.fetch('https://example.test/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
    });
  }
  assert.deepEqual(seenRR, ['Bearer k1', 'Bearer k2', 'Bearer k3', 'Bearer k4', 'Bearer k1']);

  const seenFO: string[] = [];
  const poolFO = createCopilotGroqPool({
    apiKeys: ['k1', 'k2', 'k3'],
    keyIds: ['KEY_1', 'KEY_2', 'KEY_3'],
    routingMode: 'failover',
    transport: async (_input, init) => {
      seenFO.push(new Headers(init?.headers).get('authorization') ?? '');
      return jsonCompletion('openai/gpt-oss-120b', 'ok');
    },
  });
  for (let i = 0; i < 3; i++) {
    await poolFO.fetch('https://example.test/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
    });
  }
  assert.deepEqual(seenFO, ['Bearer k1', 'Bearer k1', 'Bearer k1']);
});

test('pool rotates to the next key on 429 per model without blocking other models or leaking keys', async () => {
  let clock = 1_000_000;
  let secret1RateLimited = true;
  const rotations: CopilotGroqRotationEvent[] = [];
  const calls: { auth: string; model: string }[] = [];
  const pool = createCopilotGroqPool({
    apiKeys: ['secret-1', 'secret-2'],
    keyIds: ['GROQ_COPILOT_API_KEY_1', 'GROQ_COPILOT_API_KEY_2'],
    routingMode: 'failover',
    now: () => clock,
    onRotate: event => rotations.push(event),
    transport: async (_input, init) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      const model = (JSON.parse(String(init?.body)) as { model: string }).model;
      calls.push({ auth, model });
      if (secret1RateLimited && auth === 'Bearer secret-1' && model === 'openai/gpt-oss-120b') {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '120' },
        });
      }
      return jsonCompletion(model, 'ok');
    },
  });

  const resMain = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(resMain.status, 200);
  assert.deepEqual(calls, [
    { auth: 'Bearer secret-1', model: 'openai/gpt-oss-120b' },
    { auth: 'Bearer secret-2', model: 'openai/gpt-oss-120b' },
  ]);
  assert.equal(rotations.length, 1);
  assert.equal(rotations[0]?.fromKey, 'GROQ_COPILOT_API_KEY_1');
  assert.equal(rotations[0]?.toKey, 'GROQ_COPILOT_API_KEY_2');
  assert.equal(rotations[0]?.reason, 'rate_limit');
  assert.doesNotMatch(JSON.stringify(rotations), /secret-1|secret-2/);
  assert.doesNotMatch(JSON.stringify(pool.getStatus()), /secret-1|secret-2/);

  // Key 1 is still eligible for a different model.
  const resFast = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-20b' }),
  });
  assert.equal(resFast.status, 200);
  assert.deepEqual(calls.at(-1), { auth: 'Bearer secret-1', model: 'openai/gpt-oss-20b' });

  // After cooldown expires, Key 1 becomes eligible for the main model again.
  secret1RateLimited = false;
  clock += 121_000;
  const resMainLater = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(resMainLater.status, 200);
  assert.deepEqual(calls.at(-1), { auth: 'Bearer secret-1', model: 'openai/gpt-oss-120b' });
});

test('pool invalidates 401 keys permanently, opens circuit on repeated 5xx, and does not rotate on 400', async () => {
  let clock = 2_000_000;
  const seen: string[] = [];
  const pool = createCopilotGroqPool({
    apiKeys: ['bad-key', 'flaky-key', 'good-key'],
    keyIds: ['KEY_1', 'KEY_2', 'KEY_3'],
    routingMode: 'failover',
    failureThreshold: 2,
    circuitResetMs: 60_000,
    transientCooldownMs: 5_000,
    now: () => clock,
    transport: async (_input, init) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      seen.push(auth);
      if (auth === 'Bearer bad-key') return new Response('unauthorized', { status: 401 });
      if (auth === 'Bearer flaky-key') return new Response('server error', { status: 503 });
      return jsonCompletion('openai/gpt-oss-120b', 'ok');
    },
  });

  // First call: bad-key -> 401 (invalid), flaky-key -> 503 (fail 1), good-key -> 200.
  const first = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(first.status, 200);
  assert.equal(pool.getStatus()[0]?.status, 'invalid');
  assert.deepEqual(seen, ['Bearer bad-key', 'Bearer flaky-key', 'Bearer good-key']);

  // Advance past transient cooldown but not circuit reset: bad-key stays skipped, flaky-key fails 2nd time -> OPEN.
  seen.length = 0;
  clock += 6_000;
  const second = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(second.status, 200);
  assert.equal(pool.getStatus()[1]?.circuitState, 'OPEN');
  assert.deepEqual(seen, ['Bearer flaky-key', 'Bearer good-key']);

  // Next call skips both invalid KEY_1 and OPEN KEY_2.
  seen.length = 0;
  clock += 10_000;
  const third = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(third.status, 200);
  assert.deepEqual(seen, ['Bearer good-key']);

  // 400 payload error must not rotate keys.
  let badReqCalls = 0;
  const pool400 = createCopilotGroqPool({
    apiKeys: ['k1', 'k2'],
    transport: async () => {
      badReqCalls++;
      return Response.json({ error: { code: 'json_validate_failed' } }, { status: 400 });
    },
  });
  const res400 = await pool400.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(res400.status, 400);
  assert.equal(badReqCalls, 1);
});

test('pool fails fast when all keys are in long cooldown', async () => {
  const clock = 5_000_000;
  let calls = 0;
  const pool = createCopilotGroqPool({
    apiKeys: ['k1', 'k2'],
    now: () => clock,
    transport: async () => {
      calls++;
      return new Response('rate limit', { status: 429, headers: { 'retry-after': '120' } });
    },
  });
  const first = await pool.fetch('https://example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
  });
  assert.equal(first.status, 429);
  assert.equal(calls, 2);

  await assert.rejects(
    () => pool.fetch('https://example.test/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'openai/gpt-oss-120b' }),
    }),
    (error: unknown) => {
      const err = error as { status?: number; headers?: Headers };
      return err.status === 429 && err.headers?.get('retry-after') === '120';
    },
  );
  assert.equal(calls, 2);
});

test('createCopilotChatProvider keeps generate on mainModel by rotating API keys on 429', async () => {
  const config = readCopilotConfig({
    COPILOT_ENABLED: 'true',
    GROQ_COPILOT_API_KEY_1: 'copilot-k1',
    GROQ_COPILOT_API_KEY_2: 'copilot-k2',
    GROQ_COPILOT_API_KEY_3: 'copilot-k3',
    GROQ_MODEL_MAIN: 'openai/gpt-oss-120b',
    GROQ_MODEL_FAST: 'openai/gpt-oss-20b',
    COPILOT_GROQ_ROUTING_MODE: 'failover',
  });
  assert.ok(config.enabled);
  const attempts: { auth: string; model: string }[] = [];
  const provider = createCopilotChatProvider(config, {
    transport: async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      const model = (JSON.parse(String(init?.body)) as { model: string }).model;
      attempts.push({ auth, model });
      if (auth === 'Bearer copilot-k1') {
        return new Response(JSON.stringify({ error: { message: 'TPM limit' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '864' },
        });
      }
      return sseCompletion(model, 'Answer generated on main model.');
    },
  });

  const stageEvents: { model: string; fallback?: boolean }[] = [];
  let requests = 0;
  const draft = await provider.generate({
    profile: {},
    history: [{ role: 'user', content: 'Explain expectancy.' }],
    onStageUsage: entry => { requests += entry.requests ?? 0; stageEvents.push({ model: entry.model, fallback: entry.fallback }); },
  }, AbortSignal.timeout(5_000));

  assert.equal(draft.model, 'openai/gpt-oss-120b');
  assert.match(draft.text, /Answer generated on main model/);
  assert.deepEqual(attempts, [
    { auth: 'Bearer copilot-k1', model: 'openai/gpt-oss-120b' },
    { auth: 'Bearer copilot-k2', model: 'openai/gpt-oss-120b' },
  ]);
  assert.equal(requests, 2);
  assert.deepEqual(stageEvents, [{ model: 'openai/gpt-oss-120b', fallback: undefined }]);
});

test('concurrent extraction and compaction reconcile request counts and usage even when no calculator runs', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture' });
  assert.ok(config.enabled);
  const provider = createCopilotChatProvider(config, { transport: async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    const summary = request.response_format.json_schema.name === 'mentor_summary';
    return jsonCompletion(request.model, summary ? '{"summary":"A paper trade."}' : '{"tool":"none","fields":[]}', summary ? 32 : 23);
  } });
  const entries: { stage: string; inputTokens?: number; outputTokens?: number; requests?: number }[] = [];
  const signal = AbortSignal.timeout(5_000);
  const [value, summary] = await Promise.all([
    provider.calculate!('I mentioned 25.', signal, entry => entries.push(entry)),
    provider.summarize([{ role: 'user', content: 'A paper trade.' }], '', signal, entry => entries.push(entry)),
  ]);
  assert.equal(value, null);
  assert.equal(summary, 'A paper trade.');
  assert.deepEqual(entries.map(e => [e.stage, e.requests, e.inputTokens, e.outputTokens]).sort(),
    [['extract', 1, 10, 13], ['summarize', 1, 10, 22]]);
});

test('LangSmith export is opt-in, grouped by opaque thread, and excludes care, prose and raw IDs', async () => {
  const env = { COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture' };
  const disabled = readCopilotConfig(env);
  assert.ok(disabled.enabled && !disabled.langsmith);
  const config = readCopilotConfig({ ...env, COPILOT_LANGSMITH_API_KEY: 'test-only-sentinel' });
  assert.ok(config.enabled && config.langsmith);
  const trace: CopilotTurnTrace = { context: { historyCount: 3, position: false, summary: false }, nodes: [],
    provider: [], tools: ['calculator'], review: ['private-review'], blocks: [], route: 'proposed_trade', state: 'replied' };
  const bodies: string[] = [];
  const transport: typeof fetch = async (url, init) => {
    assert.equal(new URL(String(url)).origin, 'https://api.smith.langchain.com');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('x-api-key'), 'test-only-sentinel');
    bodies.push(String(init?.body));
    return new Response('', { status: 202 });
  };
  for (const state of ['replied', 'care', 'failed'] as const) {
    await sendCopilotTrace(config.langsmith, 'sensitive-chat-id', trace, { state, text: 'private-answer',
      execution: { modelStages: 1, toolReads: 0, invalidPresentation: false, reviewReason: 'private-reason', reviewRule: 'private-rule',
        totalInputTokens: 71, totalOutputTokens: 22, providerRequests: 1 } }, new Date(), transport);
  }
  assert.equal(bodies.length, 4);
  assert.doesNotMatch(bodies.join(''), /private-|test-only-sentinel|sensitive-chat-id|care/u);
  assert.equal(JSON.parse(bodies[0]!).session_name, 'snyppr-copilot-dev');
  assert.equal(JSON.parse(bodies[0]!).extra.metadata.thread_id, JSON.parse(bodies[2]!).extra.metadata.thread_id);
  assert.equal(JSON.parse(bodies[1]!).outputs.input_tokens, 71);
  assert.equal(JSON.parse(bodies[3]!).error, 'Turn failed');
  await assert.rejects(sendCopilotTrace(config.langsmith, 'test', trace, { state: 'failed' }, new Date(),
    async () => new Response('private-answer', { status: 403 })), /rejected trace \(403\)/u);
});
