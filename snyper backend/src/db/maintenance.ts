import type { Logger } from 'pino';
import { purgeActivity } from '../modules/activity/activity-retention.service.ts';
import { purgeTemporaryCredentials } from '../modules/auth/services/credential-cleanup.service.ts';
import type { Database } from './client.ts';

export function scheduleDatabaseMaintenance(db: Database, logger: Logger) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void>;

  function sweep() {
    const now = new Date();
    pending = Promise.all([
      purgeTemporaryCredentials(db, now).catch(() => { logger.error('Temporary credential cleanup failed'); }),
      purgeActivity(db, now).catch(() => { logger.error('Activity cleanup failed'); }),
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
