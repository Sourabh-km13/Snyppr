import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { createDatabase } from '../src/db/client.ts';
import { seedCatalogs } from '../src/db/seeds/catalog.seed.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';

test('a populated legacy database upgrades with quarantine, history and no verified legacy links', async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.equal(url.hostname + ':' + url.port + url.pathname, '127.0.0.1:55433/snyper_test');
  const control = new Pool({ connectionString: url.href, connectionTimeoutMillis: 3000 });
  const name = 'telegram_upgrade_' + randomUUID().replaceAll('-', '');
  await control.query('CREATE DATABASE ' + name);
  url.pathname = '/' + name;
  const { db, pool } = createDatabase(url.href);
  async function apply(migration) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const statement of migration.sql) if (statement.trim()) await client.query(statement);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
  try {
    const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    const { entries } = JSON.parse(await readFile(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
    const legacy = entries.findIndex(entry => entry.tag === '0016_market_news');
    const verification = entries.findIndex(entry => entry.tag.endsWith('_setup_telegram_verification'));
    assert.ok(legacy >= 0 && verification > legacy);
    for (const migration of migrations.slice(0, legacy + 1)) await apply(migration);
    await seedCatalogs(db);
    const actors = await db.insert(users).values(Array.from({ length: 3 }, (_, index) => ({
      email: 'upgrade-' + index + '@example.test', fullName: 'Upgrade fixture', roleCode: 'USER',
      phone: '+919876543210', passwordHash: '-', emailVerifiedAt: new Date(),
    }))).returning({ id: users.id });
    const setupId = randomUUID();
    const release = new Date('2026-12-16T12:00:00.000Z');
    await db.insert(tradeSetups).values({
      id: setupId, publisherId: actors[0].id, symbol: 'BTCUSDT', direction: 'LONG', entryLow: '100', entryHigh: '102',
      targetOne: '105', targetTwo: '110', stop: '95', releasedAt: release,
      explanation: { thesis: 'Fixture explanation.', evidence: 'Evidence.', entry: 'Entry zone.', invalidation: 'Stop.' },
    });
    for (const [index, state] of ['PENDING', 'SENDING', 'SENT'].entries()) {
      await pool.query('insert into setup_telegram_links(user_id, chat_id, link_hash, link_expires_at) values($1,$2,$3,now())',
        [actors[index].id, index + 987000, 'old-hash-' + index]);
      await pool.query('insert into setup_telegram_alerts(setup_id,user_id,recipient_chat_id,state) values($1,$2,$3,$4)',
        [setupId, actors[index].id, index + 987000, state]);
    }
    for (const migration of migrations.slice(legacy + 1, verification + 1)) await apply(migration);
    const { rows: alerts } = await pool.query('select state, recipient_chat_id from setup_telegram_alerts order by state');
    assert.deepEqual(alerts, ['SENT', 'SUPPRESSED', 'UNCERTAIN'].map(state => ({ state, recipient_chat_id: null })));
    const { rows: links } = await pool.query('select generation, link_hash, reachable, enabled from setup_telegram_links');
    assert.deepEqual(links, Array.from({ length: 3 }, () => ({ generation: null, link_hash: null, reachable: false, enabled: false })));
    const { rows: [{ released_at }] } = await pool.query('select released_at from trade_setups where id = $1', [setupId]);
    assert.equal(+released_at, +release);
    await assert.rejects(pool.query('update setup_telegram_alerts set state = $1 where state = $2', ['PENDING', 'SUPPRESSED']),
      { constraint: 'setup_telegram_alert_claim' });
  } finally {
    await pool.end();
    await control.query('DROP DATABASE ' + name);
    await control.end();
  }
});
