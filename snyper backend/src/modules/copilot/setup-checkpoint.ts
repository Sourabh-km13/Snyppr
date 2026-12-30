import { config as loadEnvironment } from 'dotenv';
import { readDatabaseUrl } from '../../config.ts';
import { createDatabase } from '../../db/client.ts';
import { createCopilotCheckpointer } from './copilot-checkpoint.ts';

loadEnvironment({ quiet: true });

async function setupCheckpoint() {
  const databaseUrl = readDatabaseUrl(process.env.DATABASE_URL);
  const { pool } = createDatabase(databaseUrl);
  try {
    await createCopilotCheckpointer(pool).setup();
    console.info('Co-pilot checkpoint schema is ready.');
  } finally {
    await pool.end();
  }
}

try {
  await setupCheckpoint();
} catch {
  console.error('Co-pilot checkpoint setup failed. Check the database connection and migration role permissions.');
  process.exitCode = 1;
}
