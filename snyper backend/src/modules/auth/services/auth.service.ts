import type { Logger } from 'pino';
import type { Database } from '../../../db/client.ts';
import type { OtpMailer } from '../utils/otp-email.util.ts';
import { createOtpService } from './otp.service.ts';
import { createRecoveryService } from './recovery.service.ts';
import { createSignupService } from './signup.service.ts';
import type { SessionService } from './session.service.ts';

type AuthDependencies = {
  db: Database;
  secret: Buffer;
  mailer: OtpMailer;
  logger: Logger;
  sessions: Pick<SessionService, 'startSignupSession'> & Partial<Pick<SessionService, 'replaceBrowserSession' | 'guard'>>;
  clock?: () => Date;
};

export function createAuthService({ db, secret, mailer, logger, sessions, clock = () => new Date() }: AuthDependencies) {
  const otp = createOtpService(db, secret, mailer, logger, clock);

  return {
    requestCode: otp.requestCode,
    ...createSignupService(db, otp, clock, sessions.startSignupSession, sessions.replaceBrowserSession),
    ...createRecoveryService(db, otp, clock, sessions.guard),
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
