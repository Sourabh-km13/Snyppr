import { and, asc, eq, gte } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { copilotJournal } from '../../db/schemas/copilot-habits.schema.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const habits: Record<typeof copilotJournal.$inferSelect.habit, string> = {
  followed_plan: 'Followed the plan', moved_stop: 'Moved a stop', chased_loss: 'Chased a loss',
  unplanned_add: 'Added without a plan', skipped_review: 'Skipped a review', paused: 'Paused',
};

export async function journalContext(db: Database, userId: string, text: string, now = Date.now()) {
  const rows = await db.select({ habit: copilotJournal.habit, market: copilotJournal.market, r: copilotJournal.riskMultiple })
    .from(copilotJournal).where(and(eq(copilotJournal.userId, userId), gte(copilotJournal.occurredAt, new Date(now - 604_800_000))))
    .orderBy(asc(copilotJournal.occurredAt), asc(copilotJournal.id));
  const blocks: ReplyBlock[] = [];
  if (!rows.length) return { guidance: 'There are no confirmed journal entries in the last seven days. Say so without assuming trade performance.', blocks };

  const behavior = Object.entries(habits).map(([habit, label]) => ({ label, count: rows.filter(row => row.habit === habit).length }));
  const measured = rows.filter(row => row.r !== null).map(row => Math.round(Number(row.r) * 1000));
  let sum = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const totals = measured.map((risk, index) => {
    sum += risk;
    peak = Math.max(peak, sum);
    maxDrawdown = Math.max(maxDrawdown, peak - sum);
    return { label: `#${index + 1}`, value: sum / 1000, drawdown: (sum - peak) / 1000 };
  });
  blocks.push({ kind: 'metrics', purpose: 'performance', title: '7-day journal review',
    description: 'Confirmed entries from the last 7 days. These figures cover journal records only.',
    metrics: [{ label: 'Recorded journal entries', value: String(rows.length) },
      ...behavior.filter(item => item.count).slice(0, 4).map(item => ({ label: item.label, value: String(item.count) })),
      ...(measured.length ? [{ label: 'Recorded net outcome', value: `${sum / 1000} R` }, { label: 'Largest recorded drawdown', value: `${maxDrawdown / 1000} R` }] : [])] });
  if (totals.length >= 2 && /\b(?:drawdown|performance|chart|trend|graph)\b/i.test(text)) {
    const drawdown = /\bdrawdown\b/i.test(text);
    const step = Math.ceil(totals.length / 13);
    const samples = totals.filter((_, index) => index % step === 0 || index === totals.length - 1);
    blocks.push({ kind: 'series', purpose: drawdown ? 'drawdown' : 'performance', title: drawdown ? 'Recorded drawdown (R)' : 'Cumulative recorded outcome (R)',
      unit: 'R', points: samples.map(item => ({ label: item.label, value: drawdown ? item.drawdown : item.value })) });
  }
  return { blocks, guidance: 'Use these confirmed personal journal observations. Distinguish them from account-wide performance and behavioral inferences. Values marked R are multiples of user-recorded risk. The app shows the exact totals. ' + JSON.stringify({
    confirmedEntries: rows.length, measuredOutcomes: measured.length, behavior, netRecordedR: sum / 1000, maxDrawdownR: maxDrawdown / 1000, latest: rows.at(-1),
  }) };
}
