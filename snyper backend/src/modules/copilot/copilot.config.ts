export const copilotFeature = 'ai_copilot';

export type EnabledCopilotConfig = {
  enabled: true;
  apiKey: string;
  mainModel: string;
  fastModel: string;
  paidPlanCodes: ReadonlySet<string>;
  monthlyPaidCredits: number;
  profileNotesEnabled: boolean;
  chatEnabled: boolean;
  conversationTurns: number;
  conversationTokens: number;
  dailyTurns: number;
  learningEnabled: boolean;
  compactionTokens: number;
};

function flag(value: string | undefined, name: string) {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new Error(`${name} must be true or false`);
}

function positiveInteger(value: string | undefined, fallback: number, key: string, maximum: number) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${key} must be an integer between 1 and ${maximum}`);
  }
  return parsed;
}

export function readCopilotConfig(env: NodeJS.ProcessEnv): EnabledCopilotConfig | { enabled: false } {
  if (env.COPILOT_ENABLED === undefined || env.COPILOT_ENABLED === 'false') return { enabled: false };
  if (env.COPILOT_ENABLED !== 'true') throw new Error('COPILOT_ENABLED must be true or false');

  const apiKey = env.GROQ_COPILOT_API_KEY?.trim();
  const mainModel = env.GROQ_MODEL_MAIN?.trim();
  const fastModel = env.GROQ_MODEL_FAST?.trim();
  if (!apiKey || !mainModel || !fastModel) {
    throw new Error('Enabled Co-pilot requires GROQ_COPILOT_API_KEY, GROQ_MODEL_MAIN and GROQ_MODEL_FAST');
  }

  const credits = env.COPILOT_MONTHLY_PAID_CREDITS?.trim() ?? '1000';
  const monthlyPaidCredits = Number(credits);
  if (!/^\d+$/.test(credits) || monthlyPaidCredits > 2_147_483_647) {
    throw new Error('COPILOT_MONTHLY_PAID_CREDITS must be a nonnegative PostgreSQL integer');
  }

  const paidPlanCodes = new Set((env.COPILOT_PAID_PLAN_CODES ?? 'STANDARD,PREMIUM').split(',').map(code => code.trim()));
  if ([...paidPlanCodes].some(code => code === 'FREE' || !/^[A-Z][A-Z0-9_]*$/.test(code))) {
    throw new Error('COPILOT_PAID_PLAN_CODES must list paid plan codes');
  }

  return { enabled: true, apiKey, mainModel, fastModel, paidPlanCodes, monthlyPaidCredits,
    profileNotesEnabled: flag(env.COPILOT_PROFILE_NOTES_ENABLED, 'COPILOT_PROFILE_NOTES_ENABLED'),
    chatEnabled: flag(env.COPILOT_CHAT_ENABLED, 'COPILOT_CHAT_ENABLED'),
    conversationTurns: positiveInteger(env.COPILOT_MAX_TURNS, 30, 'COPILOT_MAX_TURNS', 60),
    conversationTokens: positiveInteger(env.COPILOT_MAX_CHAT_TOKENS, 150_000, 'COPILOT_MAX_CHAT_TOKENS', 1_000_000),
    compactionTokens: positiveInteger(env.COPILOT_COMPACTION_TOKENS, 7_200, 'COPILOT_COMPACTION_TOKENS', 24_000),
    dailyTurns: positiveInteger(env.COPILOT_MAX_DAILY_TURNS, 60, 'COPILOT_MAX_DAILY_TURNS', 1_000),
    learningEnabled: flag(env.COPILOT_LEARNING_ENABLED, 'COPILOT_LEARNING_ENABLED') };
}
