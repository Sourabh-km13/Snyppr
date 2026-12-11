import { boolean, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { plans } from './plans.schema.ts';
import { features } from './features.schema.ts';

export const planFeatures = pgTable('plan_features', {
  planCode: text('plan_code').notNull().references(() => plans.code),
  featureKey: text('feature_key').notNull().references(() => features.key),
  enabled: boolean('enabled').notNull(),
}, (table) => [
  primaryKey({ columns: [table.planCode, table.featureKey] }),
]);
