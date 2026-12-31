import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { requireOrigin } from '../auth/csrf.middleware.ts';
import { EmailDeliveryError, type EmailTransport } from '../email/email.transport.ts';
import { parseContactMessage } from './contact.validator.ts';

const windowMs = 10 * 60 * 1000;
const maxAttempts = 30;

export function createContactRouter(config: {
  allowedOrigins: readonly string[];
  from: string;
  to: string | undefined;
  transport: EmailTransport | undefined;
  onDeliveryFailure: (providerStatus: number | null) => void;
}) {
  const router = Router();
  const attempts: number[] = [];
  router.use(noStore);
  router.post('/', requireOrigin(config.allowedOrigins), express.json({ limit: '32kb' }), async (req, res) => {
    const input = parseContactMessage(req.body);
    if (!config.to || !config.transport) {
      throw new AuthError(503, 'CONTACT_UNAVAILABLE', 'Contact email is temporarily unavailable.');
    }

    const now = Date.now();
    while (attempts.length && attempts[0]! <= now - windowMs) attempts.shift();
    if (attempts.length >= maxAttempts) {
      const retryAfter = Math.ceil((attempts[0]! + windowMs - now) / 1000);
      throw new AuthError(429, 'CONTACT_RATE_LIMITED', 'Too many contact requests.', retryAfter);
    }
    attempts.push(now);

    const id = randomUUID();
    try {
      await config.transport.send({
        from: config.from,
        to: config.to,
        replyTo: input.email,
        subject: `[Snyprr Contact] ${input.subject}`,
        text: [
          `Name: ${input.name}`,
          `Email: ${input.email}`,
          `Topic: ${input.category}`,
          `Source: ${input.source}`,
          '',
          input.message,
        ].join('\n'),
      }, `contact/${id}`);
    } catch (error) {
      config.onDeliveryFailure(error instanceof EmailDeliveryError ? error.providerStatus : null);
      throw new AuthError(502, 'CONTACT_DELIVERY_FAILED', 'Could not confirm that your message was sent. Please try again.');
    }
    res.status(202).json({ id });
  });
  return router;
}
