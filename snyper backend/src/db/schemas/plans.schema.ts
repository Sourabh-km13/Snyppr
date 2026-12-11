import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

export const plans = pgTable('plans', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
});
