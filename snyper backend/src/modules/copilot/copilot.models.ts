import { AsyncLocalStorage } from 'node:async_hooks';
import type { StageUsage } from './copilot-chat.service.ts';
import { ChatGroq } from '@langchain/groq';
import type { BaseMessageLike } from '@langchain/core/messages';
import { z } from 'zod';
import { anchorModel, type EnabledCopilotConfig } from './copilot.config.ts';
import { createCopilotGroqPool, type CopilotGroqRotationEvent } from './copilot-groq-pool.ts';

const groqUsageShape = z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative() });
const normalizedUsageShape = z.object({ input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative() });

export type TokenUsage = { inputTokens: number; outputTokens: number };

export function extractTokenUsage(message: { usage_metadata?: unknown; response_metadata?: Record<string, unknown> }): TokenUsage | undefined {
  const metadata = message.response_metadata ?? {};
  const normalized = normalizedUsageShape.safeParse(message.usage_metadata ?? metadata.usage);
  if (normalized.success) return { inputTokens: normalized.data.input_tokens, outputTokens: normalized.data.output_tokens };
  const raw = groqUsageShape.safeParse(metadata.usage ?? (metadata.x_groq as { usage?: unknown } | undefined)?.usage);
  if (raw.success) return { inputTokens: raw.data.prompt_tokens, outputTokens: raw.data.completion_tokens };
  return undefined;
}

// One provider serves concurrent chats. Meter retries and key rotations in the calling stage.
const activeStage = new AsyncLocalStorage<StageUsage>();

export async function measureStage<T>(stage: string, model: string, report: ((entry: StageUsage) => void) | undefined, run: () => Promise<T>) {
  const start = performance.now();
  const entry: StageUsage = { stage, model, requests: 0 };
  try {
    return await activeStage.run(entry, run);
  } finally {
    entry.durationMs = Math.round(performance.now() - start);
    if (entry.inputTokens === undefined) entry.missingUsage = true;
    report?.(entry);
  }
}

export function recordUsage(usage?: TokenUsage) {
  const entry = activeStage.getStore();
  if (!entry) return;
  if (!usage) { entry.missingUsage = true; return; }
  entry.inputTokens = (entry.inputTokens ?? 0) + usage.inputTokens;
  entry.outputTokens = (entry.outputTokens ?? 0) + usage.outputTokens;
}

export function createCopilotModels(config: EnabledCopilotConfig, transport?: typeof fetch,
  options?: { onRotate?: (event: CopilotGroqRotationEvent) => void }) {
  const apiKeys = config.apiKeys?.length ? config.apiKeys : [config.apiKey];
  const pool = createCopilotGroqPool({
    apiKeys,
    keyIds: config.apiKeyIds,
    routingMode: config.groqRoutingMode,
    transport: (input, init) => {
      const entry = activeStage.getStore();
      if (entry) entry.requests = (entry.requests ?? 0) + 1;
      return (transport ?? fetch)(input, init);
    },
    onRotate: options?.onRotate,
  });
  const build = (role: 'main' | 'fast') => new ChatGroq({
      model: anchorModel,
      apiKey: apiKeys[0]!,
      fetch: pool.fetch,
      maxRetries: 0,
      maxTokens: role === 'main' ? 1_800 : 1_000,
      timeout: role === 'main' ? 12_000 : 6_000,
      reasoningEffort: 'low',
      temperature: 0,
  });
  return {
    main: build('main'),
    fast: build('fast'),
    pool,
  };
}

export function strictCopilotOutput<T extends Record<string, unknown>>(model: ChatGroq, schema: z.ZodType<T>, name: string) {
  const runner = model.withStructuredOutput(schema, { method: 'jsonSchema', name, includeRaw: true });
  return {
    async invoke(messages: BaseMessageLike[], { signal }: { signal: AbortSignal }): Promise<{ parsed: T; usage?: TokenUsage }> {
      const result = await runner.invoke(messages, { signal });
      const usage = extractTokenUsage(result.raw);
      recordUsage(usage);
      return { parsed: schema.parse(result.parsed), usage };
    },
  };
}
