import type { Logger } from 'pino';
import { purgeActivity } from '../modules/activity/activity-retention.service.ts';
import { purgeTemporaryCredentials } from '../modules/auth/services/credential-cleanup.service.ts';
import { purgeSetupAnalysisDiagnostics } from '../modules/trade-setups/setup-analysis.service.ts';
import type { TelegramConfig } from '../modules/trade-setups/setup-telegram.config.ts';
import { maintainTelegram } from '../modules/trade-setups/setup-telegram-worker.ts';
import type { Database } from './client.ts';

export function scheduleDatabaseMaintenance(db: Database, logger: Logger, telegram?: TelegramConfig,
  maintainConsultations?: () => Promise<void>, reconcileSessions?: () => Promise<void>) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void>;
  let nextAnalysisCleanup = 0;

  function sweep() {
    const now = new Date();
    const analysisCleanup = +now >= nextAnalysisCleanup ? purgeSetupAnalysisDiagnostics(db, now).then(() => {
      nextAnalysisCleanup = +now + 24 * 60 * 60_000;
    }).catch(() => { logger.error('Setup analysis retention cleanup failed'); }) : undefined;
    pending = Promise.all([
      purgeTemporaryCredentials(db, now).catch(() => { logger.error('Temporary credential cleanup failed'); }),
      purgeActivity(db, now).catch(() => { logger.error('Activity cleanup failed'); }),
      maintainTelegram(db, logger, telegram).catch(() => { logger.error('Telegram retention cleanup failed'); }),
      maintainConsultations?.().catch(() => { logger.error('Consultation lifecycle maintenance failed'); }),
      reconcileSessions?.().catch(() => { logger.error('Session limit reconciliation failed'); }),
      analysisCleanup,
    ]).then(() => {
      if (!stopped) timer = setTimeout(sweep, 60_000).unref();
    });
  }

  sweep();
  return () => {
    stopped = true;
    clearTimeout(timer);
    return pending;
  };
}
