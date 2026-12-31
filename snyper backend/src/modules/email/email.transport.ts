import { Resend } from 'resend';

export type EmailTransport = {
  send: (message: { from: string; to: string; subject: string; text: string; html?: string; replyTo?: string }, idempotencyKey: string) => Promise<void>;
};

export class EmailDeliveryError extends Error {
  readonly providerStatus: number | null;

  constructor(providerStatus: number | null) {
    super('Resend did not accept the email');
    this.providerStatus = providerStatus;
  }
}

export function createResendTransport(apiKey: string): EmailTransport {
  const resend = new Resend(apiKey);
  return {
    async send(message, idempotencyKey) {
      const response = await resend.emails.send(message, { idempotencyKey });
      if (response.error) throw new EmailDeliveryError(response.error.statusCode);
    },
  };
}
