import { authenticatedRequest } from '@/state/useAuthStore';

export type ConsultationStatus = 'REQUESTED' | 'SCHEDULED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED' | 'AWAITING_OUTCOME' | 'EXPIRED' | 'DID_NOT_TAKE_PLACE' | 'UNVERIFIED';
export type Section = 'requested' | 'upcoming' | 'awaiting' | 'history';
export type Consultation = {
  id: string; status: ConsultationStatus; userNote: string | null; createdAt: string;
  startAt: string | null; endAt: string | null; durationMinutes: number | null;
  meetingUrl: string | null; rejectionReason: string | null; cancellationReason: string | null;
  requestExpiresAt: string | null; outcomeDueAt: string | null; didNotTakePlaceReason: string | null;
  completedAt: string | null; didNotTakePlaceAt: string | null;
  emailStatus: 'sent' | 'failed' | 'pending' | null;
};
export type AdminConsultation = Consultation & { adminId: string | null; serverTime: string; user: { id: string; name: string; email: string; plan: string } };
export type Page<T> = { items: T[]; page: number; limit: number; hasMore: boolean };
export type ConsultationHistory = Page<Consultation> & { active: Consultation | null; eligible: boolean; timeZone: string; serverTime: string | null };
export type ConsultationSummary = { counts: Record<Section, number>; durations: number[]; timeZone: string };
export type Meeting = { id: string; name: string; startAt: string; endAt: string; durationMinutes: number; status: 'SCHEDULED' | 'AWAITING_OUTCOME' | 'COMPLETED' | 'DID_NOT_TAKE_PLACE' | 'UNVERIFIED' };
export type Decision = 'schedule' | 'reject' | 'cancel' | 'complete' | 'did-not-take-place' | 'retry-email';

export const consultationKey = (accountId: string | undefined) => ['consultations', accountId] as const;
export const adminConsultationKey = (accountId: string | undefined) => ['admin-consultations', accountId] as const;
const userPath = '/consultations';
const adminPath = '/admin/consultations';

export const getConsultations = (page: number, signal: AbortSignal) => authenticatedRequest<ConsultationHistory>(`${userPath}?page=${page}`, { signal });
export const requestConsultation = (userNote: string) => authenticatedRequest<{ consultation: Consultation }>(userPath, {
  method: 'POST', body: JSON.stringify({ userNote }),
});
export const getAdminConsultations = (filters: URLSearchParams, signal: AbortSignal) =>
  authenticatedRequest<Page<AdminConsultation>>(`${adminPath}?${filters}`, { signal });
export const getConsultationSummary = (signal: AbortSignal) => authenticatedRequest<ConsultationSummary>(`${adminPath}/summary`, { signal });
export const getAdminConsultation = (id: string, signal: AbortSignal) => authenticatedRequest<{ consultation: AdminConsultation }>(`${adminPath}/${id}`, { signal });
export const getMeetingCalendar = (from: string, to: string, signal: AbortSignal) =>
  authenticatedRequest<{ meetings: Meeting[] }>(`${adminPath}/calendar?${new URLSearchParams({ from, to })}`, { signal });
export const actOnConsultation = (id: string, decision: Decision, body: object) =>
  authenticatedRequest<{ consultation: AdminConsultation }>(`${adminPath}/${id}/${decision}`, {
    method: decision === 'retry-email' ? 'POST' : 'PATCH', body: JSON.stringify(body),
  });

export const adminRefresh = { refetchOnWindowFocus: 'always', refetchInterval: 30_000, refetchIntervalInBackground: false } as const;
