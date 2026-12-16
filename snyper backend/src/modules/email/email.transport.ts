import nodemailer from 'nodemailer';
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

export function createGmailTransport(appPassword: string, from: string): EmailTransport {
  const smtp = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: from, pass: appPassword },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(message) {
      await smtp.sendMail(message);
    },
  };
}
