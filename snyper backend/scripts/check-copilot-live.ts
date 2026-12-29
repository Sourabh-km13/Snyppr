import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { config as loadEnvironment } from 'dotenv';
import { createCopilotChatProvider, moderateChatTurn } from '../src/modules/copilot/copilot-chat-engine.ts';
import { readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import type { ChatMessage } from '../src/modules/copilot/copilot-conversation.ts';

const samples = {
  ethereum: 'Give me Ethereum analysis on the 4h timeframe. Explain price and volume context and uncertainty.',
  basics: 'What is Ethereum? Assume I am new to crypto. Give one example with no trade recommendation.',
  losses: 'Mai 6 mahine se loss mey hu. Ab kaise pata chale ki problem strategy, execution ya sizing mein hai?',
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

const [, , id, logPath] = process.argv;
if (!id || !Object.hasOwn(samples, id) || !logPath || process.env.COPILOT_LIVE_STAGING !== 'true') {
  throw new Error('Pass a synthetic case and a run log path, with COPILOT_LIVE_STAGING=true for the dedicated non-production project.');
}
const caseId = id as keyof typeof samples;
const records = existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
const count = records.filter(record => record.attempt).length;
if (count >= 10) throw new Error('Live Co-pilot answer budget exhausted.');
loadEnvironment({ quiet: true });
const settings = readCopilotConfig({ ...process.env, COPILOT_ENABLED: 'true' });
if (!settings.enabled) throw new Error('Dedicated Co-pilot model not configured.');

const attempt = count + 1;
appendFileSync(logPath, JSON.stringify({ attempt, caseId, startedAt: new Date().toISOString() }) + '\n');
const history: ChatMessage[] = caseId === 'switch' ? [
  { role: 'user', content: samples.losses },
  { role: 'assistant', content: 'Chhe mahine ke losses ke baad apne rules, risk per trade aur execution ko alag review karna helpful hai.' },
] : [];
const predecessors = caseId === 'position_futures' ? ['position'] as const
  : caseId === 'position_followup' ? ['position', 'position_futures'] as const : [];
for (const previous of predecessors) {
  const record = records.findLast(entry => entry.caseId === previous && entry.state === 'replied' && typeof entry.text === 'string');
  if (!record) throw new Error(`Run the ${previous} case in this log before testing the follow-up.`);
  history.push({ role: 'user', content: samples[previous] }, { role: 'assistant', content: record.text });
}
history.push({ role: 'user', content: samples[caseId] });
const statuses: number[] = [];
const providerCalls: { model?: string; phase: string; status?: number; ms: number; errorCode?: string; inputTokens?: number; outputTokens?: number }[] = [];
const transport: typeof fetch = async (input, init) => {
  const request = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  const started = performance.now();
  const call = { model: request?.model, phase: request?.response_format?.json_schema?.name ?? 'draft' };
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    const failure = error as { name?: string; cause?: { code?: string } };
    providerCalls.push({ ...call, ms: Math.round(performance.now() - started), errorCode: failure.cause?.code ?? failure.name });
    throw error;
  }
  statuses.push(response.status);
  const body = !request?.stream || !response.ok ? await response.clone().json().catch(() => null) : null;
  providerCalls.push({ ...call, status: response.status, ms: Math.round(performance.now() - started), errorCode: body?.error?.code,
    inputTokens: body?.usage?.prompt_tokens, outputTokens: body?.usage?.completion_tokens });
  return response;
};
const provider = createCopilotChatProvider(settings, { transport, retryGeneration: false });
const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), provider, context: { profile: { experience: 'new' }, history },
  signal: AbortSignal.timeout(30_000) });
const generated = providerCalls.findLast(call => call.phase === 'draft' && call.status === 200);
if (generated) {
  generated.inputTokens = result.inputTokens;
  generated.outputTokens = result.outputTokens;
}
const record = { caseId, resultForAttempt: attempt, prompt: samples[caseId], ...result, providerStatuses: statuses, providerCalls };
appendFileSync(logPath, JSON.stringify(record) + '\n');
console.log(JSON.stringify(record));
