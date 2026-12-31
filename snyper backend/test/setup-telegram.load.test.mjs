import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { pino } from 'pino';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { readSetupTelegram } from '../src/modules/trade-setups/setup-telegram.config.ts';
import { startSetupTelegram } from '../src/modules/trade-setups/setup-telegram-worker.ts';
import { createSetupService } from '../src/modules/trade-setups/setup.service.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const config = readSetupTelegram({
  SETUP_TELEGRAM_ENABLED: 'true', SETUP_TELEGRAM_BOT_TOKEN: '12345:fixture-only',
  SETUP_TELEGRAM_BOT_USERNAME: 'snyppr_test_bot', SETUP_TELEGRAM_LINK_ORIGIN: 'https://workspace.example.test',
  SETUP_TELEGRAM_LINK_SECRET: 'a'.repeat(64),
});

const slow = process.env.SNYPPER_TELEGRAM_LOAD_DEGRADED === 'true';

test('one release attempts 1,000 distinct recipients within 120 seconds', { timeout: 125_000 }, async () => {
  const [{ id: admin }] = await db.insert(users).values({
    email: 'load-admin@example.test', fullName: 'Fixture administrator', phone: '+919876543210',
    passwordHash: '-', roleCode: 'ADMIN', emailVerifiedAt: new Date(),
  }).returning({ id: users.id });
  await db.execute(sql`
    with accounts as (
      insert into users(email, full_name, phone, password_hash, email_verified_at, status)
      select 'load-' || i || '@example.test', 'Fixture user', '+917' || lpad(i::text, 9, '0'), '-', now(),
        (case when i = 1001 then 'SUSPENDED' else 'ACTIVE' end)::account_status
      from generate_series(1, 1004) as i returning id, email
    ), recipients as (
      select id, split_part(split_part(email, '@', 1), '-', 2)::bigint as chat from accounts
    ), grants as (
      insert into subscriptions (user_id, plan_code, starts_at, ends_at, scheduled_ends_at)
      select id, 'PREMIUM', now(), now() + interval '1 hour', now() + interval '1 hour' from recipients
    )
    insert into setup_telegram_links (user_id, chat_id, telegram_user_id, bot_id, generation, verified_at, reachable, enabled)
    select id, chat, chat, case when chat = 1003 then 98765 else 12345 end, gen_random_uuid(), now(), true, chat <> 1002
    from recipients where chat <> 1004
  `);
  const setup = createSetupService(db, undefined, undefined, config.botId);
  const draft = await setup.publish(admin, { requestId: randomUUID(), symbol: 'BTCUSDT', direction: 'LONG',
    entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95' });
  async function track() {
    await db.update(tradeSetups).set({ trackedThroughAt: sql`statement_timestamp()`, trackingReadyAt: sql`statement_timestamp()` })
      .where(eq(tradeSetups.id, draft.id));
  }
  await db.update(tradeSetups).set({ explanation: {
    thesis: 'Fixture explanation.', evidence: 'Fixture evidence.', entry: 'Entry zone.', invalidation: 'Stop.',
  } }).where(eq(tradeSetups.id, draft.id));
  await track();
  const timer = setInterval(() => void track().catch(() => {}), 4_000);
  const accepted = [];
  const attempted = [];
  const starts = [];
  let inFlight = 0;
  let peak = 0;
  const stop = startSetupTelegram(db, pool, pino({ level: 'silent' }), config, {
    async verify() { return true; },
    async poll(_offset, signal) { await delay(25_000, undefined, { signal }); return []; },
    async send(message, signal) {
      starts.push(performance.now());
      attempted.push(message);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await delay(slow ? 400 : 100, undefined, { signal });
      inFlight--;
      if (slow && message.chat_id === 500) return { kind: 'throttled', retryMs: 1_250 };
      accepted.push(message);
      return { kind: 'sent' };
    },
  });
  try {
    await setup.manage(admin, draft.id, 'release', undefined, randomUUID(), draft.version);
    const committedAt = performance.now();
    const expectedAcceptances = slow ? 999 : 1000;
    while (accepted.length < expectedAcceptances && performance.now() - committedAt < 120_000) await delay(100);
    const elapsed = performance.now() - committedAt;
    const maxStarts = starts.reduce((maximum, start, index) => {
      let end = index;
      while (starts[end] < start + 1_000) end++;
      return Math.max(maximum, end - index);
    }, 0);
    console.log(JSON.stringify({ degraded: slow, elapsedSeconds: elapsed / 1000, accepted: accepted.length, attempts: starts.length, maxStarts, peak }));
    assert.ok(elapsed <= 120_000);
    assert.equal(accepted.length, expectedAcceptances);
    assert.deepEqual(attempted.map(message => message.chat_id).sort((a, b) => a - b), Array.from({ length: 1000 }, (_, index) => index + 1));
    assert.ok(attempted.every(message => !('allow_paid_broadcast' in message)));
    if (slow) assert.ok(accepted.every(message => message.chat_id !== 500));
    assert.ok(maxStarts <= 20);
    assert.ok(peak <= 8);
  } finally {
    clearInterval(timer);
    await stop();
  }
});
