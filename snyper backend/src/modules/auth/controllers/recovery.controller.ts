import type { RequestHandler } from 'express';
import { readReset } from '../auth.validator.ts';
import type { AuthService } from '../services/auth.service.ts';
import { clientIp, requestCode } from '../utils/auth-http.util.ts';

export function createRecoveryController(auth: AuthService) {
  const resetPassword: RequestHandler = async (req, res) => {
    const { email, code, password } = readReset(req.body);
    await auth.resetPassword(email, code, password, clientIp(req));
    res.status(204).end();
  };
  return { requestRecovery: requestCode(auth, 'PASSWORD_RESET'), resetPassword };
}
