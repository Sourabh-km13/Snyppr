import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import type { EmailTransport } from '../../email/email.transport.ts';

type OtpDelivery = { id: string; purpose: OtpPurpose; email: string; code: string };

export type OtpMailer = {
  send: (delivery: OtpDelivery) => Promise<void>;
};

function otpMessage(from: string, { purpose, email, code }: OtpDelivery) {
  const action = purpose === 'SIGNUP' ? 'verify your email' : 'reset your password';
  const subject = purpose === 'SIGNUP' ? 'Verify your Snyper email' : 'Reset your Snyper password';
  const text = [
    'Use this code to ' + action + ' on Snyper:',
    '',
    code,
    '',
    'The code expires in five minutes.',
    'If you did not request this code, you can ignore this email.',
  ].join('\n');
  return { from, to: email, subject, text };
}

export function createOtpMailer(transport: EmailTransport, from: string): OtpMailer {
  return { send: (delivery) => transport.send(otpMessage(from, delivery), delivery.id) };
}
