import { foreignKey, index, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { copilotChats } from './copilot-chats.schema.ts';
import { copilotMessages } from './copilot-messages.schema.ts';

export const copilotReports = pgTable('copilot_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  chatId: uuid('chat_id').notNull(),
  messageId: uuid('message_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
  unique('copilot_report_message_unique').on(table.messageId),
  foreignKey({ name: 'copilot_reports_chat_owner_fk', columns: [table.userId, table.chatId],
    foreignColumns: [copilotChats.userId, copilotChats.id] }).onDelete('cascade'),
  foreignKey({ name: 'copilot_reports_message_fk', columns: [table.chatId, table.messageId],
    foreignColumns: [copilotMessages.chatId, copilotMessages.id] }).onDelete('cascade'),
  index('copilot_reports_created_idx').on(table.createdAt),
]);
