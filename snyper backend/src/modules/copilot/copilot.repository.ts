import { and, eq, gt, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotJobs } from '../../db/schemas/copilot-jobs.schema.ts';

const now = sql`statement_timestamp()`;
const leaseSeconds = 45;

export async function findOwnedCopilotChat(db: Database, userId: string, chatId: string) {
  const [chat] = await db.select().from(copilotChats)
    .where(and(eq(copilotChats.userId, userId), eq(copilotChats.id, chatId)));
  return chat;
}

export function claimCopilotJob(db: Database) {
  return db.transaction(async tx => {
    const [job] = await tx.select({ id: copilotJobs.id }).from(copilotJobs)
      .where(or(
        and(eq(copilotJobs.state, 'QUEUED'), lte(copilotJobs.availableAt, now)),
        and(eq(copilotJobs.state, 'RUNNING'), lte(copilotJobs.leaseExpiresAt, now)),
      ))
      .orderBy(copilotJobs.availableAt, copilotJobs.id).limit(1).for('update', { skipLocked: true });
    if (!job) return undefined;
    const [claimed] = await tx.update(copilotJobs).set({
      state: 'RUNNING', leaseEpoch: sql`${copilotJobs.leaseEpoch} + 1`,
      leaseExpiresAt: sql`${now} + ${leaseSeconds} * interval '1 second'`,
    }).where(eq(copilotJobs.id, job.id)).returning({
      id: copilotJobs.id, userId: copilotJobs.userId, chatId: copilotJobs.chatId, leaseEpoch: copilotJobs.leaseEpoch,
    });
    return claimed;
  });
}

export type ClaimedCopilotJob = NonNullable<Awaited<ReturnType<typeof claimCopilotJob>>>;

export async function completeCopilotJob(db: Database, job: ClaimedCopilotJob, state: 'SUCCEEDED' | 'FAILED') {
  const [updated] = await db.update(copilotJobs).set({ state, leaseExpiresAt: null, completedAt: now })
    .where(and(eq(copilotJobs.id, job.id), eq(copilotJobs.leaseEpoch, job.leaseEpoch),
      eq(copilotJobs.state, 'RUNNING'), gt(copilotJobs.leaseExpiresAt, now)))
    .returning({ id: copilotJobs.id });
  return updated !== undefined;
}
