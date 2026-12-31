import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { and, eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { calendarSyncState as state } from '../src/db/schemas/calendar-sync-state.schema.ts';
import { economicEvents as events } from '../src/db/schemas/economic-events.schema.ts';
import { marketEvents } from '../src/db/schemas/market-events.schema.ts';
import { planFeatures } from '../src/db/schemas/plan-features.schema.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { claimStream, finishStream, saveFigures, saveSchedule, trimHistory } from '../src/modules/calendar/calendar.repository.ts';
import { createMarketEventsController } from '../src/modules/calendar/calendar.controller.ts';
import { createCalendarRouter } from '../src/modules/calendar/calendar.routes.ts';
import type { Release } from '../src/modules/calendar/catalogue.ts';
import { isoDay, plusDays } from '../src/modules/calendar/dates.ts';
import { UpstreamError } from '../src/modules/calendar/reader.ts';
import { nextCalendarWake, startCalendar, syncDue } from '../src/modules/calendar/sync.service.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const logger = pino({ level: 'silent' });
const today = isoDay(new Date());
const tomorrow = plusDays(today, 1);
const signal = new AbortController().signal;

test('calendar reads use current session and plan, report outages and share one local snapshot', async (t) => {
  let clock = Date.now();
  const sessions = createSessionService({
    db, accessSecret: Buffer.alloc(32, 2), rateSecret: Buffer.alloc(32, 3),
    issuer: 'https://app.example.test', clock: () => new Date(clock), adminPolicy: { development: true },
  });
  const calendarRouter = createCalendarRouter(db, sessions, ['bea', 'eurostat']);
  const app = createApp({ logger, calendarRouter, checkDatabase: () => pool.query('SELECT 1') });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const list = '?from=' + tomorrow + '&to=' + plusDays(today, 2) + '&timeZone=Asia%2FKolkata';
  const get = (path: string, token = '') => fetch('http://127.0.0.1:' + addr.port + '/api/v1/calendar/events' + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  const password = 'Calendar test password';
  const passwordHash = await hashPassword(password);
  async function createAccount(label: string, paid?: string, expired = false) {
    const email = label + '@example.test';
    const [account] = await db.insert(users).values({
      email, fullName: label, phone: nextTestPhone(), roleCode: label === 'admin' ? 'ADMIN' : 'USER',
      passwordHash, emailVerifiedAt: new Date(),
    }).returning();
    assert.ok(account);
    const endsAt = new Date(clock + (expired ? -1 : 1) * 60000);
    if (paid) await db.insert(subscriptions).values({
      userId: account.id, planCode: paid, startsAt: new Date(clock - 120000), endsAt, scheduledEndsAt: endsAt,
    });
    const result = await sessions.signIn(email, password, '192.0.2.9');
    assert.ok('accessToken' in result);
    return result.accessToken;
  }
  const free = await createAccount('free');
  assert.equal((await get(list)).status, 401);
  assert.equal((await get('/bad?timeZone=UTC', 'invalid')).status, 401);
  assert.equal((await get(list, free)).status, 503);
  assert.equal((await get('/bad?timeZone=UTC', free)).status, 400);
  assert.equal((await get(list + '&timeZone=UTC', free)).status, 400);
  assert.equal((await get('?from=1900-01-01&to=1900-01-02&timeZone=UTC', free)).status, 400);

  let pulls = 0;
  const read = async (stream: string) => {
    pulls++;
    const body = stream === 'bea'
      ? 'SUMMARY:Personal Income and Outlays, November 2026\nDTSTART:' + today.replaceAll('-', '') + 'T230000Z'
      : 'SUMMARY:Inflation (HICP)\nDTSTART;VALUE=DATE:' + tomorrow.replaceAll('-', '');
    return 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:test\n' + body + '\nEND:VEVENT\nEND:VCALENDAR';
  };
  const sync = () => syncDue(db, logger, ['bea', 'eurostat'], read, signal);
  await Promise.all([sync(), sync()]);
  await sync();
  assert.equal(pulls, 2);
  const response = await get(list, free);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { events: rows, meta } = await response.json();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].displayDate, tomorrow);
  assert.equal(rows[1].precision, 'date_only');
  assert.equal(meta.sources[0].freshness, 'fresh');
  const detail = '/' + rows[0].id + '?timeZone=Asia%2FKolkata';
  assert.deepEqual((await (await get(detail, free)).json()).event, rows[0]);
  assert.equal((await get('/00000000-0000-0000-0000-000000000000?timeZone=UTC', free)).status, 404);
  assert.deepEqual((await (await get(list.replace('Asia%2FKolkata', 'UTC'), free)).json()).events, [rows[1]]);
  const empty = '?from=' + plusDays(today, 4) + '&to=' + plusDays(today, 6) + '&timeZone=UTC';
  assert.deepEqual((await (await get(empty, free)).json()).events, []);
  const admin = await createAccount('admin');
  const expired = await createAccount('expired', 'PREMIUM', true);
  const standard = await createAccount('standard', 'STANDARD');
  const premium = await createAccount('premium', 'PREMIUM');
  for (const token of [admin, standard, premium, expired]) {
    assert.deepEqual((await (await get(list, token)).json()).events, rows);
  }
  const mapping = and(eq(planFeatures.featureKey, 'economic_calendar'), eq(planFeatures.planCode, 'FREE'));
  await db.update(planFeatures).set({ enabled: false }).where(mapping);
  assert.equal((await get(list, free)).status, 403);
  assert.equal((await get(detail, expired)).status, 403);
  await db.delete(planFeatures).where(mapping);
  assert.equal((await get(detail, free)).status, 403);
  assert.equal((await get(detail, admin)).status, 200);
  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.email, 'standard@example.test'));
  assert.equal((await get(detail, standard)).status, 401);
  await sessions.logout(await sessions.authenticate(premium));
  assert.equal((await get(list, premium)).status, 401);
  assert.equal(pulls, 2);

  // Advance the persisted due time instead of sleeping through repeated worker restarts.
  const lastSuccess = new Date(Date.now() - 7 * 86400000);
  await db.update(state).set({ lastSuccess }).where(eq(state.stream, 'bea'));
  for (const [index, minutes] of [15, 30, 60, 60, 60, 60, 60, 1440].entries()) {
    await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'bea'));
    const before = Date.now();
    const failed = await syncDue(db, logger, ['bea'], async () => {
      if (minutes === 1440) throw new UpstreamError('http_403');
      throw new Error('timeout');
    }, new AbortController().signal);
    assert.equal(failed, false);
    const [retry] = await db.select().from(state).where(eq(state.stream, 'bea'));
    assert.ok(retry);
    assert.equal(retry.failures, index + 1);
    assert.equal(retry.failure, minutes === 1440 ? 'http_403' : 'network:Error');
    assert.deepEqual(retry.lastSuccess, lastSuccess);
    assert.ok(retry.nextDueAt.getTime() >= before + minutes * 60000);
    assert.ok(retry.nextDueAt.getTime() <= Date.now() + (minutes + 1) * 60000);
    await sync();
    assert.equal(pulls, 2);
  }
  const stale = await (await get(list, admin)).json();
  assert.deepEqual(stale.events, rows);
  assert.equal(stale.meta.sources[0].freshness, 'stale');
  assert.equal(stale.meta.sources[0].degraded, true);
  assert.equal(JSON.stringify(stale).includes('timeout'), false);
  await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'bea'));
  await sync();
  assert.equal(pulls, 3);
  const [recovered] = await db.select().from(state).where(eq(state.stream, 'bea'));
  assert.equal(recovered?.failures, 0);
  assert.deepEqual((await (await get(list, admin)).json()).events, rows);
  assert.equal((await (await get(list, admin)).json()).meta.sources[0].degraded, false);
  const dense = plusDays(today, 5);
  await db.insert(events).values(Array.from({ length: 501 }, (_, i) => ({
    source: 'eurostat', occurrenceKey: 'dense/' + i, seriesKey: 'hicp', sourceDate: dense, status: 'scheduled' as const,
  })));
  assert.equal((await get(empty, admin)).status, 422);
  await db.delete(events).where(eq(events.sourceDate, dense));
  clock += 16 * 60000;
  assert.equal((await get(list, admin)).status, 401);
});

test('lease fencing, transaction rollback and conservative reconciliation preserve identities', async () => {
  const lease = await claimStream(db, 'ons');
  assert.ok(lease);
  assert.equal(await claimStream(db, 'ons'), undefined);
  await db.update(state).set({ leaseUntil: new Date(0) }).where(eq(state.stream, 'ons'));
  const next = await claimStream(db, 'ons');
  assert.ok(next);
  const day = plusDays(today, 3);
  const release: Release = {
    seriesKey: 'ukGdp', occurrenceKey: 'uk-gdp', referencePeriod: '2026-09', sourceDate: day,
    scheduledAt: new Date(day + 'T07:00Z'), sequence: 2, status: 'scheduled',
  };
  const find = async () => (await db.select().from(events).where(eq(events.occurrenceKey, 'uk-gdp')))[0]!;
  assert.equal(await finishStream(db, lease, 1, null, async () => { throw new Error('obsolete worker ran'); }), false);
  await assert.rejects(finishStream(db, next, 1, null, async (tx) => {
    await saveSchedule(tx, 'ons', [release], new Date());
    throw new Error('rollback');
  }), /rollback/);
  assert.equal(await find(), undefined);
  await finishStream(db, next, 1, null, (tx) => saveSchedule(tx, 'ons', [release], new Date()));
  const original = await find();
  const save = (row: Release) => db.transaction((tx) => saveSchedule(tx, 'ons', [row], new Date()));
  await save(release);
  assert.equal((await find()).revision, 1);
  await assert.rejects(save({ ...release, sequence: 1 }), /Conflicting/);
  await assert.rejects(save({ ...release, occurrenceKey: 'changed' }), /replacement/);
  const moved = { ...release, scheduledAt: new Date(day + 'T08:00Z'), sequence: 3 };
  await save(moved);
  assert.equal((await find()).id, original.id);
  assert.equal((await find()).revision, 2);
  await save({ ...release, referencePeriod: '2026-10', occurrenceKey: 'another' });
  assert.equal((await find()).status, 'unknown');
  await save({ ...moved, status: 'cancelled' });
  assert.equal((await find()).status, 'cancelled');
});

test('delayed enrichment retains original previous, updates revisions once and trims old history', async () => {
  const date = new Date('2026-12-16T07:00Z');
  const [row] = await db.insert(events).values({
    source: 'ons', occurrenceKey: 'uk-inflation', seriesKey: 'ukCpi', referencePeriod: '2026-11',
    sourceDate: '2026-12-16', scheduledAt: date, status: 'scheduled',
  }).returning();
  assert.ok(row);
  const find = async () => (await db.select().from(events).where(eq(events.id, row.id)))[0];
  const update = (value: string, minutes: number) => db.transaction((tx) => saveFigures(tx, 'D7G7', {
    publicationDate: '2026-12-16', values: new Map([
      ['2026-10', { value, preliminary: false }], ['2026-11', { value: '0', preliminary: false }],
    ]),
  }, new Date(date.getTime() + minutes * 60000)));
  await update('1.2', 5);
  assert.deepEqual((await find())?.observations, {});
  await update('1.2', 16);
  await update('1.3', 20);
  await update('1.3', 25);
  const enriched = await find();
  assert.equal(enriched?.revision, 3);
  assert.equal(enriched?.observations.D7G7?.actual, '0');
  assert.equal(enriched?.observations.D7G7?.previous, '1.2');
  assert.equal(enriched?.observations.D7G7?.revisedPrevious, '1.3');
  await db.transaction((tx) => trimHistory(tx, new Date('2027-06-30')));
  assert.equal(await find(), undefined);
});

test('a malformed schedule keeps last success and HTTP rate limits postpone retry', async () => {
  const coverage = [{ seriesKey: 'fomc', from: today, to: tomorrow, partial: true }];
  await db.insert(state).values({ stream: 'fed', coverage, lastSuccess: new Date(1000), nextDueAt: new Date(0) });
  assert.equal(await syncDue(db, logger, ['fed'], async () => 'invalid', signal), false);
  const [failed] = await db.select().from(state).where(eq(state.stream, 'fed'));
  assert.equal(failed?.failure, 'format');
  assert.deepEqual(failed?.coverage, coverage);
  assert.deepEqual(failed?.lastSuccess, new Date(1000));
  const before = Date.now();
  await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'fed'));
  await syncDue(db, logger, ['fed'], async () => { throw new UpstreamError('http_429', 7200000); }, signal);
  const [limited] = await db.select().from(state).where(eq(state.stream, 'fed'));
  assert.ok(limited && limited.nextDueAt.getTime() >= before + 7200000);
});

test('a denied first FRED schedule skips all three BLS observation requests', async () => {
  const requested: string[] = [];
  const result = await syncDue(db, logger, ['fred'], async stream => {
    requested.push(stream);
    throw new UpstreamError('http_403');
  }, signal);
  assert.equal(result, false);
  assert.deepEqual(requested, ['fred']);
});

test('a FRED schedule adopts the BLS occurrence and waits 24 hours after the Eastern release day', async () => {
  const day = '2026-12-04';
  const release: Release = {
    seriesKey: 'jobs', occurrenceKey: 'jobs/2026-11', referencePeriod: '2026-11',
    sourceDate: day, scheduledAt: null, status: 'scheduled', sequence: null,
  };
  const [legacy] = await db.insert(events).values({
    ...release, source: 'bls-jobs', scheduledAt: new Date(day + 'T13:30:00Z'),
  }).returning();
  assert.ok(legacy);
  const now = new Date('2026-12-05T00:00:00Z');
  for (let attempt = 0; attempt < 2; attempt++) {
    await db.transaction((tx) => saveSchedule(tx, 'fred', [release], now));
  }
  const matchingRows = await db.select().from(events).where(and(eq(events.seriesKey, 'jobs'), eq(events.referencePeriod, '2026-11')));
  assert.equal(matchingRows.length, 1);
  assert.equal(matchingRows[0]?.id, legacy.id);
  assert.equal(matchingRows[0]?.source, 'fred');
  assert.equal(matchingRows[0]?.scheduledAt, null);

  const values = new Map([['2026-10', { value: '4.1', preliminary: false }], ['2026-11', { value: '4.2', preliminary: false }]]);
  const update = (instant: string) => db.transaction((tx) => saveFigures(tx, 'LNS14000000', { values }, new Date(instant)));
  const find = async () => (await db.select().from(events).where(eq(events.id, legacy.id)))[0];
  await update('2026-12-06T04:59:59Z');
  assert.deepEqual((await find())?.observations, {});
  await update('2026-12-06T05:00:00Z');
  assert.equal((await find())?.observations.LNS14000000?.actual, '4.2');
});

test('Forex Factory snapshots upsert forecasts, drop rows the feed removed, keep last good data and serve a week', async (t) => {
  await db.insert(marketEvents).values({ occurrenceKey: 'USD|Old|x', title: 'Old', currency: 'USD', impact: 'low',
    scheduledAt: new Date(Date.now() - 200 * 86400000) });
  const item = (title: string, hour: number, forecast: string) => ({ title, country: 'GBP', impact: 'High', previous: '4.00%', forecast,
    date: today + 'T' + String(hour).padStart(2, '0') + ':00:00+00:00' });
  let body = JSON.stringify([item('Official Bank Rate', 9, '4.25%'), item('MPC Votes', 10, '5-0-4')]);
  const run = async () => {
    await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'forexfactory'));
    return syncDue(db, logger, [], async () => body, signal, true);
  };
  await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'retention')); // An earlier test leaves it waiting.
  assert.equal(await syncDue(db, logger, [], async () => body, signal, true), true);
  assert.equal((await db.select().from(marketEvents)).length, 2);

  body = JSON.stringify([item('Official Bank Rate', 9, '4.50%'), item('Pound Speech', 11, '')]);
  assert.equal(await run(), true);
  const rows = await db.select().from(marketEvents).orderBy(marketEvents.scheduledAt);
  assert.deepEqual(rows.map((row) => [row.title, row.forecast, row.impact]), [['Official Bank Rate', '4.50%', 'high'], ['Pound Speech', null, 'high']]);

  body = '[{"title":"Broken"}]';
  assert.equal(await run(), false);
  assert.equal((await db.select().from(marketEvents)).length, 2);
  assert.equal((await db.select().from(state).where(eq(state.stream, 'forexfactory')))[0]?.failure, 'format');

  const app = express();
  app.get('/m', createMarketEventsController(db));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = 'http://127.0.0.1:' + addr.port + '/m?from=' + today + '&to=' + tomorrow + '&timeZone=UTC';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const json = await response.json() as { events: { title: string; displayDate: string; forecast: string | null;
    sourceLink: { kind: string; label: string; url: string } }[]; meta: { source: { degraded: boolean } } };
  assert.deepEqual(json.events.map((e) => [e.title, e.displayDate, e.forecast]), [['Official Bank Rate', today, '4.50%'], ['Pound Speech', today, null]]);
  assert.equal(json.meta.source.degraded, true);
  assert.deepEqual(json.events.map(event => [event.sourceLink.kind, event.sourceLink.label]),
    [['publisher', 'Bank of England'], ['calendar', 'Forex Factory calendar']]);
  assert.equal((await fetch(url.replace('timeZone=UTC', 'timeZone=Nope'))).status, 400);
  await db.delete(state).where(eq(state.stream, 'forexfactory'));
  assert.equal((await fetch(url)).status, 503);
});

test('market forecasts acquire official values and revisions after the import without reimporting forecasts', async (t) => {
  const day = plusDays(today, -3);
  const scheduledAt = new Date(day + 'T07:01:00Z');
  const period = plusDays(day.slice(0, 7) + '-01', -1).slice(0, 7);
  const previousPeriod = plusDays(period + '-01', -1).slice(0, 7);
  await db.insert(events).values({ source: 'ons', occurrenceKey: 'enrichment-cpi-' + day, seriesKey: 'ukCpi',
    referencePeriod: period, sourceDate: day, scheduledAt, status: 'scheduled' });
  const body = JSON.stringify([{ title: 'CPI y/y', country: 'GBP', impact: 'High', date: scheduledAt.toISOString().replace('.000Z', 'Z'), forecast: '2.1%', previous: '2.0%' }]);
  assert.equal(await syncDue(db, logger, [], async () => body, signal, true), true);
  const app = express();
  app.get('/m', createMarketEventsController(db, ['ons']));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = `http://127.0.0.1:${addr.port}/m?from=${day}&to=${plusDays(day, 1)}&timeZone=UTC`;
  const read = async () => {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    const json = await response.json();
    return json.events.find((event: { title: string }) => event.title === 'CPI y/y');
  };
  const initial = await read();
  assert.equal(initial.enrichment.source.institution, 'Office for National Statistics');
  assert.equal(initial.enrichment.actual, null);
  const update = (actual: string, previous: string) => db.transaction(tx => saveFigures(tx, 'D7G7', {
    publicationDate: day, values: new Map([[period, { value: actual, preliminary: false }], [previousPeriod, { value: previous, preliminary: false }]]),
  }, new Date()));
  await update('2.3', '2.0');
  const released = await read();
  assert.equal(released.id, initial.id);
  assert.equal(released.enrichment.actual, '2.3%');
  assert.equal(released.enrichment.surprise, '+0.2 pp');
  assert.equal(released.enrichment.officialPrevious, '2.0%');
  await update('2.4', '1.9');
  const revised = await read();
  assert.equal(revised.previous, '2.0%');
  assert.equal(revised.enrichment.revisedPrevious, '1.9%');
  assert.equal(revised.enrichment.actual, '2.4%');
});

test('the calendar worker imports weekly forecasts at startup without a read request', async () => {
  await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'forexfactory'));
  const title = 'Worker calendar fixture';
  const body = JSON.stringify([{ title, country: 'USD', impact: 'Medium',
    date: today + 'T13:00:00Z', forecast: '2.5%', previous: '2.3%' }]);
  const deadline = AbortSignal.timeout(5_000);
  const stop = startCalendar(db, logger, [], async stream => {
    assert.equal(stream, 'forexfactory');
    return body;
  }, true);
  try {
    for (;;) {
      const [row] = await db.select({ forecast: marketEvents.forecast }).from(marketEvents).where(eq(marketEvents.title, title));
      if (row) {
        assert.equal(row.forecast, '2.5%');
        break;
      }
      await delay(25, undefined, { signal: deadline });
    }
  } finally {
    await stop();
  }
  const [forecast] = await db.select().from(state).where(eq(state.stream, 'forexfactory'));
  assert.ok(forecast?.lastSuccess);
  assert.equal(await nextCalendarWake(db, [], true), +forecast.nextDueAt);
  let requests = 0;
  const rateLimited = async () => {
    requests++;
    throw new UpstreamError('http_429', 2 * 3_600_000);
  };
  // A subsequent pass, even after a restart, must honor the provider's saved deadline.
  await syncDue(db, logger, [], rateLimited, signal, true);
  assert.equal(requests, 0);
  await db.update(state).set({ nextDueAt: new Date(0) }).where(eq(state.stream, 'forexfactory'));
  const attemptedAt = Date.now();
  assert.equal(await syncDue(db, logger, [], rateLimited, signal, true), false);
  const [limited] = await db.select().from(state).where(eq(state.stream, 'forexfactory'));
  assert.equal(limited?.failure, 'http_429');
  assert.deepEqual(limited.lastSuccess, forecast.lastSuccess);
  assert.ok(+limited.nextDueAt >= attemptedAt + 2 * 3_600_000);
  assert.equal(await nextCalendarWake(db, [], true), +limited.nextDueAt);
  assert.equal(await syncDue(db, logger, [], rateLimited, signal, true), true);
  assert.equal(requests, 1);
});

test('release-window claims accelerate healthy streams without bypassing leases or provider backoff', async () => {
  const stream = 'release-window-fixture';
  const initial = await claimStream(db, stream);
  assert.ok(initial);
  assert.equal(await finishStream(db, initial, 6 * 3_600_000, null), true);
  assert.equal(await claimStream(db, stream, true), undefined);
  await db.update(state).set({ lastAttempt: new Date(0) }).where(eq(state.stream, stream));
  assert.equal(await claimStream(db, stream), undefined);
  const accelerated = await claimStream(db, stream, true);
  assert.ok(accelerated);
  assert.equal(await claimStream(db, stream, true), undefined);
  assert.equal(await finishStream(db, accelerated, 30 * 60_000, 'http_429'), true);
  await db.update(state).set({ lastAttempt: new Date(0) }).where(eq(state.stream, stream));
  assert.equal(await claimStream(db, stream, true), undefined);
});

test('a verified high-impact release advances its official figure stream and imports revisions', async () => {
  const now = Date.now();
  const scheduledAt = new Date(now - 30 * 60_000);
  const day = isoDay(scheduledAt);
  const [year, month, date] = day.split('-');
  const period = '2020-01';
  const due = new Date(now + 6 * 3_600_000);
  const streams = ['forexfactory', 'ons', 'D7G7', 'D7OE', 'DKO8', 'retention'];
  for (const stream of streams) {
    const values = { lastSuccess: new Date(now - 3_600_000), lastAttempt: new Date(now - 3_600_000), nextDueAt: due, failure: null };
    await db.insert(state).values({ stream, ...values }).onConflictDoUpdate({ target: state.stream, set: values });
  }
  const [official] = await db.insert(events).values({ source: 'ons', occurrenceKey: 'fast-cpi-fixture', seriesKey: 'ukCpi',
    sourceDate: day, scheduledAt, status: 'scheduled', referencePeriod: period }).returning();
  await db.insert(marketEvents).values({ occurrenceKey: 'fast-market-cpi-fixture', title: 'CPI y/y', currency: 'GBP',
    impact: 'high', scheduledAt, forecast: '2.1%' });
  const beforeWindow = new Date(+scheduledAt + 10 * 60_000);
  assert.equal(await nextCalendarWake(db, ['ons'], true, beforeWindow), +scheduledAt + 15 * 60_000);
  assert.equal(await nextCalendarWake(db, ['ons'], true, new Date(+scheduledAt + 76 * 60_000)), +due);
  await db.update(state).set({ failure: 'http_429' }).where(eq(state.stream, 'D7G7'));
  assert.equal(await nextCalendarWake(db, ['ons'], true, new Date(now)), +due);
  await db.update(state).set({ failure: null }).where(eq(state.stream, 'D7G7'));
  const requested: string[] = [];
  const collect = (actual: string) => syncDue(db, logger, ['ons'], async stream => {
    requested.push(stream);
    return ['"Title","CPI ANNUAL RATE 00: ALL ITEMS "', '"CDID","D7G7"', '"Source dataset ID","MM23"', '',
      '"Unit","%"', `"Release date","${date}-${month}-${year}"`, `"2020 JAN","${actual}"`].join('\n');
  }, signal, true);
  assert.equal(await collect('2.3'), true);
  assert.equal(await collect('99'), true);
  assert.deepEqual(requested, ['D7G7']);
  await db.update(state).set({ lastAttempt: new Date(now - 6 * 60_000) }).where(eq(state.stream, 'D7G7'));
  assert.equal(await collect('2.4'), true);
  assert.deepEqual(requested, ['D7G7', 'D7G7']);
  const [updated] = await db.select().from(events).where(eq(events.id, official!.id));
  assert.equal(updated?.observations.D7G7?.actual, '2.4');
});
