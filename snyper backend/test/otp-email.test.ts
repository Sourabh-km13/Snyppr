import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOtpMailer } from '../src/modules/auth/utils/otp-email.util.ts';
import type { EmailTransport } from '../src/modules/email/email.transport.ts';

test('signup and password-reset emails include the branded HTML and plain-text code', async () => {
  const sent: Parameters<EmailTransport['send']>[] = [];
  const from = 'snyppr@example.test';
  const origin = 'https://app.example.test';
  const mailer = createOtpMailer({ async send(...delivery) { sent.push(delivery); } }, { from, origin });
  for (const [purpose, title] of [['SIGNUP', 'Verify your email'], ['PASSWORD_RESET', 'Reset your password']] as const) {
    const email = 'customer@example.test';
    await mailer.send({ id: purpose, purpose, email, code: '082716' });
    const [message, deliveryId] = sent.at(-1)!;
    assert.equal(deliveryId, purpose);
    assert.equal(message.from, from);
    assert.equal(message.to, email);
    assert.equal(message.subject, `${title} | Snyprr`);
    assert.ok(message.html);
    assert.match(message.html, new RegExp(`<h1[^>]*>${title}</h1>`));
    assert.ok(message.html.includes(`<img src="${origin}/tab%20bar%20logo.png"`));
    assert.ok(message.html.includes('<strong>082716</strong>'));
    assert.ok(message.html.includes('This code expires in 5 minutes.'));
    assert.ok(message.html.includes('The Snyprr team'));
    assert.ok(message.text.includes('\n082716\n'));
    assert.ok(message.text.includes('This code expires in 5 minutes.'));
    assert.ok(message.text.endsWith('The Snyprr team'));
  }
});
