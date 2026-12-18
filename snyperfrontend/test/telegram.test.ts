import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTelegramChartLink, telegramChallenge, telegramCode, telegramSession } from '../src/features/settings/telegram-model.ts';

test('Telegram code input keeps leading zeros and accepts pasted digits', () => {
  assert.equal(telegramCode('00 30-1256'), '00301256');
  assert.equal(telegramCode('x0123456789'), '01234567');
});

test('a Telegram challenge must use a single verified start parameter on t.me', () => {
  const start = 'v1_' + 'a'.repeat(43);
  const input = {
    challengeId: '15e09ca2-3b61-4686-8d5a-d5e0855bf681', expiresAt: '2026-12-16T12:00:00.000Z',
    startUrl: 'https://t.me/snyppr_test_bot?start=' + start,
  };
  assert.equal(telegramChallenge.safeParse(input).success, true);
  for (const startUrl of [input.startUrl + '&start=another', input.startUrl.replace('t.me', 't.me.test'), 'javascript:alert(1)']) {
    assert.equal(telegramChallenge.safeParse({ ...input, startUrl }).success, false);
  }
});

test('a browser request scope stays with the original account and session across token refresh', () => {
  const token = (sub: string, sid: string, exp: number) => 'a.' + btoa(JSON.stringify({ sub, sid, exp })) + '.b';
  assert.equal(telegramSession(token('one', 'a', 1), 'one'), telegramSession(token('one', 'a', 2), 'one'));
  assert.equal(telegramSession(token('two', 'b', 1), 'one'), undefined);
  assert.equal(telegramSession(token('one', 'new-session', 1), 'one'), 'new-session');
  assert.equal(telegramSession('broken', 'one'), undefined);
});

test('the Telegram chart destination carries a pair without specifying setup access', () => {
  const params = new URLSearchParams('pair=ETHUSDT&source=telegram');
  assert.equal(isTelegramChartLink(params), true);
  assert.equal(params.has('setup') || params.has('alert'), false);
  assert.equal(isTelegramChartLink(new URLSearchParams('source=telegram&pair=/external')), false);
});
