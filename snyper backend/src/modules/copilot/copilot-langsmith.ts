import { createHmac, randomUUID } from 'node:crypto';
import type { CopilotTurnTrace } from './copilot-chat-engine.ts';
import type { ModeratedOutcome } from './copilot-chat.service.ts';
import { anchorModel, type EnabledCopilotConfig } from './copilot.config.ts';

// Manual runs keep model messages, financial inputs, review prose and LangGraph checkpoints local.
export async function sendCopilotTrace(config: NonNullable<EnabledCopilotConfig['langsmith']>, chatId: string,
  trace: CopilotTurnTrace, result: ModeratedOutcome, started: Date, transport = fetch) {
  if (result.state === 'care' || result.state === 'stopped' || trace.safety === 'immediate_danger') return;
  const id = randomUUID();
  const thread = createHmac('sha256', config.key).update(chatId).digest('hex');
  const metrics = result.execution;
  const stages = metrics?.stages?.map(({ stage, requests, inputTokens, outputTokens, durationMs, missingUsage }) =>
    ({ stage, requests, inputTokens, outputTokens, durationMs, missingUsage })) ?? [];
  const metadata = { thread_id: thread, route: trace.route, model: anchorModel, state: result.state,
    repaired: stages.some(s => s.stage === 'repair'), fallback: Boolean(metrics?.fallbackUsed),
    rejected: Boolean(metrics?.outputReview), incomplete_usage: Boolean(metrics?.incompleteUsage) };
  const headers = { 'content-type': 'application/json', 'x-api-key': config.key,
    ...(config.workspace ? { 'x-tenant-id': config.workspace } : {}) };
  const signal = AbortSignal.timeout(3500);
  const end = new Date();
  const url = 'https://api.smith.langchain.com/runs';
  const write = async (method: 'POST' | 'PATCH', body: object) => {
    const response = await transport(method === 'POST' ? url : url + '/' + id,
      { method, headers, signal, redirect: 'error', body: JSON.stringify(body) });
    await response.body?.cancel();
    if (!response.ok) throw new Error('LangSmith rejected trace (' + response.status + ')');
  };
  await write('POST', { id, session_name: config.project, name: 'Anchor turn', run_type: 'chain',
    start_time: started.toISOString(), inputs: { history_count: trace.context.historyCount }, extra: { metadata } });
  await write('PATCH', { end_time: end.toISOString(), outputs: { state: result.state, stages,
    input_tokens: metrics?.totalInputTokens ?? result.inputTokens ?? 0,
    output_tokens: metrics?.totalOutputTokens ?? result.outputTokens ?? 0,
    requests: metrics?.providerRequests ?? 0, tools: trace.tools, components: trace.blocks,
    first_token_ms: result.firstTokenMs, duration_ms: result.durationMs },
    ...(result.state === 'failed' ? { error: 'Turn failed' } : {}) });
}
