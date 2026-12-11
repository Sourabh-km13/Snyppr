import { config as loadEnvironment } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import { readDatabaseUrl } from './src/config.ts';

loadEnvironment({ quiet: true });

export default defineConfig({
  schema: './src/db/schemas/*.schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: readDatabaseUrl(process.env.DATABASE_URL) },
  strict: true,
});
