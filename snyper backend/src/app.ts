import { randomUUID } from 'node:crypto';
import express from 'express';
import type { ErrorRequestHandler, Router } from 'express';
import type { Logger } from 'pino';
import { AuthError } from './modules/auth/auth.errors.ts';

type AppDependencies = {
  logger: Logger;
  checkDatabase: () => Promise<unknown>;
  authRouter?: Router;
  usersRouter?: Router;
  adminRouter?: Router;
  setupRouter?: Router;
  calendarRouter?: Router;
  consultationRouters?: { user: Router; admin: Router };
  newsRouter?: Router;
  copilotRouter?: Router;
  contactRouter?: Router;
};

const transientDatabaseCodes = new Set(['53300', '57P01', '57P02', '57P03', '55P03', '57014', '40P01', '40001', 'ECONNREFUSED',
  'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);

function databaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? error.code : undefined;
  return (typeof code === 'string' && (code.startsWith('08') || transientDatabaseCodes.has(code)))
    || /^(Connection terminated|Connection terminated due to connection timeout|timeout exceeded when trying to connect|Query read timeout)$/.test(error.message)
    || (error.cause !== error && databaseUnavailable(error.cause));
}

export function createApp({ logger, checkDatabase, authRouter, usersRouter, adminRouter, setupRouter, calendarRouter, consultationRouters, newsRouter, copilotRouter, contactRouter }: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    res.setHeader('X-Request-Id', requestId);
    res.once('finish', () => {
      const route = req.route?.path;
      logger.info({
        requestId,
        method: req.method,
        route: typeof route === 'string' ? route : 'unmatched',
        statusCode: res.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      }, 'Request completed');
    });
    next();
  });

  app.get('/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await checkDatabase();
      res.status(200).json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  if (authRouter) app.use('/api/v1/auth', authRouter);
  if (usersRouter) app.use('/api/v1/users', usersRouter);
  if (consultationRouters) {
    app.use('/api/v1/consultations', consultationRouters.user);
    app.use('/api/v1/admin/consultations', consultationRouters.admin);
  }
  if (adminRouter) app.use('/api/v1/admin', adminRouter);
  if (setupRouter) app.use('/api/v1/setups', setupRouter);
  if (calendarRouter) app.use('/api/v1/calendar', calendarRouter);
  if (newsRouter) app.use('/api/v1/news', newsRouter);
  if (contactRouter) app.use('/api/v1/contact', contactRouter);
  if (copilotRouter) app.use('/api/v1/copilot', copilotRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) return next(new Error('Unhandled request error'));
    if (error instanceof AuthError) {
      if (error.retryAfter !== undefined) res.setHeader('Retry-After', error.retryAfter);
      res.status(error.status).json({ error: { code: error.code, message: error.message } });
      return;
    }
    if (databaseUnavailable(error)) {
      res.setHeader('Retry-After', '2');
      logger.warn({ requestId: res.getHeader('X-Request-Id') }, 'Database temporarily unavailable');
      res.status(503).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'Snyprr is temporarily unavailable. Try again.' } });
      return;
    }
    if (typeof error === 'object' && error !== null && 'type' in error) {
      if (error.type === 'entity.parse.failed') {
        res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'The request must contain valid JSON.' } });
        return;
      }
      if (error.type === 'entity.too.large') {
        res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'The request body is too large.' } });
        return;
      }
    }
    logger.error({ requestId: res.getHeader('X-Request-Id') }, 'Unhandled request error');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
  };
  app.use(handleError);

  return app;
}
