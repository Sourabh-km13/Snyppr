import { config as loadEnvironment } from 'dotenv';
import { pino } from 'pino';
import { allowsDevelopmentAdmin } from './modules/admin/admin-development.config.ts';
import { createAdminRouter } from './modules/admin/admin.routes.ts';
import { createContactRouter } from './modules/contact/contact.routes.ts';
import { isEmail } from './modules/email/email.validator.ts';
import { createApp } from './app.ts';
import { readAuthConfig } from './modules/auth/auth.config.ts';
import { createResendTransport } from './modules/email/email.transport.ts';
import { createOtpMailer } from './modules/auth/utils/otp-email.util.ts';
import { createAuthRouter } from './modules/auth/auth.routes.ts';
import { createAuthService } from './modules/auth/services/auth.service.ts';
import { createSessionService } from './modules/auth/services/session.service.ts';
import { readAdminPolicy } from './modules/auth/services/admin-session.config.ts';
import { readConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { scheduleDatabaseMaintenance } from './db/maintenance.ts';
import { createUsersRouter } from './modules/users/users.routes.ts';
import { createConsultationRouters } from './modules/consultations/consultation.routes.ts';
import { readCalendarConfig } from './modules/calendar/calendar.config.ts';
import { createCalendarRouter } from './modules/calendar/calendar.routes.ts';
import { calendarReader } from './modules/calendar/reader.ts';
import { startCalendar } from './modules/calendar/sync.service.ts';
import { readNewsConfig } from './modules/news/news.config.ts';
import { newsReader } from './modules/news/news.reader.ts';
import { createNewsRouter } from './modules/news/news.routes.ts';
import { startNews } from './modules/news/news.sync.service.ts';

import { createSetupRouter } from './modules/trade-setups/setup.routes.ts';
import { startSetupTracking } from './modules/trade-setups/setup-tracking.service.ts';

import { startSetupAnalysis } from './modules/trade-setups/setup-analysis.service.ts';
import { createSetupStatusFeed } from './modules/trade-setups/setup-status.ts';

import { readSetupTelegram } from './modules/trade-setups/setup-telegram.config.ts';
import { startSetupTelegram } from './modules/trade-setups/setup-telegram-worker.ts';
import { readCopilotConfig } from './modules/copilot/copilot.config.ts';
import { createSpotQuoteReader } from './modules/copilot/copilot-market.ts';

loadEnvironment({ quiet: true });

async function start() {
  const config = readConfig(process.env);
  const calendar = readCalendarConfig(process.env);
  const news = readNewsConfig(process.env);
  const copilot = readCopilotConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  const copilotModules = copilot.enabled ? await Promise.all([
    import('./modules/copilot/copilot.routes.ts'), import('./modules/copilot/copilot-profile-notes.ts'),
  ]) : undefined;
  const chatWorker = copilot.enabled && copilot.chatEnabled ? await import('./modules/copilot/copilot-chat-worker.ts') : undefined;
  const logger = pino({ level: config.logLevel });
  const { db, pool } = createDatabase(config.databaseUrl);
  pool.on('error', () => logger.error('An idle PostgreSQL connection failed'));

  const transport = createResendTransport(authConfig.resendApiKey);
  const contactEmailTo = process.env.CONTACT_EMAIL_TO?.trim() || undefined;
  if (contactEmailTo && !isEmail(contactEmailTo)) throw new Error('CONTACT_EMAIL_TO must be a valid email address');
  const contactTransport = authConfig.resendApiKey === 'local-test-unconfigured' ? undefined : transport;
  if (contactEmailTo && !contactTransport) {
    logger.warn('Contact email is disabled because RESEND_API_KEY is the local setup placeholder');
  }
  const mailer = createOtpMailer(transport, { from: authConfig.emailFrom, origin: authConfig.origin });
  const developmentAdmin = allowsDevelopmentAdmin(process.env.NODE_ENV, config.host, authConfig.origin, config.databaseUrl);
  const adminPolicy = readAdminPolicy(process.env, authConfig.origin, developmentAdmin);
  const sessions = createSessionService({
    db, accessSecret: authConfig.accessSecret, rateSecret: authConfig.otpSecret, issuer: authConfig.origin, adminPolicy,
    enforceSessionLimits: process.env.SESSION_LIMITS_ENABLED === 'true'
      || (process.env.NODE_ENV !== 'production' && process.env.SESSION_LIMITS_ENABLED !== 'false'),
    recoverRefresh: process.env.SESSION_REFRESH_RECOVERY_ENABLED !== 'false',
  });
  const contactRouter = createContactRouter({
    allowedOrigins: authConfig.allowedOrigins, from: authConfig.emailFrom, to: contactEmailTo, transport: contactTransport,
    onDeliveryFailure: providerStatus => logger.warn({ providerStatus }, 'Contact email delivery could not be confirmed'),
    history: { db, sessions, onStatusUpdateFailure: () => logger.warn('Contact request delivery status could not be saved') },
  });
  const auth = createAuthService({ db, secret: authConfig.otpSecret, mailer, logger, sessions });
  const authRouter = createAuthRouter(auth, sessions, { ...authConfig, localOtpDetails: developmentAdmin });
  const usersRouter = createUsersRouter(db, sessions);
  const adminRouter = adminPolicy ? createAdminRouter(db, sessions, authConfig.allowedOrigins) : undefined;
  const telegram = readSetupTelegram(process.env);
  const calendarRouter = calendar.enabled ? createCalendarRouter(db, sessions, calendar.sources, calendar.marketEvents) : undefined;
  const newsRouter = news.enabled ? createNewsRouter(db, sessions, news.feeds) : undefined;
  const copilotRouter = copilot.enabled ? copilotModules?.[0].createCopilotRouter(db, sessions, copilot, pool) : undefined;
  const consultationRouters = createConsultationRouters(db, sessions, transport, { from: authConfig.emailFrom, origin: authConfig.origin },
    () => logger.warn('Consultation email delivery could not be confirmed'));
  const statusFeed = createSetupStatusFeed(db, () => logger.warn('Setup status listener disconnected. Reconnecting.'));
  const app = createApp({ logger, authRouter, usersRouter, adminRouter, calendarRouter, consultationRouters, newsRouter, copilotRouter, contactRouter,
    setupRouter: createSetupRouter(db, sessions, telegram, authConfig.accessSecret, statusFeed), checkDatabase: () => pool.query('SELECT 1') });
  let stopCalendar: (() => Promise<void>) | undefined;
  let stopNews: (() => Promise<void>) | undefined;
  let stopTelegram: (() => Promise<void>) | undefined;
  let stopAnalysis: (() => Promise<void>) | undefined;
  let stopTracking: (() => Promise<void>) | undefined;
  let stopCleanup: (() => Promise<void>) | undefined;
  let stopCopilotOnboarding: (() => Promise<void>) | undefined;
  let stopCopilotChat: (() => Promise<void>) | undefined;
  const server = app.listen(config.port, config.host);
  server.once('listening', () => {
    statusFeed.start();
    stopCleanup = scheduleDatabaseMaintenance(db, logger, telegram, consultationRouters.maintain, sessions.reconcileSessions);
    const setupWorkersEnabled = process.env.SETUP_WORKERS_ENABLED !== 'false';
    const tracking = setupWorkersEnabled ? startSetupTracking(db, logger) : undefined;
    stopTracking = tracking?.stop;
    if (copilot.enabled) stopCopilotOnboarding = copilotModules?.[1].startCopilotOnboardingMaintenance(db, copilot, logger);
    if (copilot.enabled && chatWorker) stopCopilotChat = chatWorker.startCopilotChatWorker(db, pool, copilot, logger, undefined,
      { news: news.enabled ? news.feeds : [], calendar: calendar.enabled ? calendar.sources : [] },
      tracking ? createSpotQuoteReader(tracking.readLatestTrade) : undefined);
    if (calendar.sync) stopCalendar = startCalendar(db, logger, calendar.sources, calendarReader(calendar.agent, calendar.fredApiKey), calendar.marketEvents);
    if (news.sync) stopNews = startNews(db, logger, news.feeds, newsReader(news.agent));
    if (setupWorkersEnabled) {
      stopAnalysis = startSetupAnalysis(db, logger, process.env);
      stopTelegram = startSetupTelegram(db, pool, logger, telegram);
    }
    logger.info({ port: config.port, host: config.host }, 'Backend listening');
  });

  server.once('error', (error: NodeJS.ErrnoException) => {
    logger.error({ code: error.code, port: config.port, host: config.host }, 'Backend failed to listen');
    process.exitCode = 1;
    void pool.end();
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    statusFeed.stop();
    const cleanup = Promise.all([stopCleanup?.(), stopTracking?.(), stopAnalysis?.(), stopTelegram?.(), stopCalendar?.(), stopNews?.(),
      stopCopilotOnboarding?.(), stopCopilotChat?.()]);
    server.close(() => {
      void Promise.resolve(cleanup).then(() => pool.end()).catch(() => {
        logger.error('Failed to close PostgreSQL connections');
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

try {
  await start();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Backend could not start.');
  process.exitCode = 1;
}
