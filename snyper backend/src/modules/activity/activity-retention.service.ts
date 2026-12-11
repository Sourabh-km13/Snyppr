import type { Database } from '../../db/client.ts';
import { deleteOldActivity } from './activity.repository.ts';

export function activityCutoff(now: Date) {
  return new Date(now.getTime() - 90 * 24 * 60 * 60_000);
}

export async function purgeActivity(db: Database, now: Date) {
  await deleteOldActivity(db, activityCutoff(now));
}
