import { pgTable, text } from 'drizzle-orm/pg-core';

export const features = pgTable('features', {
  key: text('key').primaryKey(),
});
