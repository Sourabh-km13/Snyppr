import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { purgeTemporaryCredentials } from '../src/modules/auth/services/credential-cleanup.service.ts';
import { opaqueTokenHash } from '../src/modules/auth/utils/credential.util.ts';
import type { OtpMailer } from '../src/modules/auth/utils/otp-email.util.ts';
import { createAuthRouter } from '../src/modules/auth/auth.routes.ts';
import { otpChallenges } from '../src/db/schemas/otp-challenges.schema.ts';
import { otpRateEvents } from '../src/db/schemas/otp-rate-events.schema.ts';
import { signupGrants } from '../src/db/schemas/signup-grants.schema.ts';
import { sessions as sessionRows } from '../src/db/schemas/sessions.schema.ts';
import { createAuthService } from '../src/modules/auth/services/auth.service.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { subscriptions } from '../src/db/schemas/subscriptions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createUsersRouter } from '../src/modules/users/users.routes.ts';
import { nextTestPhone, useTestDatabase } from './database-fixture.ts';

const { db, pool } = useTestDatabase();
const origin = 'https://app.example.test';
const ip = '192.0.2.10';
const logger = pino({ level: 'silent' });
const signupPassword = 'Auth password 12';

function signupInput() {
  return { fullName: 'Auth Test', phone: nextTestPhone(), password: signupPassword };
}

function setup(mailer?: OtpMailer, afterSessionCreated?: () => void) {
  const sent: Parameters<OtpMailer['send']>[0][] = [];
  let time = Date.now();
  const clock = () => new Date(time);
  const secret = Buffer.alloc(32, 7);
  const sessions = createSessionService({ db, accessSecret: Buffer.alloc(32, 8), rateSecret: secret, issuer: origin, clock });
  const auth = createAuthService({
    db, logger, secret, clock, sessions: {
      async startSignupSession(...args) {
        const tokens = await sessions.startSignupSession(...args);
        afterSessionCreated?.();
        return tokens;
      },
    },
    mailer: mailer ?? { async send(delivery) { sent.push(delivery); } },
  });
  return {
    auth, sent, sessions,
    move(minutes: number) { time += minutes * 60_000; },
    lastCode() {
      const last = sent.at(-1);
      assert.ok(last, 'expected an email attempt');
      return last.code;
    },
  };
}

async function listen(t: TestContext, { auth, sessions }: ReturnType<typeof setup>, localOtpDetails = false) {
  const app = createApp({
    logger, checkDatabase: () => pool.query('SELECT 1'),
    authRouter: createAuthRouter(auth, sessions, { allowedOrigins: [origin], secureCookies: true, localOtpDetails }),
    usersRouter: createUsersRouter(db, sessions),
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const http = (path: string, init?: RequestInit) => fetch('http://127.0.0.1:' + address.port + '/api/v1/' + path, init);
  const post = (path: string, body: object, headers: Record<string, string> = {}) => http(
    'auth/' + path,
    { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } },
  );
  return { http, post };
}

function policyError(status: number, code: string) {
  return { status, code };
}

function wrongCode(code: string) {
  return code === '000000' ? '000001' : '000000';
}

async function expectAuthError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal((await response.json()).error.code, code);
}

test('HTTP signup creates one FREE account and a usable session from a single HttpOnly grant', async (t) => {
  const state = setup();
  const { sent, lastCode, move } = state;
  const { http, post } = await listen(t, state);
  const email = 'signup@example.test';
  const headers = { Origin: origin, 'X-Snyper-Request': '1' };
  const start = await post('signup', { email: ' Signup@Example.Test ' }, headers);
  const acknowledgement = await start.json();
  assert.equal(start.status, 202);
  assert.equal(sent[0]?.email, email);
  assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 0);
  const [challenge] = await db.select().from(otpChallenges).where(eq(otpChallenges.email, email));
  assert.match(challenge?.codeHash ?? '', /^[a-f0-9]{64}$/);
  assert.notEqual(challenge?.codeHash, lastCode());

  const proof = { email, code: lastCode() };
  assert.equal((await post('verify-email', proof, { Origin: origin })).status, 403);
  assert.equal((await post('verify-email', proof, { ...headers, Origin: 'https://different.example.test' })).status, 403);
  const verifications = await Promise.all([
    post('verify-email', proof, headers),
    post('verify-email', proof, headers),
  ]);
  assert.deepEqual(verifications.map((response) => response.status).sort(), [204, 400]);
  const verified = verifications.find((response) => response.status === 204)!;
  const cookie = verified.headers.get('set-cookie') ?? '';
  assert.match(cookie, /^__Host-snyper_signup=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=600/);
  assert.match(cookie, /Path=\/;/);
  const pair = cookie.split(';')[0] ?? '';
  const token = pair.slice(pair.indexOf('=') + 1);
  const [grant] = await db.select().from(signupGrants).where(eq(signupGrants.email, email));
  assert.equal(grant?.tokenHash, opaqueTokenHash(token));
  assert.notEqual(grant?.tokenHash, token);
  assert.equal((await post('verify-email', proof, headers)).status, 400);

  const input = signupInput();
  const form = { ...input, phone: input.phone.slice(3) };
  assert.equal((await post('complete-signup', form, { Cookie: pair })).status, 403);
  assert.equal((await post('complete-signup', form, headers)).status, 401);
  assert.equal((await post('complete-signup', { ...form, email: 'someone@example.test' }, { ...headers, Cookie: pair })).status, 400);
  const results = await Promise.all([
    post('complete-signup', form, { ...headers, Cookie: pair }),
    post('complete-signup', form, { ...headers, Cookie: pair }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 401]);
  const created = results.find((result) => result.status === 201)!;
  const [clearedGrant, refreshCookie] = created.headers.getSetCookie();
  assert.match(clearedGrant ?? '', /^__Host-snyper_signup=;/);
  assert.match(refreshCookie ?? '', /^__Host-snyper_refresh=/);
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(refreshCookie?.includes(attribute));
  assert.equal(results.find((result) => result.status === 401)?.headers.get('set-cookie'), null);

  const [user] = await db.select().from(users).where(eq(users.email, email));
  assert.ok(user);
  const { accessToken, ...payload } = await created.json();
  assert.deepEqual(payload, { id: user.id, expiresIn: 900 });
  const account = await http('users/me', { headers: { Authorization: 'Bearer ' + accessToken } });
  assert.equal(account.status, 200);
  assert.equal((await account.json()).plan, 'FREE');
  const refreshPair = refreshCookie!.split(';')[0]!;
  const storedSessions = await db.select().from(sessionRows).where(eq(sessionRows.userId, user.id));
  assert.equal(storedSessions.length, 1);
  assert.equal(storedSessions[0]?.refreshHash, opaqueTokenHash(refreshPair.slice(refreshPair.indexOf('=') + 1)));
  const restored = await http('auth/refresh', { method: 'POST', headers: { ...headers, Cookie: refreshPair } });
  assert.equal(restored.status, 200);
  assert.ok((await restored.json()).accessToken);
  assert.equal(user.roleCode, 'USER');
  assert.equal(user.phone, input.phone);
  assert.match(user.passwordHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  const grants = await db.select().from(subscriptions).where(eq(subscriptions.userId, user.id));
  assert.deepEqual(grants.map(({ planCode }) => planCode), ['FREE']);

  move(1);
  const repeatedSignup = await post('signup', { email: ' SIGNUP@EXAMPLE.TEST ' });
  assert.equal(repeatedSignup.status, 202);
  assert.deepEqual(await repeatedSignup.json(), acknowledgement);
  move(1);
  const conflict = await post('signup', { email: ' SIGNUP@EXAMPLE.TEST ' }, headers);
  assert.equal(conflict.status, 409);
  assert.deepEqual((await conflict.json()).error, {
    code: 'ACCOUNT_ALREADY_EXISTS',
    message: 'An account already exists for this email. Sign in or use Forgot password.',
  });
  await expectAuthError(await post('signup', { email }, headers), 429, 'OTP_RATE_LIMIT');
  assert.equal(sent.length, 1);
  const repeatedVerification = await post('verify-email', proof, headers);
  assert.equal(repeatedVerification.status, 400);
  assert.equal(repeatedVerification.headers.get('set-cookie'), null);
  assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 1);
  assert.equal((await db.select().from(subscriptions).where(eq(subscriptions.userId, user.id))).length, 1);
});

test('concurrent verified signups can only claim a phone once and the losing grant can retry', async (t) => {
  const state = setup();
  const { post } = await listen(t, state);
  const headers = { Origin: origin, 'X-Snyper-Request': '1' };
  const emails = ['phone-one@example.test', 'phone-two@example.test'];
  const cookies = [];
  for (const email of emails) {
    await state.auth.requestCode('SIGNUP', email, ip);
    const verified = await post('verify-email', { email, code: state.lastCode() }, headers);
    assert.equal(verified.status, 204);
    const cookie = verified.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(cookie);
    cookies.push(cookie);
  }

  const input = signupInput();
  const form = { ...input, phone: input.phone.slice(3) };
  const results = await Promise.all(cookies.map(Cookie => post('complete-signup', form, { ...headers, Cookie })));
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  const loser = results.findIndex(result => result.status === 409);
  assert.deepEqual(await results[loser]!.json(), { error: { code: 'PHONE_ALREADY_IN_USE', message: 'Phone number already in use.' } });
  assert.equal(results[loser]!.headers.get('set-cookie'), null);
  await expectAuthError(await post('complete-signup', form, headers), 401, 'INVALID_SIGNUP_GRANT');
  const [winner] = await db.select({ email: users.email }).from(users).where(eq(users.phone, input.phone));
  assert.equal(winner?.email, emails[1 - loser]);
  const [unusedGrant] = await db.select().from(signupGrants).where(eq(signupGrants.email, emails[loser]!));
  assert.equal(unusedGrant?.consumedAt, null);

  const newPhone = nextTestPhone();
  const retried = await post('complete-signup', { ...form, phone: newPhone.slice(3) }, { ...headers, Cookie: cookies[loser]! });
  assert.equal(retried.status, 201);
  const [retriedUser] = await db.select({ email: users.email }).from(users).where(eq(users.phone, newPhone));
  assert.equal(retriedUser?.email, emails[loser]);
});

test('a session failure rolls back signup and the same grant can be retried', async () => {
  let fail = true;
  const state = setup(undefined, () => {
    if (fail) throw new Error('Session creation failed');
  });
  const email = 'signup-retry@example.test';
  await state.auth.requestCode('SIGNUP', email, ip);
  const grant = await state.auth.verifyEmail(email, state.lastCode(), ip);

  const input = signupInput();
  await assert.rejects(state.auth.completeSignup(grant, input), /Session creation failed/);
  assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 0);
  const [record] = await db.select().from(signupGrants).where(eq(signupGrants.email, email));
  assert.equal(record?.consumedAt, null);

  fail = false;
  const { id, tokens } = await state.auth.completeSignup(grant, input);
  assert.equal((await state.sessions.authenticate(tokens.accessToken)).userId, id);
  assert.equal((await db.select().from(sessionRows).where(eq(sessionRows.userId, id))).length, 1);
});

test('resend invalidates the old code and expired codes and signup grants cannot be used', async () => {
  const state = setup();
  const email = 'resend@example.test';
  await state.auth.requestCode('SIGNUP', email, ip);
  const first = state.lastCode();
  await assert.rejects(state.auth.requestCode('SIGNUP', email, ip), { ...policyError(429, 'OTP_RATE_LIMIT'), retryAfter: 60 });
  state.move(1);
  await state.auth.requestCode('SIGNUP', email, ip);
  const second = state.lastCode();
  assert.notEqual(first, second);
  await assert.rejects(state.auth.verifyEmail(email, first, ip), policyError(400, 'INVALID_CODE'));
  state.move(5);
  await assert.rejects(state.auth.verifyEmail(email, second, ip), policyError(400, 'INVALID_CODE'));

  await state.auth.requestCode('SIGNUP', email, ip);
  const grant = await state.auth.verifyEmail(email, state.lastCode(), ip);
  state.move(10);
  await assert.rejects(state.auth.completeSignup(grant, signupInput()), policyError(401, 'INVALID_SIGNUP_GRANT'));
});

test('failed attempts survive resends and both purposes share the IP send budget', async () => {
  const state = setup();
  const email = 'attempts@example.test';
  await state.auth.requestCode('SIGNUP', email, ip);
  for (let i = 0; i < 5; i++) {
    await assert.rejects(state.auth.verifyEmail(email, wrongCode(state.lastCode()), ip), policyError(400, 'INVALID_CODE'));
  }
  await assert.rejects(state.auth.verifyEmail(email, state.lastCode(), ip), policyError(400, 'INVALID_CODE'));
  state.move(1);
  await state.auth.requestCode('SIGNUP', email, ip);
  for (let i = 0; i < 4; i++) {
    await assert.rejects(state.auth.verifyEmail(email, wrongCode(state.lastCode()), ip), policyError(400, 'INVALID_CODE'));
  }
  await assert.rejects(state.auth.verifyEmail(email, state.lastCode(), ip), policyError(429, 'OTP_RATE_LIMIT'));
  state.move(60);
  await state.auth.requestCode('SIGNUP', email, ip);
  assert.ok(await state.auth.verifyEmail(email, state.lastCode(), ip));

  const sharedIp = '192.0.2.11';
  for (let i = 0; i < 30; i++) {
    await state.auth.requestCode(i % 2 ? 'SIGNUP' : 'PASSWORD_RESET', 'ip-budget-' + i + '@example.test', sharedIp);
  }
  await assert.rejects(
    state.auth.requestCode('PASSWORD_RESET', 'ip-budget-next@example.test', sharedIp),
    policyError(429, 'OTP_RATE_LIMIT'),
  );
});

test('two verified grants for the same email cannot create duplicate accounts', async () => {
  const state = setup();
  const email = 'double@example.test';
  await state.auth.requestCode('SIGNUP', email, ip);
  const first = await state.auth.verifyEmail(email, state.lastCode(), ip);
  state.move(1);
  await state.auth.requestCode('SIGNUP', email, ip);
  const second = await state.auth.verifyEmail(email, state.lastCode(), ip);
  const results = await Promise.allSettled([
    state.auth.completeSignup(first, signupInput()),
    state.auth.completeSignup(second, signupInput()),
  ]);
  assert.equal(results.filter((entry) => entry.status === 'fulfilled').length, 1);
  const records = await db.select().from(signupGrants).where(eq(signupGrants.email, email));
  assert.equal(records.filter((record) => record.consumedAt !== null).length, 1);
  assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 1);
});

test('browser recovery reports unregistered email and requires a single-use grant bound to the existing account', async (t) => {
  const state = setup();
  const { post } = await listen(t, state);
  const email = 'recovery@example.test';
  await state.auth.requestCode('SIGNUP', email, ip);
  const signupCode = state.lastCode();
  await assert.rejects(state.auth.verifyRecoveryCode(email, signupCode, ip), policyError(400, 'INVALID_CODE'));
  const grant = await state.auth.verifyEmail(email, signupCode, ip);
  await state.auth.completeSignup(grant, signupInput());
  const otherEmail = 'other-recovery@example.test';
  await state.auth.requestCode('SIGNUP', otherEmail, ip);
  const otherGrant = await state.auth.verifyEmail(otherEmail, state.lastCode(), ip);
  const other = await state.auth.completeSignup(otherGrant, signupInput());
  const csrf = { Origin: origin, 'X-Snyper-Request': '1' };
  const signin = (password: string) => post('signin', { email, password }, csrf);
  assert.equal((await signin(signupPassword)).status, 200);
  const unknownAddress = 'unknown@example.test';
  const unknown = await post('forgot-password', { email: unknownAddress }, csrf);
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), {
    error: { code: 'ACCOUNT_NOT_FOUND', message: 'No account exists for this email. Check the address or create an account.' },
  });
  await expectAuthError(await post('forgot-password', { email: ' UNKNOWN@EXAMPLE.TEST ' }, csrf), 429, 'OTP_RATE_LIMIT');
  const existing = await post('forgot-password', { email: ' RECOVERY@EXAMPLE.TEST ' }, csrf);
  assert.equal(existing.status, 202);
  const acknowledgement = await existing.json();
  const withoutHeader = await post('forgot-password', { email: 'missing-header@example.test' }, { Origin: origin });
  assert.equal(withoutHeader.status, 202);
  assert.deepEqual(await withoutHeader.json(), acknowledgement);
  assert.equal(state.sent.length, 3);
  assert.equal(state.sent.at(-1)?.purpose, 'PASSWORD_RESET');
  assert.equal(state.sent.at(-1)?.email, email);
  assert.deepEqual(await db.select().from(otpChallenges).where(eq(otpChallenges.email, unknownAddress)), []);

  const code = state.lastCode();
  const newPassword = 'New password 21';
  const form = { email, newPassword };
  const verify = (address: string) => post('forgot-password/verify', { email: address, code }, csrf);
  assert.equal((await post('reset-password', { ...form, code }, csrf)).status, 401);
  assert.equal((await post('forgot-password/verify', { email, code })).status, 403);
  assert.equal((await verify(unknownAddress)).status, 400);
  assert.equal((await verify(otherEmail)).status, 400);
  assert.equal((await post('forgot-password/complete', form, csrf)).status, 401);
  const verifications = await Promise.all([verify(email), verify(email)]);
  assert.deepEqual(verifications.map(({ status }) => status).sort(), [204, 400]);
  const setCookie = verifications.find(({ status }) => status === 204)?.headers.get('set-cookie');
  assert.match(setCookie ?? '', /^__Host-snyper_recovery=/);
  assert.ok(setCookie?.includes('HttpOnly') && setCookie.includes('Secure') && setCookie.includes('SameSite=Lax'));
  const recoveryHeaders = { ...csrf, Cookie: setCookie!.split(';')[0]! };
  const complete = (value = form) => post('forgot-password/complete', value, recoveryHeaders);
  assert.equal((await post('forgot-password/complete', form, { Cookie: recoveryHeaders.Cookie })).status, 403);
  assert.equal((await complete({ ...form, email: otherEmail })).status, 401);
  assert.equal((await complete({ ...form, newPassword: 'lowercaseonly' })).status, 400);
  assert.equal((await signin(signupPassword)).status, 200);
  const results = await Promise.all([complete(), complete()]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [204, 401]);
  assert.equal((await complete()).status, 401);
  assert.equal((await signin(signupPassword)).status, 401);
  assert.equal((await signin(newPassword)).status, 200);
  assert.equal((await state.sessions.authenticate(other.tokens.accessToken)).userId, other.id);
  assert.equal((await post('signin', { email: otherEmail, password: signupPassword },
    { Origin: origin, 'X-Snyper-Request': '1' })).status, 200);
});

test('browser recovery acknowledges ineligible accounts without issuing a challenge', async (t) => {
  const state = setup();
  const { post } = await listen(t, state);
  const unknown = await post('forgot-password', { email: 'no-recovery@example.test' });
  assert.equal(unknown.status, 202);
  const acknowledgement = await unknown.json();
  for (const account of [
    { email: 'suspended-recovery@example.test', status: 'SUSPENDED', roleCode: 'USER' },
    { email: 'admin-recovery@example.test', status: 'ACTIVE', roleCode: 'ADMIN' },
  ] as const) {
    await state.auth.requestCode('SIGNUP', account.email, ip);
    const grant = await state.auth.verifyEmail(account.email, state.lastCode(), ip);
    const user = await state.auth.completeSignup(grant, signupInput());
    await db.update(users).set({ status: account.status, roleCode: account.roleCode }).where(eq(users.id, user.id));

    const deliveriesBefore = state.sent.length;
    const response = await post('forgot-password', { email: account.email }, { Origin: origin, 'X-Snyper-Request': '1' });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), acknowledgement);
    assert.equal(state.sent.length, deliveriesBefore);
    const challenges = await db.select().from(otpChallenges).where(eq(otpChallenges.email, account.email));
    assert.deepEqual(challenges.map(({ purpose }) => purpose), ['SIGNUP']);
  }
});

test('provider errors do not change the response and invalidate only the affected challenge', async (t) => {
  let failDelivery!: (reason: Error) => void;
  const pending = new Promise<void>((_resolve, reject) => { failDelivery = reject; });
  const { post } = await listen(t, setup({ send: () => pending }));
  const email = 'delivery@example.test';
  const result = await post('signup', { email });
  assert.equal(result.status, 202);
  await result.json();
  failDelivery(new Error('private provider detail'));
  for (let i = 0; i < 30; i++) {
    const [challenge] = await db.select().from(otpChallenges).where(eq(otpChallenges.email, email));
    if (challenge?.endedAt) return;
    await delay(10);
  }
  assert.fail('expected the undelivered code to become unusable');
});

test('local OTP requests report mail acceptance, account eligibility, invalid codes and expiration', async (t) => {
  const state = setup();
  const { post } = await listen(t, state, true);
  const headers = { Origin: origin, 'X-Snyper-Request': '1' };
  const email = 'local-auth@example.test';
  const unknown = 'local-auth-missing@example.test';
  const send = (route: string, address: string) => post(route, { email: address }, headers);

  const anonymous = await post('forgot-password', { email: 'local-auth-untrusted@example.test' },
    { ...headers, Origin: 'https://other.example.test' });
  assert.equal(anonymous.status, 202);
  assert.equal((await anonymous.json()).delivery, undefined);
  await expectAuthError(await send('forgot-password', unknown), 404, 'ACCOUNT_NOT_FOUND');
  await expectAuthError(await send('forgot-password', unknown), 429, 'OTP_RATE_LIMIT');
  assert.equal(state.sent.length, 0);

  const signup = await send('signup', email);
  assert.equal(signup.status, 200);
  assert.deepEqual(await signup.json(), { delivery: 'sent', message: 'Verification code sent.' });
  const code = state.lastCode();
  const verify = (value: string) => post('verify-email', { email, code: value }, headers);
  await expectAuthError(await verify(wrongCode(code)), 400, 'OTP_INVALID');
  state.move(5);
  await expectAuthError(await verify(code), 400, 'OTP_EXPIRED');
  assert.equal((await send('signup', email)).status, 200);
  const proof = await verify(state.lastCode());
  assert.equal(proof.status, 204);
  const cookie = proof.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(cookie);
  const completed = await post('complete-signup', { fullName: 'Local Auth', phone: nextTestPhone().slice(3), password: signupPassword },
    { ...headers, Cookie: cookie });
  assert.equal(completed.status, 201);
  state.move(1);
  await expectAuthError(await send('signup', ' LOCAL-AUTH@EXAMPLE.TEST '), 409, 'ACCOUNT_ALREADY_EXISTS');
  assert.equal(state.sent.length, 2);

  const recovery = await send('forgot-password', email);
  assert.equal(recovery.status, 200);
  assert.deepEqual(await recovery.json(), { delivery: 'sent', message: 'Reset code sent.' });
  const verifyRecovery = (address: string, value: string) =>
    post('forgot-password/verify', { email: address, code: value }, headers);
  const completeRecovery = (cookie: string) =>
    post('forgot-password/complete', { email, newPassword: 'New password 42' }, { ...headers, Cookie: cookie });
  const resetCode = state.lastCode();
  await expectAuthError(await verifyRecovery(unknown, resetCode), 404, 'ACCOUNT_NOT_FOUND');
  state.move(5);
  await expectAuthError(await verifyRecovery(email, resetCode), 400, 'OTP_EXPIRED');
  assert.equal((await send('forgot-password', email)).status, 200);
  const recoveryProof = async () => {
    const response = await verifyRecovery(email, state.lastCode());
    assert.equal(response.status, 204);
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  };
  const expiredCookie = await recoveryProof();
  state.move(10);
  await expectAuthError(await completeRecovery(expiredCookie), 401, 'INVALID_RECOVERY_GRANT');
  assert.equal((await send('forgot-password', email)).status, 200);
  const replacedCookie = await recoveryProof();
  state.move(1);
  assert.equal((await send('forgot-password', email)).status, 200);
  await expectAuthError(await completeRecovery(replacedCookie), 401, 'INVALID_RECOVERY_GRANT');
  const freshCookie = await recoveryProof();
  assert.equal((await completeRecovery(freshCookie)).status, 204);
  await expectAuthError(await completeRecovery(freshCookie), 401, 'INVALID_RECOVERY_GRANT');
});

test('local OTP responses report a provider failure and make the attempted code unusable', async (t) => {
  let attempted: Parameters<OtpMailer['send']>[0] | undefined;
  const state = setup({ async send(delivery) { attempted = delivery; throw new Error('Provider rejected the request'); } });
  const { post } = await listen(t, state, true);
  const headers = { Origin: origin, 'X-Snyper-Request': '1' };
  const email = 'local-delivery-failure@example.test';
  await expectAuthError(await post('signup', { email }, headers), 503, 'OTP_DELIVERY_FAILED');
  assert.ok(attempted);
  await expectAuthError(await post('verify-email', { email, code: attempted.code }, headers), 400, 'OTP_INVALID');
});

test('cleanup removes old credentials and preserves rate events still inside their window', async () => {
  const now = new Date();
  const past = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  const oldHash = 'expired-test-grant';
  const recentHash = 'recent-test-grant';
  await db.insert(signupGrants).values([
    { tokenHash: oldHash, email: 'cleanup@example.test', verifiedAt: past(26), expiresAt: past(25) },
    { tokenHash: recentHash, email: 'cleanup@example.test', verifiedAt: past(2), expiresAt: past(1) },
  ]);
  await db.insert(otpRateEvents).values([
    { scopeKey: 'cleanup-test', occurredAt: past(2), kind: 'SEND' },
    { scopeKey: 'cleanup-test', occurredAt: past(0.5), kind: 'FAILURE' },
  ]);
  await purgeTemporaryCredentials(db, now);
  assert.equal((await db.select().from(signupGrants).where(eq(signupGrants.tokenHash, oldHash))).length, 0);
  assert.equal((await db.select().from(signupGrants).where(eq(signupGrants.tokenHash, recentHash))).length, 1);
  const remaining = await db.select().from(otpRateEvents).where(eq(otpRateEvents.scopeKey, 'cleanup-test'));
  assert.deepEqual(remaining.map((event) => event.kind), ['FAILURE']);
});
