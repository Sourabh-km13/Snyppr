export class AuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const invalidCode = () => new AuthError(400, 'INVALID_CODE', 'The code is invalid or expired.');
export const invalidGrant = () => new AuthError(401, 'INVALID_SIGNUP_GRANT', 'Verify your email to continue signup.');
export const phoneInUse = () => new AuthError(409, 'PHONE_ALREADY_IN_USE', 'Phone number already in use.');
export const invalidRecoveryGrant = () => new AuthError(401, 'INVALID_RECOVERY_GRANT', 'Your recovery session expired or was already used. Request a new code.');
export const invalidCredentials = () => new AuthError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.');
export const invalidSession = () => new AuthError(401, 'INVALID_SESSION', 'Sign in to continue.');
export const forbidden = () => new AuthError(403, 'FORBIDDEN', 'You do not have access to this resource.');
