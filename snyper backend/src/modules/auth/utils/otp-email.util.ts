import type { OtpPurpose } from '../../../db/schemas/otp-challenges.schema.ts';
import { emailBrandHeader, escapeEmailHtml } from '../../email/email-branding.ts';
import type { EmailTransport } from '../../email/email.transport.ts';

type OtpDelivery = { id: string; purpose: OtpPurpose; email: string; code: string };

export type OtpMailer = {
  send: (delivery: OtpDelivery) => Promise<void>;
};

function otpMessage(from: string, origin: string, { purpose, email, code }: OtpDelivery) {
  const signup = purpose === 'SIGNUP';
  const title = signup ? 'Verify your email' : 'Reset your password';
  const intro = signup ? 'Use this code to verify your email on Snyprr.' : 'Use this code to reset your Snyprr password.';
  const expiry = 'This code expires in 5 minutes.';
  const ignore = 'If you didn’t request this code, you can ignore this email.';
  const signOff = 'The Snyprr team';
  const text = [title, intro, code, expiry, ignore, signOff].join('\n\n');
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f3;color:#212322;font:16px/1.55 Arial,sans-serif">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #d8d9d6;border-radius:16px">
      <tr><td style="padding:24px;font:16px/1.55 Arial,sans-serif;color:#212322">
        ${emailBrandHeader(origin, 'Snyprr')}
        <h1 style="margin:0 0 16px;font-size:26px;line-height:1.2">${title}</h1>
        <p style="margin:0 0 20px">${intro}</p>
        <p style="margin:0 0 16px;padding:12px;background:#f1ebfa;border-radius:10px;color:#51269a;text-align:center;font:700 32px/1.3 monospace;letter-spacing:.14em"><strong>${escapeEmailHtml(code)}</strong></p>
        <p style="margin:0 0 12px"><strong>${expiry}</strong></p>
        <p style="margin:0 0 24px">${ignore}</p>
        <p style="margin:0;padding-top:16px;border-top:1px solid #d8d9d6;color:#5c605e;font-size:14px">${signOff}</p>
      </td></tr>
    </table>
  </td></tr>
</table>`;
  return { from, to: email, subject: `${title} | Snyprr`, text, html };
}

export function createOtpMailer(transport: EmailTransport, { from, origin }: { from: string; origin: string }): OtpMailer {
  return { send: delivery => transport.send(otpMessage(from, origin, delivery), delivery.id) };
}
