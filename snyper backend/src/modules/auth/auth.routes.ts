import express, { Router } from 'express';
import { noStore } from '../../shared/http/no-store.middleware.ts';
import { requireSession } from './auth.middleware.ts';
import { createRecoveryController } from './controllers/recovery.controller.ts';
import { createSessionController } from './controllers/session.controller.ts';
import { createSignupController } from './controllers/signup.controller.ts';
import { requireOrigin } from './csrf.middleware.ts';
import type { AuthService } from './services/auth.service.ts';
import type { SessionService } from './services/session.service.ts';

export function createAuthRouter(auth: AuthService, sessions: SessionService, config: { allowedOrigins: readonly string[]; secureCookies: boolean }) {
  const router = Router();
  const json = express.json({ limit: '16kb' });
  const csrf = requireOrigin(config.allowedOrigins);
  const authenticate = requireSession(sessions);
  const signup = createSignupController(auth, config.secureCookies);
  const recovery = createRecoveryController(auth);
  const session = createSessionController(sessions, config.secureCookies);

  router.use(noStore);
  router.post('/signup', json, signup.requestSignup);
  router.post('/verify-email', csrf, json, signup.verifyEmail);
  router.post('/complete-signup', csrf, json, signup.completeSignup);
  router.post('/forgot-password', json, recovery.requestRecovery);
  router.post('/reset-password', json, recovery.resetPassword);
  router.post('/signin', csrf, json, session.signIn);
  router.post('/signin/admin', csrf, express.json({ limit: '64kb' }), session.verifyAdmin);
  router.post('/refresh', csrf, session.refresh);
  router.post('/logout', csrf, authenticate, session.logout);
  router.post('/logout-all', csrf, authenticate, session.logoutAll);
  return router;
}
