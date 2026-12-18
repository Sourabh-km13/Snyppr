import { ApiError } from '@/api/http';
import { authenticatedRequest } from '@/state/useAuthStore';

export const setupReadRetry = {
  retry: (failures: number, error: unknown) => failures < 2 && (!(error instanceof ApiError) || error.status >= 500),
  retryDelay: (attempt: number) => 3000 * 2 ** attempt,
};

export type SetupState = 'WAITING' | 'ACTIVE' | 'TP2' | 'STOP' | 'TP1_STOP' | 'EXPIRED' | 'CANCELLED' | 'MANUALLY_CLOSED';
export const setupLabels: Record<SetupState, string> = {
  WAITING: 'Waiting for entry', ACTIVE: 'Active', TP2: 'TP2 reached', STOP: 'SL hit',
  TP1_STOP: 'TP1 reached, then SL', EXPIRED: 'Expired before entry', CANCELLED: 'Cancelled before entry', MANUALLY_CLOSED: 'Manually closed',
};
export type SetupSummary = {
  id: string; symbol: string; direction: 'LONG' | 'SHORT'; state: SetupState; publishedAt: string; closedAt: string | null;
  releasedAt?: string | null;
  events: { kind: string; time: string; reason?: string; price?: string }[];
};
export type Setup = SetupSummary & {
  entryLow: string; entryHigh: string; targetOne: string; targetTwo: string; stop: string; reference: string; deadline: string | null;
  explanation: {
    thesis: string; evidence: string; entry: string; invalidation: string; analysis?: string;
    hourly?: {
      closedAt: string;
      trend?: { ema20: number; ema50: number; interpretation: string };
      volume?: { relative: number; interpretation: string };
    };
  } | null;
  adminAnalysis?: string | null;
  analysisInterval?: string | null; invalidationNote?: string | null;
  venue: string; marketType: string; tickSize: string; termsRevision: number; version: number;
  trackingState: 'CURRENT' | 'STALE' | 'RECONCILING' | 'REVIEW' | 'CLOSED';
  trackedThroughAt: string | null;
  analysisStatus?: 'PENDING' | 'READY' | 'EXHAUSTED';
  analysisAttempts?: number;
  analysisRetryAvailableAt?: string | null;
  analysisDelayed?: boolean;
  analysisConfigurationIssue?: boolean;
};
export type SetupTerms = Pick<Setup, 'entryLow' | 'entryHigh' | 'targetOne' | 'targetTwo' | 'stop'>;
export function setupPricePrecision(tickSize: string | undefined, marketPrecision: number) {
  const places = tickSize?.split('.')[1]?.replace(/0+$/, '').length ?? 0;
  return Math.max(marketPrecision, places);
}
export type SetupAccess = { included: boolean; balance: number; unlockedSetupId?: string };
export type CheckResult = { setupId: string | null; waitId?: string; balance: number; debit: number };
export type WaitZone = { name: string; low: string; high: string; color: 'yellow' | 'purple' | 'green' | 'red' };
export type WaitSummary = { summary: string; zones: WaitZone[]; publishedAt?: string };
export type WaitDraft = WaitSummary & { id: string; notes: string };
export type WaitCall = { published: WaitDraft | null; draft: WaitDraft | null };
export type PairSetupStatus = ({ kind: 'NONE' } | { kind: 'LOCKED'; signalId: string } | ({ kind: 'WAIT' } & WaitSummary)
  | { kind: 'SETUP'; id: string; direction: 'LONG' | 'SHORT'; state: 'WAITING' | 'ACTIVE' }) & { revision: string };

export function setupRequest<T>(path: string, body?: object, signal?: AbortSignal) {
  return authenticatedRequest<T>('/setups' + path, body ? { method: 'POST', body: JSON.stringify(body), signal } : { signal });
}

export function readableDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

const percentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumSignificantDigits: 3 });
const multipleFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
export const percent = (fraction: number) => percentFormat.format(fraction);
export const multiple = (value: number) => multipleFormat.format(value) + 'R';
