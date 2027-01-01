import { json, Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Pool } from 'pg';
import type { Database } from '../../db/client.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { requireAdmin, requireSession, type AuthenticatedHandler } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { requireFeature } from '../entitlements/entitlement.middleware.ts';
import { findActiveAccount } from '../users/users.repository.ts';
import { copilotFeature, type EnabledCopilotConfig } from './copilot.config.ts';
import { createCopilotOnboarding } from './copilot-onboarding.service.ts';
import { draftInput, invalidProfile, profileInput, revisionInput } from './copilot-onboarding.validation.ts';
import { registerCopilotChatRoutes } from './copilot-chat.routes.ts';
import { grantCredits, readCredits } from './copilot-credits.ts';
import { includedMonthlyCredits } from '../credits/credit.service.ts';
import { createCopilotCheckpointer } from './copilot-checkpoint.ts';
import { getLearning } from './copilot-habits.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotJournal } from '../../db/schemas/copilot-habits.schema.ts';
import { copilotMessages } from '../../db/schemas/copilot-messages.schema.ts';
import { copilotReports } from '../../db/schemas/copilot-reports.schema.ts';
import { openReport, reviewOverview } from './copilot-review.ts';
import { users } from '../../db/schemas/users.schema.ts';

function parseInput<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const input = schema.safeParse(value);
  if (!input.success) throw invalidProfile();
  return input.data;
}

export function createCopilotRouter(db: Database, sessions: SessionService, config: EnabledCopilotConfig, pool?: Pool) {
  const router = Router();
  const onboarding = createCopilotOnboarding(db, config.profileNotesEnabled);
  router.use(noStore, requireSession(sessions), requireFeature(db, copilotFeature));
  const body = json({ limit: '12kb' });
  const bootstrap: AuthenticatedHandler = async (_req, res) => {
    const { userId } = res.locals.auth;
    const [account, onboardingStatus] = await Promise.all([findActiveAccount(db, userId), onboarding.status(userId)]);
    if (!account) throw invalidSession();
    res.json({
      plan: account.plan,
      monthlyIncludedCredits: includedMonthlyCredits(account.plan),
      onboardingStatus,
      chatEnabled: config.chatEnabled,
      chatAccess: onboardingStatus === 'complete' ? config.chatEnabled ? 'available' : 'unavailable' : 'onboarding_required',
    });
  };
  const readDraft: AuthenticatedHandler = async (req, res) => {
    const query = req.query;
    const mentor = Boolean(query && typeof query === 'object' && 'flow' in query && query.flow === 'mentor');
    res.json(await onboarding.getDraft(res.locals.auth.userId, mentor));
  };
  const saveDraft: AuthenticatedHandler = async (req, res) => {
    res.json(await onboarding.saveDraft(res.locals.auth.userId, parseInput(draftInput, req.body)));
  };
  const complete: AuthenticatedHandler = async (req, res) => {
    res.status(201).json(await onboarding.writeProfile(res.locals.auth.userId, parseInput(profileInput, req.body), false));
  };
  const readProfile: AuthenticatedHandler = async (_req, res) => {
    const profile = await onboarding.getProfile(res.locals.auth.userId);
    if (!profile) throw onboarding.missingProfile();
    res.json(profile);
  };
  const editProfile: AuthenticatedHandler = async (req, res) => {
    res.json(await onboarding.writeProfile(res.locals.auth.userId, parseInput(profileInput, req.body), true));
  };
  const removeProfile: AuthenticatedHandler = async (req, res) => {
    const ids = await onboarding.remove(res.locals.auth.userId, parseInput(revisionInput, req.body).revision, true);
    if (pool && ids.length) {
      const checkpointer = createCopilotCheckpointer(pool);
      for (const id of ids) await checkpointer.deleteThread(id);
    }
    res.status(204).end();
  };
  const removeDraft: AuthenticatedHandler = async (req, res) => {
    await onboarding.remove(res.locals.auth.userId, parseInput(revisionInput, req.body).revision, false);
    res.status(204).end();
  };
  const exportData: AuthenticatedHandler = async (_req, res) => {
    const { userId } = res.locals.auth;
    const [profile, { draft }, chats, messages, journal, learning, reports] = await Promise.all([
      onboarding.getProfile(userId), onboarding.getDraft(userId),
      db.select().from(copilotChats).where(eq(copilotChats.userId, userId)),
      db.select().from(copilotMessages).where(eq(copilotMessages.userId, userId)),
      db.select().from(copilotJournal).where(eq(copilotJournal.userId, userId)),
      getLearning(db, userId),
      db.select().from(copilotReports).where(eq(copilotReports.userId, userId)),
    ]);
    res.setHeader('Content-Disposition', 'attachment; filename="snyprr-copilot-data.json"');
    res.json({ profile, draft, chats: chats.map(({ carePendingUntil: _carePendingUntil, ...chat }) => chat), messages, journal, learning, reports });
  };
  const wallet: AuthenticatedHandler = async (_req, res) => {
    res.json(await readCredits(db, config, res.locals.auth.userId));
  };
  router.get('/bootstrap', bootstrap);
  router.get('/onboarding/draft', readDraft);
  router.put('/onboarding/draft', body, saveDraft);
  router.delete('/onboarding/draft', body, removeDraft);
  router.post('/onboarding/complete', body, complete);
  router.get('/profile', readProfile);
  router.patch('/profile', body, editProfile);
  router.delete('/profile', body, removeProfile);
  router.get('/data-export', exportData);
  router.get('/credits', wallet);
  if (config.chatEnabled) {
    router.post('/admin/credits/grants', requireAdmin, body, async (req, res) => {
      const form = z.strictObject({ email: z.email().max(254), amount: z.number().int().min(1).max(10_000), requestKey: z.uuid() }).safeParse(req.body);
      if (!form.success) throw new AuthError(400, 'COPILOT_GRANT_INPUT', 'Enter a valid account email and whole credit amount.');
      const { email, amount, requestKey } = form.data;
      const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.toLowerCase()));
      if (!account) throw new AuthError(404, 'COPILOT_GRANT_ACCOUNT', 'No account matches that email address.');
      res.status(201).json(await grantCredits(db, account.id, res.locals.auth.userId, amount, requestKey,
        sessions.protectWrite(res.locals.auth, true)));
    });
    router.get('/admin/review', requireAdmin, async (_req, res) => { res.json(await reviewOverview(db)); });
    router.get('/admin/review/:reportId', requireAdmin, async (req, res) => {
      const report = z.uuid().safeParse(req.params.reportId);
      if (!report.success) throw new AuthError(400, 'COPILOT_REPORT_INPUT', 'Check the review request.');
      res.json(await openReport(db, res.locals.auth.userId, report.data));
    });
  }
  registerCopilotChatRoutes(router, db, sessions, config, pool);
  return router;
}
