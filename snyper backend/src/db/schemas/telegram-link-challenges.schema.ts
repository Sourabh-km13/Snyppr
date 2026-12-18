import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sessions } from './sessions.schema.ts';
import { users } from './users.schema.ts';

export const telegramLinkChallenges = pgTable('telegram_link_challenges', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull().references(() => sessions.id, { onDelete: 'cascade' }),
  botId: bigint('bot_id', { mode: 'number' }).notNull(),
  tokenDigest: text('token_digest').unique(),
  candidateChatId: bigint('candidate_chat_id', { mode: 'number' }),
  candidateAt: timestamp('candidate_at', { withTimezone: true }),
  codeMac: text('code_mac'),
  attempts: integer().default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, table => [
  uniqueIndex('telegram_link_challenges_owner_idx').on(table.userId),
  index('telegram_link_challenges_candidate_idx').on(table.botId, table.candidateChatId),
  index('telegram_link_challenges_expiry_idx').on(table.expiresAt),
  index('telegram_link_challenges_session_idx').on(table.sessionId),
  check('telegram_link_challenges_proof', sql`
    ${table.attempts} between 0 and 4 and ${table.expiresAt} > ${table.createdAt} and (
      (${table.tokenDigest} is not null and ${table.codeMac} is null and ${table.candidateChatId} is null and ${table.candidateAt} is null)
      or (${table.tokenDigest} is null and ${table.codeMac} is not null and ${table.candidateChatId} is not null and ${table.candidateAt} is not null)
    )
  `),
]);
