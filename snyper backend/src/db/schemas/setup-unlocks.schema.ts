import { pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.schema.ts';
import { tradeSetups } from './trade-setups.schema.ts';

export const setupUnlocks = pgTable('setup_unlocks', {
  userId: uuid('user_id').notNull().references(() => users.id),
  setupId: uuid('setup_id').notNull().references(() => tradeSetups.id),
}, table => [primaryKey({ columns: [table.userId, table.setupId] })]);
