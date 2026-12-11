import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { tradeSetups } from '../src/db/schemas/trade-setups.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { setupTelegramAlerts, setupTelegramLinks } from '../src/db/schemas/setup-telegram.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSetupService } from '../src/modules/trade-setups/setup.service.ts';
import { updateFromTrades } from '../src/modules/trade-setups/setup-tracking.service.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db } = useTestDatabase();
const service = createSetupService(db);
const makeUser = async (email: string, roleCode = 'USER') => (await db.insert(users)
  .values({ email: email + '@example.test', roleCode, fullName: 'Setup Tester', phone: '+919876543210', passwordHash: '-', emailVerifiedAt: new Date() })
  .returning({ id: users.id }))[0]!.id;
const terms = (symbol: string) => ({
  requestId: randomUUID(), symbol, direction: 'LONG', entryLow: '100', entryHigh: '102', targetOne: '105', targetTwo: '110', stop: '95',
});

test('free checks debit once, paid checks are included and archives respect unlocks', async () => {
  const admin = await makeUser('admin', 'ADMIN');
  const free = await makeUser('free');
  const other = await makeUser('other');
  const paid = await makeUser('paid');
  const now = Date.now();
  const expiry = new Date(now + 3600000);
  await db.insert(subscriptions).values({ userId: paid, planCode: 'PREMIUM', startsAt: new Date(now - 3600000), endsAt: expiry, scheduledEndsAt: expiry });
  await db.insert(setupTelegramLinks).values([{ userId: paid, chatId: 21454 }, { userId: other, chatId: 31784 }]);
  const pending = randomUUID();
  const empty = await Promise.all([service.check(free, 'BTCUSDT', pending), service.check(free, 'BTCUSDT', pending)]);
  assert.deepEqual(empty, [{ setupId: null, balance: 17, debit: 3 }, { setupId: null, balance: 17, debit: 3 }]);
  const draft = terms('BTCUSDT');
  const [a, b] = await Promise.all([service.publish(admin, draft), service.publish(admin, draft)]);
  assert.equal(a.id, b.id);
  assert.deepEqual((await db.select({ userId: setupTelegramAlerts.userId }).from(setupTelegramAlerts).where(eq(setupTelegramAlerts.setupId, a.id))).map(user => user.userId), [paid]);
  await assert.rejects(service.publish(admin, terms('BTCUSDT')), { code: 'PAIR_OCCUPIED' });
  await assert.rejects(service.open(free, a.id), { code: 'SETUP_LOCKED' });
  const included = await service.check(paid, 'BTCUSDT', randomUUID());
  assert.equal(included.debit, 0);
  const receipt = await service.check(free, 'BTCUSDT', randomUUID());
  assert.deepEqual(receipt, { setupId: a.id, balance: 14, debit: 3 });
  assert.equal((await service.readAccess(free, 'BTCUSDT')).unlockedSetupId, a.id);
  const canceled = await service.manage(admin, a.id, 'cancel', undefined);
  assert.equal(canceled.state, 'CANCELLED');
  assert.equal((await service.open(free, a.id)).reference, '100.00000000');
  assert.equal((await service.readAccess(free)).balance, 14);
  const archive = await service.archive(other, 0);
  const report = await service.analytics('30d');
  assert.deepEqual(report.find(row => row.symbol === 'BTCUSDT'), {
    symbol: 'BTCUSDT', direction: 'LONG', closed: 1, entered: 0, targetHits: 0, stopped: 0,
  });
  assert.equal(archive.items[0]?.canOpen, false);
  assert.equal('entryLow' in archive.items[0]!, false);
  assert.equal('price' in archive.items[0]!.events[0]!, false);
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, true);
  await db.update(subscriptions).set({ endsAt: new Date(now - 1000), terminationReason: 'fixture ended' }).where(eq(subscriptions.userId, paid));
  assert.equal((await service.archive(paid, 0)).items[0]?.canOpen, false);
  await assert.rejects(service.open(paid, a.id), { code: 'SETUP_LOCKED' });
  assert.equal((await service.readAccess(paid)).balance, 20);
  assert.notEqual((await service.publish(admin, terms('BTCUSDT'))).id, a.id);
  for (let index = 0; index < 5; index++) await service.check(other, 'ETHUSDT', randomUUID());
  const concurrent = await Promise.allSettled([service.check(other, 'ETHUSDT', randomUUID()), service.check(other, 'ETHUSDT', randomUUID())]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await service.readAccess(other)).balance, 2);
});

test('exact trade touches record entry, TP1, and stop without guessing across a jumped zone', async () => {
  const admin = await makeUser('market-admin', 'ADMIN');
  const publication = await service.publish(admin, terms('SOLUSDT'));
  const [setup] = await db.select().from(tradeSetups).where(eq(tradeSetups.id, publication.id));
  assert.ok(setup);
  const start = +setup.publishedAt;
  const trades = ['99', '103', '100.4', '105', '94.9', '110'].map((p, index) => ({ a: index + 1, T: start + index + 1, p }));
  const result = updateFromTrades(setup, trades, true);
  assert.equal(result.state, 'TP1_STOP');
  assert.deepEqual(result.events.map(event => [event.kind, event.tradeId]), [['ENTRY', 3], ['TP1', 4], ['STOP', 5]]);
  const direct = updateFromTrades(setup, [trades[2]!, trades[5]!], true);
  assert.equal(direct.state, 'TP2');
  assert.deepEqual(direct.events.map(event => event.kind), ['ENTRY', 'TP1', 'TP2']);
});
