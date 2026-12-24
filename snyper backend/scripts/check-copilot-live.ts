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
} as const;

const [, , id, logPath] = process.argv;
if (!id || !Object.hasOwn(samples, id) || !logPath || process.env.COPILOT_LIVE_STAGING !== 'true') {
  throw new Error('Pass a synthetic case and a run log path, with COPILOT_LIVE_STAGING=true for the dedicated non-production project.');
}
const caseId = id as keyof typeof samples;
const count = existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(line => line && JSON.parse(line).attempt).length : 0;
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
history.push({ role: 'user', content: samples[caseId] });
const statuses: number[] = [];
const transport: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  statuses.push(response.status);
  return response;
};
const provider = createCopilotChatProvider(settings, { transport, retryGeneration: false });
const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), provider, context: { profile: { experience: 'new' }, history },
  signal: AbortSignal.timeout(30_000) });
const record = { caseId, resultForAttempt: attempt, prompt: samples[caseId], ...result, providerStatuses: statuses };
appendFileSync(logPath, JSON.stringify(record) + '\n');
console.log(JSON.stringify(record));
