import type { RequestHandler } from 'express';
import { AuthError } from './auth.errors.ts';

export function requireOrigin(allowedOrigins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('Origin');
    if (!origin || !allowedOrigins.includes(origin) || req.get('X-Snyper-Request') !== '1') {
      return next(new AuthError(403, 'INVALID_ORIGIN', 'This request must come from the Snyper site.'));
    }
    next();
  };
}
