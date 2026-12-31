import { z } from 'zod';
import { AuthError } from '../auth/auth.errors.ts';
import { isEmail } from '../email/email.validator.ts';

const singleLine = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\x00-\x1f\x7f\u0085\u2028\u2029]+$/u);

const contactSchema = z.strictObject({
  name: singleLine(100),
  email: z.string().trim().refine(isEmail),
  category: z.enum(['GENERAL', 'SUBSCRIPTION', 'TECHNICAL', 'PARTNERSHIP', 'VERIFICATION', 'FEEDBACK', 'DEV_TEAM']),
  subject: singleLine(150),
  message: z.string().trim().min(10).max(4000),
  source: z.enum(['public', 'in-app', 'developer', 'ai-assistant']),
});

export function parseContactMessage(body: unknown) {
  const result = contactSchema.safeParse(body);
  if (!result.success || (result.data.category === 'DEV_TEAM' && result.data.source !== 'developer')) {
    throw new AuthError(400, 'INVALID_INPUT', 'Enter a valid name, email, topic, subject and message.');
  }
  return result.data;
}
