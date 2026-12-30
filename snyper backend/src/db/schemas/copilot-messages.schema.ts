import { foreignKey, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { ReplyPresentation } from '../../modules/copilot/copilot-reply.ts';
import { copilotChats } from './copilot-chats.schema.ts';

export const copilotMessageRole = pgEnum('copilot_message_role', ['user', 'assistant']);

export const copilotMessages = pgTable('copilot_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  chatId: uuid('chat_id').notNull(),
  sequence: integer('sequence').notNull(),
  role: copilotMessageRole('role').notNull(),
  content: text('content').notNull(),
  presentation: jsonb('presentation').$type<ReplyPresentation>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  foreignKey({ name: 'copilot_messages_chat_owner_fk', columns: [table.userId, table.chatId],
    foreignColumns: [copilotChats.userId, copilotChats.id] }).onDelete('cascade'),
  unique('copilot_messages_chat_sequence_unique').on(table.chatId, table.sequence),
  unique('copilot_messages_chat_id_unique').on(table.chatId, table.id),
]);
