import { config as loadEnvironment } from 'dotenv';
import { isLocalDevelopmentDatabase } from '../../modules/admin/admin-development.config.ts';
import { readDatabaseUrl } from '../../config.ts';
import { createDatabase } from '../client.ts';
import { seedDevelopmentAdmin, seedDevelopmentUsers } from './development.seed.ts';
import { seedCatalogs } from './catalog.seed.ts';

loadEnvironment({ quiet: true });

async function run() {
  const databaseUrl = readDatabaseUrl(process.env.DATABASE_URL);
  const includeDevelopmentFixtures = process.argv.includes('--development');
  if (includeDevelopmentFixtures && (process.env.NODE_ENV !== 'development' || !isLocalDevelopmentDatabase(databaseUrl))) {
    console.error('The development seed requires NODE_ENV=development and the local Compose development database.');
    process.exitCode = 1;
    return;
  }
  const { db, pool } = createDatabase(databaseUrl);
  try {
    await seedCatalogs(db);
    console.info('Role and plan catalogs are ready.');
    if (includeDevelopmentFixtures) {
      await seedDevelopmentAdmin(db);
      await seedDevelopmentUsers(db);
      console.info('Development administrator and demo users are ready.');
    }
  } finally {
    await pool.end();
  }
}

run().catch((error: unknown) => {
  const collision = error instanceof Error && error.message === 'The development admin email is in use by a different account.';
  console.error(collision ? error.message : 'Database seed failed. Check DATABASE_URL, PostgreSQL connectivity, and migration status.');
  process.exitCode = 1;
});
