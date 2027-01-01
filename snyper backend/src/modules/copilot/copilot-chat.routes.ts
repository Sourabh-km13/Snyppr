import { and, eq } from 'drizzle-orm';
import { json } from 'express';
import type { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { copilotChats } from '../../db/schemas/copilot-chats.schema.ts';
import { copilotJournal, habitTags, journalMarkets } from '../../db/schemas/copilot-habits.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import type { AuthenticatedHandler } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { createCopilotCheckpointer } from './copilot-checkpoint.ts';
import type { EnabledCopilotConfig } from './copilot.config.ts';
import { carryoverPreview, checkConversationNotice, createConversation, currentCopilotProfile, deleteConversation, immediateChatNotice, isTurnActive, listConversations,
  needsOnboarding, ownedChat, readConversation, readTurn, stopTurn, submitTurn } from './copilot-chat.service.ts';
import { lockCreditAccount } from './copilot-credits.ts';
import { submitReport } from './copilot-review.ts';
import { calculate, calculatorId } from './copilot-calculators.ts';
import { clearJournal, editPreference, getLearning, listHabits, recordHabit, updateLearning } from './copilot-habits.ts';
import { memoryChange, preferenceField } from './copilot-reply.ts';

const id = z.uuid();
const draftText = z.string().trim().min(1).max(2_000).refine(text => Buffer.byteLength(text, 'utf8') <= 2_000);
const turnInput = z.xor([z.strictObject({ requestKey: id, text: draftText }), z.strictObject({ requestKey: id, retryOf: id })]);
const supportInput = z.strictObject({ text: draftText, chatId: id.optional(), establishConversation: z.literal(true).optional() })
  .refine(input => !input.chatId || !input.establishConversation);
const titleInput = z.strictObject({ title: z.string().trim().min(1).max(80) });
const createInput = z.strictObject({ carry: z.strictObject({ from: id, revision: z.string().regex(/^[a-f0-9]{64}$/) }).optional() });
const supportCopy = 'If you might hurt yourself or are in immediate danger, contact local emergency services. If you can, reach out to a trusted person and ask them to stay with you.';

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AuthError(400, 'COPILOT_INVALID_INPUT', 'Check the message or conversation details and try again.');
  return result.data;
}

export function registerCopilotChatRoutes(router: Router, db: Database, sessions: SessionService, config: EnabledCopilotConfig, pool?: Pool) {
  const body = json({ limit: '6kb' });
  const streamCounts = new Map<string, number>();
  let totalStreams = 0;
  const ready: AuthenticatedHandler = async (_req, res, next) => {
    if (!await currentCopilotProfile(db, res.locals.auth.userId)) throw needsOnboarding();
    next();
  };
  const support: AuthenticatedHandler = (_req, res) => { res.json({ text: supportCopy }); };
  const help: AuthenticatedHandler = async (req, res) => {
    const input = parse(supportInput, req.body);
    const { userId } = res.locals.auth;
    if (input.chatId) {
      res.json({ notice: await checkConversationNotice(db, userId, input.chatId, input.text) });
      return;
    }
    const notice = immediateChatNotice(input.text);
    if (notice?.severity === 'care' && input.establishConversation && config.chatEnabled) {
      try {
        const chat = await createConversation(db, userId);
        await checkConversationNotice(db, userId, chat.id, input.text);
        res.json({ notice, chatId: chat.id });
        return;
      } catch (error) {
        if (!(error instanceof AuthError) || !['COPILOT_ONBOARDING_REQUIRED', 'COPILOT_CHAT_CAPACITY'].includes(error.code)) throw error;
      }
    }
    res.json({ notice });
  };
  router.get('/support', support);
  router.post('/support/check', body, help);
  if (!config.chatEnabled) return;

  router.post('/calculators/:calculator', ready, body, (req, res) => {
    const inputs = parse(z.record(z.string(), z.union([z.number(), z.string().max(100)])), req.body);
    res.json(calculate(parse(calculatorId, req.params.calculator), inputs));
  });
  router.get('/journal', ready, async (_req, res) => { res.json(await listHabits(db, res.locals.auth.userId)); });
  router.post('/journal', ready, body, async (req, res) => {
    const input = parse(z.strictObject({ requestKey: id, habit: z.enum(habitTags), market: z.enum(journalMarkets).optional(),
      riskMultiple: z.number().min(-1_000).max(1_000).refine(value => Number(value.toFixed(3)) === value).optional() }), req.body);
    res.status(201).json(await recordHabit(db, res.locals.auth.userId, input));
  });
  router.delete('/journal/:entryId', ready, async (req, res) => {
    await db.delete(copilotJournal).where(and(eq(copilotJournal.userId, res.locals.auth.userId), eq(copilotJournal.id, parse(id, req.params.entryId))));
    res.status(204).end();
  });
  router.delete('/journal', ready, body, async (req, res) => {
    parse(z.strictObject({ confirm: z.literal(true) }), req.body);
    await clearJournal(db, res.locals.auth.userId);
    res.status(204).end();
  });
  router.get('/learning', ready, async (_req, res) => { res.json({ enabled: config.learningEnabled, preference: await getLearning(db, res.locals.auth.userId) }); });
  router.put('/learning', ready, body, async (req, res) => {
    if (!config.learningEnabled) throw new AuthError(404, 'COPILOT_LEARNING_UNAVAILABLE', 'Cross-chat coaching preferences are unavailable.');
    const { focus } = parse(z.strictObject({ consent: z.literal(true), focus: z.enum(habitTags) }), req.body);
    await updateLearning(db, res.locals.auth.userId, focus, true);
    res.status(204).end();
  });
  router.delete('/learning', ready, async (_req, res) => {
    await updateLearning(db, res.locals.auth.userId, null, false);
    res.status(204).end();
  });
  router.patch('/learning/preferences', ready, body, async (req, res) => {
    if (!config.learningEnabled) throw new AuthError(404, 'COPILOT_LEARNING_UNAVAILABLE', 'Cross-chat coaching preferences are unavailable.');
    const { change } = parse(z.strictObject({ consent: z.literal(true), change: memoryChange }), req.body);
    await editPreference(db, res.locals.auth.userId, change.field, change);
    res.status(204).end();
  });
  router.delete('/learning/preferences/:field', ready, async (req, res) => {
    await editPreference(db, res.locals.auth.userId, parse(preferenceField, req.params.field));
    res.status(204).end();
  });
  router.post('/reports/:messageId', ready, body, async (req, res) => {
    parse(z.strictObject({ consent: z.literal(true) }), req.body);
    await submitReport(db, res.locals.auth.userId, parse(id, req.params.messageId));
    res.status(204).end();
  });

  const list: AuthenticatedHandler = async (_req, res) => { res.json(await listConversations(db, res.locals.auth.userId)); };
  const create: AuthenticatedHandler = async (req, res) => {
    const input = parse(createInput, req.body ?? {});
    res.status(201).json(await createConversation(db, res.locals.auth.userId, input.carry));
  };
  const details: AuthenticatedHandler = async (req, res) => {
    res.json(await readConversation(db, config, res.locals.auth.userId, parse(id, req.params.chatId)));
  };
  const rename: AuthenticatedHandler = async (req, res) => {
    const chat = await ownedChat(db, res.locals.auth.userId, parse(id, req.params.chatId));
    const { title } = parse(titleInput, req.body);
    if (immediateChatNotice(title)) throw new AuthError(400, 'COPILOT_INVALID_TITLE', 'Use a short title without sensitive information.');
    await db.update(copilotChats).set({ title }).where(and(eq(copilotChats.id, chat.id), eq(copilotChats.userId, chat.userId)));
    res.json({ id: chat.id, title });
  };
  const deleteChat: AuthenticatedHandler = async (req, res) => {
    const chatId = parse(id, req.params.chatId);
    const { userId } = res.locals.auth;
    await db.transaction(async tx => {
      await lockCreditAccount(tx, userId);
      await deleteConversation(tx, userId, chatId);
    });
    if (pool) await createCopilotCheckpointer(pool).deleteThread(chatId);
    res.status(204).end();
  };
  const preview: AuthenticatedHandler = async (req, res) => {
    res.json(await carryoverPreview(db, res.locals.auth.userId, parse(id, req.params.chatId)));
  };
  const submit: AuthenticatedHandler = async (req, res) => {
    const input = parse(turnInput, req.body);
    const auth = res.locals.auth;
    const result = await submitTurn(db, config, auth.userId, parse(id, req.params.chatId), input, true,
      sessions.protectWrite(auth));
    res.status('type' in result ? 200 : 202).json(result);
  };
  const turn: AuthenticatedHandler = async (req, res) => {
    res.json(await readTurn(db, res.locals.auth.userId, parse(id, req.params.turnId)));
  };
  const stop: AuthenticatedHandler = async (req, res) => {
    res.json(await stopTurn(db, res.locals.auth.userId, parse(id, req.params.turnId)));
  };
  const events: AuthenticatedHandler = async (req, res) => {
    const turnId = parse(id, req.params.turnId);
    const { userId } = res.locals.auth;
    const token = req.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
    let current = await readTurn(db, userId, turnId);
    const existing = streamCounts.get(userId) ?? 0;
    if (existing >= 3 || totalStreams >= 150) throw new AuthError(429, 'COPILOT_STREAM_LIMIT', 'Too many open reply streams. Reconnect in a moment.');
    streamCounts.set(userId, existing + 1);
    totalStreams++;
    const cursor = Number(req.get('Last-Event-ID')) || 0;
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store, no-transform' });
    res.flushHeaders();
    let sent = cursor;
    let closed = false;
    res.once('close', () => { closed = true; });
    const deadline = Date.now() + 40_000;
    let nextHeartbeat = Date.now() + 8_000;
    try {
      while (!closed && Date.now() < deadline) {
        const terminal = !isTurnActive(current.state);
        if (terminal || Date.now() >= nextHeartbeat) {
          await sessions.authenticate(token, false);
          if (!await currentCopilotProfile(db, userId)) break;
        }
        if (closed) break;
        if (current.eventVersion > sent) {
          res.write(`id: ${current.eventVersion}\nevent: ${terminal ? 'terminal' : 'status'}\ndata: ${JSON.stringify(current)}\n\n`);
          sent = current.eventVersion;
        }
        if (!isTurnActive(current.state)) break;
        if (Date.now() >= nextHeartbeat) {
          res.write(': heartbeat\n\n');
          nextHeartbeat = Date.now() + 8_000;
        }
        await new Promise(resolve => setTimeout(resolve, 350));
        if (!closed) current = await readTurn(db, userId, turnId);
      }
    } catch {
      // The authenticated turn resource is the reconnect source after a lost stream.
    } finally {
      const remaining = (streamCounts.get(userId) ?? 1) - 1;
      if (remaining > 0) streamCounts.set(userId, remaining);
      else streamCounts.delete(userId);
      totalStreams--;
      if (!closed) res.end();
    }
  };

  router.get('/chats', ready, list);
  router.post('/chats', ready, body, create);
  router.get('/chats/:chatId', ready, details);
  router.patch('/chats/:chatId', ready, body, rename);
  router.delete('/chats/:chatId', ready, deleteChat);
  router.get('/chats/:chatId/carryover-preview', ready, preview);
  router.post('/chats/:chatId/turns', body, submit);
  router.get('/turns/:turnId', ready, turn);
  router.get('/turns/:turnId/events', ready, events);
  router.post('/turns/:turnId/cancel', ready, stop);
}
