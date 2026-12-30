import { ChatGroq } from '@langchain/groq';
import type { EnabledCopilotConfig } from './copilot.config.ts';

export function createCopilotModels(config: EnabledCopilotConfig, transport?: typeof fetch) {
  const options = {
    apiKey: config.apiKey,
    fetch: transport,
    maxRetries: 0,
    reasoningEffort: 'low',
    temperature: 0,
  } as const;
  return {
    main: new ChatGroq({ ...options, model: config.mainModel, timeout: 8_000, maxTokens: 900 }),
    fast: new ChatGroq({ ...options, model: config.fastModel, timeout: 5_000, maxTokens: 1_000 }),
  };
}
