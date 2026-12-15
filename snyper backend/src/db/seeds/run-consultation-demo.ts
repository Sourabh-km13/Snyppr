import { config as loadEnvironment } from 'dotenv';
import { readDatabaseUrl } from '../../config.ts';
import { isLocalDevelopmentDatabase } from '../../modules/admin/admin-development.config.ts';
import { createDatabase } from '../client.ts';
import { seedConsultationDemo } from './consultation-demo.seed.ts';

loadEnvironment({ quiet: true });

try {
  const databaseUrl = readDatabaseUrl(process.env.DATABASE_URL);
  if (process.env.NODE_ENV !== 'development' || !isLocalDevelopmentDatabase(databaseUrl)) {
    throw new Error('Consultation examples require the local Compose development database.');
  }
  const { db, pool } = createDatabase(databaseUrl);
  try {
    const count = await seedConsultationDemo(db);
    console.info(`Inserted ${count} demo consultations. Existing records and email delivery were left untouched.`);
  } catch {
    throw new Error('Consultation examples could not be seeded. Check migrations and the local development account seed.');
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Consultation examples could not be seeded.');
  process.exitCode = 1;
}
