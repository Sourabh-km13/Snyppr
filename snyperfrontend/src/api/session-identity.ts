// This checks the scope of browser state. The API still authenticates every token.
export function browserSessionIdentity(token: string | null) {
  if (!token) return;
  try {
    const [, payload] = token.split('.');
    if (!payload) return;
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; sid?: unknown };
    if (typeof claims.sub === 'string' && typeof claims.sid === 'string') return { userId: claims.sub, sessionId: claims.sid };
  } catch {
    return;
  }
}

export function browserSessionId(token: string | null, userId: string | undefined) {
  const identity = browserSessionIdentity(token);
  if (identity && identity.userId === userId) return identity.sessionId;
}
