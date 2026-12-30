import { index, jsonb, numeric, pgEnum, pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { SavedPreference } from '../../modules/copilot/copilot-reply.ts';
import { copilotProfiles } from './copilot-profiles.schema.ts';

export const habitTags = ['followed_plan', 'moved_stop', 'chased_loss', 'unplanned_add', 'skipped_review', 'paused'] as const;
export const habitTag = pgEnum('copilot_habit_tag', habitTags);
export const journalMarkets = ['spot', 'perps', 'options', 'memes', 'defi'] as const;
export const journalMarket = pgEnum('copilot_journal_market', journalMarkets);

export const copilotJournal = pgTable('copilot_journal', {
  userId: uuid('user_id').notNull().references(() => copilotProfiles.userId, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  habit: habitTag('habit').notNull(),
  market: journalMarket('market'),
  riskMultiple: numeric('risk_multiple', { precision: 8, scale: 3 }),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.userId, table.id] }),
  index('copilot_journal_owner_date_idx').on(table.userId, table.occurredAt),
]);

export const copilotLearning = pgTable('copilot_learning', {
  userId: uuid('user_id').primaryKey().references(() => copilotProfiles.userId, { onDelete: 'cascade' }),
  focus: habitTag('focus'),
  preferences: jsonb('preferences').$type<SavedPreference[]>(),
  consentedAt: timestamp('consented_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
