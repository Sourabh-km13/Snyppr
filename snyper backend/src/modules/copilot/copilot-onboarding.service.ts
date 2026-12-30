import { randomUUID } from 'node:crypto';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database, Transaction } from '../../db/client.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotOnboardingDrafts } from '../../db/schemas/copilot-onboarding-drafts.schema.ts';
import { copilotProfiles } from '../../db/schemas/copilot-profiles.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { bankVersion, consentVersion, mentorQuestionIds, mentorSections, reachableSections, sections } from './copilot-onboarding.bank.ts';
import { releaseConversationCredits } from './copilot-chat.service.ts';
import { invalidProfile, validatedAnswers, type draftInput, type profileInput } from './copilot-onboarding.validation.ts';

const now = sql`statement_timestamp()`;
export const draftExpiry = sql`${now} - interval '30 days'`;
const conflict = () => new AuthError(409, 'COPILOT_REVISION_CONFLICT', 'This setup changed in another tab or expired. Reload the saved version and try again.');
const missingProfile = () => new AuthError(404, 'COPILOT_PROFILE_NOT_FOUND', 'Complete onboarding to create your profile.');

const draftFields = {
  revision: copilotOnboardingDrafts.revision, answers: copilotOnboardingDrafts.answers,
  step: copilotOnboardingDrafts.step, updatedAt: copilotOnboardingDrafts.updatedAt, consentedAt: copilotOnboardingDrafts.consentedAt,
  bankVersion: copilotOnboardingDrafts.bankVersion, consentVersion: copilotOnboardingDrafts.consentVersion,
};
const profileFields = {
  revision: copilotProfiles.revision, answers: copilotProfiles.answers, updatedAt: copilotProfiles.updatedAt,
  bankVersion: copilotProfiles.bankVersion, consentVersion: copilotProfiles.consentVersion, consentedAt: copilotProfiles.consentedAt,
  noteConsent: copilotProfiles.noteConsent, noteStatus: copilotProfiles.noteStatus, noteObservations: copilotProfiles.noteObservations,
};

function ownDraft(userId: string) {
  return and(eq(copilotOnboardingDrafts.userId, userId), gt(copilotOnboardingDrafts.updatedAt, draftExpiry),
    eq(copilotOnboardingDrafts.bankVersion, bankVersion), eq(copilotOnboardingDrafts.consentVersion, consentVersion));
}

async function lockAccount(tx: Transaction, userId: string) {
  const [account] = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE'))).for('update');
  if (!account) throw invalidSession();
}

export function createCopilotOnboarding(db: Database, notesEnabled: boolean) {
  async function getDraft(userId: string, mentor = false) {
    const [draft] = await db.select(draftFields).from(copilotOnboardingDrafts).where(ownDraft(userId));
    if (mentor) {
      const answers = draft && Object.fromEntries(Object.entries(draft.answers).filter(([key]) => mentorQuestionIds.has(key)));
      const current = draft && answers && { ...draft, answers };
      return { bankVersion, consentVersion, sections: mentorSections, notesEnabled, draft: current ?? null, flow: 'mentor' as const };
    }
    return { bankVersion, consentVersion, sections, notesEnabled, draft: draft ?? null };
  }

  async function getProfile(userId: string) {
    const [profile] = await db.select(profileFields).from(copilotProfiles).where(eq(copilotProfiles.userId, userId));
    return profile ?? null;
  }

  async function saveDraft(userId: string, input: z.infer<typeof draftInput>) {
    const bank = input.flow === 'mentor' ? mentorSections : sections;
    const answers = validatedAnswers(input.answers, false, bank);
    if (!reachableSections(answers, bank).some(section => section.id === input.step)) throw invalidProfile('Choose an available setup step.');
    return db.transaction(async tx => {
      await lockAccount(tx, userId);
      const [completed] = await tx.select({ id: copilotProfiles.userId }).from(copilotProfiles)
        .where(and(eq(copilotProfiles.userId, userId), eq(copilotProfiles.bankVersion, bankVersion), eq(copilotProfiles.consentVersion, consentVersion)));
      if (completed) throw conflict();
      const [saved] = await tx.select(draftFields).from(copilotOnboardingDrafts).where(ownDraft(userId)).for('update');
      if ((saved?.revision ?? null) !== input.revision) throw conflict();
      const next = { answers, step: input.step, bankVersion, consentVersion, revision: randomUUID(),
        consentedAt: saved?.consentedAt ?? now, updatedAt: now };
      const [draft] = await tx.insert(copilotOnboardingDrafts).values({ userId, ...next })
        .onConflictDoUpdate({ target: copilotOnboardingDrafts.userId, set: next }).returning(draftFields);
      return draft!;
    });
  }

  async function writeProfile(userId: string, input: z.infer<typeof profileInput>, editing: boolean) {
    const mentor = input.flow === 'mentor';
    const answers = validatedAnswers(input.answers, true, mentor ? mentorSections : sections, editing);
    return db.transaction(async tx => {
      await lockAccount(tx, userId);
      const [existing] = await tx.select(profileFields).from(copilotProfiles).where(eq(copilotProfiles.userId, userId));
      const [draft] = editing ? [] : await tx.select(draftFields).from(copilotOnboardingDrafts).where(ownDraft(userId)).for('update');
      const current = existing?.bankVersion === bankVersion && existing.consentVersion === consentVersion ? existing : undefined;
      const previous = editing ? current : draft;
      if ((!editing && current) || previous?.revision !== input.revision) throw conflict();
      const noteConsent = input.noteConsent && notesEnabled;
      const retained = mentor && editing && current
        ? Object.fromEntries(Object.entries(current.answers).filter(([key]) => !mentorQuestionIds.has(key))) : {};
      const next = { answers: { ...retained, ...answers }, consentVersion, bankVersion, consentedAt: previous.consentedAt, revision: randomUUID(),
        updatedAt: now, noteConsent, noteStatus: noteConsent ? 'pending' as const : 'disabled' as const,
        noteObservations: null, noteDueAt: noteConsent ? now : null, noteLeaseId: null, noteAttempts: 0 };
      const [profile] = await tx.insert(copilotProfiles).values({ userId, ...next })
        .onConflictDoUpdate({ target: copilotProfiles.userId, set: next }).returning(profileFields);
      await tx.delete(copilotOnboardingDrafts).where(eq(copilotOnboardingDrafts.userId, userId));
      return profile!;
    });
  }

  async function remove(userId: string, revision: string, profile: boolean) {
    return db.transaction(async tx => {
      await lockAccount(tx, userId);
      let chatIds: string[] = [];
      if (profile) {
        const [removed] = await tx.delete(copilotProfiles)
          .where(and(eq(copilotProfiles.userId, userId), eq(copilotProfiles.revision, revision))).returning({ id: copilotProfiles.userId });
        if (!removed) throw conflict();
        await releaseConversationCredits(tx, userId);
        const chats = await tx.delete(copilotChats).where(eq(copilotChats.userId, userId)).returning({ id: copilotChats.id });
        chatIds = chats.map(chat => chat.id);
      }
      const result = await tx.delete(copilotOnboardingDrafts).where(and(eq(copilotOnboardingDrafts.userId, userId),
        profile ? undefined : eq(copilotOnboardingDrafts.revision, revision))).returning({ id: copilotOnboardingDrafts.userId });
      if (!profile && result.length === 0) throw conflict();
      return chatIds;
    });
  }

  return { getDraft, getProfile, saveDraft, writeProfile, remove, missingProfile,
    async status(userId: string) {
      const [profile] = await db.select({ revision: copilotProfiles.revision }).from(copilotProfiles)
        .where(and(eq(copilotProfiles.userId, userId), eq(copilotProfiles.bankVersion, bankVersion), eq(copilotProfiles.consentVersion, consentVersion)));
      if (profile) return 'complete' as const;
      const [draft] = await db.select({ revision: copilotOnboardingDrafts.revision }).from(copilotOnboardingDrafts).where(ownDraft(userId));
      return draft ? 'in_progress' as const : 'required' as const;
    },
  };
}

export function deleteExpiredCopilotDrafts(db: Database) {
  return db.delete(copilotOnboardingDrafts).where(lte(copilotOnboardingDrafts.updatedAt, draftExpiry));
}
