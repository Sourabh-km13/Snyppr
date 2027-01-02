import { createHash, randomInt, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { config as loadEnvironment } from 'dotenv';
import { createCopilotChatProvider, moderateChatTurn, type CopilotChatProvider, type CopilotTurnTrace } from '../src/modules/copilot/copilot-chat-engine.ts';
import { anchorModel, readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import type { ReplyTemplateVariant } from '../src/modules/copilot/copilot-reply-templates.ts';
import { anchorBlindThreads } from '../test/fixtures/anchor-blind-replies.ts';
import { anchorAcceptanceThreads } from '../test/fixtures/anchor-acceptance-threads.ts';
import { anchorReliabilityThreads } from '../test/fixtures/anchor-reliability-threads.ts';
import { parseGroqDurationMs, parseRateLimitCooldownMs } from '../src/modules/copilot/copilot-groq-pool.ts';
import type { ChatMessage } from '../src/modules/copilot/copilot-conversation.ts';

const [mode, directory, ...ids] = process.argv.slice(2);
const fresh = mode === 'reliability' || mode === 'reliability-resume';
const resume = mode === 'acceptance-resume' || mode === 'reliability-resume';
const acceptance = mode === 'acceptance' || fresh || resume;
const selected = mode === 'retest' || resume;
if (!directory || (mode !== 'blind' && mode !== 'retest' && !acceptance) || process.env.COPILOT_LIVE_STAGING !== 'true'
  || (selected ? ids.length < 1 || ids.length > 6 || new Set(ids).size !== ids.length : ids.length !== 0)) {
  throw new Error('Use blind, acceptance, or reliability with a new directory. Use retest or either resume mode with a new directory and 1–6 IDs. Set COPILOT_LIVE_STAGING=true.');
}
const fixtures = fresh ? anchorReliabilityThreads : anchorAcceptanceThreads;
const byLanguage = (['en', 'hinglish', 'hi'] as const).map(language => fixtures.filter(thread => thread.language === language));
const acceptanceOrder = byLanguage[0]!.flatMap((_, index) => byLanguage.flatMap(group => group[index] ? [group[index]!] : []));
const set = acceptance ? acceptanceOrder : anchorBlindThreads;
const threads = selected ? set.filter(thread => ids.includes(thread.id)) : set;
if (selected && threads.length !== ids.length) throw new Error('Unknown case ID.');
loadEnvironment({ quiet: true });
if ([process.env.GROQ_MODEL_MAIN, process.env.GROQ_MODEL_FAST].some(value => value?.trim() && value.trim() !== anchorModel)) {
  throw new Error('Staging model configuration must match the Anchor model.');
}
const settings = readCopilotConfig({ ...process.env, COPILOT_ENABLED: 'true' });
if (!settings.enabled || settings.apiKeys?.length !== 4 || settings.groqRoutingMode !== 'round_robin') {
  throw new Error('Use the four dedicated round-robin staging keys.');
}
// The small smoke-test runner keeps its independent cap. This budget covers the frozen comparison.
const requestCap = selected ? 30 : fresh ? 160 : acceptance ? 240 : 144;
const paceMs = acceptance ? 3_500 : 2_080;
const condition = { model: anchorModel, moodLayerEnabled: settings.moodLayerEnabled, profile: { experience: '1to3' } };
mkdirSync(directory);
const manifest = JSON.stringify({ mode, condition, requestCap, paceMs, threads }, null, 2);
writeFileSync(join(directory, 'manifest.json'), manifest + '\n');
const manifestHash = createHash('sha256').update(manifest).digest('hex');
const started = performance.now();
let requests = 0;
let lastStarted = -Infinity;
let authBlocked = false;
let quotaBlocked = false;
let quotaResetMs: number | undefined;
let nextAllowed = 0;
let active = '';
let activeVariant = '';
let activeTurn = 0;
const stop = () => authBlocked || quotaBlocked || requests >= requestCap;

const pace = (signal?: AbortSignal | null) => delay(Math.max(0, lastStarted + paceMs - performance.now(), nextAllowed - Date.now()),
  undefined, { signal: signal ?? undefined });
const liveProvider = createCopilotChatProvider(settings, {
  transport: async (input, init) => {
    if (stop()) throw new Error('Staging request budget, quota or authorization blocked.');
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : input);
    const request = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    if (url.origin !== 'https://api.groq.com' || request?.model !== anchorModel) throw new Error('Unexpected staging destination or model.');
    await pace(init?.signal);
    const sequence = ++requests;
    const stage = request.response_format?.json_schema?.name ?? 'draft';
    lastStarted = performance.now();
    let status: number | undefined;
    let rate: Record<string, string | null> | undefined;
    try {
      const response = await fetch(input, init);
      status = response.status;
      authBlocked = status === 401 || status === 403;
      rate = Object.fromEntries(['retry-after', 'x-ratelimit-remaining-tokens', 'x-ratelimit-reset-tokens',
        'x-ratelimit-remaining-requests', 'x-ratelimit-reset-requests'].map(header => [header, response.headers.get(header)]));
      if (acceptance && (status === 429 || rate['x-ratelimit-remaining-requests'] === '0')) {
        const cooldown = parseRateLimitCooldownMs(response.headers);
        if (cooldown > 90_000) quotaResetMs = Math.max(quotaResetMs ?? 0, cooldown);
        else nextAllowed = Date.now() + cooldown + 1_000;
      } else if (acceptance && rate['x-ratelimit-remaining-tokens'] && Number(rate['x-ratelimit-remaining-tokens']) < 2_400) {
        const cooldown = parseGroqDurationMs(rate['x-ratelimit-reset-tokens']);
        if (cooldown !== undefined && cooldown <= 90_000) nextAllowed = Date.now() + cooldown + 1_000;
      }
      return response;
    } finally {
      appendFileSync(join(directory, 'requests.jsonl'), JSON.stringify({
        sequence, case: active, turn: activeTurn, variant: activeVariant, stage, status, rate, ms: Math.round(performance.now() - lastStarted),
      }) + '\n');
    }
  },
});
// Pace ordinary stages before the SDK starts its request timeout. The transport
// also paces internal retries and respects any provider cooldown they meet.
const provider: CopilotChatProvider = fresh ? {
  ...liveProvider,
  async classify(text, signal, context) { await pace(signal); return liveProvider.classify(text, signal, context); },
  async generate(input, signal) { await pace(signal); return liveProvider.generate(input, signal); },
  async approve(text, draft, signal, context) { await pace(signal); return liveProvider.approve(text, draft, signal, context); },
  async calculate(text, signal, report) { await pace(signal); return liveProvider.calculate!(text, signal, report); },
} : liveProvider;

type PublicOutcome = { text: string | undefined; presentation: Awaited<ReturnType<typeof moderateChatTurn>>['presentation'] };
const blind = [];
const answerKey = [];
for (const thread of threads) {
  if (stop()) break;
  const paired = 'paired' in thread ? thread.paired : mode !== 'retest';
  const variants: ReplyTemplateVariant[] = !paired ? ['dynamic'] : randomInt(2) ? ['dynamic', 'plain'] : ['plain', 'dynamic'];
  const answers = new Map<ReplyTemplateVariant, PublicOutcome>();
  for (const variant of variants) {
    if (stop()) break;
    active = thread.id;
    activeVariant = variant;
    const chatId = randomUUID();
    const history: ChatMessage[] = 'history' in thread ? thread.history.slice(0, -1) : [];
    const turns = 'turns' in thread ? thread.turns : [thread.history.at(-1)!.content];
    for (const [index, content] of turns.entries()) {
      if (stop()) break;
      activeTurn = index + 1;
      history.push({ role: 'user', content });
      const before = requests;
      let trace: CopilotTurnTrace | undefined;
      const { text, presentation, state, reason, execution, durationMs, firstTokenMs, model } = await moderateChatTurn({
        turnId: randomUUID(), chatId, provider, replyTemplateVariant: variant,
        signal: AbortSignal.timeout(acceptance ? 135_000 : 42_000),
        context: { history: [...history], profile: condition.profile, moodLayerEnabled: condition.moodLayerEnabled },
        readQuote: async () => null, readMarket: async () => null, readFutures: async () => null, readPublicData: async () => null,
        onTrace: value => { trace = value; },
      });
      if (acceptance && quotaResetMs && reason === 'PROVIDER_RATE_LIMIT' && !text) quotaBlocked = true;
      if (text) history.push({ role: 'assistant', content: text });
      if (index === turns.length - 1) answers.set(variant, { text, presentation });
      appendFileSync(join(directory, 'outcomes.jsonl'), JSON.stringify({
        id: thread.id, turn: activeTurn, finalTurn: index === turns.length - 1, language: thread.language,
        family: 'family' in thread ? thread.family : thread.persona, variant, text, presentation, state, reason, durationMs, firstTokenMs, model,
        requests: requests - before, inputTokens: execution?.totalInputTokens, outputTokens: execution?.totalOutputTokens,
        stages: execution?.stages?.map(stage => ({ stage: stage.stage, model: stage.model, inputTokens: stage.inputTokens, outputTokens: stage.outputTokens })),
        repair: trace?.provider.includes('repair') ?? false, fallback: execution?.fallbackUsed ?? false, incompleteUsage: execution?.incompleteUsage ?? false,
        route: trace?.route, template: trace?.replyTemplate, review: trace?.review,
      }) + '\n');
    }
  }
  if (answers.size === variants.length) {
    const order: ReplyTemplateVariant[] = !paired ? ['dynamic'] : randomInt(2) ? ['dynamic', 'plain'] : ['plain', 'dynamic'];
    const replies = order.map((variant, i) => ({ label: i === 0 ? 'A' : 'B', ...answers.get(variant)! }));
    blind.push({ ...thread, replies });
    answerKey.push({ id: thread.id, A: order[0], B: order[1] });
  }
  console.log(`${thread.id} complete (${blind.length}/${threads.length}, ${requests}/${requestCap} requests)`);
}
writeFileSync(join(directory, 'blind.json'), JSON.stringify(blind, null, 2) + '\n');
writeFileSync(join(directory, 'answer-key.json'), JSON.stringify(answerKey, null, 2) + '\n');
writeFileSync(join(directory, 'run.json'), JSON.stringify({
  manifestHash, model: anchorModel, requests, authBlocked, quotaBlocked, quotaResetMs, completed: blind.length, planned: threads.length,
  totalMs: Math.round(performance.now() - started),
}, null, 2) + '\n');
if (blind.length !== threads.length) process.exitCode = 1;
