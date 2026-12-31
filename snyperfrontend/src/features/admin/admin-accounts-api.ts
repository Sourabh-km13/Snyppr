import { authenticatedRequest } from '../../state/useAuthStore';

export const accountFreshness = { staleTime: 30_000, gcTime: 60_000, retry: false } as const;

type AccountIdentity = { fullName: string; email: string };
export type Plan = 'FREE' | 'STANDARD' | 'PREMIUM';
export type AdminUser = AccountIdentity & { id: string; phone: string; role: string; status: string; plan: Plan; createdAt: string };
export type AdminSubscription = {
  id: string; plan: Plan; startsAt: string; endsAt: string | null; scheduledEndsAt: string | null; terminationReason: string | null;
};
export type AdminActivity = {
  id: string; kind: string; actor: AccountIdentity | null; databaseActor: string | null; occurredAt: string; details: Record<string, string>;
};
type Page<T> = { items: T[]; hasMore: boolean };

export const planLabels: Record<Plan, string> = { FREE: 'Free', STANDARD: 'Standard', PREMIUM: 'Premium' };
export const adminDate = (value: string | null) => value ? new Date(value).toLocaleString() : '—';

export function listAdminUsers(page: number, search: string, plan: string, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(page) });
  if (search) query.set('search', search);
  if (plan) query.set('plan', plan);
  return authenticatedRequest<Page<AdminUser>>(`/admin/users?${query}`, { signal });
}

export function listAccountSubscriptions(userId: string, page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ userId, page: String(page), limit: '5' });
  return authenticatedRequest<Page<AdminSubscription>>(`/admin/subscriptions?${query}`, { signal });
}

export function listAccountActivity(userId: string, page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ userId, page: String(page), limit: '5' });
  return authenticatedRequest<Page<AdminActivity>>(`/admin/activity?${query}`, { signal });
}

export function revokeAdminSubscription(id: string, reason: string) {
  return authenticatedRequest(`/admin/subscriptions/${id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
}
