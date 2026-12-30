import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { copilotJournal, copilotLearning, type habitTags, type journalMarkets } from '../../db/schemas/copilot-habits.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { needsOnboarding, currentCopilotProfile } from './copilot-chat.service.ts';
import { lockCreditAccount } from './copilot-credits.ts';
import type { MemoryChange, PreferenceField, SavedPreference } from './copilot-reply.ts';

type Habit = typeof habitTags[number];
type Market = typeof journalMarkets[number];
const now = sql`statement_timestamp()`;
const positive = new Set<Habit>(['followed_plan', 'paused']);

export async function listHabits(db: Database, userId: string) {
  const entries = await db.select({ id: copilotJournal.id, habit: copilotJournal.habit, occurredAt: copilotJournal.occurredAt,
    market: copilotJournal.market, riskMultiple: copilotJournal.riskMultiple })
    .from(copilotJournal).where(eq(copilotJournal.userId, userId)).orderBy(desc(copilotJournal.occurredAt), asc(copilotJournal.id)).limit(50);
  const aggregate = await db.select({ habit: copilotJournal.habit, count: sql<number>`count(*)::int` }).from(copilotJournal)
    .where(and(eq(copilotJournal.userId, userId), gt(copilotJournal.occurredAt, sql`${now} - interval '7 days'`))).groupBy(copilotJournal.habit);
  const total = aggregate.reduce((sum, item) => sum + item.count, 0);
  const positiveCount = aggregate.reduce((sum, item) => positive.has(item.habit) ? sum + item.count : sum, 0);
  const chronological = new Set(entries.map(entry => entry.occurredAt.toISOString().slice(0, 10)));
  const day = new Date();
  if (!chronological.has(day.toISOString().slice(0, 10))) day.setUTCDate(day.getUTCDate() - 1);
  let streak = 0;
  while (chronological.has(day.toISOString().slice(0, 10))) { streak++; day.setUTCDate(day.getUTCDate() - 1); }
  return { entries, aggregate, total, positiveCount, score: total ? Math.round(positiveCount * 100 / total) : null, streak };
}

export async function recordHabit(db: Database, userId: string, input: { requestKey: string; habit: Habit; market?: Market; riskMultiple?: number }) {
  const { requestKey, habit } = input;
  const market = input.market ?? null;
  const riskMultiple = input.riskMultiple?.toFixed(3) ?? null;
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    const ownEntry = and(eq(copilotJournal.userId, userId), eq(copilotJournal.id, requestKey));
    const [prior] = await tx.select().from(copilotJournal).where(ownEntry);
    if (prior) {
      if (prior.habit !== habit || prior.market !== market || prior.riskMultiple !== riskMultiple) {
        throw new AuthError(409, 'COPILOT_JOURNAL_CONFLICT', 'This journal request has already been used.');
      }
      return prior;
    }
    const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(copilotJournal)
      .where(and(eq(copilotJournal.userId, userId), gt(copilotJournal.occurredAt, sql`${now} - interval '24 hours'`)));
    if ((count?.total ?? 0) >= 20) throw new AuthError(429, 'COPILOT_JOURNAL_LIMIT', 'You can save up to 20 journal entries in 24 hours.');
    const [entry] = await tx.insert(copilotJournal).values({ userId, id: requestKey, habit, market, riskMultiple }).returning();
    return entry;
  });
}

export async function getLearning(db: Database, userId: string) {
  const [settings] = await db.select({ focus: copilotLearning.focus, consentedAt: copilotLearning.consentedAt,
    updatedAt: copilotLearning.updatedAt, preferences: copilotLearning.preferences }).from(copilotLearning).where(eq(copilotLearning.userId, userId));
  return settings ? { ...settings, preferences: settings.preferences ?? [], provenance: 'user_confirmed' as const } : null;
}

export async function editPreference(db: Database, userId: string, field: PreferenceField, change?: MemoryChange) {
  await db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    const [prior] = await tx.select({ preferences: copilotLearning.preferences }).from(copilotLearning).where(eq(copilotLearning.userId, userId));
    if (!prior && !change) return;
    const next = (prior?.preferences ?? []).filter(item => item.field !== field);
    if (change) {
      const item: SavedPreference = { ...change, updatedAt: new Date().toISOString(), provenance: 'user_confirmed' };
      next.push(item);
    }
    await tx.insert(copilotLearning).values({ userId, preferences: next }).onConflictDoUpdate({
      target: copilotLearning.userId, set: { preferences: next, updatedAt: now },
    });
  });
}

export async function clearJournal(db: Database, userId: string) {
  await db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    await tx.delete(copilotJournal).where(eq(copilotJournal.userId, userId));
  });
}

export async function updateLearning(db: Database, userId: string, focus: Habit | null, accept: boolean) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    if (!accept) {
      await tx.delete(copilotLearning).where(eq(copilotLearning.userId, userId));
      return;
    }
    await tx.insert(copilotLearning).values({ userId, focus }).onConflictDoUpdate({
      target: copilotLearning.userId, set: { focus, updatedAt: now },
    });
  });
}
