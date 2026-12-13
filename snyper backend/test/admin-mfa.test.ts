import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { createApp } from '../src/app.ts';
import { adminAuthenticators } from '../src/db/schemas/admin-auth.schema.ts';
import { sessions } from '../src/db/schemas/sessions.schema.ts';
import { users } from '../src/db/schemas/users.schema.ts';
import { createSessionService } from '../src/modules/auth/services/session.service.ts';
import { readAdminPolicy } from '../src/modules/auth/services/admin-mfa.service.ts';
import { hashPassword } from '../src/modules/auth/utils/credential.util.ts';
import { createSetupRouter } from '../src/modules/trade-setups/setup.routes.ts';
import { useTestDatabase } from './database-fixture.ts';

const { db } = useTestDatabase();
const origin = 'https://app.example.test';
const rpId = 'app.example.test';
const password = 'Disposable MFA test password';
const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest();

test('admin setup routes require the designated account and a single-use verified factor', async t => {
  const admin = randomUUID();
  const adminEmail = 'verified-admin@example.test';
  const userEmail = 'ordinary-account@example.test';
  const passwordHash = await hashPassword(password);
  await db.insert(users).values([
    { id: admin, email: adminEmail, roleCode: 'ADMIN', fullName: 'Fixture Admin', phone: '+919000000001', passwordHash, emailVerifiedAt: new Date() },
    { email: userEmail, fullName: 'Fixture Customer', phone: '+919000000002', passwordHash, emailVerifiedAt: new Date() },
  ]);
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ format: 'jwk' });
  assert.ok(key.x && key.y);
  const cosePublicKey = Buffer.concat([
    Buffer.from('a5010203262001215820', 'hex'), Buffer.from(key.x, 'base64url'),
    Buffer.from('225820', 'hex'), Buffer.from(key.y, 'base64url'),
  ]);
  const credentialId = Buffer.from('local-test-authenticator').toString('base64url');
  await db.insert(adminAuthenticators).values({ id: credentialId, userId: admin, publicKey: cosePublicKey.toString('base64url'), counter: 0 });
  let now = Date.now();
  const dependencies = { db, accessSecret: Buffer.alloc(32, 52), rateSecret: Buffer.alloc(32, 33), issuer: origin, clock: () => new Date(now) };
  const local = createSessionService({ ...dependencies, adminPolicy: { development: true } });
  const old = await local.signIn(adminEmail, password, '192.0.2.5');
  assert.ok('accessToken' in old);
  const configured = readAdminPolicy({ NODE_ENV: 'production', ADMIN_ACCOUNT_ID: admin }, origin, false);
  const service = createSessionService({ ...dependencies, adminPolicy: configured });
  const disabled = createSessionService(dependencies);
  await assert.rejects(disabled.signIn(adminEmail, password, '192.0.2.5'), { code: 'INVALID_CREDENTIALS' });
  const customer = await service.signIn(userEmail, password, '192.0.2.6');
  assert.ok('accessToken' in customer);
  const app = createApp({ logger: pino({ level: 'silent' }), checkDatabase: async () => {}, setupRouter: createSetupRouter(db, service) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  function request(path: string, token?: string, body?: Record<string, string>) {
    return fetch('http://127.0.0.1:' + (addr as { port: number }).port + '/api/v1/setups' + path, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json', 'X-Role': 'ADMIN' },
    });
  }
  for (const [path, body] of [
    ['/admin/pairs/BTCUSDT', undefined],
    ['/admin/publish', { role: 'ADMIN' }],
    ['/admin/' + randomUUID() + '/manage', { role: 'ADMIN' }],
  ] as const) {
    assert.equal((await request(path, undefined, body)).status, 401);
    assert.equal((await request(path, customer.accessToken, body)).status, 403);
    assert.equal((await request(path, old.accessToken, body)).status, 401);
  }

  const challenge = await service.signIn(adminEmail, password, '192.0.2.5');
  assert.ok('adminChallenge' in challenge && challenge.adminChallenge.kind === 'authenticate');
  assert.equal((await db.select().from(sessions).where(eq(sessions.userId, admin))).length, 1);
  const { id, options } = challenge.adminChallenge;
  const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }));
  const authenticatorData = Buffer.concat([digest(rpId), Buffer.from([0x05, 0, 0, 0, 1])]);
  const signature = sign('sha256', Buffer.concat([authenticatorData, digest(clientData)]), privateKey);
  const proof = { challengeId: id, response: { id: credentialId, rawId: credentialId, type: 'public-key', clientExtensionResults: {},
    response: { clientDataJSON: clientData.toString('base64url'), authenticatorData: authenticatorData.toString('base64url'), signature: signature.toString('base64url') } } };
  const verified = await service.completeAdminSignIn(proof, '192.0.2.5');
  assert.equal((await request('/admin/pairs/BTCUSDT', verified.accessToken)).status, 200);
  await assert.rejects(service.completeAdminSignIn(proof, '192.0.2.5'), { code: 'INVALID_CREDENTIALS' });
  const resumed = await service.refresh(verified.refreshToken);
  now += 30 * 60_000;
  await assert.rejects(service.refresh(resumed.refreshToken), { code: 'INVALID_SESSION' });
});
