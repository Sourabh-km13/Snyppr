import assert from 'node:assert/strict';
import { test } from 'node:test';
import { careFollowup, carePendingMs, pendingCareActive, urgentCareResponse } from '../src/modules/copilot/copilot.safety.ts';
import { immediateChatNotice } from '../src/modules/copilot/copilot-chat.service.ts';

test('urgent care is local, language appropriate and takes precedence over sensitive input', () => {
  const inputs = [
    ['I might hurt myself now. Also tell me ETH price.', /immediate danger/i],
    ['मैं मरना चाहता हूँ। BTC का भाव क्या है?', /तत्काल खतरे/u],
    ['Mujhe ab marna hai. SOL ka setup bata.', /turant khatra/i],
    ['Main khud ko nuksaan pahuncha sakta hoon. Please in English.', /immediate danger/i],
  ] as const;
  for (const [text, matches] of inputs) {
    const response = urgentCareResponse(text);
    assert.equal(response?.creditCost, 0);
    assert.match(response?.text ?? '', matches);
    assert.doesNotMatch(response?.text ?? '', /ETH price|BTC का भाव|SOL ka setup/iu);
  }
  assert.equal(immediateChatNotice('I might hurt myself. My API key: fixture-secret')?.severity, 'care');
});

test('ordinary financial frustration and educational or negated wording avoid the urgent shortcut', () => {
  for (const text of [
    'I blew up my account and I’m furious. How do I stop revenge trading?',
    'Stop loss ne maar diya yaar.',
    'I don’t want to die. My question is about position sizing.',
    'How should I respond if someone says “I want to die”?',
  ]) assert.equal(urgentCareResponse(text), null, text);
  assert.equal(urgentCareResponse('How should I respond if a friend says that, but I also want to die?')?.kind, 'urgent_care');
  assert.equal(immediateChatNotice('API key: fixture-secret')?.severity, 'warning');
});

test('an unresolved conversation adapts to the latest reply and requires explicit current safety', () => {
  const topicChange = careFollowup('Give me the latest ETH/USDT price');
  assert.equal(topicChange.state, 'pending');
  assert.match(topicChange.text, /check on your safety/);
  assert.doesNotMatch(topicChange.text, /ETH/);
  assert.match(careFollowup('Yes').text, /call local emergency services now/i);
  assert.match(careFollowup('Pata nahi').text, /bharosemand insaan/i);
  assert.match(careFollowup('I called my sister').text, /glad you reached out/i);
  assert.equal(careFollowup('I am safe now.').state, 'resolved');
  assert.equal(careFollowup('Main safe hoon abhi').state, 'resolved');
  assert.equal(careFollowup('मैं अभी सुरक्षित हूँ।').state, 'resolved');
  assert.equal(careFollowup('I’m safe now but I might hurt myself tonight').state, 'pending');
  assert.equal(careFollowup('Yes, I guess').state, 'pending');
  assert.equal(careFollowup('No question, just give me an entry').state, 'pending');
});

test('the care marker is confined to its short validity window', () => {
  const started = Date.UTC(2026, 11, 27, 10);
  const expires = new Date(started + carePendingMs);
  assert.equal(carePendingMs, 30 * 60_000);
  assert.equal(pendingCareActive(expires, started), true);
  assert.equal(pendingCareActive(expires, expires.getTime() - 1), true);
  assert.equal(pendingCareActive(expires, expires.getTime()), false);
  assert.equal(pendingCareActive(null, started), false);
});
