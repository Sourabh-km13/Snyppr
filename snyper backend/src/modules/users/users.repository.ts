import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';

export async function findActiveAccount(db: Database, userId: string) {
  const [account] = await db.select({
    id: users.id, email: users.email, fullName: users.fullName, phone: users.phone,
    role: users.roleCode, plan: effectivePlanCode,
  }).from(users).leftJoin(subscriptions, effectiveSubscriptionJoin)
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE')));
  return account;
}
