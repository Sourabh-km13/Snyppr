import { Router, json } from 'express';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { requireAdmin, requireSession } from '../auth/auth.middleware.ts';
import { clientIp } from '../auth/utils/auth-http.util.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { limitUserRequests } from '../../shared/http/user-rate-limit.middleware.ts';
import { createSetupService } from './setup.service.ts';
import { fail, readId, readSymbol } from './setup-terms.ts';
import { readLatestMarketTrade, readMarketTick } from './setup-market.service.ts';
import { createWaitService } from './setup-wait.service.ts';
import { readPerformanceRevision, readSetupStatus, type createSetupStatusFeed } from './setup-status.ts';

import { createTelegramLinkService } from './setup-telegram.service.ts';
import type { TelegramConfig } from './setup-telegram.config.ts';

const limitSetupRequests = (limit: number) => limitUserRequests(limit, 'SETUP_RATE_LIMIT', 'Too many setup requests. Try again shortly.');

export function createSetupRouter(db: Database, sessions: SessionService, telegram?: TelegramConfig, telegramContextKey?: Uint8Array,
  statusFeed?: ReturnType<typeof createSetupStatusFeed>) {
  const router = Router();
  const service = createSetupService(db, readMarketTick, readLatestMarketTrade, telegram?.botId);
  const links = createTelegramLinkService(db, telegram, telegramContextKey, sessions.guard);
  const wait = createWaitService(db);
  const limitAdminWrites = limitSetupRequests(20);
  router.use(noStore, requireSession(sessions), limitSetupRequests(120), json({ limit: '8kb' }));
  function readBody(body: unknown): Record<string, unknown> {
    if (typeof body !== 'object' || !body || Array.isArray(body)) throw fail(400, 'INVALID_INPUT', 'Enter a valid request.');
    return body as Record<string, unknown>;
  }

  router.get('/access', async (req, res) => {
    const { userId, adminAccess } = res.locals.auth;
    res.json(await service.readAccess(userId, req.query.symbol === undefined ? undefined : readSymbol(req.query.symbol), adminAccess));
  });
  router.get('/status/:symbol', async (req, res) => {
    const symbol = readSymbol(req.params.symbol);
    const after = req.query.after;
    const { userId } = res.locals.auth;
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    res.once('close', disconnected);
    try {
      const status = typeof after === 'string' && statusFeed
        ? await statusFeed.wait(symbol, after, controller.signal) : await readSetupStatus(db, symbol);
      if (!controller.signal.aborted) {
        if (typeof after === 'string' && statusFeed) {
          const token = req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
          await sessions.authenticate(token);
        }
        const visible = await service.signalStatus(userId, status);
        if (!controller.signal.aborted) res.json(visible);
      }
    } finally { res.off('close', disconnected); }
  });
  router.get('/performance/watch', async (req, res) => {
    const after = req.query.after;
    const { adminAccess } = res.locals.auth;
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    res.once('close', disconnected);
    try {
      const snapshot = typeof after === 'string' && statusFeed
        ? await statusFeed.waitPerformance(after, adminAccess, controller.signal)
        : { revision: await readPerformanceRevision(db, adminAccess) };
      if (!controller.signal.aborted) {
        if (typeof after === 'string' && statusFeed) {
          const token = req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
          await sessions.authenticate(token);
        }
        if (!controller.signal.aborted) res.json(snapshot);
      }
    } finally { res.off('close', disconnected); }
  });
  router.get('/analytics', async (req, res) => {
    const period = req.query.period ?? 'all';
    if (period !== '30d' && period !== '90d' && period !== 'all') throw fail(400, 'PERIOD', 'Select a valid reporting period.');
    res.json(await service.analytics(period, res.locals.auth.adminAccess));
  });
  router.get('/archive', async (req, res) => {
    const page = req.query.page ?? '0';
    if (typeof page !== 'string' || !/^\d{1,4}$/.test(page)) throw fail(400, 'PAGE', 'Select a valid results page.');
    res.json(await service.archive(res.locals.auth.userId, Number(page), res.locals.auth.adminAccess));
  });
  router.post('/check', limitSetupRequests(20), async (req, res) => {
    const body = readBody(req.body);
    const signalId = body.signalId == null ? body.signalId : readId(body.signalId);
    res.json(await service.check(res.locals.auth.userId, readSymbol(body.symbol), readId(body.requestId), res.locals.auth.adminAccess, signalId,
      sessions.protectWrite(res.locals.auth, res.locals.auth.adminAccess)));
  });
  router.get('/admin/pairs/:symbol', requireAdmin, async (req, res) => {
    const symbol = readSymbol(req.params.symbol);
    const [setup, waitCall] = await Promise.all([service.adminList(symbol), wait.read(symbol)]);
    res.json({ setup, wait: waitCall });
  });
  router.post('/admin/wait/:symbol/prepare', requireAdmin, limitAdminWrites, async (req, res) => {
    res.status(201).json(await wait.prepare(readSymbol(req.params.symbol), readBody(req.body), sessions.protectWrite(res.locals.auth, true)));
  });
  router.post('/admin/wait/:symbol/manage', requireAdmin, limitAdminWrites, async (req, res) => {
    const body = readBody(req.body);
    res.json(await wait.manage(readSymbol(req.params.symbol), readId(body.id), body.action,
      sessions.protectWrite(res.locals.auth, true)));
  });
  router.post('/admin/publish', requireAdmin, limitAdminWrites, async (req, res) => {
    res.status(201).json(await service.publish(res.locals.auth.userId, readBody(req.body), sessions.protectWrite(res.locals.auth, true)));
  });
  router.post('/admin/:id/manage', requireAdmin, limitAdminWrites, async (req, res) => {
    const body = readBody(req.body);
    if (typeof body.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) {
      throw fail(400, 'VERSION_REQUIRED', 'Reload the setup before making a change.');
    }
    res.json(await service.manage(res.locals.auth.userId, readId(req.params.id), body.action, body.value, readId(body.requestId), body.expectedVersion, sessions.protectWrite(res.locals.auth, true)));
  });
  function telegramBody<T>(schema: z.ZodType<T>, value: unknown) {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw fail(400, 'INVALID_INPUT', 'Enter a valid Telegram request.');
    return parsed.data;
  }
  const empty = z.strictObject({});
  const confirmation = z.strictObject({ code: z.string().length(8).regex(/^\d{8}$/) });
  const preference = z.strictObject({ enabled: z.boolean() });
  router.get('/telegram/status', async (_req, res) => { res.json(await links.status(res.locals.auth)); });
  router.post('/telegram/link', (_req, _res) => {
    throw fail(409, 'TELEGRAM_UPGRADE_REQUIRED', 'Reload Snyper to verify your Telegram chat.');
  });
  router.post('/telegram/link-challenges', async (req, res) => {
    telegramBody(empty, req.body);
    res.status(201).json(await links.issue(res.locals.auth, clientIp(req), req.get('X-Telegram-Context')));
  });
  router.post('/telegram/link-challenges/:id/confirm', async (req, res) => {
    const { code } = telegramBody(confirmation, req.body);
    res.json(await links.confirm(res.locals.auth, clientIp(req), req.get('X-Telegram-Context'), readId(req.params.id), code));
  });
  router.patch('/telegram/preferences', async (req, res) => {
    const { enabled } = telegramBody(preference, req.body);
    res.json(await links.preferences(res.locals.auth, req.get('X-Telegram-Context'), enabled));
  });
  router.post('/telegram/unlink', async (req, res) => {
    telegramBody(empty, req.body);
    res.json(await links.unlink(res.locals.auth, req.get('X-Telegram-Context')));
  });
  router.get('/:id', async (req, res) => { res.json(await service.open(res.locals.auth.userId, readId(req.params.id), res.locals.auth.adminAccess)); });
  return router;
}
