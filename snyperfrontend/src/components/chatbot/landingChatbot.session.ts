import { z } from 'zod';
import { CHATBOT_ACCOUNT_GUIDANCE, CHATBOT_CLARIFICATIONS, CHATBOT_KNOWLEDGE, CHATBOT_UNSUPPORTED, type ChatbotIntentId } from './landingChatbot.knowledge.ts';
import { CHATBOT_INPUT_LIMIT, type ChatbotMatch } from './landingChatbot.matcher.ts';

export const CHATBOT_SESSION_KEY = 'snyperr:landing-chat:v1';
export const MAX_CHAT_TURNS = 20;

const intent = z.enum(Object.keys(CHATBOT_KNOWLEDGE) as ChatbotIntentId[]);
const turn = z.object({
  id: z.number().int().positive(),
  prompt: z.string().max(CHATBOT_INPUT_LIMIT).nullable(),
  match: z.object({
    omitVisitorMessage: z.boolean(),
    intents: z.array(intent).max(2).optional(),
    declines: z.array(z.object({
      reason: z.enum(Object.keys(CHATBOT_UNSUPPORTED) as (keyof typeof CHATBOT_UNSUPPORTED)[]),
      selfService: z.enum(Object.keys(CHATBOT_ACCOUNT_GUIDANCE) as (keyof typeof CHATBOT_ACCOUNT_GUIDANCE)[]).optional(),
    })).optional(),
    clarification: z.object({
      prompt: z.enum(Object.keys(CHATBOT_CLARIFICATIONS) as (keyof typeof CHATBOT_CLARIFICATIONS)[]),
      options: z.array(intent).max(3).optional(),
    }).optional(),
    resetCodeConfirmed: z.boolean().optional(),
    context: z.object({
      topic: intent.optional(),
      choices: z.array(intent).max(3).optional(),
      acknowledged: z.boolean().optional(),
    }),
  }),
});

const savedSession = z.object({
  identity: z.string(),
  open: z.boolean(),
  turns: z.array(turn).max(MAX_CHAT_TURNS),
});

export interface ChatTurn {
  id: number;
  prompt: string | null;
  match: ChatbotMatch;
}

export interface ChatSession {
  identity: string;
  open: boolean;
  turns: ChatTurn[];
}

let memorySession: ChatSession | undefined;

function readSession(): ChatSession | undefined {
  if (memorySession) return memorySession;
  try {
    const stored = sessionStorage.getItem(CHATBOT_SESSION_KEY);
    if (!stored) return;
    const result = savedSession.safeParse(JSON.parse(stored));
    if (result.success) return result.data;
  } catch {
    // A browser can block session storage, or it can contain invalid JSON.
  }
}

export function discardOtherChatIdentity(identity: string) {
  const saved = readSession();
  if (!saved || saved.identity === identity) return;
  memorySession = undefined;
  try {
    sessionStorage.removeItem(CHATBOT_SESSION_KEY);
  } catch {
    // The in-memory session has already been cleared.
  }
}

export function loadChatSession(identity: string): ChatSession {
  const saved = readSession();
  return saved?.identity === identity ? saved : { identity, open: false, turns: [] };
}

export function saveChatSession(session: ChatSession) {
  memorySession = session;
  try {
    sessionStorage.setItem(CHATBOT_SESSION_KEY, JSON.stringify(session));
  } catch {
    // The conversation is still available while this page context is running.
  }
}
