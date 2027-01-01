import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import { decodeJwt, SignJWT } from 'jose';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { purgeTemporaryCredentials } from '../src/modules/auth/services/credential-cleanup.service.ts';
import { createOpaqueToken, hashPassword, opaqueTokenHash, scopeHash } from '../src/modules/auth/utils/credential.util.ts';
import { createAccessTokens } from '../src/modules/auth/utils/access-token.util.ts';
import { createAuthRouter } from '../src/modules/auth/auth.routes.ts';
import { otpRateEvents } from '../src/db/schemas/otp-rate-events.schema.ts';
import { sessions } from '../src/db/schemas/sessions.schema.ts';
import { createAuthService } from '../src/modules/auth/services/auth.service.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createUsersRouter } from '../src/modules/users/users.routes.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const origin = 'https://app.example.test';
const csrf = { Origin: origin, 'X-Snyper-Request': '1' };
const logger = pino({ level: 'silent' });
const accessSecret = Buffer.alloc(32, 17);
const rateSecret = Buffer.alloc(32, 33);
const password = 'Test password 12';
const replacement = 'New password 13';

async function setup(t: TestContext) {
  const sent: string[] = [];
  const recipients: string[] = [];
  let time = Date.now();
  const clock = () => new Date(time);
  const sessionService = createSessionService({ db, accessSecret, rateSecret, issuer: origin, clock, adminPolicy: { development: true } });
  const auth = createAuthService({
    db, logger, secret: rateSecret, clock, sessions: sessionService,
    mailer: { async send({ code, email }) { sent.push(code); recipients.push(email); } },
  });
  const app = createApp({
    logger, checkDatabase: () => pool.query('SELECT 1'),
    authRouter: createAuthRouter(auth, sessionService, { allowedOrigins: [origin], secureCookies: true }),
    usersRouter: createUsersRouter(db, sessionService),
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  const http = (path: string, options?: RequestInit) => fetch(base + path, options);
  const post = (path: string, body?: object, headers: Record<string, string> = csrf) => http('/auth/' + path, {
    method: 'POST', body: body === undefined ? undefined : JSON.stringify(body),
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
  });
  const refresh = (cookie: string) => post('refresh', undefined, { ...csrf, Cookie: cookie });
  const signIn = async (email: string, value = password) => sessionResponse(await post('signin', { email, password: value }));
  return { http, post, refresh, signIn, sessionService, sent, recipients, clock, move(minutes: number) { time += minutes * 60_000; } };
}

async function createUser(label: string) {
  const [user] = await db.insert(users).values({
    email: label + '@example.test', fullName: 'Session Test', phone: nextTestPhone(),
    passwordHash: await hashPassword(password), emailVerifiedAt: new Date(),
  }).returning({ id: users.id, email: users.email, phone: users.phone });
  assert.ok(user);
  return user;
}

async function grantPaid(userId: string, planCode: 'STANDARD' | 'PREMIUM' = 'STANDARD') {
  const startsAt = new Date(Date.now() - 60_000);
  const endsAt = new Date(Date.now() + 3_600_000);
  await db.insert(subscriptions).values({ userId, planCode, startsAt, endsAt, scheduledEndsAt: endsAt });
}

async function sessionResponse(response: Response) {
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['accessToken', 'expiresIn']);
  assert.equal(body.expiresIn, 900);
  const header = response.headers.get('set-cookie') ?? '';
  assert.match(header, /^__Host-snyper_refresh=[A-Za-z0-9_-]{43};/);
  assert.match(header, /Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
  assert.doesNotMatch(header, /Domain=/i);
  const cookie = header.split(';')[0]!;
  return { access: body.accessToken as string, cookie, header };
}

const bearer = (access: string) => ({ Authorization: 'Bearer ' + access });

test('signin enforces CSRF, returns generic credential errors and protects the live account lookup', async (t) => {
  const { post, http, signIn } = await setup(t);
  const user = await createUser('signin');

  const request = { email: user.email, password };
  const invalidHeaders: Record<string, string>[] = [{}, { Origin: origin }, { ...csrf, Origin: 'https://other.example.test' }];
  for (const headers of invalidHeaders) {
    const rejected = await post('signin', request, headers);
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('set-cookie'), null);
  }
  const unknown = await post('signin', { ...request, email: 'unknown@example.test' });
  const wrong = await post('signin', { ...request, password: 'wrong' });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.deepEqual(await unknown.json(), await wrong.json());
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.equal((await http('/users/me')).status, 401);

  const { access, cookie, header } = await signIn(' ' + user.email.toUpperCase() + ' ');
  assert.match(header, /Max-Age=2592000;/);
  const claims = decodeJwt(access);
  assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'iat', 'iss', 'sid', 'sub']);
  assert.equal(claims.sub, user.id);
  assert.equal(claims.exp! - claims.iat!, 900);
  const [persisted] = await db.select().from(sessions).where(eq(sessions.userId, user.id));
  assert.equal(persisted?.refreshHash, opaqueTokenHash(cookie.split('=')[1]!));
  assert.equal(persisted?.expiresAt.getTime(), persisted!.createdAt.getTime() + 30 * 24 * 60 * 60_000);

  assert.equal((await http('/users/me', { headers: { Cookie: cookie } })).status, 401);
  const me = await http('/users/me', { headers: bearer(access) });
  assert.equal(me.status, 200);
  assert.equal(me.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await me.json(), { ...user, fullName: 'Session Test', role: 'USER', plan: 'FREE' });
  await db.update(users).set({ roleCode: 'ADMIN' }).where(eq(users.id, user.id));
  assert.equal((await http('/users/me', { headers: bearer(access) })).status, 401);
  const admin = await signIn(user.email);
  assert.equal((await (await http('/users/me', { headers: bearer(admin.access) })).json()).role, 'ADMIN');
  assert.equal((await post('reset-password', undefined, { ...csrf, ...bearer(admin.access) })).status, 403);
  const end = new Date(Date.now() + 60_000);
  await db.insert(subscriptions).values({ userId: user.id, planCode: 'PREMIUM', startsAt: new Date(+end - 120_000), endsAt: end, scheduledEndsAt: end });
  assert.equal((await (await http('/users/me', { headers: bearer(admin.access) })).json()).plan, 'PREMIUM');
  await db.update(users).set({ roleCode: 'USER' }).where(eq(users.id, user.id));
});

test('refresh restores a session, has one concurrent winner and preserves the original expiry', async (t) => {
  const { post, http, refresh, signIn, move, clock } = await setup(t);
  const user = await createUser('rotation');
  const { access, cookie } = await signIn(user.email);
  assert.equal((await post('refresh', undefined, { ...csrf, Cookie: cookie, Origin: origin + ':444' })).status, 403);
  assert.equal((await post('refresh', undefined, { Origin: origin, Cookie: cookie })).status, 403);
  const signupCookie = '__Host-snyper_signup=' + cookie.split('=')[1]!;
  assert.equal((await refresh(signupCookie)).status, 401);
  move(20);
  assert.equal((await http('/users/me', { headers: bearer(access) })).status, 401);

  const results = await Promise.all([refresh(cookie), refresh(cookie)]);
  const won = await sessionResponse(results.find((response) => response.status === 200)!);
  const lost = results.find((response) => response.status === 401);
  assert.ok(lost);
  assert.equal(lost.headers.get('set-cookie'), null);
  assert.notEqual(won.cookie, cookie);
  assert.equal(decodeJwt(won.access).sid, decodeJwt(access).sid);
  assert.equal((await http('/users/me', { headers: bearer(won.access) })).status, 200);
  assert.match(won.header, /Max-Age=2590800;/);
  assert.equal((await refresh(cookie)).headers.get('set-cookie'), null);

  move(30 * 24 * 60 - 21);
  const last = await sessionResponse(await refresh(won.cookie));
  assert.match(last.header, /Max-Age=60;/);
  move(1);
  assert.equal((await http('/users/me', { headers: bearer(last.access) })).status, 401);
  assert.equal((await refresh(last.cookie)).status, 401);
  await purgeTemporaryCredentials(db, clock());
  assert.deepEqual(await db.select().from(sessions).where(eq(sessions.userId, user.id)), []);
});

test('Free admission is atomic and failed sign-in leaves the active browser session alone', async t => {
  const { http, post, refresh, signIn } = await setup(t);
  const account = await createUser('free-cap');
  const initial = await signIn(account.email);
  assert.equal((await post('signin', { email: account.email, password: 'wrong password' })).status, 401);
  assert.equal((await http('/users/me', { headers: bearer(initial.access) })).status, 200);
  const contenders = await Promise.all([signIn(account.email), signIn(account.email)]);
  const statuses = await Promise.all(contenders.map(async item => (await http('/users/me', { headers: bearer(item.access) })).status));
  assert.deepEqual(statuses.sort(), [200, 401]);
  assert.equal((await refresh(initial.cookie)).status, 401);
  const rows = await db.select().from(sessions).where(eq(sessions.userId, account.id));
  assert.equal(rows.filter(row => !row.revokedAt).length, 1);
  assert.equal(rows.filter(row => row.revocationReason === 'SESSION_LIMIT').length, 2);
});

test('both paid tiers keep two sessions and a downgrade permanently keeps the newest one', async t => {
  const { http, refresh, signIn, move } = await setup(t);
  for (const plan of ['STANDARD', 'PREMIUM'] as const) {
    const account = await createUser('cap-' + plan.toLowerCase());
    await grantPaid(account.id, plan);
    const first = await signIn(account.email);
    move(1);
    const second = await signIn(account.email);
    move(1);
    const third = await signIn(account.email);
    assert.equal((await refresh(first.cookie)).status, 401);
    assert.equal((await http('/users/me', { headers: bearer(second.access) })).status, 200);
    assert.equal((await http('/users/me', { headers: bearer(third.access) })).status, 200);
    await db.update(subscriptions).set({ endsAt: sql`statement_timestamp()`, terminationReason: 'Ended in test' })
      .where(eq(subscriptions.userId, account.id));
    const denied = await http('/users/me', { headers: bearer(second.access) });
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error.code, 'SESSION_REVOKED');
    const [row] = await db.select().from(sessions).where(eq(sessions.id, String(decodeJwt(second.access).sid)));
    assert.equal(row?.revocationReason, 'PLAN_DOWNGRADE');
    assert.equal((await (await http('/users/me', { headers: bearer(third.access) })).json()).plan, 'FREE');
  }
});

test('simultaneous paid sign-ins leave exactly two usable session IDs', async t => {
  const { http, signIn } = await setup(t);
  const account = await createUser('paid-concurrent-cap');
  await grantPaid(account.id);
  const logins = await Promise.all(Array.from({ length: 4 }, () => signIn(account.email)));
  const statuses = await Promise.all(logins.map(async item => (await http('/users/me', { headers: bearer(item.access) })).status));
  assert.deepEqual(statuses.sort(), [200, 200, 401, 401]);
  assert.equal(new Set(logins.map(item => decodeJwt(item.access).sid)).size, 4);
});

test('same-attempt refresh recovery reissues the current successor and leaves other attempts without credentials', async t => {
  const { post, http, signIn, move } = await setup(t);
  const user = await createUser('refresh-recovery');
  const first = await signIn(user.email);
  const sid = String(decodeJwt(first.access).sid);
  const nonce = randomUUID();
  const renew = (cookie: string, attempt: string = nonce, expected = sid) => post('refresh', undefined, {
    ...csrf, Cookie: cookie, 'X-Snyper-Refresh-Attempt': attempt, 'X-Snyper-Expected-Session': expected,
  });
  const rotated = await sessionResponse(await renew(first.cookie));
  const conflict = await renew(first.cookie, randomUUID());
  assert.equal(conflict.status, 409);
  assert.equal(conflict.headers.get('set-cookie'), null);
  const recovered = await sessionResponse(await renew(first.cookie));
  assert.equal(recovered.cookie, rotated.cookie);
  assert.equal(decodeJwt(recovered.access).sid, sid);
  assert.equal((await renew(rotated.cookie)).headers.get('set-cookie'), null);
  assert.equal((await renew(rotated.cookie, randomUUID(), randomUUID())).status, 409);
  move(1);
  assert.equal((await renew(first.cookie)).status, 401);
  assert.equal((await http('/users/me', { headers: bearer(recovered.access) })).status, 200);
  assert.equal((await post('logout', undefined, { ...csrf, ...bearer(recovered.access), Cookie: rotated.cookie })).status, 204);
  assert.equal((await renew(rotated.cookie)).status, 401);
});

test('legacy session rows and existing access and refresh tokens continue without a backfill', async t => {
  const { http, refresh, clock } = await setup(t);
  const user = await createUser('legacy-browser-session');
  const sid = randomUUID();
  const token = createOpaqueToken();
  const createdAt = clock();
  await db.insert(sessions).values({
    id: sid, userId: user.id, refreshHash: opaqueTokenHash(token), createdAt, expiresAt: new Date(+createdAt + 86_400_000),
  });
  const access = await createAccessTokens(accessSecret, origin).issue({ userId: user.id, sessionId: sid }, createdAt);
  assert.equal((await http('/users/me', { headers: bearer(access) })).status, 200);
  const restored = await sessionResponse(await refresh('__Host-snyper_refresh=' + token));
  assert.equal(decodeJwt(restored.access).sid, sid);
  assert.notEqual(restored.cookie, '__Host-snyper_refresh=' + token);
});

test('switching accounts replaces only the browser session proved by its cookie', async t => {
  const { http, post, refresh, signIn } = await setup(t);
  const account = await createUser('browser-switch-old');
  const next = await createUser('browser-switch-new');
  await grantPaid(account.id);
  const otherBrowser = await signIn(account.email);
  const previous = await signIn(account.email);
  const switched = await sessionResponse(await post('signin', { email: next.email, password }, { ...csrf, Cookie: previous.cookie }));
  assert.notEqual(decodeJwt(previous.access).sid, decodeJwt(switched.access).sid);
  assert.equal((await refresh(previous.cookie)).status, 401);
  const oldLogout = await post('logout', undefined, { ...csrf, ...bearer(otherBrowser.access), Cookie: switched.cookie });
  assert.equal(oldLogout.status, 204);
  assert.equal(oldLogout.headers.get('set-cookie'), null);
  assert.equal((await (await http('/users/me', { headers: bearer(switched.access) })).json()).id, next.id);
});

test('sensitive writes and revocation share the same account lock', async t => {
  const { sessionService, signIn, refresh } = await setup(t);
  const user = await createUser('guarded-write');
  const active = await signIn(user.email);
  const identity = { userId: user.id, sessionId: String(decodeJwt(active.access).sid) };
  let markStarted!: () => void;
  let allowCommit!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const commit = new Promise<void>(resolve => { allowCommit = resolve; });
  const writer = db.transaction(async tx => {
    await sessionService.protectWrite(identity)(tx);
    markStarted();
    await commit;
    await tx.update(users).set({ fullName: 'Committed before revocation' }).where(eq(users.id, user.id));
  });
  await started;
  const logout = sessionService.logout(identity);
  allowCommit();
  await Promise.all([writer, logout]);
  assert.equal((await refresh(active.cookie)).status, 401);
  await assert.rejects(db.transaction(sessionService.protectWrite(identity)), { code: 'SESSION_REVOKED' });
  const [account] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, user.id));
  assert.equal(account?.fullName, 'Committed before revocation');
});

test('protected routes reject invalid JWT claims, mismatched sessions and suspended accounts', async (t) => {
  const { http, refresh, signIn, post, clock } = await setup(t);
  const owner = await createUser('owner');
  const other = await createUser('other');
  const { access, cookie } = await signIn(owner.email);
  const claims = decodeJwt(access);
  const { exp: _exp, ...missingExpiry } = claims;
  const sign = (payload: typeof missingExpiry, options = { algorithm: 'HS256', key: accessSecret }) => new SignJWT(payload)
    .setProtectedHeader({ alg: options.algorithm, typ: 'at+jwt' }).sign(options.key);
  const tokens = await Promise.all([
    sign(claims, { algorithm: 'HS384', key: Buffer.alloc(48, 17) }),
    sign(claims, { algorithm: 'HS256', key: Buffer.alloc(32, 22) }),
    sign({ ...claims, iss: 'https://other.example.test' }), sign({ ...claims, aud: 'other-api' }),
    sign(missingExpiry), sign({ ...claims, sub: other.id }), sign({ ...claims, sid: 'invalid-id' }),
    sign({ ...claims, exp: Math.floor(clock().getTime() / 1_000) }),
  ]);
  for (const token of tokens) assert.equal((await http('/users/me', { headers: bearer(token) })).status, 401);

  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, owner.id));
  assert.equal((await http('/users/me', { headers: bearer(access) })).status, 401);
  const blocked = await refresh(cookie);
  assert.equal(blocked.status, 401);
  assert.equal(blocked.headers.get('set-cookie'), null);
  assert.deepEqual(await (await post('signin', { email: owner.email, password })).json(),
    await (await post('signin', { email: other.email, password: 'wrong' })).json());
});

test('logout revokes a stable session ID and logout-all revokes only the authenticated account', async (t) => {
  const { http, post, refresh, signIn } = await setup(t);
  const user = await createUser('logout');
  await grantPaid(user.id);
  const other = await createUser('another');
  const first = await signIn(user.email);
  const second = await signIn(user.email);
  const separate = await signIn(other.email);
  const rotated = await sessionResponse(await refresh(first.cookie));
  assert.equal((await post('logout', undefined, bearer(first.access))).status, 403);
  assert.equal((await post('logout', undefined, { ...csrf, Cookie: rotated.cookie })).status, 401);
  const logout = await post('logout', undefined, { ...csrf, ...bearer(first.access) });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie') ?? '', /^__Host-snyper_refresh=; Path=\/; Expires=Thu, 01 Jan 1970/);
  assert.equal((await refresh(rotated.cookie)).status, 401);
  assert.equal((await http('/users/me', { headers: bearer(rotated.access) })).status, 401);
  assert.equal((await http('/users/me', { headers: bearer(second.access) })).status, 200);
  const third = await signIn(user.email);

  const logoutAll = await post('logout-all', undefined, { ...csrf, ...bearer(second.access) });
  assert.equal(logoutAll.status, 204);
  assert.match(logoutAll.headers.get('set-cookie') ?? '', /^__Host-snyper_refresh=;/);
  for (const session of [second, third]) {
    assert.equal((await http('/users/me', { headers: bearer(session.access) })).status, 401);
    assert.equal((await refresh(session.cookie)).status, 401);
  }
  assert.equal((await http('/users/me', { headers: bearer(separate.access) })).status, 200);
});

test('signin limits repeated failures for an email and IP and recovers after an hour', async (t) => {
  const { post, signIn, move } = await setup(t);
  const user = await createUser('signin-limits');
  const other = await createUser('signin-limits-other');
  const response = () => post('signin', { email: user.email, password: 'wrong' });
  for (let attempt = 0; attempt < 9; attempt++) assert.equal((await response()).status, 401);
  const concurrent = await Promise.all([response(), response()]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [401, 429]);
  const limited = await post('signin', { email: user.email, password });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '3600');
  await signIn(other.email);
  move(60);
  await signIn(user.email);
});

test('signin shares an hourly IP budget across distinct emails', async (t) => {
  const { post, clock, signIn, move } = await setup(t);
  const user = await createUser('shared-limit');
  const scopeKey = scopeHash(rateSecret, 'signin-ip', '127.0.0.1');
  await db.delete(otpRateEvents).where(eq(otpRateEvents.scopeKey, scopeKey));
  const occurredAt = clock();
  await db.insert(otpRateEvents).values(Array.from({ length: 99 }, () => ({ scopeKey, occurredAt, kind: 'FAILURE' as const })));
  assert.equal((await post('signin', { email: 'unknown-for-ip-limit@example.test', password })).status, 401);
  assert.equal((await post('signin', { email: user.email, password })).status, 429);
  move(60);
  await signIn(user.email);
  await db.delete(otpRateEvents).where(eq(otpRateEvents.scopeKey, scopeKey));
});

test('concurrent refresh and logout-all leave no valid session', async (t) => {
  const { http, post, refresh, signIn } = await setup(t);
  const user = await createUser('refresh-logout-race');
  const session = await signIn(user.email);
  const [rotation, logout] = await Promise.all([
    refresh(session.cookie), post('logout-all', undefined, { ...csrf, ...bearer(session.access) }),
  ]);
  assert.equal(logout.status, 204);
  if (rotation.status === 200) {
    const rotated = await sessionResponse(rotation);
    assert.equal((await refresh(rotated.cookie)).status, 401);
    assert.equal((await http('/users/me', { headers: bearer(rotated.access) })).status, 401);
  } else {
    assert.equal(rotation.status, 401);
    assert.equal(rotation.headers.get('set-cookie'), null);
  }
  assert.equal((await refresh(session.cookie)).status, 401);
});

async function waitForUserRowWaits(expected: number) {
  const deadline = performance.now() + 2_000;
  while (performance.now() < deadline) {
    const { rows } = await pool.query<{ count: number }>(`select count(*)::int as count from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock' and query like '%"users"%for update'`);
    if (rows[0]?.count === expected) return;
    await delay(10);
  }
  assert.fail(`Expected ${expected} blocked account writes`);
}

test('signed-in password reset uses the current account and revokes all of its sessions', async (t) => {
  const { post, http, signIn, refresh, recipients, sent, move } = await setup(t);
  const user = await createUser('settings-reset');
  await grantPaid(user.id);
  const other = await createUser('other-settings-reset');
  const first = await signIn(user.email);
  const second = await signIn(user.email);
  const otherSession = await signIn(other.email);
  const headers = { ...csrf, ...bearer(first.access), Cookie: first.cookie };
  const otherHeaders = { ...csrf, ...bearer(otherSession.access), Cookie: otherSession.cookie };

  assert.equal((await post('reset-password')).status, 401);
  assert.equal((await post('reset-password', undefined, bearer(first.access))).status, 403);
  assert.equal((await post('reset-password/verify', { code: '123456' })).status, 401);
  assert.equal((await post('reset-password/complete', { newPassword: replacement })).status, 401);
  assert.deepEqual(recipients, []);

  assert.equal((await post('reset-password', { email: other.email }, headers)).status, 204);
  assert.deepEqual(recipients, [user.email]);
  assert.equal((await post('forgot-password', { email: user.email })).status, 429);
  const code = sent.at(-1)!;
  assert.equal((await post('reset-password/verify', { email: user.email, code }, headers)).status, 400);
  assert.equal((await post('reset-password/verify', { code }, otherHeaders)).status, 400);
  assert.equal((await post('reset-password/complete', { newPassword: replacement }, headers)).status, 401);
  move(6);
  const expired = await post('reset-password/verify', { code }, headers);
  assert.equal(expired.status, 400);
  assert.equal((await expired.json()).error.code, 'OTP_EXPIRED');

  assert.equal((await post('reset-password', undefined, headers)).status, 204);
  const latest = sent.at(-1)!;
  const verified = await post('reset-password/verify', { code: latest }, headers);
  assert.equal(verified.status, 204);
  const recovery = verified.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(recovery);
  assert.match(recovery, /^__Host-snyper_recovery=/);
  assert.equal((await post('reset-password/verify', { code: latest }, headers)).status, 400);
  assert.equal((await post('reset-password/complete', { newPassword: replacement }, {
    ...otherHeaders, Cookie: recovery,
  })).status, 401);

  const complete = await post('reset-password/complete', { newPassword: replacement }, {
    ...headers, Cookie: first.cookie + '; ' + recovery,
  });
  assert.equal(complete.status, 204);
  assert.deepEqual(complete.headers.getSetCookie().map(cookie => cookie.split(';')[0]), [
    '__Host-snyper_recovery=', '__Host-snyper_refresh=',
  ]);
  for (const session of [first, second]) {
    assert.equal((await http('/users/me', { headers: bearer(session.access) })).status, 401);
    assert.equal((await refresh(session.cookie)).status, 401);
  }
  assert.equal((await http('/users/me', { headers: bearer(otherSession.access) })).status, 200);
  assert.equal((await post('signin', { email: user.email, password })).status, 401);
  await signIn(user.email, replacement);

  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, other.id));
  assert.equal((await post('reset-password', undefined, otherHeaders)).status, 401);
});

test('password reset revokes every session and a racing signin with the old password cannot create one', async (t) => {
  const { http, post, refresh, signIn, sent } = await setup(t);
  const user = await createUser('reset-race');
  await grantPaid(user.id);
  const first = await signIn(user.email);
  const second = await signIn(user.email);
  assert.equal((await post('forgot-password', { email: user.email })).status, 202);
  assert.equal(sent.length, 1);
  const verified = await post('forgot-password/verify', { email: user.email, code: sent[0] });
  assert.equal(verified.status, 204);
  const recoveryCookie = verified.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(recoveryCookie);

  const blocker = await pool.connect();
  let reset: Promise<Response>;
  let racing: Promise<Response>;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id]);
    reset = post('forgot-password/complete', { email: user.email, newPassword: replacement }, { ...csrf, Cookie: recoveryCookie });
    await waitForUserRowWaits(1);
    racing = post('signin', { email: user.email, password });
    await waitForUserRowWaits(2);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  assert.equal((await reset).status, 204);
  assert.equal((await racing).status, 401);
  for (const session of [first, second]) {
    assert.equal((await http('/users/me', { headers: bearer(session.access) })).status, 401);
    assert.equal((await refresh(session.cookie)).status, 401);
  }
  const saved = await db.select().from(sessions).where(eq(sessions.userId, user.id));
  assert.equal(saved.length, 2);
  assert.ok(saved.every((session) => session.revokedAt));
  await signIn(user.email, replacement);
});
