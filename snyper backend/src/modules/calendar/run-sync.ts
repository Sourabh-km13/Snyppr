import { config as loadEnvironment } from 'dotenv';
import { pino } from 'pino';
import { readDatabaseUrl } from '../../config.ts';
import { createDatabase } from '../../db/client.ts';
import { readCalendarConfig } from './calendar.config.ts';
import { calendarReader } from './reader.ts';
import { syncDue } from './sync.service.ts';

loadEnvironment({ quiet: true });
const config = readCalendarConfig(process.env);
if (!config.sync) throw new Error('Set CALENDAR_SYNC_ENABLED=true to run calendar ingestion');
const { db, pool } = createDatabase(readDatabaseUrl(process.env.DATABASE_URL));
const logger = pino();
pool.on('error', () => logger.error('Calendar database connection failed'));
try {
  const ok = await syncDue(db, logger, config.sources, calendarReader(config.agent, config.fredApiKey), new AbortController().signal, config.marketEvents);
  if (!ok) process.exitCode = 1;
} finally {
  await pool.end();
}
