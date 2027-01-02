import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotJobs } from '../../db/schemas/copilot-jobs.schema.ts';
import { copilotMessages } from '../../db/schemas/copilot-messages.schema.ts';
import { copilotTurns } from '../../db/schemas/copilot-turns.schema.ts';
import { copilotProfiles } from '../../db/schemas/copilot-profiles.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { AuthError, invalidSession } from '../auth/auth.errors.ts';
import { bankVersion, consentVersion } from './copilot-onboarding.bank.ts';
import { copilotFeature, type EnabledCopilotConfig } from './copilot.config.ts';
import type { ClaimedCopilotJob } from './copilot.repository.ts';
import { careFollowup, carePendingMs, pendingCareActive, removedCareMessage, urgentCareResponse } from './copilot.safety.ts';
import { lockCreditAccount, reserveCredit, resolveCredit } from './copilot-credits.ts';
import type { TransactionGuard } from '../auth/services/session.service.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';
import { replyPresentationSchema, type ReplyPresentation } from './copilot-reply.ts';

const now = sql`statement_timestamp()`;
const activeStates = ['queued', 'working'] as const;
export const secretPattern = /(?:\bgsk_[a-z0-9]{12,}|\b(?:sk|pk)-[\w-]{15,}|\b(?:0x)?[a-f0-9]{64}\b|\beyJ[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,}|\b(?:seed phrase|recovery phrase|private key|api key|api secret|password)\s*(?:is|:|=)\s*\S+)/i;
const contactPattern = /[\w.%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(?:^|\s)\+91[\s-]?\d{10}\b/i;
const candidateMnemonic = /^(?:[a-z]{3,8} ){11,23}[a-z]{3,8}$/;

export const missingChat = () => new AuthError(404, 'COPILOT_CHAT_NOT_FOUND', 'This conversation is unavailable.');
const locked = () => new AuthError(409, 'COPILOT_CHAT_LOCKED', 'This conversation has reached its limit. Start a new one to continue.');
const busy = () => new AuthError(409, 'COPILOT_TURN_IN_PROGRESS', 'Wait for the current reply or stop it first.');
export const needsOnboarding = () => new AuthError(409, 'COPILOT_ONBOARDING_REQUIRED', 'Complete Co-pilot setup before starting a conversation.');

export type TurnState = typeof copilotTurns.$inferSelect.state;
export type TurnPhase = typeof copilotTurns.$inferSelect.phase;
export function isTurnActive(state: TurnState) {
  return state === 'queued' || state === 'working';
}

export function immediateChatNotice(text: string) {
  const urgent = urgentCareResponse(text);
  if (urgent) return { type: 'notice' as const, severity: 'care' as const, text: urgent.text };
  const compact = text.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (secretPattern.test(compact) || candidateMnemonic.test(compact.toLowerCase()) && [12, 15, 18, 21, 24].includes(compact.split(' ').length)) {
    return { type: 'notice' as const, severity: 'warning' as const,
      text: 'This looks like it may contain a private credential. It was not saved or sent to the AI. If it was exposed, use your wallet or exchange’s official support instructions to secure the account before sharing anything else.' };
  }
  if (contactPattern.test(compact)) return { type: 'notice' as const, severity: 'warning' as const,
    text: 'Please remove personal contact details and resend your question. This message was not saved or sent to the AI.' };
  return null;
}

export async function currentCopilotProfile(db: Database | Transaction, userId: string) {
  const [profile] = await db.select({ answers: copilotProfiles.answers, revision: copilotProfiles.revision })
    .from(copilotProfiles).innerJoin(users, eq(users.id, copilotProfiles.userId))
    .where(and(eq(users.id, userId), eq(users.status, 'ACTIVE'), eq(copilotProfiles.bankVersion, bankVersion),
      eq(copilotProfiles.consentVersion, consentVersion)));
  return profile;
}

export async function conversationUsage(db: Database | Transaction, userId: string, chatId: string, config: EnabledCopilotConfig) {
  const [usage] = await db.select({ turns: sql<number>`count(distinct ${copilotTurns.messageId})`.mapWith(Number),
    tokens: sql<number>`coalesce(sum(coalesce(${copilotTurns.inputTokens}, 0) + coalesce(${copilotTurns.outputTokens}, 0)), 0)`.mapWith(Number) })
    .from(copilotTurns).where(and(eq(copilotTurns.userId, userId), eq(copilotTurns.chatId, chatId)));
  const turns = usage?.turns ?? 0;
  const tokens = usage?.tokens ?? 0;
  return { turns, tokens, nearLimit: turns >= Math.ceil(config.conversationTurns * .8) || tokens >= config.conversationTokens * .8,
    locked: turns >= config.conversationTurns || tokens >= config.conversationTokens };
}

export async function ownedChat(db: Database | Transaction, userId: string, chatId: string, lock = false) {
  const query = db.select().from(copilotChats).where(and(eq(copilotChats.userId, userId), eq(copilotChats.id, chatId)));
  const [chat] = lock ? await query.for('update') : await query;
  if (!chat) throw missingChat();
  return chat;
}

type ChatNotice = NonNullable<ReturnType<typeof immediateChatNotice>>;

async function recordCareState(tx: Transaction, userId: string, chatId: string, pending: boolean) {
  await tx.update(copilotChats).set({ carePendingUntil: pending ? new Date(Date.now() + carePendingMs) : null })
    .where(and(eq(copilotChats.id, chatId), eq(copilotChats.userId, userId)));
}

async function screenOwnedChat(tx: Transaction, chat: Awaited<ReturnType<typeof ownedChat>>, text = ''): Promise<ChatNotice | null> {
  const immediate = text ? immediateChatNotice(text) : null;
  if (immediate?.severity === 'care') {
    await recordCareState(tx, chat.userId, chat.id, true);
    return immediate;
  }
  if (immediate || !pendingCareActive(chat.carePendingUntil)) return immediate;
  const followup = careFollowup(text);
  if (followup.state === 'resolved') await recordCareState(tx, chat.userId, chat.id, false);
  return { type: 'notice', severity: 'care', text: followup.text };
}

export async function checkConversationNotice(db: Database, userId: string, chatId: string, text: string) {
  return db.transaction(async tx => screenOwnedChat(tx, await ownedChat(tx, userId, chatId, true), text));
}

export function notCareMessage(db: Database | Transaction) {
  return notExists(db.select({ id: copilotTurns.id }).from(copilotTurns).where(and(
    eq(copilotTurns.userId, copilotMessages.userId), eq(copilotTurns.chatId, copilotMessages.chatId), eq(copilotTurns.state, 'care'),
    or(eq(copilotTurns.messageId, copilotMessages.id), eq(copilotTurns.replyId, copilotMessages.id)),
  )));
}

async function nextSequence(tx: Transaction, chatId: string) {
  const [row] = await tx.select({ sequence: sql<number>`coalesce(max(${copilotMessages.sequence}), 0)`.mapWith(Number) })
    .from(copilotMessages).where(eq(copilotMessages.chatId, chatId));
  return (row?.sequence ?? 0) + 1;
}

export function conversationTitle(text: string) {
  const title = text.replace(/[^\p{L}\p{N}\s'’-]/gu, ' ').trim().split(/\s+/).slice(0, 6).join(' ').slice(0, 80).trim();
  return title || 'Trading discussion';
}

const transcriptPageSize = 24;

export async function readConversation(db: Database, config: EnabledCopilotConfig, userId: string, chatId: string,
  page?: { before?: string }) {
  const chat = await ownedChat(db, userId, chatId);
  const scope = and(eq(copilotMessages.userId, userId), eq(copilotMessages.chatId, chatId));
  let before: number | undefined;
  if (page?.before) {
    const [cursor] = await db.select({ sequence: copilotMessages.sequence }).from(copilotMessages)
      .where(and(scope, eq(copilotMessages.id, page.before)));
    if (!cursor) throw missingChat();
    before = cursor.sequence;
  }
  const [rows, usage, active, original] = await Promise.all([
    db.select({ id: copilotMessages.id, role: copilotMessages.role, content: copilotMessages.content, createdAt: copilotMessages.createdAt,
      presentation: copilotMessages.presentation })
      .from(copilotMessages).where(and(scope, before === undefined ? undefined : lt(copilotMessages.sequence, before)))
      .orderBy(page ? desc(copilotMessages.sequence) : asc(copilotMessages.sequence)).limit(page ? transcriptPageSize + 1 : 120),
    conversationUsage(db, userId, chatId, config),
    db.select({ id: copilotTurns.id }).from(copilotTurns).where(and(eq(copilotTurns.chatId, chatId), inArray(copilotTurns.state, activeStates))).limit(1),
    page && chat.title === 'New conversation' ? db.select({ content: copilotMessages.content }).from(copilotMessages)
      .where(and(scope, eq(copilotMessages.role, 'user'))).orderBy(asc(copilotMessages.sequence)).limit(1) : [],
  ]);
  const messages = page ? rows.slice(0, transcriptPageSize).reverse() : rows;
  const first = page ? original[0] : messages.find(message => message.role === 'user');
  const title = chat.title === 'New conversation' && first ? conversationTitle(first.content) : chat.title;
  return { id: chat.id, title, ...usage, activeTurnId: active[0]?.id ?? null, messages,
    ...(page ? { olderCursor: rows.length > transcriptPageSize ? messages[0]!.id : null } : {}) };
}

export async function listConversations(db: Database, userId: string) {
  const first = db.select({ content: copilotMessages.content }).from(copilotMessages)
    .where(and(eq(copilotMessages.chatId, copilotChats.id), eq(copilotMessages.role, 'user')))
    .orderBy(asc(copilotMessages.sequence)).limit(1).as('first_user_message');
  const rows = await db.select({ id: copilotChats.id, title: copilotChats.title, updatedAt: copilotChats.updatedAt, firstMessage: first.content })
    .from(copilotChats).leftJoinLateral(first, sql`true`)
    .where(and(eq(copilotChats.userId, userId), or(isNotNull(first.content), isNotNull(copilotChats.carriedContext))))
    .orderBy(desc(copilotChats.updatedAt), desc(copilotChats.id)).limit(50);
  return rows.map(({ firstMessage, ...chat }) => ({ ...chat,
    title: chat.title === 'New conversation' && firstMessage ? conversationTitle(firstMessage) : chat.title }));
}

export async function carryoverPreview(db: Database | Transaction, userId: string, chatId: string) {
  await ownedChat(db, userId, chatId);
  return { summary: '', revision: createHash('sha256').update('').digest('hex') };
}

export async function createConversation(db: Database, userId: string, carry?: { from: string; revision: string }) {
  return db.transaction(async tx => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    if (carry) await ownedChat(tx, userId, carry.from);
    const [existing] = await tx.select({ id: copilotChats.id, title: copilotChats.title }).from(copilotChats)
      .where(and(eq(copilotChats.userId, userId), eq(copilotChats.title, 'New conversation'),
        sql`(${copilotChats.carePendingUntil} is null or ${copilotChats.carePendingUntil} <= statement_timestamp())`,
        sql`${copilotChats.carriedContext} is null and not exists
          (select 1 from ${copilotMessages} where ${copilotMessages.chatId} = ${copilotChats.id})`))
      .orderBy(desc(copilotChats.updatedAt)).limit(1);
    if (existing) return existing;
    const [count] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(copilotChats)
      .where(eq(copilotChats.userId, userId));
    if ((count?.count ?? 0) >= 50) throw new AuthError(409, 'COPILOT_CHAT_CAPACITY', 'You can keep up to 50 conversations. Delete one before starting another.');
    const [chat] = await tx.insert(copilotChats).values({ userId }).returning({ id: copilotChats.id, title: copilotChats.title });
    return chat!;
  });
}

type TurnSubmission = { requestKey: string; text?: string; retryOf?: string };
type QueuedTurn = { turnId: string };

export function submitTurn(db: Database, config: EnabledCopilotConfig, userId: string, chatId: string, input: TurnSubmission): Promise<QueuedTurn>;
export function submitTurn(db: Database, config: EnabledCopilotConfig, userId: string, chatId: string,
  input: TurnSubmission, screenCare: true, guard?: TransactionGuard): Promise<QueuedTurn | ChatNotice>;
export async function submitTurn(db: Database, config: EnabledCopilotConfig, userId: string, chatId: string,
  input: TurnSubmission, screenCare = false, guard?: TransactionGuard) {
  return db.transaction(async tx => {
    const [account] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.status, 'ACTIVE'))).for('update');
    if (!account) throw invalidSession();
    await guard?.(tx);
    if (guard && !await findFeatureAccess(tx, userId, copilotFeature)) {
      throw new AuthError(403, 'FEATURE_FORBIDDEN', 'You do not have access to this feature.');
    }
    const screenedChat = screenCare ? await ownedChat(tx, userId, chatId, true) : undefined;
    if (screenedChat) {
      const notice = await screenOwnedChat(tx, screenedChat, input.text);
      if (notice) return notice;
    }
    if (!await currentCopilotProfile(tx, userId)) throw needsOnboarding();
    const chat = screenedChat ?? await ownedChat(tx, userId, chatId, true);
    const [seen] = await tx.select({ id: copilotTurns.id, chatId: copilotTurns.chatId, content: copilotMessages.content, state: copilotTurns.state,
      messageId: copilotTurns.messageId }).from(copilotTurns).innerJoin(copilotMessages, eq(copilotMessages.id, copilotTurns.messageId))
      .where(and(eq(copilotTurns.userId, userId), eq(copilotTurns.requestKey, input.requestKey)));
    if (seen) {
      if (seen.chatId !== chatId || (seen.state !== 'care' && input.text !== undefined && seen.content !== input.text)) {
        throw new AuthError(409, 'COPILOT_REQUEST_CONFLICT', 'This request key has already been used.');
      }
      return { turnId: seen.id };
    }
    const [active] = await tx.select({ id: copilotTurns.id }).from(copilotTurns)
      .where(and(eq(copilotTurns.userId, userId), inArray(copilotTurns.state, activeStates))).limit(1);
    if (active) throw busy();
    const [activeJob] = await tx.select({ id: copilotJobs.id }).from(copilotJobs)
      .where(and(eq(copilotJobs.chatId, chatId), inArray(copilotJobs.state, ['QUEUED', 'RUNNING']))).limit(1);
    if (activeJob) throw busy();
    const usage = await conversationUsage(tx, userId, chatId, config);
    if (usage.locked) throw locked();

    let messageId: string;
    if (input.retryOf) {
      const [prior] = await tx.select({ messageId: copilotTurns.messageId }).from(copilotTurns)
        .where(and(eq(copilotTurns.id, input.retryOf), eq(copilotTurns.chatId, chatId),
          inArray(copilotTurns.state, ['failed', 'stopped'])));
      if (!prior) throw missingChat();
      const [latest] = await tx.select({ id: copilotMessages.id, role: copilotMessages.role }).from(copilotMessages)
        .where(eq(copilotMessages.chatId, chatId)).orderBy(desc(copilotMessages.sequence)).limit(1);
      if (latest?.id !== prior.messageId || latest.role !== 'user') throw new AuthError(409, 'COPILOT_RETRY_SUPERSEDED', 'Only the latest unanswered message can be retried.');
      messageId = prior.messageId;
    } else {
      const [message] = await tx.insert(copilotMessages).values({ userId, chatId, role: 'user', content: input.text!,
        sequence: await nextSequence(tx, chatId) }).returning({ id: copilotMessages.id });
      messageId = message!.id;
    }
    const [job] = await tx.insert(copilotJobs).values({ userId, chatId }).returning({ id: copilotJobs.id });
    const [turn] = await tx.insert(copilotTurns).values({ userId, chatId, messageId, requestKey: input.requestKey, jobId: job!.id })
      .returning({ id: copilotTurns.id });
    await reserveCredit(tx, config, userId, turn!.id);
    await tx.update(copilotChats).set({ updatedAt: now,
      ...(chat.title === 'New conversation' && usage.turns === 0 && input.text ? { title: conversationTitle(input.text) } : {})
    }).where(eq(copilotChats.id, chatId));
    return { turnId: turn!.id };
  });
}

export async function readTurn(db: Database, userId: string, turnId: string) {
  const [turn] = await db.select({ id: copilotTurns.id, chatId: copilotTurns.chatId, state: copilotTurns.state, reason: copilotTurns.reason,
    phase: copilotTurns.phase, eventVersion: copilotTurns.eventVersion, reply: copilotMessages.content, presentation: copilotMessages.presentation,
    replyId: copilotTurns.replyId, updatedAt: copilotTurns.updatedAt }).from(copilotTurns)
    .leftJoin(copilotMessages, eq(copilotMessages.id, copilotTurns.replyId))
    .where(and(eq(copilotTurns.userId, userId), eq(copilotTurns.id, turnId)));
  if (!turn) throw missingChat();
  return turn;
}

export async function stopTurn(db: Database, userId: string, turnId: string) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, userId);
    const [turn] = await tx.select().from(copilotTurns).where(and(eq(copilotTurns.userId, userId), eq(copilotTurns.id, turnId))).for('update');
    if (!turn) throw missingChat();
    if (!isTurnActive(turn.state)) return { state: turn.state };
    await tx.update(copilotTurns).set({ state: 'stopped', updatedAt: now, eventVersion: sql`${copilotTurns.eventVersion} + 1` }).where(eq(copilotTurns.id, turnId));
    await resolveCredit(tx, userId, turnId, false);
    if (turn.jobId) await tx.update(copilotJobs).set({ state: 'FAILED', leaseExpiresAt: null, completedAt: now })
      .where(and(eq(copilotJobs.id, turn.jobId), inArray(copilotJobs.state, ['QUEUED', 'RUNNING'])));
    return { state: 'stopped' as const };
  });
}

export async function markTurnWorking(db: Database, job: ClaimedCopilotJob) {
  const [turn] = await db.update(copilotTurns).set({ state: 'working', phase: 'reasoning', eventVersion: sql`${copilotTurns.eventVersion} + 1`, updatedAt: now })
    .where(and(eq(copilotTurns.jobId, job.id), eq(copilotTurns.userId, job.userId), inArray(copilotTurns.state, activeStates))).returning();
  return turn;
}

export async function updateTurnPhase(db: Database, job: ClaimedCopilotJob, phase: TurnPhase) {
  await db.update(copilotTurns).set({ phase, eventVersion: sql`${copilotTurns.eventVersion} + 1`, updatedAt: now })
    .where(and(eq(copilotTurns.jobId, job.id), eq(copilotTurns.state, 'working'), sql`EXISTS (
      SELECT 1 FROM copilot_jobs WHERE id = ${job.id} AND lease_epoch = ${job.leaseEpoch}
      AND state = 'RUNNING' AND lease_expires_at > statement_timestamp())`));
}

export async function releaseConversationCredits(tx: Transaction, userId: string, chatId?: string) {
  const turns = await tx.select({ id: copilotTurns.id }).from(copilotTurns)
    .where(and(eq(copilotTurns.userId, userId), chatId ? eq(copilotTurns.chatId, chatId) : undefined, inArray(copilotTurns.state, activeStates)));
  for (const turn of turns) await resolveCredit(tx, userId, turn.id, false);
}

export async function deleteConversation(tx: Transaction, userId: string, chatId: string) {
  await ownedChat(tx, userId, chatId, true);
  await releaseConversationCredits(tx, userId, chatId);
  await tx.execute(sql`
    WITH RECURSIVE descendants(id) AS (
      SELECT id FROM copilot_chats WHERE user_id = ${userId} AND carried_from = ${chatId}
      UNION
      SELECT child.id FROM copilot_chats child JOIN descendants ON child.carried_from = descendants.id
      WHERE child.user_id = ${userId}
    )
    UPDATE copilot_chats SET carried_from = NULL, carried_context = NULL, summary = NULL, summarized_through = 0
    WHERE user_id = ${userId} AND id IN (SELECT id FROM descendants)`);
  await tx.delete(copilotChats).where(and(eq(copilotChats.id, chatId), eq(copilotChats.userId, userId)));
}

export type StageUsage = {
  stage: string; model: string; requests?: number; durationMs?: number; missingUsage?: boolean; inputTokens?: number; outputTokens?: number; fallback?: boolean;
};
export type ModeratedOutcome = { state: 'replied' | 'care' | 'redirected' | 'failed' | 'stopped'; text?: string; reason?: string;
  inputTokens?: number; outputTokens?: number; model?: string; durationMs?: number; firstTokenMs?: number; billable?: boolean; presentation?: ReplyPresentation;
  execution?: { modelStages: number; toolReads: number; invalidPresentation: boolean; outputReview?: string;
    reviewRule?: string; reviewReason?: string; fallbackUsed?: boolean;
    responseMode?: string; userState?: string;
    providerRequests?: number; incompleteUsage?: boolean; totalInputTokens?: number; totalOutputTokens?: number; stages?: StageUsage[] } };

export async function finalizeTurn(db: Database, job: ClaimedCopilotJob, turnId: string, result: ModeratedOutcome,
  context?: { profileRevision: string; carriedFrom: string | null }) {
  return db.transaction(async tx => {
    await lockCreditAccount(tx, job.userId);
    const [turn] = await tx.select().from(copilotTurns).where(and(eq(copilotTurns.id, turnId),
      eq(copilotTurns.userId, job.userId), eq(copilotTurns.jobId, job.id))).for('update');
    if (!turn || !isTurnActive(turn.state)) return;
    const [lease] = await tx.select({ id: copilotJobs.id }).from(copilotJobs).where(and(eq(copilotJobs.id, job.id),
      eq(copilotJobs.leaseEpoch, job.leaseEpoch), eq(copilotJobs.state, 'RUNNING'), gt(copilotJobs.leaseExpiresAt, now))).for('update');
    if (!lease) return;
    const inputTokens = result.execution?.totalInputTokens ?? result.inputTokens;
    const outputTokens = result.execution?.totalOutputTokens ?? result.outputTokens;
    const profile = await currentCopilotProfile(tx, job.userId);
    if (!profile) result = { state: 'stopped', reason: 'PROFILE_CHANGED' };
    if (context && profile) {
      const [chat] = await tx.select({ carriedFrom: copilotChats.carriedFrom }).from(copilotChats).where(eq(copilotChats.id, job.chatId));
      if (profile.revision !== context.profileRevision || chat?.carriedFrom !== context.carriedFrom) {
        result = { state: 'stopped', reason: 'CONTEXT_CHANGED' };
      }
    }
    if (result.state === 'care') {
      if (result.reason === 'CARE_RESOLVED') await recordCareState(tx, job.userId, job.chatId, false);
      else if (result.reason !== 'CARE_PENDING') await recordCareState(tx, job.userId, job.chatId, true);

      const [first] = await tx.select({ id: copilotMessages.id, content: copilotMessages.content }).from(copilotMessages)
        .where(and(eq(copilotMessages.chatId, job.chatId), eq(copilotMessages.userId, job.userId), eq(copilotMessages.role, 'user')))
        .orderBy(asc(copilotMessages.sequence)).limit(1);
      // Replace a generated title derived from the first disclosure. An unrelated custom title can remain.
      if (first?.id === turn.messageId) await tx.update(copilotChats).set({ title: 'Trading discussion' })
        .where(and(eq(copilotChats.id, job.chatId), eq(copilotChats.userId, job.userId), eq(copilotChats.title, conversationTitle(first.content))));
      await tx.update(copilotMessages).set({ content: removedCareMessage }).where(and(eq(copilotMessages.id, turn.messageId),
        eq(copilotMessages.chatId, job.chatId), eq(copilotMessages.userId, job.userId)));
    }
    let replyId: string | null = null;
    if (result.text) {
      const [reply] = await tx.insert(copilotMessages).values({ userId: job.userId, chatId: job.chatId,
        role: 'assistant', content: result.text, presentation: replyPresentationSchema.safeParse(result.presentation).data,
        sequence: await nextSequence(tx, job.chatId) }).returning({ id: copilotMessages.id });
      replyId = reply!.id;
    }
    await tx.update(copilotTurns).set({ state: result.state, replyId, reason: result.reason,
      inputTokens, outputTokens, durationMs: result.durationMs,
      model: result.model, eventVersion: sql`${copilotTurns.eventVersion} + 1`, updatedAt: now }).where(eq(copilotTurns.id, turnId));
    await resolveCredit(tx, job.userId, turnId, result.state === 'replied' && result.billable !== false);
  });
}
