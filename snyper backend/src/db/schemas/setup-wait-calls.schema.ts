import { jsonb, pgTable, text } from 'drizzle-orm/pg-core';

export type WaitZone = { name: string; low: string; high: string; color: 'yellow' | 'purple' | 'green' | 'red' };
export type WaitDraft = { id: string; notes: string; summary: string; zones: WaitZone[] };
export type PublishedWait = WaitDraft & { publishedAt: string };

export const setupWaitCalls = pgTable('setup_wait_calls', {
  symbol: text().primaryKey(),
  draft: jsonb().$type<WaitDraft>(),
  published: jsonb().$type<PublishedWait>(),
});
