import { and, count, desc, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { activityEvents } from '../../db/schemas/activity-events.schema.ts';
import { copilotMessages } from '../../db/schemas/copilot-messages.schema.ts';
import { copilotReports } from '../../db/schemas/copilot-reports.schema.ts';
import { copilotTurns } from '../../db/schemas/copilot-turns.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { lockCreditAccount } from './copilot-credits.ts';
import { immediateChatNotice, missingChat } from './copilot-chat.service.ts';

const reportCutoff = sql`statement_timestamp() - interval '7 days'`;

export function submitReport(db: Database, userId: string, messageId: string) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    const [message] = await tx.select().from(copilotMessages).where(and(eq(copilotMessages.userId, userId),
      eq(copilotMessages.id, messageId), eq(copilotMessages.role, 'assistant')));
    if (!message || immediateChatNotice(message.content)) throw missingChat();
    const [recent] = await tx.select({ total: count() }).from(copilotReports).where(and(eq(copilotReports.userId, userId), gt(copilotReports.createdAt, reportCutoff)));
    if ((recent?.total ?? 0) >= 10) throw new AuthError(429, 'COPILOT_REPORT_LIMIT', 'You can report up to 10 replies per week.');
    await tx.insert(copilotReports).values({ userId, messageId, chatId: message.chatId }).onConflictDoNothing();
  });
}

export async function reviewOverview(db: Database) {
  const [reports, outcomes] = await Promise.all([
    db.select({ id: copilotReports.id, createdAt: copilotReports.createdAt }).from(copilotReports)
      .where(gt(copilotReports.createdAt, reportCutoff)).orderBy(desc(copilotReports.createdAt)).limit(50),
    db.select({ state: copilotTurns.state, count: count(), inputTokens: sql<number>`coalesce(sum(${copilotTurns.inputTokens}), 0)`.mapWith(Number),
      outputTokens: sql<number>`coalesce(sum(${copilotTurns.outputTokens}), 0)`.mapWith(Number) }).from(copilotTurns)
      .where(gt(copilotTurns.createdAt, reportCutoff)).groupBy(copilotTurns.state),
  ]);
  return { reports, outcomes };
}

export function openReport(db: Database, actorId: string, reportId: string) {
  return db.transaction(async tx => {
    const [record] = await tx.select({ text: sql<string>`left(${copilotMessages.content}, 1000)` })
      .from(copilotReports).innerJoin(copilotMessages, eq(copilotMessages.id, copilotReports.messageId))
      .where(and(eq(copilotReports.id, reportId), gt(copilotReports.createdAt, reportCutoff))).for('share');
    if (!record) throw missingChat();
    await tx.insert(activityEvents).values({ kind: 'COPILOT_REPORT_OPENED', actorUserId: actorId, details: { reportId } });
    return record;
  });
}
