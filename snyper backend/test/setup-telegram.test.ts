import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSetupTelegram } from '../src/modules/trade-setups/setup-telegram.config.ts';
import { createTelegramTransport, readTelegramCommand, telegramPollDelay, telegramPollNeedsVerification } from '../src/modules/trade-setups/setup-telegram.transport.ts';

const fixture = {
  SETUP_TELEGRAM_BOT_TOKEN: '12345:fixture-only',
  SETUP_TELEGRAM_BOT_USERNAME: 'snyppr_test_bot',
  SETUP_TELEGRAM_LINK_ORIGIN: 'https://workspace.example.test/',
  SETUP_TELEGRAM_LINK_SECRET: 'a'.repeat(64),
};

test('poll authorization and ownership conflicts require verification again', async () => {
  const config = readSetupTelegram({ ...fixture, SETUP_TELEGRAM_ENABLED: 'true' })!;
  for (const status of [401, 409, 429, 500]) {
    const api = createTelegramTransport(config, async () => Response.json({
      ok: false, error_code: status, parameters: { retry_after: 7 },
    }, { status }));
    await assert.rejects(api.poll(undefined, new AbortController().signal), error => {
      assert.equal(telegramPollNeedsVerification(error), status === 401 || status === 409);
      assert.equal(telegramPollDelay(error), status === 429 ? 7_000 : 2_000);
      return true;
    });
  }
});

test('Telegram is disabled until explicitly enabled, even with credentials present', () => {
  assert.equal(readSetupTelegram(fixture), undefined);
  assert.equal(readSetupTelegram({ ...fixture, SETUP_TELEGRAM_ENABLED: 'false' }), undefined);
});

test('enabled Telegram validates its proof secret, bot identity and workspace origin', () => {
  const enabled = { ...fixture, SETUP_TELEGRAM_ENABLED: 'true' };
  assert.equal(readSetupTelegram(enabled)?.linkOrigin, 'https://workspace.example.test');
  assert.throws(() => readSetupTelegram({ ...enabled, SETUP_TELEGRAM_LINK_SECRET: 'short' }), /SETUP_TELEGRAM_LINK_SECRET/);
  assert.throws(() => readSetupTelegram({ ...enabled, SETUP_TELEGRAM_LINK_ORIGIN: 'http://workspace.example.test' }), /SETUP_TELEGRAM_LINK_ORIGIN/);
  assert.throws(() => readSetupTelegram({ ...enabled, SETUP_TELEGRAM_BOT_ID: '2' }), /SETUP_TELEGRAM_BOT_ID/);
});

test('only an ordinary private message from the destination can claim a challenge', () => {
  const token = 'v1_' + 'a'.repeat(43);
  const date = 1_800_000_000;
  const message = { chat: { type: 'private', id: 5 }, from: { id: 5, is_bot: false }, text: '/start ' + token, date };
  const parse = readTelegramCommand;
  assert.deepEqual(parse({ message }, 12345), { kind: 'start', chatId: 5, date, token });
  for (const bad of [
    { ...message, from: { id: 6, is_bot: false } },
    { ...message, chat: { type: 'supergroup', id: 5 } },
    { ...message, forward_origin: {} },
    { ...message, text: message.text + '\n' },
    { ...message, text: '/start ' + 'a'.repeat(32) },
  ]) assert.equal(parse({ message: bad }, 12345), undefined);
  assert.equal(parse({ edited_message: message }, 12345), undefined);
  assert.deepEqual(parse({ message: { ...message, text: '/stop' } }, 12345), { kind: 'stop', chatId: 5, date });
});

test('the Telegram transport requires a valid acceptance and classifies one-shot send failures', async () => {
  const config = readSetupTelegram({ ...fixture, SETUP_TELEGRAM_ENABLED: 'true' })!;
  const cases = [
    [200, { ok: true, result: { message_id: 1, chat: { id: 5, type: 'private' } } }, { kind: 'sent' }],
    [200, { ok: true, result: { message_id: 1, chat: { id: 6, type: 'private' } } }, { kind: 'uncertain' }],
    [429, { ok: false, error_code: 429, parameters: { retry_after: 7 } }, { kind: 'throttled', retryMs: 7_000 }],
    [403, { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, { kind: 'blocked' }],
    [401, { ok: false, error_code: 401 }, { kind: 'unauthorized' }],
    [500, { ok: false, error_code: 500 }, { kind: 'uncertain' }],
  ] as const;
  const signal = new AbortController().signal;
  for (const [status, body, expected] of cases) {
    let requests = 0;
    const api = createTelegramTransport(config, async (_input, init) => {
      requests++;
      assert.equal(init?.redirect, 'error');
      assert.deepEqual(JSON.parse(String(init?.body)), { chat_id: 5, text: 'fixture' });
      return Response.json(body, { status });
    });
    assert.deepEqual(await api.send({ chat_id: 5, text: 'fixture' }, signal), expected);
    assert.equal(requests, 1);
  }
});
