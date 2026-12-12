import { authenticatedRequest } from '@/state/useAuthStore';

export type SetupState = 'WAITING' | 'ACTIVE' | 'TP2' | 'STOP' | 'TP1_STOP' | 'EXPIRED' | 'CANCELLED' | 'MANUALLY_CLOSED';
export const setupLabels: Record<SetupState, string> = {
  WAITING: 'Waiting for entry', ACTIVE: 'Active', TP2: 'TP2 reached', STOP: 'SL hit',
  TP1_STOP: 'TP1 reached, then SL', EXPIRED: 'Expired before entry', CANCELLED: 'Cancelled before entry', MANUALLY_CLOSED: 'Manually closed',
};
export type SetupSummary = {
  id: string; symbol: string; direction: 'LONG' | 'SHORT'; state: SetupState; publishedAt: string; closedAt: string | null;
  events: { kind: string; time: string; reason?: string; price?: string }[];
};
export type Setup = SetupSummary & {
  entryLow: string; entryHigh: string; targetOne: string; targetTwo: string; stop: string; reference: string; deadline: string | null;
  explanation: { thesis: string; evidence: string; entry: string; invalidation: string } | null;
};
export type SetupTerms = Pick<Setup, 'entryLow' | 'entryHigh' | 'targetOne' | 'targetTwo' | 'stop'>;
export type SetupAccess = { included: boolean; balance: number; unlockedSetupId?: string };
export type CheckResult = { setupId: string | null; balance: number; debit: number };

export function setupRequest<T>(path: string, body?: object, signal?: AbortSignal) {
  return authenticatedRequest<T>('/setups' + path, body ? { method: 'POST', body: JSON.stringify(body), signal } : { signal });
}

export function readableDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}
