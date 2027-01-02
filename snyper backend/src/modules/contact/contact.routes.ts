import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Database } from '../../db/client.ts';
import { requireRole, requireSession, type AuthenticatedHandler } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { listContactRequests, markContactRequestSent, saveContactRequest } from './contact.repository.ts';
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
  history?: { db: Database; sessions: SessionService; onStatusUpdateFailure: () => void };
}) {
  const router = Router();
  const attempts: number[] = [];
  router.use(noStore);
  const csrf = requireOrigin(config.allowedOrigins);
  const json = express.json({ limit: '32kb' });

  async function send(input: ReturnType<typeof parseContactMessage>, owner?: { db: Database; userId: string }) {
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
    if (owner) {
      await saveContactRequest(owner.db, {
        id, userId: owner.userId, category: input.category, subject: input.subject, message: input.message,
      });
    }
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
    if (owner) {
      try {
        await markContactRequestSent(owner.db, owner.userId, id);
      } catch {
        config.history?.onStatusUpdateFailure();
      }
    }
    return { id };
  }

  router.post('/', csrf, json, async (req, res) => {
    res.status(202).json(await send(parseContactMessage(req.body)));
  });

  if (config.history) {
    const { db, sessions } = config.history;
    const authenticate = requireSession(sessions);
    const customer = requireRole('USER');
    const list: AuthenticatedHandler = async (req, res) => {
      const { page = '1' } = req.query as { page?: unknown };
      if (typeof page !== 'string' || !/^[1-9][0-9]{0,7}$/.test(page)) {
        throw new AuthError(400, 'INVALID_INPUT', 'Enter a valid page number.');
      }
      res.json(await listContactRequests(db, res.locals.auth.userId, Number(page)));
    };
    const create: AuthenticatedHandler = async (req, res) => {
      const { userId, fullName, email } = res.locals.auth;
      const body = req.body;
      const input = parseContactMessage(body && typeof body === 'object' && !Array.isArray(body)
        ? { ...body, name: fullName, email }
        : body);
      if (input.source !== 'in-app' && input.source !== 'developer') {
        throw new AuthError(400, 'INVALID_INPUT', 'Select a valid source for this support request.');
      }
      res.status(202).json(await send(input, { db, userId }));
    };
    router.get('/requests', authenticate, customer, list);
    router.post('/requests', csrf, authenticate, customer, json, create);
  }
  return router;
}
