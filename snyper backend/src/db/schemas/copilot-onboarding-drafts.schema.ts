import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Answers } from '../../modules/copilot/copilot-onboarding.bank.ts';
import { users } from './users.schema.ts';

export const copilotOnboardingDrafts = pgTable('copilot_onboarding_drafts', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  revision: uuid('revision').notNull().defaultRandom(),
  bankVersion: integer('bank_version').notNull(),
  consentVersion: integer('consent_version').notNull(),
  consentedAt: timestamp('consented_at', { withTimezone: true }).notNull().defaultNow(),
  answers: jsonb('answers').$type<Answers>().notNull(),
  step: text('step').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [index('copilot_onboarding_drafts_updated_idx').on(table.updatedAt)]);
