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

export const expiredAccessToken = () => new AuthError(401, 'ACCESS_TOKEN_EXPIRED', 'Your access token expired.');
export const expiredSession = () => new AuthError(401, 'SESSION_EXPIRED', 'Your session expired. Sign in again.');
export const revokedSession = (reason?: string | null) => new AuthError(401, 'SESSION_REVOKED',
  reason === 'SESSION_LIMIT' ? 'Your session ended after another sign-in.'
    : reason === 'PLAN_DOWNGRADE' ? 'Your session ended because your plan now allows one browser.'
      : 'Your session ended. Sign in again.');
export const disabledAccount = () => new AuthError(401, 'ACCOUNT_DISABLED', 'This account is suspended.');
export const invalidRefreshToken = () => new AuthError(401, 'INVALID_REFRESH_TOKEN', 'Sign in to continue.');
export const rotatedRefreshToken = () => new AuthError(409, 'REFRESH_ALREADY_ROTATED', 'Another tab refreshed this session.');
export const changedSession = () => new AuthError(409, 'SESSION_CHANGED', 'The browser session changed.');
