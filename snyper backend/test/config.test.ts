import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allowsDevelopmentAdmin } from '../src/modules/admin/admin-development.config.ts';
import { readAuthConfig } from '../src/modules/auth/auth.config.ts';
import { readConfig } from '../src/config.ts';

const databaseUrl = 'postgresql://local:example@127.0.0.1:55432/snyper';
const startupTestTimeoutMs = 20_000;

test('password-only admin routes are enabled only on the local development setup', () => {
  const origin = 'http://localhost:5173';
  assert.equal(allowsDevelopmentAdmin('development', '127.0.0.1', origin, databaseUrl), true);
  assert.equal(allowsDevelopmentAdmin('production', '127.0.0.1', origin, databaseUrl), false);
  assert.equal(allowsDevelopmentAdmin(undefined, '127.0.0.1', origin, databaseUrl), false);
  assert.equal(allowsDevelopmentAdmin('development', '0.0.0.0', origin, databaseUrl), false);
  assert.equal(allowsDevelopmentAdmin('development', '127.0.0.1', 'https://snyper.example.test', databaseUrl), false);
  assert.equal(allowsDevelopmentAdmin('development', '127.0.0.1', origin, databaseUrl.replace('/snyper', '/other')), false);
  assert.equal(allowsDevelopmentAdmin('development', '127.0.0.1', origin, databaseUrl + '?host=db.example.test'), false);
});

test('loads configuration with local defaults', () => {
  assert.deepEqual(readConfig({ DATABASE_URL: databaseUrl }), {
    databaseUrl,
    host: '127.0.0.1',
    port: 4000,
    logLevel: 'info',
  });
});

test('binds Render web services to all interfaces with or without a copied local host', () => {
  const env = { DATABASE_URL: databaseUrl, RENDER: 'true', RENDER_SERVICE_TYPE: 'web', PORT: '10000' };
  assert.equal(readConfig(env).host, '0.0.0.0');
  assert.equal(readConfig({ ...env, HOST: '127.0.0.1' }).host, '0.0.0.0');
  assert.equal(readConfig(env).port, 10000);
  assert.equal(readConfig({ ...env, RENDER_SERVICE_TYPE: 'worker' }).host, '127.0.0.1');
});

test('rejects invalid database URLs without including credentials in the error', () => {
  assert.throws(() => readConfig({}), { message: 'DATABASE_URL is required' });
  assert.throws(() => readConfig({ DATABASE_URL: 'https://user:secret@localhost/database' }), {
    message: 'DATABASE_URL must be a PostgreSQL URL with a host and database name',
  });
});

test('rejects invalid HTTP settings', () => {
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, PORT: '70000' }), /PORT/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, HOST: 'http://localhost' }), /HOST/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, LOG_LEVEL: 'unexpected' }), /LOG_LEVEL/);
});

test('server exits before listening when required configuration is missing', () => {
  const entry = fileURLToPath(new URL('../src/server.ts', import.meta.url));
  const result = spawnSync(process.execPath, [entry], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { ...process.env, DATABASE_URL: '' },
    encoding: 'utf8',
    timeout: startupTestTimeoutMs,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /DATABASE_URL is required/);
  assert.doesNotMatch(result.stdout, /Backend listening/);
});

test('server reports a port conflict without announcing readiness or starting workers', async () => {
  const listener = createServer().listen(0, '127.0.0.1');
  try {
    await once(listener, 'listening');
    const address = listener.address();
    assert.ok(address && typeof address !== 'string');
    const entry = fileURLToPath(new URL('../src/server.ts', import.meta.url));
    const result = spawnSync(process.execPath, [entry], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: {
        ...process.env, NODE_ENV: 'development', DATABASE_URL: databaseUrl,
        HOST: '127.0.0.1', PORT: String(address.port), LOG_LEVEL: 'info',
        APP_ORIGIN: 'http://127.0.0.1:5173', OTP_HMAC_SECRET: 'ab'.repeat(32),
        ACCESS_TOKEN_SECRET: 'cd'.repeat(32), AUTH_EMAIL_PROVIDER: 'resend',
        AUTH_EMAIL_FROM: 'hello@example.test', RESEND_API_KEY: 'test-fixture',
        SETUP_WORKERS_ENABLED: 'false',
      },
      encoding: 'utf8',
      timeout: startupTestTimeoutMs,
    });
    assert.equal(result.status, 1, result.stderr || result.error?.message);
    assert.match(result.stdout, /EADDRINUSE/);
    assert.doesNotMatch(result.stdout, /Backend listening|cleanup failed/);
  } finally {
    listener.close();
  }
});

test('auth configuration requires an exact secure origin and a dedicated OTP secret', () => {
  const env = {
    NODE_ENV: 'production', APP_ORIGIN: 'https://snyper.example.test',
    OTP_HMAC_SECRET: 'ab'.repeat(32), ACCESS_TOKEN_SECRET: 'cd'.repeat(32),
    RESEND_API_KEY: 'test-fixture', AUTH_EMAIL_FROM: 'hello@example.test',
  };
  assert.equal(readAuthConfig(env).secureCookies, true);
  assert.deepEqual(readAuthConfig(env).emailDelivery, { provider: 'resend', apiKey: env.RESEND_API_KEY });
  assert.deepEqual(readAuthConfig(env).allowedOrigins, [env.APP_ORIGIN]);
  assert.throws(() => readAuthConfig({ ...env, APP_ORIGIN: 'http://localhost:4000' }), /APP_ORIGIN/);
  assert.throws(() => readAuthConfig({ ...env, APP_ORIGIN: env.APP_ORIGIN + '/path' }), /APP_ORIGIN/);
  assert.throws(() => readAuthConfig({ ...env, OTP_HMAC_SECRET: 'too-short' }), /OTP_HMAC_SECRET/);
  assert.throws(() => readAuthConfig({ ...env, ACCESS_TOKEN_SECRET: '' }), /ACCESS_TOKEN_SECRET/);
  assert.throws(() => readAuthConfig({ ...env, ACCESS_TOKEN_SECRET: env.OTP_HMAC_SECRET.toUpperCase() }), /ACCESS_TOKEN_SECRET/);
  const local = readAuthConfig({ ...env, NODE_ENV: 'development', APP_ORIGIN: 'http://127.0.0.1:5173' });
  assert.equal(local.secureCookies, false);
  assert.deepEqual(local.allowedOrigins, ['http://127.0.0.1:5173', 'http://localhost:5173']);
  assert.deepEqual(readAuthConfig({ ...env, NODE_ENV: 'development', APP_ORIGIN: 'http://localhost:5173' }).allowedOrigins,
    ['http://localhost:5173', 'http://127.0.0.1:5173']);
});

test('Gmail delivery uses the configured sender and app password', () => {
  const env = {
    APP_ORIGIN: 'http://localhost:5173',
    OTP_HMAC_SECRET: 'ab'.repeat(32), ACCESS_TOKEN_SECRET: 'cd'.repeat(32),
    AUTH_EMAIL_PROVIDER: 'gmail', AUTH_EMAIL_FROM: 'sender@gmail.com',
    GOOGLE_APP_PASSWORD: 'abcd efgh ijkl mnop',
  };
  assert.deepEqual(readAuthConfig(env).emailDelivery, { provider: 'gmail', appPassword: 'abcdefghijklmnop' });
  assert.throws(() => readAuthConfig({ ...env, GOOGLE_APP_PASSWORD: 'invalid' }), /GOOGLE_APP_PASSWORD/);
  assert.throws(() => readAuthConfig({ ...env, AUTH_EMAIL_FROM: 'sender@example.test' }), /AUTH_EMAIL_FROM/);
});
