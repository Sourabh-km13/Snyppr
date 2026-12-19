import { randomUUID } from 'node:crypto';
import { and, eq, lte, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { copilotProfiles } from '../../db/schemas/copilot-profiles.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import type { EnabledCopilotConfig } from './copilot.config.ts';
import { createCopilotModels } from './copilot.models.ts';
import { sections, type Answers } from './copilot-onboarding.bank.ts';
import { deleteExpiredCopilotDrafts } from './copilot-onboarding.service.ts';

const noteFields = ['experience', 'stops', 'journal', 'plan', 'goal', 'coachStyle'] as const;
const noteSchema = z.strictObject({ fields: z.array(z.enum(noteFields)).min(1).max(3) });
const now = sql`statement_timestamp()`;

export function profileNoteFacts(answers: Answers) {
  return noteFields.flatMap(field => {
    const question = sections.flatMap(section => section.questions).find(question => question.id === field);
    if (!question || question.kind === 'text') return [];
    const option = question.options.find(option => option.value === answers[field]);
    return option ? [{ field, text: `${question.label} ${option.label}.` }] : [];
  });
}

export async function buildProfileNote(answers: Answers, select: (facts: ReturnType<typeof profileNoteFacts>) => Promise<unknown>) {
  const facts = profileNoteFacts(answers);
  const result = noteSchema.safeParse(await select(facts));
  if (!result.success) throw new Error('Invalid Co-pilot note selection');
  const approved = new Map(facts.map(fact => [fact.field, fact]));
  return [...new Set(result.data.fields)].map(field => {
    const fact = approved.get(field);
    if (!fact) throw new Error('Unsupported Co-pilot note field');
    return fact;
  });
}

export async function processProfileNote(db: Database, select: Parameters<typeof buildProfileNote>[1]) {
  const claimed = await db.transaction(async tx => {
    const [candidate] = await tx.select({ userId: copilotProfiles.userId, revision: copilotProfiles.revision,
      answers: copilotProfiles.answers, attempts: copilotProfiles.noteAttempts }).from(copilotProfiles)
      .innerJoin(users, eq(users.id, copilotProfiles.userId))
      .where(and(eq(copilotProfiles.noteStatus, 'pending'), eq(copilotProfiles.noteConsent, true), eq(users.status, 'ACTIVE'),
        lte(copilotProfiles.noteDueAt, now)))
      .orderBy(copilotProfiles.noteDueAt).limit(1).for('update', { of: copilotProfiles, skipLocked: true });
    if (!candidate) return undefined;
    if (candidate.attempts >= 2) {
      await tx.update(copilotProfiles).set({ noteStatus: 'failed', noteLeaseId: null, noteDueAt: null })
        .where(eq(copilotProfiles.userId, candidate.userId));
      return undefined;
    }
    const lease = randomUUID();
    await tx.update(copilotProfiles).set({ noteLeaseId: lease, noteAttempts: candidate.attempts + 1,
      noteDueAt: sql`${now} + interval '45 seconds'` }).where(eq(copilotProfiles.userId, candidate.userId));
    return { ...candidate, lease };
  });
  if (!claimed) return;

  const where = and(eq(copilotProfiles.userId, claimed.userId), eq(copilotProfiles.revision, claimed.revision),
    eq(copilotProfiles.noteLeaseId, claimed.lease), eq(copilotProfiles.noteConsent, true));
  let noteObservations: Awaited<ReturnType<typeof buildProfileNote>>;
  try {
    noteObservations = await buildProfileNote(claimed.answers, select);
  } catch {
    const retry = claimed.attempts === 0;
    await db.update(copilotProfiles).set({ noteLeaseId: null, noteStatus: retry ? 'pending' : 'failed',
      noteDueAt: retry ? sql`${now} + interval '30 seconds'` : null }).where(where);
    return;
  }
  await db.update(copilotProfiles).set({ noteStatus: 'ready', noteLeaseId: null, noteDueAt: null, noteObservations }).where(where);
}

export function startCopilotOnboardingMaintenance(db: Database, config: EnabledCopilotConfig, logger: Logger) {
  const model = config.profileNotesEnabled
    ? createCopilotModels(config).fast.withStructuredOutput(noteSchema, { method: 'jsonSchema', name: 'profile_note_fields' })
    : null;
  let nextCleanup = 0;
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (pending) return;
    pending = (async () => {
      if (Date.now() >= nextCleanup) {
        nextCleanup = Date.now() + 60 * 60_000;
        await deleteExpiredCopilotDrafts(db);
      }
      if (model) await processProfileNote(db, facts => model.invoke([
        ['system', 'Choose up to three listed observation keys that would be useful to a crypto education mentor. Return only keys from the provided facts.'],
        ['human', JSON.stringify(facts)],
      ], { signal: AbortSignal.timeout(5_000) }));
    })().catch(() => logger.warn('Co-pilot onboarding maintenance failed')).finally(() => { pending = undefined; });
  }, 5_000);
  timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
