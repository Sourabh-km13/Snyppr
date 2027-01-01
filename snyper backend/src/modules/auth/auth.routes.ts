import express, { Router } from 'express';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireRole, requireSession } from './auth.middleware.ts';
import { createRecoveryController } from './controllers/recovery.controller.ts';
import { createSessionController } from './controllers/session.controller.ts';
import { createSignupController } from './controllers/signup.controller.ts';
import { hasAllowedOrigin, requireOrigin } from './csrf.middleware.ts';
import type { AuthService } from './services/auth.service.ts';
import type { SessionService } from './services/session.service.ts';
import type { GetOtpFeedback } from './utils/auth-http.util.ts';

export function createAuthRouter(auth: AuthService, sessions: SessionService, config: {
  allowedOrigins: readonly string[]; secureCookies: boolean; localOtpDetails?: boolean;
}) {
  const router = Router();
  const json = express.json({ limit: '16kb' });
  const csrf = requireOrigin(config.allowedOrigins);
  const authenticate = requireSession(sessions);
  const customer = requireRole('USER');
  const getOtpFeedback: GetOtpFeedback = (req) => {
    if (!hasAllowedOrigin(req, config.allowedOrigins)) return 'generic';
    if (config.localOtpDetails) return 'detailed';
    return 'account-existence';
  };
  const signup = createSignupController(auth, config.secureCookies, getOtpFeedback);
  const recovery = createRecoveryController(auth, config.secureCookies, getOtpFeedback);
  const session = createSessionController(sessions, config.secureCookies);

  router.use(noStore);
  router.post('/signup', json, signup.requestSignup);
  router.post('/verify-email', csrf, json, signup.verifyEmail);
  router.post('/complete-signup', csrf, json, signup.completeSignup);
  router.post('/forgot-password', json, recovery.requestRecovery);
  router.post('/forgot-password/verify', csrf, json, recovery.verifyRecovery);
  router.post('/forgot-password/complete', csrf, json, recovery.completeRecovery);
  router.post('/reset-password', csrf, authenticate, customer, recovery.requestReset);
  router.post('/reset-password/verify', csrf, authenticate, customer, json, recovery.verifyReset);
  router.post('/reset-password/complete', csrf, authenticate, customer, json, recovery.completeReset);
  router.post('/signin', csrf, json, session.signIn);
  router.post('/refresh', csrf, session.refresh);
  router.post('/logout', csrf, authenticate, session.logout);
  router.post('/logout-all', csrf, authenticate, session.logoutAll);
  return router;
}
