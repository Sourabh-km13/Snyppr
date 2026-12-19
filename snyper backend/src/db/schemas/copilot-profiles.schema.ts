import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Answers } from '../../modules/copilot/copilot-onboarding.bank.ts';
import { users } from './users.schema.ts';

export const copilotNoteStatus = pgEnum('copilot_note_status', ['disabled', 'pending', 'ready', 'failed']);

export const copilotProfiles = pgTable('copilot_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  revision: uuid('revision').notNull().defaultRandom(),
  bankVersion: integer('bank_version').notNull(),
  consentVersion: integer('consent_version').notNull(),
  consentedAt: timestamp('consented_at', { withTimezone: true }).notNull(),
  answers: jsonb('answers').$type<Answers>().notNull(),
  noteConsent: boolean('note_consent').notNull().default(false),
  noteStatus: copilotNoteStatus('note_status').notNull().default('disabled'),
  noteObservations: jsonb('note_observations').$type<{ field: string; text: string }[]>(),
  noteLeaseId: uuid('note_lease_id'),
  noteDueAt: timestamp('note_due_at', { withTimezone: true }),
  noteAttempts: integer('note_attempts').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [index('copilot_profiles_note_due_idx').on(table.noteDueAt).where(sql`${table.noteStatus} = 'pending'`)]);
