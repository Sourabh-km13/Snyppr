import { authenticatedRequest } from '../../state/useAuthStore';

export type AdminSession = {
  id: string;
  browser: string | null;
  os: string | null;
  country: string | null;
  region: string | null;
  createdAt: string;
  lastActiveAt: string;
  current: boolean;
};

export function listAdminSessions(page: number, signal: AbortSignal) {
  return authenticatedRequest<{ items: AdminSession[]; hasMore: boolean }>(
    '/admin/sessions?page=' + page, { signal },
  );
}

export function revokeAdminSessions(id?: string) {
  const path = id ? '/admin/sessions/' + encodeURIComponent(id) + '/revoke' : '/admin/sessions/revoke-others';
  return authenticatedRequest<void>(path, { method: 'POST' });
}
