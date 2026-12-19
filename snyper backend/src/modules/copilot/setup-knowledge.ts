import { config as loadEnvironment } from 'dotenv';
import { readDatabaseUrl } from '../../config.ts';
import { createDatabase } from '../../db/client.ts';
import { readLocalEmbeddings, seedCopilotKnowledge } from './copilot-semantic-knowledge.ts';

loadEnvironment({ quiet: true });
const config = readLocalEmbeddings(process.env);
if (!config) throw new Error('Set COPILOT_EMBEDDING_MODEL to a supported local model before building the knowledge index');
const { db, pool } = createDatabase(readDatabaseUrl(process.env.DATABASE_URL));
try {
  await seedCopilotKnowledge(db, config);
  console.info('Co-pilot knowledge vectors are ready.');
} catch {
  console.error('Co-pilot knowledge setup failed. Check the local model, its vector dimensions and pgvector permissions.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
