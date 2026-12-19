import type { Database } from '../../db/client.ts';
import { claimCopilotJob, completeCopilotJob, type ClaimedCopilotJob } from './copilot.repository.ts';

// No worker is scheduled until an actual chat processor is connected. The handler must observe the signal and fence its writes.
export async function runNextCopilotJob(db: Database, processJob: (job: ClaimedCopilotJob, signal: AbortSignal) => Promise<void>) {
  const job = await claimCopilotJob(db);
  if (!job) return 'IDLE';
  const signal = AbortSignal.timeout(30_000);
  try {
    await processJob(job, signal);
    signal.throwIfAborted();
  } catch {
    return await completeCopilotJob(db, job, 'FAILED') ? 'FAILED' : 'LEASE_LOST';
  }
  return await completeCopilotJob(db, job, 'SUCCEEDED') ? 'SUCCEEDED' : 'LEASE_LOST';
}
