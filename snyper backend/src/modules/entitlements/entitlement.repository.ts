import { and, eq, or } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import { features } from '../../db/schemas/features.schema.ts';
import { planFeatures } from '../../db/schemas/plan-features.schema.ts';

export async function findFeatureAccess(db: Database | Transaction, userId: string, featureKey: string, allowAdminOverride = true) {
  const enabled = eq(planFeatures.enabled, true);
  const [access] = await db.select({ key: features.key }).from(users)
    .innerJoin(features, eq(features.key, featureKey))
    .leftJoin(subscriptions, effectiveSubscriptionJoin)
    .leftJoin(planFeatures, and(eq(planFeatures.planCode, effectivePlanCode), eq(planFeatures.featureKey, features.key)))
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE'),
      allowAdminOverride ? or(eq(users.roleCode, 'ADMIN'), enabled) : enabled));
  return access;
}

export async function sessionFeatureAccess(db: Database, plan: string, featureKey: string, adminOverride: boolean) {
  const [access] = await db.select({ key: features.key }).from(features)
    .leftJoin(planFeatures, and(eq(planFeatures.planCode, plan), eq(planFeatures.featureKey, features.key)))
    .where(and(eq(features.key, featureKey), adminOverride ? undefined : eq(planFeatures.enabled, true)));
  return access;
}
