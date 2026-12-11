import { lte } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { activityEvents } from '../../db/schemas/activity-events.schema.ts';

export async function recordActivity(tx: Transaction, event: typeof activityEvents.$inferInsert) {
  await tx.insert(activityEvents).values(event);
}

export async function deleteOldActivity(db: Database, cutoff: Date) {
  await db.delete(activityEvents).where(lte(activityEvents.occurredAt, cutoff));
}
