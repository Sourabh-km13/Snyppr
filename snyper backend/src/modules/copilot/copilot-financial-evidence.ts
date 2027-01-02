import type { ChatMessage } from './copilot-conversation.ts';

const modeled = /\b(?:hypothetical|paper|practice|simulated|demo|pretend|imagine|suppose|maan lo|man lo)\b|काल्पनिक|पेपर|मान लो/iu;
const conditional = /\b(?:if|would|could|maybe|agar|shayad)\b|अगर|यदि|शायद/iu;
const planned = /\b(?:proposed|plan to (?:open|enter|buy|sell)|(?:haven’t|haven't|have not) (?:entered|bought|opened)|abhi (?:buy|entry) nahi)\b|अभी (?:खरीदा|एंट्री ली) नहीं/iu;

export function financialStatementKind(text: string) {
  if (modeled.test(text)) return 'modeled';
  if (planned.test(text)) return 'planned';
  if (conditional.test(text)) return 'conditional';
  return 'reported';
}

export class FinancialHistoryUnavailable extends Error {
  constructor(cause: unknown) {
    super('Owned financial history could not be read', { cause });
  }
}

// The archive reader is scoped to this chat and ends at the current submission.
// Assistant replies and summaries cannot establish a trade, fill or account fact.
export function userFinancialMessages(history: ChatMessage[]) {
  return history.filter(message => message.role === 'user');
}

export async function priorFinancialMessages(history: ChatMessage[], readHistory?: () => Promise<ChatMessage[]>) {
  return userFinancialMessages(readHistory ? await readHistory() : history).slice(0, -1);
}
