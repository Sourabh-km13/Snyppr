import { Resend } from 'resend';

export type EmailTransport = {
  send: (message: { from: string; to: string; subject: string; text: string; html?: string }, idempotencyKey: string) => Promise<void>;
};

export function createResendTransport(apiKey: string): EmailTransport {
  const resend = new Resend(apiKey);
  return {
    async send(message, idempotencyKey) {
      const response = await resend.emails.send(message, { idempotencyKey });
      if (response.error) throw new Error('Resend did not accept the email');
    },
  };
}
