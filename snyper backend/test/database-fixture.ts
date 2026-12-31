import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnvironment } from 'dotenv';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { readDatabaseUrl } from '../src/config.ts';
import { createDatabase } from '../src/db/client.ts';
import { seedCatalogs } from '../src/db/seeds/catalog.seed.ts';

let phoneSequence = 0;

export function nextTestPhone() {
  return '+916000' + String(++phoneSequence).padStart(6, '0');
}

export function useTestDatabase() {
  loadEnvironment({ quiet: true });
  const url = new URL(readDatabaseUrl(process.env.TEST_DATABASE_URL, 'TEST_DATABASE_URL'));
  if (url.hostname !== '127.0.0.1' || url.port !== '55433' || url.pathname !== '/snyper_test') {
    throw new Error('Integration tests require the local Compose db-test service on 127.0.0.1:55433.');
  }

  const databaseName = 'integration_' + randomUUID().replaceAll('-', '');
  const control = new Pool({ connectionString: url.href, connectionTimeoutMillis: 3_000 });
  url.pathname = '/' + databaseName;
  const { db, pool } = createDatabase(url.href);
  let databaseCreated = false;

  before(async () => {
    await control.query('CREATE DATABASE ' + databaseName);
    databaseCreated = true;
    const options = { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) };
    await migrate(db, options);
    await migrate(db, options);
    await seedCatalogs(db);
    await seedCatalogs(db);
  });

  after(async () => {
    try {
      await pool.end();
      if (databaseCreated) await control.query('DROP DATABASE ' + databaseName);
    } finally {
      await control.end();
    }
  });
  return { db, pool };
}
