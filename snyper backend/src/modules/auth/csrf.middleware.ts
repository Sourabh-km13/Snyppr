import type { Request, RequestHandler } from 'express';
import { AuthError } from './auth.errors.ts';

export function hasAllowedOrigin(req: Request, allowedOrigins: readonly string[]) {
  const origin = req.get('Origin');
  return origin !== undefined && allowedOrigins.includes(origin) && req.get('X-Snyper-Request') === '1';
}

export function requireOrigin(allowedOrigins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    if (!hasAllowedOrigin(req, allowedOrigins)) {
      return next(new AuthError(403, 'INVALID_ORIGIN', 'This request must come from the Snyper site.'));
    }
    next();
  };
}
