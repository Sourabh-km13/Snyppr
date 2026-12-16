import { config as loadEnvironment } from 'dotenv';
import { pino } from 'pino';
import { readDatabaseUrl } from '../../config.ts';
import { createDatabase } from '../../db/client.ts';
import { readNewsConfig } from './news.config.ts';
import { newsReader } from './news.reader.ts';
import { syncNewsDue } from './news.sync.service.ts';

loadEnvironment({ quiet: true });
const config = readNewsConfig(process.env);
if (!config.sync) throw new Error('Set NEWS_SYNC_ENABLED=true to run news ingestion');
const { db, pool } = createDatabase(readDatabaseUrl(process.env.DATABASE_URL));
const logger = pino();
pool.on('error', () => logger.error('News database connection failed'));
try {
  const ok = await syncNewsDue(db, logger, config.feeds, newsReader(config.agent), new AbortController().signal);
  if (!ok) process.exitCode = 1;
} finally {
  await pool.end();
}
