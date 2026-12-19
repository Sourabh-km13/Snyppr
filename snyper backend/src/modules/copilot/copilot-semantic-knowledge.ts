import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { principles, principlesById, retrievePrinciples } from './copilot-knowledge.ts';

const dimensions = 768;
const revision = createHash('sha256').update(JSON.stringify(principles)).digest('hex');
const vector = z.array(z.number().finite()).length(dimensions).refine(values => values.some(value => value !== 0));
const responseShape = z.object({ embeddings: z.array(vector) });

export function readLocalEmbeddings(env: NodeJS.ProcessEnv) {
  const model = env.COPILOT_EMBEDDING_MODEL?.trim();
  if (!model) return undefined;
  if (!/^[A-Za-z0-9_./:-]{1,120}$/.test(model) || /(?:^|[/:])cloud(?:$|[/:])|-cloud(?:$|[/:])/i.test(model)) {
    throw new Error('COPILOT_EMBEDDING_MODEL must name an approved local model');
  }
  const origin = new URL(env.COPILOT_EMBEDDING_ORIGIN || 'http://127.0.0.1:11434');
  if (origin.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(origin.hostname)
    || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('COPILOT_EMBEDDING_ORIGIN must be a loopback HTTP origin');
  }
  return { endpoint: new URL('/api/embed', origin), model };
}

type LocalEmbeddings = NonNullable<ReturnType<typeof readLocalEmbeddings>>;

async function embed(config: LocalEmbeddings, input: string[], signal: AbortSignal) {
  const response = await fetch(config.endpoint, { method: 'POST', signal, redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: config.model, input, dimensions, truncate: false }) });
  if (!response.ok) throw new Error('Local knowledge embedding request failed');
  const { embeddings } = responseShape.parse(await response.json());
  if (embeddings.length !== input.length) throw new Error('Local knowledge embedding count did not match');
  return embeddings.map(values => JSON.stringify(values));
}

export async function seedCopilotKnowledge(db: Database, config: LocalEmbeddings) {
  const embeddings = await embed(config, principles.map(note => [note.tags.join(', '), note.concept, note.applies, note.example].join('\n')),
    AbortSignal.timeout(60_000));
  await db.transaction(async tx => {
    await tx.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS copilot_knowledge_vectors (
      note_id text NOT NULL, model text NOT NULL, source_revision text NOT NULL, embedding vector(768) NOT NULL,
      PRIMARY KEY (note_id, model, source_revision))`);
    for (const [index, note] of principles.entries()) {
      await tx.execute(sql`INSERT INTO copilot_knowledge_vectors (note_id, model, source_revision, embedding)
        VALUES (${note.id}, ${config.model}, ${revision}, ${embeddings[index]}::vector)
        ON CONFLICT (note_id, model, source_revision) DO UPDATE SET embedding = excluded.embedding`);
    }
  });
}

export function createKnowledgeRetriever(db: Database, config: LocalEmbeddings | undefined, onUnavailable: () => void) {
  let retryAfter = 0;
  return async (text: string, experience: string | string[] | undefined, signal: AbortSignal) => {
    const lexical = retrievePrinciples(text, experience);
    if (!config || lexical.length === 2 || Date.now() < retryAfter) return lexical;
    try {
      const [embedding] = await embed(config, [text], AbortSignal.any([signal, AbortSignal.timeout(2_000)]));
      const { rows } = await db.transaction(async tx => {
        await tx.execute(sql`SET LOCAL statement_timeout = '2s'`);
        return tx.execute<{ noteId: string }>(sql`SELECT note_id AS "noteId" FROM copilot_knowledge_vectors
          WHERE model = ${config.model} AND source_revision = ${revision} AND (embedding <=> ${embedding}::vector) < 0.5
          ORDER BY embedding <=> ${embedding}::vector, note_id LIMIT 2`);
      });
      const matched = new Set(lexical.map(note => note.id));
      return [...lexical, ...principlesById(rows.map(row => row.noteId)).filter(note => !matched.has(note.id))].slice(0, 2);
    } catch (error) {
      if (signal.aborted) throw error;
      retryAfter = Date.now() + 60_000;
      onUnavailable();
      return lexical;
    }
  };
}
