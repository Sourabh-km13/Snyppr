export const copilotFeature = 'ai_copilot';
export const anchorModel = 'openai/gpt-oss-120b';

export type CopilotGroqRoutingMode = 'round_robin' | 'failover';

export type EnabledCopilotConfig = {
  enabled: true;
  apiKey: string;
  apiKeys?: readonly string[];
  apiKeyIds?: readonly string[];
  groqRoutingMode?: CopilotGroqRoutingMode;
  mainModel: string;
  fastModel: string;
  paidPlanCodes: ReadonlySet<string>;
  monthlyPaidCredits: number;
  profileNotesEnabled: boolean;
  chatEnabled: boolean;
  conversationTurns: number;
  conversationTokens: number;
  dailyTurns: number;
  compactionTokens: number;
  moodLayerEnabled: boolean;
  workerConcurrency: number;
  langsmith?: { key: string; project: string; workspace?: string };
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

function groqRoutingMode(value: string | undefined): CopilotGroqRoutingMode {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'round_robin') return 'round_robin';
  if (trimmed === 'failover') return 'failover';
  throw new Error('COPILOT_GROQ_ROUTING_MODE must be round_robin or failover');
}

export function readCopilotApiKeys(env: NodeJS.ProcessEnv): { apiKeys: string[]; apiKeyIds: string[] } {
  const seen = new Set<string>();
  const apiKeys: string[] = [];
  const apiKeyIds: string[] = [];
  const candidates = [
    'GROQ_COPILOT_API_KEY_1',
    'GROQ_COPILOT_API_KEY_2',
    'GROQ_COPILOT_API_KEY_3',
    'GROQ_COPILOT_API_KEY_4',
    'GROQ_COPILOT_API_KEY',
  ];
  for (const name of candidates) {
    const value = env[name]?.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    apiKeys.push(value);
    apiKeyIds.push(name);
  }
  return { apiKeys, apiKeyIds };
}

export function readCopilotConfig(env: NodeJS.ProcessEnv): EnabledCopilotConfig | { enabled: false } {
  if (env.COPILOT_ENABLED === undefined || env.COPILOT_ENABLED === 'false') return { enabled: false };
  if (env.COPILOT_ENABLED !== 'true') throw new Error('COPILOT_ENABLED must be true or false');

  const { apiKeys, apiKeyIds } = readCopilotApiKeys(env);
  const apiKey = apiKeys[0];
  if (!apiKey) {
    throw new Error('Enabled Co-pilot requires GROQ_COPILOT_API_KEY_1..4 (or GROQ_COPILOT_API_KEY)');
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

  const key = env.COPILOT_LANGSMITH_API_KEY?.trim();
  const workspace = env.COPILOT_LANGSMITH_WORKSPACE_ID?.trim();
  const project = env.COPILOT_LANGSMITH_PROJECT?.trim() || 'snyppr-copilot-dev';
  return { enabled: true, ...(key ? { langsmith: { key, project, workspace } } : {}), apiKey, apiKeys, apiKeyIds, groqRoutingMode: groqRoutingMode(env.COPILOT_GROQ_ROUTING_MODE),
    mainModel: anchorModel, fastModel: anchorModel, paidPlanCodes, monthlyPaidCredits,
    profileNotesEnabled: flag(env.COPILOT_PROFILE_NOTES_ENABLED, 'COPILOT_PROFILE_NOTES_ENABLED'),
    chatEnabled: flag(env.COPILOT_CHAT_ENABLED, 'COPILOT_CHAT_ENABLED'),
    conversationTurns: positiveInteger(env.COPILOT_MAX_TURNS, 30, 'COPILOT_MAX_TURNS', 250),
    conversationTokens: positiveInteger(env.COPILOT_MAX_CHAT_TOKENS, 150_000, 'COPILOT_MAX_CHAT_TOKENS', 1_000_000),
    compactionTokens: positiveInteger(env.COPILOT_COMPACTION_TOKENS, 7_200, 'COPILOT_COMPACTION_TOKENS', 24_000),
    dailyTurns: positiveInteger(env.COPILOT_MAX_DAILY_TURNS, 60, 'COPILOT_MAX_DAILY_TURNS', 1_000),
    moodLayerEnabled: flag(env.COPILOT_MOOD_LAYER_ENABLED, 'COPILOT_MOOD_LAYER_ENABLED'),
    workerConcurrency: positiveInteger(env.COPILOT_WORKER_CONCURRENCY, 1, 'COPILOT_WORKER_CONCURRENCY', 8) };
}
