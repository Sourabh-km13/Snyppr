import type { Logger } from 'pino';
import type { Database } from '../../../db/client.ts';
import type { OtpMailer } from '../utils/otp-email.util.ts';
import { createOtpService } from './otp.service.ts';
import { createRecoveryService } from './recovery.service.ts';
import { createSignupService } from './signup.service.ts';

type AuthDependencies = {
  db: Database;
  secret: Buffer;
  mailer: OtpMailer;
  logger: Logger;
  clock?: () => Date;
};

export function createAuthService({ db, secret, mailer, logger, clock = () => new Date() }: AuthDependencies) {
  const otp = createOtpService(db, secret, mailer, logger, clock);

  return { requestCode: otp.requestCode, ...createSignupService(db, otp, clock), resetPassword: createRecoveryService(otp) };
}

export type AuthService = ReturnType<typeof createAuthService>;
