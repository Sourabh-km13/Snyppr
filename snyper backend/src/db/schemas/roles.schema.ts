import { pgTable, text } from 'drizzle-orm/pg-core';

export const roles = pgTable('roles', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
});
