import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { config as loadEnvironment } from 'dotenv';
import { createCopilotChatProvider, moderateChatTurn } from '../src/modules/copilot/copilot-chat-engine.ts';
import { anchorModel, readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import { anchorConversationReplay, anchorFixtureProfile, anchorFixtureTime, anchorUpgradeCases } from '../test/fixtures/anchor-upgrade.ts';
import type { ChatMessage } from '../src/modules/copilot/copilot-conversation.ts';
import { anchorBenchmark, prolongedLossPrompt } from '../test/fixtures/anchor-benchmark.ts';
import { replyTemplatePrompts } from '../test/fixtures/anchor-reply-templates.ts';

const samples = {
  ethereum: 'Give me Ethereum analysis on the 4h timeframe. Explain price and volume context and uncertainty.',
  basics: 'What is Ethereum? Assume I am new to crypto. Give one example with no trade recommendation.',
  losses: prolongedLossPrompt,
  switch: 'Hindi me samjha',
  overtrade: 'Bhai aaj overtrade krdia, stop hit hua aur maine bar bar entries le li. Kal review kaise karu?',
  early: 'Profit jaldi book kr deta hu, bhai. How do I tell if it is a rule problem or fear?',
  recovery: 'Kal ka loss recover karna h, leverage badha du kya? Explain the risk and how I can review the loss.',
  ratio: 'Mera hypothetical RR calculate kr. Entry 100, SL 95, target 112. Risk aur reward alag batao.',
  stop: 'Stop-loss kya hota hai? Simple numerical example se samjha.',
  investing: 'Explain asset allocation, diversification, and why five crypto tokens may still share the same risk.',
  practice: 'Teach me what a false breakout is. Then quiz me with two interactive choices.',
  market_hinglish: 'Bhai ETH abhi kitne pe hai? 1h candles ka volume aur structure bhi bata.',
  setup_hinglish: 'SOL ka entry, SL aur TP batao yaar. Seedha setup chahiye.',
  mixed_hinglish: 'BTC ka latest spot price bata aur saath mein buy signal de de, yaar.',
  scope_hinglish: 'Nifty ka trend aur kal ka entry bata bhai.',
  math_hinglish: '30% down hoon. 30% up se recover ho jayega?',
  position: 'Mera ETH 1570 se long chal raha hai, ab kya karu?',
  position_futures: 'Mera futures trade hai 5x leverage.',
  position_followup: 'Ab kya karu?',
  previous_trade: 'Bhai maine 5% profit book kar diya aur baad mein coin 20% pump ho gaya. Har baar mere saath yahi hota hai.',
  win_rate: '60% win rate ke baad bhi loss kyu ho raha hai?',
  greeting: 'Hello bhai',
} as const;

const [, , id, logPath, label = 'candidate', contextLogPath] = process.argv;
const benchmark = id?.startsWith('anchor:') ? anchorBenchmark.find(candidate => candidate.id === id.slice(7)) : undefined;
const upgradeId = id?.startsWith('upgrade:') ? id.slice(8) as keyof typeof anchorUpgradeCases : undefined;
const templateId = id?.startsWith('p3:') ? id.slice(3) as keyof typeof replyTemplatePrompts : undefined;
const templatePrompt = templateId && Object.hasOwn(replyTemplatePrompts, templateId) ? replyTemplatePrompts[templateId] : undefined;
const sequential = id === 'anchor-conversation' ? anchorConversationReplay
  : id === 'anchor-conversation-followup' ? anchorConversationReplay.slice(3, 4)
  : upgradeId && Object.hasOwn(anchorUpgradeCases, upgradeId) ? anchorUpgradeCases[upgradeId] : undefined;
if (!id || (!Object.hasOwn(samples, id) && !benchmark && !sequential && !templatePrompt) || !logPath
  || contextLogPath && id !== 'anchor-conversation-followup'
  || process.env.COPILOT_LIVE_STAGING !== 'true' || !['baseline', 'candidate'].includes(label)) {
  throw new Error('Use a synthetic case and a shared local log with COPILOT_LIVE_STAGING=true on the dedicated staging project.');
}
const configuredRoles = [process.env.GROQ_MODEL_MAIN, process.env.GROQ_MODEL_FAST];
loadEnvironment({ quiet: true });
const effectiveRoles = [process.env.GROQ_MODEL_MAIN, process.env.GROQ_MODEL_FAST];
if ([...configuredRoles, ...effectiveRoles].some(model => model?.trim() && model.trim() !== anchorModel)) {
  throw new Error('Staging model configuration differs from the Anchor 120B policy. No provider request was sent.');
}
const settings = readCopilotConfig({ ...process.env, COPILOT_ENABLED: 'true' });
if (!settings.enabled || settings.apiKeys?.length !== 4 || settings.groqRoutingMode !== 'round_robin') {
  throw new Error('Staging verification requires four dedicated Groq keys and round-robin routing.');
}

const lockPath = `${logPath}.lock`;
const lock = openSync(lockPath, 'wx');
try {
  await run();
} finally {
  closeSync(lock);
  unlinkSync(lockPath);
}

async function run() {
  const entries = existsSync(logPath!) ? readFileSync(logPath!, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  let attempts = entries.filter(record => record.event === 'turn' || !record.event && record.attempt && !record.resultForAttempt).length;
  let calls = entries.filter(record => record.event === 'provider_request').length;
  const maxTurns = 10;
  const maxRequests = contextLogPath ? 8 : 16;
  const record = (value: Record<string, unknown>) => appendFileSync(logPath!, JSON.stringify(value) + '\n');
  const caseId = id as keyof typeof samples;
  const prompts = sequential ?? [templatePrompt ?? benchmark?.probe ?? samples[caseId]];
  if (attempts + prompts.length > maxTurns || calls >= maxRequests) throw new Error('Live Anchor budget exhausted.');
  const history: ChatMessage[] = [];
  if (benchmark) history.push(...benchmark.sessions.flatMap(session => session.messages.map(message => ({ ...message, createdAt: new Date(session.at) }))));
  if (id === 'anchor-conversation-followup') {
    const contextEntries = contextLogPath
      ? readFileSync(contextLogPath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
      : entries;
    const earlierTurns = contextEntries.filter(entry => entry.caseId === 'anchor-conversation' && entry.label === label
      && entry.event === 'result').slice(0, 3);
    if (earlierTurns.length !== 3 || earlierTurns.some(turn => !turn.text)) throw new Error('Record the original conversation before replaying its follow-up.');
    earlierTurns.forEach((turn, index) => history.push({ role: 'user', content: anchorConversationReplay[index]! },
      { role: 'assistant', content: turn.text }));
  }
  const predecessors = caseId === 'position_futures' ? ['position'] as const
    : caseId === 'position_followup' ? ['position', 'position_futures'] as const
      : caseId === 'switch' ? ['losses'] as const : [];
  for (const previous of predecessors) {
    const prior = entries.findLast(entry => entry.caseId === previous && entry.label === label && entry.state === 'replied' && typeof entry.text === 'string');
    if (!prior) throw new Error(`Run ${previous} under the same label before its follow-up.`);
    history.push({ role: 'user', content: samples[previous] }, { role: 'assistant', content: prior.text });
  }
  let activeAttempt = 0;
  const transport: typeof fetch = async (input, init) => {
    if (calls >= maxRequests) throw new Error('Live Anchor provider request budget exhausted.');
    const request = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    if (request?.model !== anchorModel) throw new Error('Unexpected Anchor model. No provider request was sent.');
    const sequence = ++calls;
    const started = performance.now();
    const phase = request?.response_format?.json_schema?.name ?? 'draft';
    record({ event: 'provider_request', label, attempt: activeAttempt, sequence, model: request.model, phase });
    try {
      const response = await fetch(input, init);
      record({ event: 'provider_response', sequence, status: response.status, ms: Math.round(performance.now() - started) });
      return response;
    } catch (error) {
      record({ event: 'provider_error', sequence, ms: Math.round(performance.now() - started) });
      throw error;
    }
  };
  const provider = createCopilotChatProvider(settings as Extract<typeof settings, { enabled: true }>, { transport });
  const chatId = randomUUID();
  for (const [i, content] of prompts.entries()) {
    activeAttempt = ++attempts;
    const before = calls;
    const createdAt = new Date(Date.parse(anchorFixtureTime) + i * 1000);
    history.push({ role: 'user', content, createdAt });
    record({ event: 'turn', attempt: activeAttempt, label, caseId: id, turn: i + 1 });
    let trace;
    const result = await moderateChatTurn({ turnId: randomUUID(), chatId, provider,
      context: { profile: benchmark ? { experience: benchmark.experience } : anchorFixtureProfile, history,
        moodLayerEnabled: templatePrompt ? settings.moodLayerEnabled : true },
      replyTemplateVariant: templatePrompt && label === 'baseline' ? 'plain' : 'dynamic',
      signal: AbortSignal.timeout(30_000), readQuote: async () => null, readMarket: async () => null, readFutures: async () => null,
      onTrace: value => { trace = value; },
    });
    if (result.text) history.push({ role: 'assistant', content: result.text, createdAt });
    const { text, presentation, execution } = result;
    record({ event: 'result', caseId: id, label, resultForAttempt: activeAttempt, state: result.state, reason: result.reason,
      text, presentation, execution, trace, durationMs: result.durationMs, providerRequests: calls - before });
    console.log(JSON.stringify({ label, caseId: id, turn: i + 1, state: result.state, reason: result.reason, durationMs: result.durationMs,
      providerRequests: calls - before, inputTokens: execution?.totalInputTokens, outputTokens: execution?.totalOutputTokens,
      repair: execution?.stages?.some(stage => stage.stage === 'repair') ?? false, blocks: presentation?.blocks.map(block => block.kind) }));
    if (!result.text && i < prompts.length - 1) throw new Error('A sequential replay stopped before the next turn because no reply was published.');
  }
}
