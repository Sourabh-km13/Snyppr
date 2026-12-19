// This checks the scope of browser state. The API still authenticates every token.
export function browserSessionId(token: string | null, userId: string | undefined) {
  if (!token || !userId) return;
  try {
    const [, payload] = token.split('.');
    if (!payload) return;
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; sid?: unknown };
    if (claims.sub === userId && typeof claims.sid === 'string') return claims.sid;
  } catch {
    return;
  }
}
