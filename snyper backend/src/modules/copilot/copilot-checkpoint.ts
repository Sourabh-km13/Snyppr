import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import type { Pool } from 'pg';

export function createCopilotCheckpointer(pool: Pool) {
  return new PostgresSaver(pool, undefined, { schema: 'copilot_checkpoints' });
}
