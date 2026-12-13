import type { Logger } from 'pino';
import { purgeActivity } from '../modules/activity/activity-retention.service.ts';
import { purgeTemporaryCredentials } from '../modules/auth/services/credential-cleanup.service.ts';
import { purgeSetupAnalysisDiagnostics } from '../modules/trade-setups/setup-analysis.service.ts';
import type { Database } from './client.ts';

export function scheduleDatabaseMaintenance(db: Database, logger: Logger) {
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
